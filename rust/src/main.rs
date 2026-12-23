//! Live demo entry point for the async DrugEye client.

#[tokio::main]
async fn main() {
    if let Err(error) = drugeye_api::cli::run().await {
        eprintln!("DrugEye demo failed: {error}");
        std::process::exit(1);
    }
}
