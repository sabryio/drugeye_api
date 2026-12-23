//! Windows 11 DWM polish for the undecorated main window.

use std::ffi::c_void;

const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
const DWMWA_BORDER_COLOR: u32 = 34;
const DWMWCP_ROUND: u32 = 2;
const DWMWA_COLOR_NONE: u32 = 0xffff_fffe;

#[link(name = "dwmapi")]
unsafe extern "system" {
    fn DwmSetWindowAttribute(
        hwnd: *mut c_void,
        attribute: u32,
        value: *const c_void,
        size: u32,
    ) -> i32;
}

/// Rounds the window corners and hides DWM's default light border so the
/// custom Fluent title bar meets the desktop cleanly in both themes.
pub fn polish(window: &tauri::WebviewWindow) {
    let Ok(hwnd) = window.hwnd() else {
        return;
    };
    let hwnd = hwnd.0;
    let corner = DWMWCP_ROUND;
    let border = DWMWA_COLOR_NONE;

    // SAFETY: `hwnd` is the live window handle and both attribute values are
    // aligned `u32` values passed with their exact byte size.
    unsafe {
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            std::ptr::from_ref(&corner).cast(),
            size_of::<u32>() as u32,
        );
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_BORDER_COLOR,
            std::ptr::from_ref(&border).cast(),
            size_of::<u32>() as u32,
        );
    }
}
