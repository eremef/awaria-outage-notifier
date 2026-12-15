use app_lib::api_logic::{AddressEntry, Settings};
use app_lib::get_providers;
use app_lib::network_state::NetworkState;

fn is_request_error(error: &str) -> bool {
    error.contains("error sending request")
}

fn provider_names(providers: &[String]) -> String {
    if providers.is_empty() {
        "none".to_string()
    } else {
        providers.join(", ")
    }
}

fn unverified_reason(provider: &str, error: &str) -> Option<&'static str> {
    let error = error.to_ascii_lowercase();
    if error.contains("requires apphandle") || error.contains("needs an apphandle") {
        Some("requires a running Tauri app")
    } else if provider == "pge" && error.contains("pge response body read error:") {
        Some("response body could not be read")
    } else if provider == "veolia_warszawa" && error.contains("veolia api http error: 403") {
        Some("access denied")
    } else if provider == "lpec" && error.starts_with("lpec received an html page instead of the json feed") {
        Some("upstream returned HTML instead of JSON")
    } else if is_request_error(&error) {
        Some("request failed")
    } else {
        None
    }
}

#[test]
fn smoke_error_classification() {
    assert_eq!(
        unverified_reason("wmk", "WMK: error sending request: connection timed out"),
        Some("request failed")
    );
    assert_eq!(
        unverified_reason("veolia_warszawa", "Veolia API HTTP error: 403 Forbidden"),
        Some("access denied")
    );
    assert_eq!(
        unverified_reason("pge", "PGE: PGE response body read error: unexpected EOF"),
        Some("response body could not be read")
    );
    assert_eq!(
        unverified_reason(
            "pge",
            "PGE: PGE JSON parse error (9 bytes, application/json): expected value"
        ),
        None
    );
    for error in [
        "LPEC JSON parse error (200 OK, text/html): expected value at line 1 column 1",
        "LPEC JSON parse error: error decoding response body",
        "LPEC HTTP error: 403 Forbidden",
        "HTTP status server error (500 Internal Server Error)",
    ] {
        assert_eq!(unverified_reason("lpec", error), None);
    }
    assert_eq!(
        unverified_reason("lpec", "LPEC received an HTML page instead of the JSON feed (200 OK, text/html, 512 bytes): expected value at line 1 column 1"),
        Some("upstream returned HTML instead of JSON")
    );
}

#[tokio::test]
#[ignore]
async fn test_all_live_providers() {
    let client = NetworkState::build_client().expect("Failed to build HTTP client");
    let client_http1 = NetworkState::build_client_http1().expect("Failed to build HTTP/1.1 client");

    // Construct a comprehensive settings environment with active target addresses for different cities
    let settings = Settings {
        addresses: vec![
            AddressEntry {
                name: "Mock Warszawa".to_string(),
                city_name: "Warszawa".to_string(),
                voivodeship: String::new(),
                district: String::new(),
                commune: String::new(),
                street_name: "ul. Marszałkowska".to_string(),
                street_name_1: "Marszałkowska".to_string(),
                street_name_2: None,
                house_no: "1".to_string(),
                city_id: Some(918123),
                street_id: None,
                is_active: true,
            },
            AddressEntry {
                name: "Mock Kalisz".to_string(),
                city_name: "Kalisz".to_string(),
                voivodeship: String::new(),
                district: String::new(),
                commune: String::new(),
                street_name: "ul. Korczak".to_string(),
                street_name_1: "Korczak".to_string(),
                street_name_2: None,
                house_no: "116".to_string(),
                city_id: Some(936579),
                street_id: None,
                is_active: true,
            },
        ],
        enabled_sources: Some(get_providers().iter().map(|p| p.id()).collect()),
        ..Default::default()
    };

    let mut ok_providers = Vec::new();
    let mut failed_provider_ids = Vec::new();
    let mut failed_provider_errors = Vec::new();
    let mut unverified_providers = Vec::new();

    for provider in get_providers() {
        let id = provider.id();
        println!("==> Running smoke test for provider: {id}");
        let (mut alerts, mut errors) = provider.fetch(&client, &client_http1, &settings, None).await;
        if id == "wmk"
            && !errors.is_empty()
            && errors.iter().all(|error| is_request_error(error))
        {
            for error in &errors {
                println!("  [RETRY] {id}: {error}");
            }
            (alerts, errors) = provider.fetch(&client, &client_http1, &settings, None).await;
        }

        if errors.is_empty() {
            println!("  [OK] {id} completed successfully. Found {} alerts.", alerts.len());
            ok_providers.push(id);
            continue;
        }

        let mut provider_has_failure = false;
        let mut provider_has_unverified_error = false;
        for error in errors {
            if let Some(reason) = unverified_reason(&id, &error) {
                println!("  [UNVERIFIED] {id} ({reason}): {error}");
                provider_has_unverified_error = true;
            } else {
                println!("  [FAIL] {id}: {error}");
                failed_provider_errors.push(format!("{id}: {error}"));
                provider_has_failure = true;
            }
        }

        if provider_has_failure {
            failed_provider_ids.push(id);
        } else if provider_has_unverified_error {
            unverified_providers.push(id);
        }
    }

    let total_providers =
        ok_providers.len() + unverified_providers.len() + failed_provider_ids.len();
    println!(
        "Live provider smoke summary: total={total_providers}, OK={}, UNVERIFIED={}, FAIL={}",
        ok_providers.len(),
        unverified_providers.len(),
        failed_provider_ids.len()
    );
    println!("  OK providers: {}", provider_names(&ok_providers));
    println!(
        "  UNVERIFIED providers: {}",
        provider_names(&unverified_providers)
    );
    println!(
        "  FAIL providers: {}",
        provider_names(&failed_provider_ids)
    );

    assert!(
        failed_provider_errors.is_empty(),
        "The following providers failed live integrity check:\n{}",
        failed_provider_errors.join("\n")
    );
}
