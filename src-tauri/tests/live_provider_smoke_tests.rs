use app_lib::api_logic::{AddressEntry, AlertProvider, AlertSource, Settings, UnifiedAlert};
use app_lib::get_providers;
use app_lib::network_state::NetworkState;
use async_trait::async_trait;
use futures::{Stream, StreamExt, stream};
use reqwest::Client;
use std::sync::{
    Arc,
    atomic::{AtomicUsize, Ordering},
};
use std::time::{Duration, Instant};

const MAX_CONCURRENT_PROVIDER_FETCHES: usize = 3;

struct ProviderFetchResult {
    id: String,
    alert_count: usize,
    errors: Vec<String>,
    elapsed: Duration,
}

fn provider_fetches<'a>(
    providers: Vec<Box<dyn AlertProvider>>,
    client: &'a Client,
    client_http1: &'a Client,
    settings: &'a Settings,
    log_progress: bool,
) -> impl Stream<Item = ProviderFetchResult> + 'a {
    stream::iter(providers)
        .map(move |provider| {
            let client = client;
            let client_http1 = client_http1;
            let settings = settings;
            let log_progress = log_progress;
            async move {
                let id = provider.id();
                if log_progress {
                    println!("==> Running smoke test for provider: {id}");
                }
                let started = Instant::now();
                // Provider fetch methods own their retry policies; avoid multiplying them here.
                let (alerts, errors) =
                    provider.fetch(client, client_http1, settings, None).await;

                ProviderFetchResult {
                    id,
                    alert_count: alerts.len(),
                    errors,
                    elapsed: started.elapsed(),
                }
            }
        })
        .buffer_unordered(MAX_CONCURRENT_PROVIDER_FETCHES)
}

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

struct ConcurrencyProbeProvider {
    id: String,
    active_fetches: Arc<AtomicUsize>,
    peak_fetches: Arc<AtomicUsize>,
    fetch_count: Arc<AtomicUsize>,
    return_request_error: bool,
}

#[async_trait]
impl AlertProvider for ConcurrencyProbeProvider {
    fn id(&self) -> String {
        self.id.clone()
    }

    fn source(&self) -> AlertSource {
        AlertSource::Enea
    }

    async fn fetch(
        &self,
        _client: &Client,
        _client_http1: &Client,
        _settings: &Settings,
        _app_handle: Option<&tauri::AppHandle>,
    ) -> (Vec<UnifiedAlert>, Vec<String>) {
        self.fetch_count.fetch_add(1, Ordering::SeqCst);
        let active = self.active_fetches.fetch_add(1, Ordering::SeqCst) + 1;
        self.peak_fetches.fetch_max(active, Ordering::SeqCst);
        tokio::time::sleep(Duration::from_millis(25)).await;
        self.active_fetches.fetch_sub(1, Ordering::SeqCst);
        let errors = if self.return_request_error {
            vec!["WMK: error sending request: timed out".to_string()]
        } else {
            Vec::new()
        };
        (Vec::new(), errors)
    }
}

#[tokio::test]
async fn provider_fetches_are_parallel_but_bounded() {
    let active_fetches = Arc::new(AtomicUsize::new(0));
    let peak_fetches = Arc::new(AtomicUsize::new(0));
    let fetch_count = Arc::new(AtomicUsize::new(0));
    let providers = (0..9)
        .map(|index| {
            Box::new(ConcurrencyProbeProvider {
                id: format!("probe_{index}"),
                active_fetches: Arc::clone(&active_fetches),
                peak_fetches: Arc::clone(&peak_fetches),
                fetch_count: Arc::clone(&fetch_count),
                return_request_error: false,
            }) as Box<dyn AlertProvider>
        })
        .collect();
    let client = Client::new();
    let settings = Settings::default();

    let results = provider_fetches(providers, &client, &client, &settings, false)
        .collect::<Vec<_>>()
        .await;

    assert_eq!(results.len(), 9);
    assert_eq!(
        peak_fetches.load(Ordering::SeqCst),
        MAX_CONCURRENT_PROVIDER_FETCHES
    );
    assert_eq!(active_fetches.load(Ordering::SeqCst), 0);
    assert_eq!(fetch_count.load(Ordering::SeqCst), 9);
}

#[tokio::test]
async fn provider_fetch_stream_does_not_repeat_wmk_retries() {
    let active_fetches = Arc::new(AtomicUsize::new(0));
    let peak_fetches = Arc::new(AtomicUsize::new(0));
    let fetch_count = Arc::new(AtomicUsize::new(0));
    let provider = Box::new(ConcurrencyProbeProvider {
        id: "wmk".to_string(),
        active_fetches,
        peak_fetches,
        fetch_count: Arc::clone(&fetch_count),
        return_request_error: true,
    }) as Box<dyn AlertProvider>;
    let client = Client::new();
    let settings = Settings::default();

    let results = provider_fetches(vec![provider], &client, &client, &settings, false)
        .collect::<Vec<_>>()
        .await;

    assert_eq!(fetch_count.load(Ordering::SeqCst), 1);
    assert_eq!(results.len(), 1);
    assert_eq!(results[0].errors.len(), 1);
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
    let suite_started = Instant::now();

    let mut provider_runs =
        provider_fetches(get_providers(), &client, &client_http1, &settings, true);
    while let Some(run) = provider_runs.next().await {
        let id = run.id;
        if run.errors.is_empty() {
            println!(
                "  [OK] {id} completed successfully. Found {} alerts ({:.2}s).",
                run.alert_count,
                run.elapsed.as_secs_f64()
            );
            ok_providers.push(id);
            continue;
        }

        let mut provider_has_failure = false;
        let mut provider_has_unverified_error = false;
        for error in run.errors {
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
            failed_provider_ids.push(id.clone());
        } else if provider_has_unverified_error {
            unverified_providers.push(id.clone());
        }
        println!("  [TIME] {id} completed in {:.2}s.", run.elapsed.as_secs_f64());
    }

    ok_providers.sort_unstable();
    unverified_providers.sort_unstable();
    failed_provider_ids.sort_unstable();
    let total_providers =
        ok_providers.len() + unverified_providers.len() + failed_provider_ids.len();
    println!(
        "Live provider smoke summary: total={total_providers}, OK={}, UNVERIFIED={}, FAIL={}, elapsed={:.2}s, concurrency={MAX_CONCURRENT_PROVIDER_FETCHES}",
        ok_providers.len(),
        unverified_providers.len(),
        failed_provider_ids.len(),
        suite_started.elapsed().as_secs_f64()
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
