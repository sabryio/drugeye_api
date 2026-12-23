mod commands;
mod dto;
mod error;

use commands::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppState::new())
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
