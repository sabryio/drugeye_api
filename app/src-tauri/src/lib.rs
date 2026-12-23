mod commands;
mod dto;
mod error;
#[cfg(target_os = "windows")]
mod window_chrome;

use commands::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppState::new())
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
