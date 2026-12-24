mod commands;
mod dto;
mod error;
#[cfg(target_os = "windows")]
mod window_chrome;

use std::time::Duration;
use tauri::webview::PageLoadEvent;

use commands::AppState;

/// Shows the hidden startup window if the frontend has not revealed it by the
/// time the page finishes loading (for example after a renderer error).
fn reveal_window_after_load(window: tauri::Window) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(1500)).await;
        let _ = window.show();
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_store::Builder::new().build())
        .manage(AppState::new(3))
        .setup(|_app| {
            #[cfg(target_os = "windows")]
            {
                use tauri::Manager as _;

                if let Some(window) = _app.get_webview_window("main") {
                    window_chrome::polish(&window);
                }
            }
            Ok(())
        })
        .on_page_load(|webview, payload| {
            if payload.event() == PageLoadEvent::Finished {
                reveal_window_after_load(webview.window());
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::search,
            commands::get_details,
            commands::get_similars,
            commands::get_alternatives,
            commands::get_image_info,
            commands::runtime_info,
        ])
        .run(tauri::generate_context!())
        .expect("error while running DrugEye desktop application");
}
