//! Tauri IPC commands backed by the existing `drugeye-api` crate.
//!
//! Every command validates its input inside Rust (through the domain value
//! objects in `drugeye-api`), because the webview can call registered commands
//! directly without going through the typed oRPC contract. The `RequestsDrugCatalog`
//! adapter keeps ASP.NET session state and is not thread-safe, so access is
//! serialized through a mutex-guarded pool of independent clients.

use std::sync::Arc;

use drugeye_api::{DrugEyeClient, RetryObserver, SearchButton};
use tauri::State;
use tokio::sync::Mutex;

use crate::dto::{
    DetailsInput, DrugDetailsDto, DrugRecordDto, GnameInput, GnameListOutput, ImageInfoDto,
    ImageInfoInput, RuntimeInfoDto, SearchInput, SearchOutput,
};
use crate::error::AppError;

const POOL_SIZE: usize = 3;

/// Shared application state: a small pool of independent DrugEye clients so
/// background prefetch requests and foreground searches can run concurrently.
/// The mutex is held only for the Vec operation (pop/push), never across the
/// HTTP call, so a waiting command never blocks a running one.
pub struct AppState {
    pool: Mutex<Vec<DrugEyeClient>>,
    retry_observer: RetryObserver,
}

impl AppState {
    pub fn new(size: usize, retry_observer: RetryObserver) -> Self {
        Self {
            pool: Mutex::new(Vec::with_capacity(size)),
            retry_observer,
        }
    }
}

async fn acquire(state: &AppState) -> Result<DrugEyeClient, AppError> {
    let mut guard = state.pool.lock().await;
    if let Some(client) = guard.pop() {
        return Ok(client);
    }
    let observer = Arc::clone(&state.retry_observer);
    drop(guard);
    // Pool is empty; create a fresh client that reports retry progress.
    DrugEyeClient::new_with_retry_observer(observer).map_err(AppError::from)
}

async fn release(state: &AppState, client: DrugEyeClient) {
    let mut guard = state.pool.lock().await;
    if guard.len() < POOL_SIZE {
        guard.push(client);
    }
    // If the pool is already at capacity, drop the extra client.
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

    let mut client = acquire(&state).await?;
    let result = client
        .search(&input.term, button.as_str())
        .await
        .map_err(AppError::from);
    release(&state, client).await;

    let records = result?;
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
    let mut client = acquire(&state).await?;
    let result = client
        .get_details(&input.name)
        .await
        .map_err(AppError::from);
    release(&state, client).await;

    Ok(DrugDetailsDto::from(&result?))
}

#[tauri::command]
pub async fn get_similars(
    state: State<'_, AppState>,
    input: GnameInput,
) -> Result<GnameListOutput, AppError> {
    let mut client = acquire(&state).await?;
    let result = client
        .get_similars(&input.gname)
        .await
        .map_err(AppError::from);
    release(&state, client).await;

    Ok(GnameListOutput {
        gname: input.gname.trim().to_string(),
        kind: "geno".to_string(),
        records: records_to_dto(&result?),
    })
}

#[tauri::command]
pub async fn get_alternatives(
    state: State<'_, AppState>,
    input: GnameInput,
) -> Result<GnameListOutput, AppError> {
    let mut client = acquire(&state).await?;
    let result = client
        .get_alternatives(&input.gname)
        .await
        .map_err(AppError::from);
    release(&state, client).await;

    Ok(GnameListOutput {
        gname: input.gname.trim().to_string(),
        kind: "alto".to_string(),
        records: records_to_dto(&result?),
    })
}

#[tauri::command]
pub async fn get_image_info(
    state: State<'_, AppState>,
    input: ImageInfoInput,
) -> Result<ImageInfoDto, AppError> {
    let mut client = acquire(&state).await?;
    let result = client
        .get_image_info(&input.gname, input.check_exists)
        .await
        .map_err(AppError::from);
    release(&state, client).await;

    Ok(ImageInfoDto::from(&result?))
}

#[tauri::command]
pub async fn runtime_info(state: State<'_, AppState>) -> Result<RuntimeInfoDto, AppError> {
    let client = acquire(&state).await?;
    let config = client.config().clone();
    let base_url = client.base_url().to_string();
    release(&state, client).await;

    Ok(RuntimeInfoDto {
        base_url,
        timeout_ms: u64::try_from(config.timeout.as_millis()).unwrap_or(u64::MAX),
        max_attempts: config.max_attempts,
        verify_tls: config.verify_tls,
        user_agent: config.user_agent,
        retry_backoff_ms: u64::try_from(config.retry_backoff.as_millis()).unwrap_or(u64::MAX),
    })
}
