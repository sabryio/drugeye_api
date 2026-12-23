//! Tauri IPC commands backed by the existing `drugeye-api` crate.
//!
//! Every command validates its input inside Rust (through the domain value
//! objects in `drugeye-api`), because the webview can call registered commands
//! directly without going through the typed oRPC contract. The `RequestsDrugCatalog`
//! adapter keeps ASP.NET session state and is not thread-safe, so access is
//! serialized through an async mutex.

use drugeye_api::{DrugEyeClient, SearchButton};
use tauri::State;
use tokio::sync::Mutex;

use crate::dto::{
    DetailsInput, DrugDetailsDto, DrugRecordDto, GnameInput, GnameListOutput, ImageInfoDto,
    ImageInfoInput, RuntimeInfoDto, SearchInput, SearchOutput,
};
use crate::error::AppError;

/// Shared application state: lazily builds the DrugEye client on first use so
/// configuration problems surface as typed command errors instead of crashing
/// the window at startup.
pub struct AppState {
    client: Mutex<Option<DrugEyeClient>>,
}

impl AppState {
    pub fn new() -> Self {
        Self {
            client: Mutex::new(None),
        }
    }
}

fn ensure_client(slot: &mut Option<DrugEyeClient>) -> Result<&mut DrugEyeClient, AppError> {
    if slot.is_none() {
        *slot = Some(DrugEyeClient::new().map_err(AppError::from)?);
    }
    Ok(slot.as_mut().expect("DrugEye client was just initialized"))
}

fn records_to_dto(records: &[drugeye_api::DrugRecord]) -> Vec<DrugRecordDto> {
    records.iter().map(DrugRecordDto::from).collect()
}

#[tauri::command]
pub async fn search(
    state: State<'_, AppState>,
    input: SearchInput,
) -> Result<SearchOutput, AppError> {
    let button = SearchButton::parse(&input.button).map_err(AppError::from)?;
    let term = input.term.trim().to_string();

    let mut guard = state.client.lock().await;
    let client = ensure_client(&mut guard)?;
    let records = client
        .search(&input.term, button.as_str())
        .await
        .map_err(AppError::from)?;

    Ok(SearchOutput {
        term,
        button: button.as_str().to_string(),
        records: records_to_dto(&records),
    })
}

#[tauri::command]
pub async fn get_details(
    state: State<'_, AppState>,
    input: DetailsInput,
) -> Result<DrugDetailsDto, AppError> {
    let mut guard = state.client.lock().await;
    let client = ensure_client(&mut guard)?;
    let details = client
        .get_details(&input.name)
        .await
        .map_err(AppError::from)?;
    Ok(DrugDetailsDto::from(&details))
}

#[tauri::command]
pub async fn get_similars(
    state: State<'_, AppState>,
    input: GnameInput,
) -> Result<GnameListOutput, AppError> {
    let mut guard = state.client.lock().await;
    let client = ensure_client(&mut guard)?;
    let records = client
        .get_similars(&input.gname)
        .await
        .map_err(AppError::from)?;
    Ok(GnameListOutput {
        gname: input.gname.trim().to_string(),
        kind: "geno".to_string(),
        records: records_to_dto(&records),
    })
}

#[tauri::command]
pub async fn get_alternatives(
    state: State<'_, AppState>,
    input: GnameInput,
) -> Result<GnameListOutput, AppError> {
    let mut guard = state.client.lock().await;
    let client = ensure_client(&mut guard)?;
    let records = client
        .get_alternatives(&input.gname)
        .await
        .map_err(AppError::from)?;
    Ok(GnameListOutput {
        gname: input.gname.trim().to_string(),
        kind: "alto".to_string(),
        records: records_to_dto(&records),
    })
}

#[tauri::command]
pub async fn get_image_info(
    state: State<'_, AppState>,
    input: ImageInfoInput,
) -> Result<ImageInfoDto, AppError> {
    let mut guard = state.client.lock().await;
    let client = ensure_client(&mut guard)?;
    let info = client
        .get_image_info(&input.gname, input.check_exists)
        .await
        .map_err(AppError::from)?;
    Ok(ImageInfoDto::from(&info))
}

#[tauri::command]
pub async fn runtime_info(state: State<'_, AppState>) -> Result<RuntimeInfoDto, AppError> {
    let mut guard = state.client.lock().await;
    let client = ensure_client(&mut guard)?;
    let config = client.config();
    Ok(RuntimeInfoDto {
        base_url: client.base_url().to_string(),
        timeout_ms: u64::try_from(config.timeout.as_millis()).unwrap_or(u64::MAX),
        max_attempts: config.max_attempts,
        verify_tls: config.verify_tls,
        user_agent: config.user_agent.clone(),
    })
}
