//! Native OLE target for the transparent cat window.
use std::cell::{Cell, RefCell};
use std::ffi::OsString;
use std::os::windows::ffi::OsStringExt;
use std::path::PathBuf;
use std::sync::OnceLock;

use tauri::{DragDropEvent, PhysicalPosition};
use windows::core::{implement, w, Error, Ref, Result};
use windows::Win32::Foundation::{COLORREF, HINSTANCE, HWND, LPARAM, LRESULT, POINT, POINTL, WPARAM};
use windows::Win32::Graphics::Gdi::ScreenToClient;
use windows::Win32::System::Com::{CoTaskMemFree, IDataObject, DVASPECT_CONTENT, FORMATETC, TYMED_HGLOBAL};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Ole::{
    IDropTarget, IDropTarget_Impl, OleInitialize, OleUninitialize, RegisterDragDrop, ReleaseStgMedium,
    RevokeDragDrop, CF_HDROP, DROPEFFECT, DROPEFFECT_COPY, DROPEFFECT_NONE,
};
use windows::Win32::System::SystemServices::MODIFIERKEYS_FLAGS;
use windows::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
use windows::Win32::UI::Shell::{
    DragQueryFileW, IShellItemArray, SHCreateShellItemArrayFromDataObject, HDROP, SIGDN_FILESYSPATH,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, GetForegroundWindow,
    GetGUIThreadInfo, GetWindowThreadProcessId, IsWindowVisible, RegisterClassW,
    SetLayeredWindowAttributes, SetWindowPos, ShowWindow, GUITHREADINFO,
    HWND_TOPMOST, LWA_ALPHA, SW_HIDE,
    SWP_NOACTIVATE, SWP_SHOWWINDOW, WM_ERASEBKGND, WM_SETCURSOR, WNDCLASSW, WS_EX_LAYERED, WS_EX_NOACTIVATE,
    WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_POPUP,
};

use crate::HiddenCursor;

thread_local! {
    static FILE_CURSOR: RefCell<Option<FileCursor>> = const { RefCell::new(None) };
    static FILE_SOURCE: Cell<Option<(HWND, u32)>> = const { Cell::new(None) };
}

struct FileCursor {
    window: HWND,
    cursor: Option<HiddenCursor>,
    attached: Option<(u32, u32)>,
}

impl Drop for FileCursor {
    fn drop(&mut self) {
        drop(self.cursor.take());
        if let Some((current, source)) = self.attached {
            unsafe { let _ = AttachThreadInput(current, source, false); }
        }
    }
}

fn drag_source_thread() -> u32 {
    let mut info = GUITHREADINFO { cbSize: std::mem::size_of::<GUITHREADINFO>() as u32, ..Default::default() };
    unsafe {
        let source = if GetGUIThreadInfo(0, &mut info).is_ok() && !info.hwndCapture.is_invalid() {
            info.hwndCapture
        } else {
            GetForegroundWindow()
        };
        GetWindowThreadProcessId(source, None)
    }
}

fn suppress_cursor(window: HWND) -> bool {
    FILE_CURSOR.with(|active| {
        let active = active.borrow();
        if let Some(cursor) = active.as_ref().filter(|cursor| cursor.window == window).and_then(|cursor| cursor.cursor.as_ref()) {
            cursor.suppress(false);
            true
        } else { false }
    })
}

fn start_cursor(window: HWND, source: u32) {
    if !suppress_cursor(window) {
        drop(FILE_CURSOR.with(|active| active.borrow_mut().take()));
        // During an OLE drag the foreground source owns the pointer even over our window.
        // Share its input queue for the lifetime of the local cursor guard.
        let current = unsafe { GetCurrentThreadId() };
        let attached = (source != 0 && source != current && unsafe { AttachThreadInput(current, source, true) }.as_bool())
            .then_some((current, source));
        let cursor = FileCursor { window, cursor: Some(HiddenCursor::hide(false)), attached };
        FILE_CURSOR.with(|active| { active.replace(Some(cursor)); });
    }
}

