//! Live demo runner used by the `drugeye-demo` binary.
//!
//! ```powershell
//! cargo run --release
//! ```
//!
//! Set `DRUGEYE_BASE_URL` / `DRUGEYE_TIMEOUT` / `DRUGEYE_MAX_ATTEMPTS` in the
//! environment (or the repo `.env`) to override the defaults.

use crate::application::DrugEyeService;
use crate::domain::{DrugRecord, Gname, Result};
use crate::factory::create_client;
use crate::infrastructure::{DrugEyeConfig, RequestsDrugCatalog};

/// Arabic search term documented to round-trip but not match on the site.
pub const ARABIC_TERM: &str = "باراسيتامول";

/// Run the live demo: search, details, similars, alternatives, image, buttons.
pub async fn run() -> Result<()> {
    let mut client: DrugEyeService<RequestsDrugCatalog> = create_client(DrugEyeConfig::from_env())?;
    let base_url = client.catalog().base_url().to_string();
    println!("DrugEye client -> {base_url}");

    // 1. Default "search" button. English names return matching products.
    let results = match client.search("paracetamol", "search").await {
        Ok(records) => records,
        Err(error) => {
            eprintln!("Search failed: {error}");
            return Err(error);
        }
    };
    println!("\nFound {} result(s) for 'paracetamol'", results.len());
    for (index, record) in results.iter().take(5).enumerate() {
        println!(
            "  [{}] {}\n      price={:?} generic={:?} category={:?} manufacturer={:?}\n      gname={:?} more={:?}",
            index + 1,
            record.name(),
            record.price(),
            record.generic(),
            record.category(),
            record.manufacturer(),
            record.gname().map(Gname::as_str),
            record.more_url()
        );
    }
    let Some(top) = results.first() else {
        eprintln!("The site returned no results (it may be throttling or temporarily down).");
        return Ok(());
    };

    // 2. "More" details from apiforus/gi.aspx?passed=<name>.
    match client.get_details_for_record(top).await {
        Ok(details) => {
            println!(
                "\nDetails for {}:\n  name={:?} price={:?} category={:?} price_number={:?}",
                top.name(),
                details.name(),
                details.price(),
                details.category(),
                details.price_number()
            );
            if let Some(description) = details.description() {
                println!("  description preview:");
                for line in description.lines().take(8) {
                    println!("    {line}");
                }
            }
        }
        Err(error) => println!("\nDetails failed: {error}"),
    }

    // 3. Similar drugs (geno) and alternatives (alto) by numeric gname.
    if let Some(gname) = top.gname().map(Gname::as_str) {
        match client.get_similars(gname).await {
            Ok(similars) => {
                println!(
                    "\nSimilars (geno) for gname={gname}: {} record(s)",
                    similars.len()
                );
                for record in similars.iter().take(3) {
                    println!("  - {} ({:?})", record.name(), record.price());
                }
            }
            Err(error) => println!("\nSimilars failed: {error}"),
        }
        match client.get_alternatives(gname).await {
            Ok(alternatives) => {
                println!(
                    "\nAlternatives (alto) for gname={gname}: {} record(s)",
                    alternatives.len()
                );
                for record in alternatives.iter().take(3) {
                    println!("  - {} ({:?})", record.name(), record.price());
                }
            }
            Err(error) => println!("\nAlternatives failed: {error}"),
        }

        // 4. Image URLs (image_id = gname^2 * 18 + 12131415) + HEAD existence check.
        match client.get_image_info(gname, true).await {
            Ok(info) => println!(
                "\nImage for gname={gname}: id={} url={} show_page={} exists={:?}",
                info.image_name(),
                info.image_url(),
                info.show_image_url(),
                info.exists()
            ),
            Err(error) => println!("\nImage info failed: {error}"),
        }
    }

    // 5. Arabic terms round-trip as UTF-8, but the site does not match them
    //    (it returns the same 5 unrelated items for every Arabic term tested).
    match client.search(ARABIC_TERM, "search").await {
        Ok(arabic) => {
            let names: Vec<&str> = arabic.iter().take(2).map(DrugRecord::name).collect();
            println!(
                "\nArabic search for '{ARABIC_TERM}' returned {} record(s) \
                 (site does not match Arabic terms): {names:?}",
                arabic.len()
            );
        }
        Err(error) => println!("\nArabic search failed: {error}"),
    }

    // 6. Generic-name search (button "g") returns up to 100 records.
    match client.search("paracetamol", "g").await {
        Ok(generics) => {
            println!(
                "\nGeneric search (button='g') for 'paracetamol' returned {} record(s)",
                generics.len()
            );
            for record in generics.iter().take(3) {
                println!("  - {} ({:?})", record.name(), record.price());
            }
        }
        Err(error) => println!("\nGeneric search failed: {error}"),
    }

    Ok(())
}
