use std::process::Command;
use std::sync::OnceLock;

fn run_bw(args: &[&str], session_key: Option<&str>) -> Result<String, String> {
    let mut cmd = Command::new("bw");
    cmd.args(args);
    if let Some(sk) = session_key {
        cmd.env("BW_SESSION", sk);
    }
    let output = cmd.output().map_err(|e| format!("Failed to run bw: {}", e))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("bw {} failed: {}", args.join(" "), stderr.trim()));
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

fn parse_bw_status(stdout: &str) -> Result<String, String> {
    let v: serde_json::Value = serde_json::from_str(stdout)
        .map_err(|e| format!("Failed to parse bw status: {}", e))?;
    let status = v.get("status")
        .and_then(|s| s.as_str())
        .unwrap_or("unknown");
    Ok(status.to_string())
}

fn ensure_session() -> Result<String, String> {
    if let Ok(env_key) = std::env::var("BW_SESSION")
        && !env_key.is_empty() {
            return Ok(env_key);
        }

    static SESSION: OnceLock<Result<String, String>> = OnceLock::new();
    SESSION.get_or_init(|| {
        let status_output = run_bw(&["status"], None)?;
        parse_bw_status(&status_output)?;

        let master_password = dialoguer::Password::new()
            .with_prompt("Bitwarden master password")
            .interact()
            .map_err(|e| format!("Failed to read password: {}", e))?;
        let unlock_output = run_bw(&["unlock", &master_password, "--raw"], None)?;
        let session_key = unlock_output.trim().to_string();
        run_bw(&["sync"], Some(&session_key))?;
        Ok(session_key)
    }).clone()
}

fn fetch_password(login_name: &str, session_key: &str) -> Result<Option<String>, String> {
    match run_bw(&["get", "password", login_name], Some(session_key)) {
        Ok(password) => {
            let trimmed = password.trim().to_string();
            if trimmed.is_empty() {
                Ok(None)
            } else {
                Ok(Some(trimmed))
            }
        }
        Err(e) => {
            eprintln!("Failed to fetch password for '{}': {}", login_name, e);
            Ok(None)
        }
    }
}

#[allow(dead_code)]
pub fn get_encryption_key(login_name: &str) -> Result<Option<String>, String> {
    let session_key = ensure_session()?;
    fetch_password(login_name, &session_key)
}

pub fn get_encryption_keys(login_names: &[String]) -> Result<std::collections::HashMap<String, String>, String> {
    let session_key = ensure_session()?;
    let mut results = std::collections::HashMap::new();
    let mut deduped: Vec<&str> = login_names.iter().map(|s| s.as_str()).collect();
    deduped.sort();
    deduped.dedup();
    for name in deduped {
        match fetch_password(name, &session_key)? {
            Some(pwd) => {
                results.insert(name.to_string(), pwd);
            }
            None => {
                eprintln!("No password found for '{}' in Bitwarden.", name);
            }
        }
    }
    Ok(results)
}
