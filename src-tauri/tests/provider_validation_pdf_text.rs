#[test]
fn extract_pdf_text_for_provider_validation_when_requested() {
    let Some(path) = std::env::var_os("AWARIA_PROVIDER_VALIDATION_PDF_PATH") else {
        // This test target is test-only infrastructure; ordinary Rust test runs do no PDF work.
        return;
    };

    let bytes = std::fs::read(&path).expect("provider-validation PDF input must be readable");
    let text = pdf_extract::extract_text_from_mem(&bytes)
        .expect("provider-validation PDF must contain extractable text");

    println!("__AWARIA_PROVIDER_VALIDATION_PDF_BEGIN__");
    print!("{text}");
    println!("\n__AWARIA_PROVIDER_VALIDATION_PDF_END__");
}
