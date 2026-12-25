mod commands;
mod dto;
mod error;
#[cfg(target_os = "windows")]
mod window_chrome;

use std::sync::Arc;
use std::time::Duration;
use tauri::webview::PageLoadEvent;
use tauri::{Emitter, Manager};

use commands::AppState;

#[derive(Clone, serde::Serialize)]
struct UpstreamRetryPayload {
    operation: String,
    url: String,
    attempt: u32,
    max_attempts: u32,
    delay_ms: u64,
    message: String,
}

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
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .setup(|app| {
            let handle = app.handle().clone();
            let retry_observer: drugeye_api::RetryObserver = Arc::new(move |event| {
                let _ = handle.emit(
                    "upstream-retry",
                    UpstreamRetryPayload {
                        operation: event.operation.to_string(),
                        url: event.url,
                        attempt: event.attempt,
                        max_attempts: event.max_attempts,
                        delay_ms: event.delay_ms,
                        message: event.message,
                    },
                );
            });
            app.manage(AppState::new(3, retry_observer));

            #[cfg(target_os = "windows")]
            {
                use tauri::Manager as _;

                if let Some(window) = app.get_webview_window("main") {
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
