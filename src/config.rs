use std::fs;
use std::path::PathBuf;
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AccountConfig {
    pub name: String,
    pub token: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bw_login_name: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
#[derive(Default)]
pub struct AppConfig {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bw_login_name: Option<String>,
    pub accounts: Vec<AccountConfig>,
}


fn resolve_config_path() -> PathBuf {
    if let Ok(path) = std::env::var("PBSMS_CONFIG_PATH") {
        if let Some(stripped) = path.strip_prefix("~/") {
            let home = dirs::home_dir().unwrap_or_default();
            return home.join(stripped);
        }
        let p = PathBuf::from(&path);
        if p.is_relative() {
            return std::env::current_dir()
                .unwrap_or_default()
                .join(p);
        }
        return p;
    }
    dirs::home_dir()
        .unwrap_or_default()
        .join(".pushbullet-sms.json")
}

pub fn load_config() -> AppConfig {
    let path = resolve_config_path();
    match fs::read_to_string(&path) {
        Ok(content) => {
            serde_json::from_str(&content).unwrap_or_default()
        }
        Err(_) => AppConfig::default(),
    }
}

pub fn save_config(config: &AppConfig) -> Result<(), String> {
    let path = resolve_config_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let content = serde_json::to_string_pretty(config).map_err(|e| e.to_string())?;
    fs::write(&path, content).map_err(|e| e.to_string())?;
    Ok(())
}

pub fn add_account(account: AccountConfig) -> Result<(), String> {
    let mut config = load_config();
    if let Some(existing) = config.accounts.iter_mut().find(|a| a.name == account.name) {
        existing.token = account.token;
        existing.bw_login_name = account.bw_login_name;
    } else {
        config.accounts.push(account);
    }
    save_config(&config)
}

pub fn remove_account(name: &str) -> Result<(), String> {
    let mut config = load_config();
    config.accounts.retain(|a| a.name != name);
    save_config(&config)
}

pub fn get_bitwarden_login_name() -> Option<String> {
    let config = load_config();
    config.bw_login_name
}

pub fn set_bitwarden_login_name(name: Option<String>) -> Result<(), String> {
    let mut config = load_config();
    config.bw_login_name = name;
    save_config(&config)
}
