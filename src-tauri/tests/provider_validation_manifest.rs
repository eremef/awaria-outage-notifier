use app_lib::get_providers;
use serde::Deserialize;
use std::collections::HashSet;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProviderManifest {
    schema_version: u32,
    providers: Vec<ProviderDefinition>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProviderDefinition {
    provider_id: String,
    eligibility: String,
}

#[derive(Deserialize)]
struct ProviderCatalog {
    providers: Vec<CatalogProvider>,
}

#[derive(Deserialize)]
struct CatalogProvider {
    id: String,
}

#[test]
fn validation_manifest_matches_catalog_and_registered_runtime_providers() {
    let manifest: ProviderManifest = serde_json::from_str(include_str!(
        "../../tests/provider-validation/providers.json"
    ))
    .expect("provider validation manifest must be valid JSON");
    let catalog: ProviderCatalog = serde_json::from_str(include_str!("../../providers/catalog.json"))
        .expect("provider catalog must be valid JSON");

    assert_eq!(manifest.schema_version, 1, "manifest schema version must be supported");

    let manifest_ids: Vec<_> = manifest.providers.iter().map(|provider| provider.provider_id.as_str()).collect();
    let catalog_ids: Vec<_> = catalog.providers.iter().map(|provider| provider.id.as_str()).collect();
    let runtime_ids: Vec<_> = get_providers().iter().map(|provider| provider.id()).collect();

    assert_eq!(manifest_ids.len(), manifest_ids.iter().collect::<HashSet<_>>().len(), "manifest IDs must be unique");
    assert_eq!(catalog_ids.len(), catalog_ids.iter().collect::<HashSet<_>>().len(), "catalog IDs must be unique");

    let manifest_set: HashSet<_> = manifest_ids.into_iter().collect();
    let catalog_set: HashSet<_> = catalog_ids.into_iter().collect();
    let runtime_set: HashSet<_> = runtime_ids.iter().map(String::as_str).collect();

    assert_eq!(manifest_set, catalog_set, "manifest must cover the catalog exactly");
    assert_eq!(manifest_set, runtime_set, "manifest must cover the registered Rust providers exactly");

    for provider in &manifest.providers {
        assert!(
            matches!(provider.eligibility.as_str(), "public-list" | "excluded"),
            "{} has unsupported eligibility {:?}",
            provider.provider_id,
            provider.eligibility
        );
    }
}