fn restore_cursor(window: HWND) {
    let cursor = FILE_CURSOR.with(|active| {
        active.borrow_mut().take_if(|cursor| cursor.window == window)
    });
    drop(cursor);
}

fn end_preview(window: HWND) {
    FILE_SOURCE.with(|source| {
        if source.get().is_some_and(|(target, _)| target == window) { source.set(None); }
    });
    restore_cursor(window);
}

pub(crate) fn set_preview(handle: isize, visible: bool) {
    let window = HWND(handle as *mut _);
    if visible {
        if let Some((_, thread)) = FILE_SOURCE.get().filter(|(target, _)| *target == window) {
            start_cursor(window, thread);
        }
    } else {
        restore_cursor(window);
    }
}

#[implement(IDropTarget)]
struct FileTarget {
    window: HWND,
    has_files: Cell<bool>,
    send: Box<dyn Fn(DragDropEvent)>,
}

impl FileTarget {
    fn position(&self, p: &POINTL) -> PhysicalPosition<f64> {
        let mut point = POINT { x: p.x, y: p.y };
        unsafe { let _ = ScreenToClient(self.window, &mut point); }
        PhysicalPosition::new(f64::from(point.x), f64::from(point.y))
    }
}

impl IDropTarget_Impl for FileTarget_Impl {
    fn DragEnter(&self, data: Ref<'_, IDataObject>, _: MODIFIERKEYS_FLAGS, point: &POINTL, effect: *mut DROPEFFECT) -> Result<()> {
        let paths = file_paths(data.as_ref());
        self.has_files.set(!paths.is_empty());
        set_effect(effect, self.has_files.get());
        if self.has_files.get() {
            FILE_SOURCE.set(Some((self.window, drag_source_thread())));
            // The WebView draws the file preview, so leave the Shell drag image disabled.
            (self.send)(DragDropEvent::Enter { paths, position: self.position(point) });
        }
        Ok(())
    }

    fn DragOver(&self, _: MODIFIERKEYS_FLAGS, point: &POINTL, effect: *mut DROPEFFECT) -> Result<()> {
        set_effect(effect, self.has_files.get());
        if self.has_files.get() {
            (self.send)(DragDropEvent::Over { position: self.position(point) });
        }
        Ok(())
    }

    fn DragLeave(&self) -> Result<()> {
        if self.has_files.replace(false) {
            (self.send)(DragDropEvent::Leave);
        }
        end_preview(self.window);
        Ok(())
    }

    fn Drop(&self, data: Ref<'_, IDataObject>, _: MODIFIERKEYS_FLAGS, point: &POINTL, effect: *mut DROPEFFECT) -> Result<()> {
        let paths = file_paths(data.as_ref());
        set_effect(effect, !paths.is_empty());
        self.has_files.set(false);
        end_preview(self.window);
        if paths.is_empty() {
            (self.send)(DragDropEvent::Leave);
        } else {
            (self.send)(DragDropEvent::Drop { paths, position: self.position(point) });
        }
        Ok(())
    }
}

fn set_effect(effect: *mut DROPEFFECT, has_files: bool) {
    if let Some(effect) = unsafe { effect.as_mut() } {
        // The source must keep its data until our recycle operation succeeds.
        *effect = if has_files && effect.0 & DROPEFFECT_COPY.0 != 0 { DROPEFFECT_COPY } else { DROPEFFECT_NONE };
    }
}

