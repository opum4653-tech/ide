use std::sync::OnceLock;
use tiktoken_rs::{CoreBPE, cl100k_base, o200k_base};

static O200K_ENCODER: OnceLock<Option<CoreBPE>> = OnceLock::new();
static CL100K_ENCODER: OnceLock<Option<CoreBPE>> = OnceLock::new();

fn get_o200k() -> Option<&'static CoreBPE> {
    O200K_ENCODER.get_or_init(|| o200k_base().ok()).as_ref()
}

fn get_cl100k() -> Option<&'static CoreBPE> {
    CL100K_ENCODER.get_or_init(|| cl100k_base().ok()).as_ref()
}

pub fn count_tokens_sync(text: &str, encoding: Option<&str>) -> Result<u32, String> {
    if text.is_empty() {
        return Ok(0);
    }
    let encoder = match encoding.unwrap_or("o200k_base") {
        "cl100k_base" => get_cl100k().ok_or_else(|| "failed to load cl100k_base".to_string())?,
        _ => get_o200k().ok_or_else(|| "failed to load o200k_base".to_string())?,
    };
    let tokens = encoder.encode_with_special_tokens(text);
    Ok(tokens.len().min(u32::MAX as usize) as u32)
}
