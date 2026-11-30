use std::collections::HashSet;
use std::os::windows::ffi::OsStrExt;
use std::path::{Path, PathBuf};

use base64::{engine::general_purpose::STANDARD, Engine};
use windows::core::{Interface, PCWSTR, Result};
use windows::Win32::Foundation::SIZE;
use windows::Win32::Graphics::Gdi::{
    CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits, GetObjectW, BITMAP, BITMAPINFO,
    BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HBITMAP,
};
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
use windows::Win32::UI::Shell::{
    IShellItem, IShellItemImageFactory, ITransferSource, SHCreateItemFromParsingName,
    SHGetKnownFolderItem, BHID_Transfer, FOLDERID_RecycleBinFolder, KF_FLAG_DEFAULT,
    SIIGBF_RESIZETOFIT, TSF_DELETE_RECYCLE_IF_POSSIBLE,
};

struct Apartment;

impl Apartment {
    fn enter() -> Result<Self> {
        unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?; }
        Ok(Self)
    }
}

impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { CoUninitialize(); }
    }
}

pub(crate) fn recycle_files(paths: Vec<PathBuf>) -> usize {
    let result = (|| -> Result<usize> {
        let _apartment = Apartment::enter()?;
        let bin: IShellItem = unsafe { SHGetKnownFolderItem(&FOLDERID_RecycleBinFolder, KF_FLAG_DEFAULT, None)? };
        let mut seen = HashSet::new();
        Ok(paths.iter().filter(|path| seen.insert(*path) && is_file(path) && recycle(path, &bin).is_ok()).count())
    })();
    result.unwrap_or(0)
}

fn is_file(path: &Path) -> bool {
    path.is_absolute() && path.symlink_metadata().is_ok_and(|metadata| metadata.is_file())
}

fn recycle(path: &Path, bin: &IShellItem) -> Result<()> {
    unsafe {
        let item: IShellItem = shell_item(path)?;
        let parent = item.GetParent()?;
        let transfer: ITransferSource = parent.BindToHandler(None, &BHID_Transfer)?;
        // This operation requires a recycle destination. There is no fallback to RemoveItem.
        transfer.RecycleItem(&item, bin, TSF_DELETE_RECYCLE_IF_POSSIBLE.0 as u32)?;
    }
    Ok(())
}

fn shell_item<T: Interface>(path: &Path) -> Result<T> {
    let path: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    unsafe { SHCreateItemFromParsingName(PCWSTR(path.as_ptr()), None) }
}

pub(crate) fn thumbnail(path: &Path) -> Option<String> {
    let _apartment = Apartment::enter().ok()?;
    let item: IShellItemImageFactory = shell_item(path).ok()?;
    let bitmap = unsafe { item.GetImage(SIZE { cx: 96, cy: 96 }, SIIGBF_RESIZETOFIT) }.ok()?;
    let png = bitmap_png(bitmap);
    unsafe { let _ = DeleteObject(bitmap.into()); }
    png.map(|png| format!("data:image/png;base64,{}", STANDARD.encode(png)))
}

fn bitmap_png(bitmap: HBITMAP) -> Option<Vec<u8>> {
    let mut size = BITMAP::default();
    let header_size = std::mem::size_of::<BITMAP>();
    if unsafe { GetObjectW(bitmap.into(), header_size as i32, Some((&mut size as *mut BITMAP).cast())) } != header_size as i32 {
        return None;
    }
    let (width, height) = (size.bmWidth, size.bmHeight);
    if !(1..=256).contains(&width) || !(1..=256).contains(&height) { return None; }
    let mut info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width,
            biHeight: -height,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut pixels = vec![0u8; (width * height * 4) as usize];
    unsafe {
        let dc = CreateCompatibleDC(None);
        if dc.is_invalid() { return None; }
        let lines = GetDIBits(dc, bitmap, 0, height as u32, Some(pixels.as_mut_ptr().cast()), &mut info, DIB_RGB_COLORS);
        let _ = DeleteDC(dc);
        if lines != height { return None; }
    }
    let has_alpha = pixels.chunks_exact(4).any(|pixel| pixel[3] != 0);
    for pixel in pixels.chunks_exact_mut(4) {
        pixel.swap(0, 2);
        if !has_alpha { pixel[3] = 255; }
    }
    let mut bytes = Vec::new();
    let mut encoder = png::Encoder::new(&mut bytes, width as u32, height as u32);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.write_header().ok()?.write_image_data(&pixels).ok()?;
    Some(bytes)
}