fn file_paths(data: Option<&IDataObject>) -> Vec<PathBuf> {
    let Some(data) = data else { return Vec::new() };
    unsafe {
        let format = FORMATETC { cfFormat: CF_HDROP.0, dwAspect: DVASPECT_CONTENT.0, lindex: -1, tymed: TYMED_HGLOBAL.0 as u32, ..Default::default() };
        if let Ok(mut medium) = data.GetData(&format) {
            let mut paths = Vec::new();
            if medium.tymed == TYMED_HGLOBAL.0 as u32 {
                let drop = HDROP(medium.u.hGlobal.0);
                for index in 0..DragQueryFileW(drop, u32::MAX, None) {
                    let mut buffer = vec![0; DragQueryFileW(drop, index, None) as usize + 1];
                    let len = DragQueryFileW(drop, index, Some(&mut buffer)) as usize;
                    if len != 0 { paths.push(PathBuf::from(OsString::from_wide(&buffer[..len]))); }
                }
            }
            ReleaseStgMedium(&mut medium);
            if !paths.is_empty() { return paths; }
        }
        let Ok(items) = SHCreateShellItemArrayFromDataObject::<_, IShellItemArray>(data) else { return Vec::new() };
        (0..items.GetCount().unwrap_or(0)).filter_map(|index| {
            let item = items.GetItemAt(index).ok()?;
            let name = item.GetDisplayName(SIGDN_FILESYSPATH).ok()?;
            let path = PathBuf::from(OsString::from_wide(name.as_wide()));
            CoTaskMemFree(Some(name.0.cast()));
            Some(path)
        }).collect()
    }
}

unsafe extern "system" fn surface_proc(window: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if message == WM_ERASEBKGND { return LRESULT(1); }
    if message == WM_SETCURSOR && suppress_cursor(window) { return LRESULT(1); }
    unsafe { DefWindowProcW(window, message, wparam, lparam) }
}

pub(crate) fn create(owner: HWND, send: impl Fn(DragDropEvent) + 'static) -> Result<isize> {
    static REGISTERED: OnceLock<bool> = OnceLock::new();
    let instance = HINSTANCE(unsafe { GetModuleHandleW(None)? }.0);
    let class = w!("WEIGUANGFileDrop");
    if !*REGISTERED.get_or_init(|| {
        let wnd = WNDCLASSW { hInstance: instance, lpszClassName: class, lpfnWndProc: Some(surface_proc), ..Default::default() };
        unsafe { RegisterClassW(&wnd) != 0 }
    }) { return Err(Error::from_thread()); }
    unsafe {
        let window = CreateWindowExW(
            WS_EX_TOPMOST | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_LAYERED, class, w!(""),
            WS_POPUP, 0, 0, 1, 1, Some(owner), None, Some(instance), None,
        )?;
        // Zero-alpha pixels pass OLE hit testing through to the WebView. A uniform nonzero
        // alpha lets the shell see this drop target while the rendered cat remains visible.
        if let Err(error) = SetLayeredWindowAttributes(window, COLORREF(0), 1, LWA_ALPHA).and_then(|()| OleInitialize(None)) {
            let _ = DestroyWindow(window);
            return Err(error);
        }
        let target: IDropTarget = FileTarget { window, has_files: Cell::new(false), send: Box::new(send) }.into();
        if let Err(error) = RegisterDragDrop(window, &target) {
            OleUninitialize();
            let _ = DestroyWindow(window);
            return Err(error);
        }
        Ok(window.0 as isize)
    }
}

pub(crate) fn show(handle: isize, x: i32, y: i32, width: u32, height: u32) {
    let window = HWND(handle as *mut _);
    unsafe {
        if !IsWindowVisible(window).as_bool() {
            let _ = SetWindowPos(window, Some(HWND_TOPMOST), x, y, width as i32, height as i32, SWP_NOACTIVATE | SWP_SHOWWINDOW);
        }
    }
    suppress_cursor(window);
}

pub(crate) fn hide(handle: isize) {
    let window = HWND(handle as *mut _);
    end_preview(window);
    unsafe {
        if IsWindowVisible(window).as_bool() { let _ = ShowWindow(window, SW_HIDE); }
    }
}

pub(crate) fn destroy(handle: isize) {
    let window = HWND(handle as *mut _);
    end_preview(window);
    unsafe {
        let _ = RevokeDragDrop(window);
        let _ = DestroyWindow(window);
        OleUninitialize();
    }
}
