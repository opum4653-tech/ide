use reqwest::Client;
use serde::Deserialize;
use serde_json::{Value, json};
use std::env;
use std::fs;
use std::time::Duration;

#[derive(Clone, Debug)]
pub struct HarnessConfig {
    pub base_url: String,
    pub token: String,
}

#[derive(Deserialize)]
struct HarnessFile {
    url: Option<String>,
    token: Option<String>,
}

pub fn resolve_harness_config(url_flag: Option<&str>, token_flag: Option<&str>) -> Result<HarnessConfig, String> {
    let from_file = match env::var("APP_HARNESS_FILE") {
        Ok(path) if !path.trim().is_empty() => {
            let raw = fs::read_to_string(&path)
                .map_err(|e| format!("failed to read APP_HARNESS_FILE={path}: {e}"))?;
            Some(
                serde_json::from_str::<HarnessFile>(&raw)
                    .map_err(|e| format!("invalid JSON in APP_HARNESS_FILE={path}: {e}"))?,
            )
        }
        _ => None,
    };

    let raw_url = url_flag
        .map(str::to_string)
        .or_else(|| env::var("APP_HARNESS_URL").ok().filter(|s| !s.trim().is_empty()))
        .or_else(|| from_file.as_ref().and_then(|f| f.url.clone()))
        .unwrap_or_else(|| "http://127.0.0.1:7333".to_string());

    let token = token_flag
        .map(str::to_string)
        .or_else(|| env::var("APP_HARNESS_TOKEN").ok())
        .or_else(|| from_file.and_then(|f| f.token))
        .unwrap_or_default();

    Ok(HarnessConfig {
        base_url: raw_url.trim_end_matches('/').to_string(),
        token,
    })
}

pub fn build_http_client(timeout_secs: u64) -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(timeout_secs))
        .build()
        .map_err(|e| format!("failed to construct HTTP client: {e}"))
}

pub async fn rpc_call(
    client: &Client,
    cfg: &HarnessConfig,
    method: &str,
    body: Option<Value>,
) -> Result<Value, String> {
    let url = format!("{}/api/{method}", cfg.base_url);
    let mut req = client
        .post(&url)
        .header("content-type", "application/json")
        .json(&body.unwrap_or_else(|| json!({})));

    if !cfg.token.is_empty() {
        req = req.bearer_auth(&cfg.token);
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("HTTP request to {url} failed: {e}"))?;

    let status = resp.status();
    let text = resp
        .text()
        .await
        .map_err(|e| format!("failed reading response from {url}: {e}"))?;

    let parsed: Value = serde_json::from_str(&text)
        .map_err(|_| format!("non-JSON response (status={}): {}", status.as_u16(), &text[..text.len().min(200)]))?;

    if !status.is_success() {
        return Err(format!(
            "HTTP {}: {}",
            status.as_u16(),
            serde_json::to_string(&parsed).unwrap_or_default()
        ));
    }

    if parsed.get("ok").and_then(Value::as_bool) == Some(false) {
        let code = parsed
            .get("error")
            .and_then(|e| e.get("code"))
            .and_then(Value::as_str)
            .unwrap_or("rpc-error");
        let msg = parsed
            .get("error")
            .and_then(|e| e.get("message"))
            .and_then(Value::as_str)
            .unwrap_or("RPC call failed");
        return Err(format!("[{code}] {msg}"));
    }

    Ok(parsed.get("result").cloned().unwrap_or(parsed))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[test]
    fn resolves_default_harness_url() {
        let cfg = resolve_harness_config(Some("http://127.0.0.1:7333/"), Some("tok")).unwrap();
        assert_eq!(cfg.base_url, "http://127.0.0.1:7333");
        assert_eq!(cfg.token, "tok");
    }

    #[tokio::test]
    async fn rpc_call_posts_bearer_and_unwraps_result() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut buf = [0u8; 2048];
            let n = socket.read(&mut buf).await.unwrap();
            let req_text = String::from_utf8_lossy(&buf[..n]).to_string();
            assert!(req_text.contains("POST /api/host.describe"));
            assert!(req_text.to_ascii_lowercase().contains("authorization: bearer secret123"));

            let body = r#"{"ok":true,"result":{"ready":true,"version":"0.16.0"}}"#;
            let resp = format!(
                "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            socket.write_all(resp.as_bytes()).await.unwrap();
        });

        let client = build_http_client(5).unwrap();
        let cfg = HarnessConfig {
            base_url: format!("http://{addr}"),
            token: "secret123".to_string(),
        };
        let res = rpc_call(&client, &cfg, "host.describe", None).await.unwrap();
        assert_eq!(res["ready"], serde_json::json!(true));
        server.await.unwrap();
    }
}
