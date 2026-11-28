use std::cell::Cell;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

use windows::core::w;
use windows::Win32::Foundation::{COLORREF, HINSTANCE, HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::WindowsAndMessaging::{
    CreateCursor, CreateWindowExW, DefWindowProcW, DestroyCursor, DestroyWindow, GetCursorPos, GetSystemMetrics,
    PostMessageW, RegisterClassW, SetCursor, SetLayeredWindowAttributes, SetWindowPos, HCURSOR, HWND_TOPMOST, LWA_ALPHA,
    MA_NOACTIVATE, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN,
    SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOOWNERZORDER, SWP_NOSIZE, SWP_NOZORDER, SWP_SHOWWINDOW,
    WM_APP, WM_MOUSEACTIVATE, WM_MOUSEMOVE, WM_SETCURSOR, WNDCLASSW,
    WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_POPUP,
};

static REGISTERED: OnceLock<bool> = OnceLock::new();
static BLANK_CURSOR: AtomicUsize = AtomicUsize::new(0);
const FOLLOW_POINTER: u32 = WM_APP + 1;
static FOLLOW_SHIELD: AtomicUsize = AtomicUsize::new(0);
static MOTION_PENDING: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Copy)]
struct Follow {
    window: HWND,
    anchor: (i32, i32),
    offset: (i32, i32),
    last: (i32, i32),
}

thread_local! {
    static FOLLOW: Cell<Option<Follow>> = const { Cell::new(None) };
}

pub fn begin_follow(shield: usize, window: HWND, press: (i32, i32), origin: (i32, i32), offset: (i32, i32)) {
    if shield != 0 {
        let anchor = (origin.0 - press.0, origin.1 - press.1);
        FOLLOW.set(Some(Follow { window, anchor, offset, last: origin }));
        FOLLOW_SHIELD.store(shield, Ordering::Release);
    }
}

// Called from the hook thread. Coalesce notifications and move the window on its own thread.
pub fn notify_motion() {
    let shield = FOLLOW_SHIELD.load(Ordering::Acquire);
    if shield == 0 || MOTION_PENDING.swap(true, Ordering::AcqRel) {
        return;
    }
    if unsafe { PostMessageW(Some(HWND(shield as *mut _)), FOLLOW_POINTER, WPARAM(0), LPARAM(0)) }.is_err() {
        MOTION_PENDING.store(false, Ordering::Release);
    }
}

// The scene's grip correction is already scaled to physical pixels by the host.
pub fn follow_pointer(offset: Option<(i32, i32)>) -> Option<(i32, i32)> {
    let mut follow = FOLLOW.get()?;
    if let Some(offset) = offset {
        follow.offset = offset;
    }
    let mut cursor = POINT::default();
    unsafe { GetCursorPos(&mut cursor) }.ok()?;
    let at = (cursor.x + follow.anchor.0 + follow.offset.0, cursor.y + follow.anchor.1 + follow.offset.1);
    if at != follow.last {
        unsafe { SetWindowPos(follow.window, None, at.0, at.1, 0, 0,
            SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOZORDER | SWP_NOOWNERZORDER) }.ok()?;
        follow.last = at;
    }
    FOLLOW.set(Some(follow));
    Some(at)
}

pub fn create_blank() -> usize {
    // Every pixel copies the screen behind it. Publishing a real cursor bitmap also works
    // with remote-control viewers that substitute a pointer when the cursor handle is empty.
    let and_mask = [0xffu8; 32 * 4];
    let xor_mask = [0u8; 32 * 4];
    let handle = unsafe { CreateCursor(None, 0, 0, 32, 32, and_mask.as_ptr().cast(), xor_mask.as_ptr().cast()) }
        .map_or(0, |cursor| cursor.0 as usize);
    BLANK_CURSOR.store(handle, Ordering::Relaxed);
    handle
}

pub fn apply_blank() {
    let handle = BLANK_CURSOR.load(Ordering::Relaxed);
    let cursor = (handle != 0).then_some(HCURSOR(handle as *mut _));
    unsafe { SetCursor(cursor) };
}

pub fn destroy_blank(handle: usize) {
    if handle != 0 {
        BLANK_CURSOR.store(0, Ordering::Relaxed);
        let _ = unsafe { DestroyCursor(HCURSOR(handle as *mut _)) };
    }
}

unsafe extern "system" fn window_proc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    match msg {
        WM_SETCURSOR => {
            apply_blank();
            LRESULT(1)
        }
        WM_MOUSEACTIVATE => LRESULT(MA_NOACTIVATE as isize),
        WM_MOUSEMOVE => {
            follow_pointer(None);
            LRESULT(0)
        }
        FOLLOW_POINTER => {
            MOTION_PENDING.store(false, Ordering::Release);
            if FOLLOW_SHIELD.load(Ordering::Acquire) == hwnd.0 as usize {
                follow_pointer(None);
            }
            LRESULT(0)
        }
        _ => unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) },
    }
}

// The cursor may cross several windows between animation frames. During a carry,
// route its cursor messages to a no-activate window that uses a blank cursor.
pub fn create() -> usize {
    let Ok(module) = (unsafe { GetModuleHandleW(None) }) else { return 0 };
    let instance = HINSTANCE(module.0);
    let class = w!("WEIGUANGCursorShield");
    if !*REGISTERED.get_or_init(|| {
        let wc = WNDCLASSW { hInstance: instance, lpszClassName: class,
            lpfnWndProc: Some(window_proc), ..Default::default() };
        unsafe { RegisterClassW(&wc) != 0 }
    }) {
        return 0;
    }
    unsafe {
        let Ok(window) = CreateWindowExW(
            WS_EX_TOPMOST | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_LAYERED,
            class, w!("WEIGUANG Cursor"), WS_POPUP,
            GetSystemMetrics(SM_XVIRTUALSCREEN), GetSystemMetrics(SM_YVIRTUALSCREEN),
            GetSystemMetrics(SM_CXVIRTUALSCREEN), GetSystemMetrics(SM_CYVIRTUALSCREEN),
            None, None, Some(instance), None,
        ) else { return 0 };
        // Fully transparent layered pixels are click-through. At 1/255 the window
        // still receives WM_SETCURSOR, with no visible cover over the desktop.
        if SetLayeredWindowAttributes(window, COLORREF(0), 1, LWA_ALPHA).is_err()
            || SetWindowPos(window, Some(HWND_TOPMOST), 0, 0, 0, 0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW).is_err() {
            let _ = DestroyWindow(window);
            return 0;
        }
        window.0 as usize
    }
}

pub fn raise(handle: usize) {
    if handle != 0 {
        let _ = unsafe { SetWindowPos(HWND(handle as *mut _), Some(HWND_TOPMOST), 0, 0, 0, 0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE) };
    }
}

pub fn destroy(handle: usize) {
    if handle != 0 {
        FOLLOW_SHIELD.store(0, Ordering::Release);
        MOTION_PENDING.store(false, Ordering::Release);
        FOLLOW.set(None);
        let _ = unsafe { DestroyWindow(HWND(handle as *mut _)) };
    }
}
