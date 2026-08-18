mod bitwarden;
mod config;
mod crypto;
mod keychain;
mod pushbullet;
mod stream;
mod ui;

use std::fs::OpenOptions;
use std::process::Command;
use std::sync::Arc;
use std::time::Duration;

use clap::{Parser, Subcommand};
use colored::*;
use fs2::FileExt;

#[derive(Parser)]
#[command(name = "pbsms", version = "1.0.0-alpha.1", about = "Pushbullet SMS Viewer")]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Add a Pushbullet account or configure Bitwarden
    #[command(subcommand)]
    Add(AddCommands),
    /// Remove a Pushbullet account
    Remove {
        /// Account name to remove
        name: String,
    },
    /// List all configured accounts
    List,
    /// Start monitoring all accounts for SMS events
    Watch,
    /// Check dependencies and configuration health
    Doctor,
    /// Reset all configuration (destructive)
    Reset,
}

#[derive(Subcommand)]
enum AddCommands {
    /// Add a new Pushbullet account
    Pushbullet,
    /// Configure a shared Bitwarden login for all accounts
    #[command(name = "pwd-manager")]
    PwdManager,
}

fn acquire_lock() -> Result<std::fs::File, String> {
    let lock_path = {
        let mut p = config::get_config_path();
        let ext = p.extension().map(|e| format!("{}.lock", e.to_string_lossy())).unwrap_or_else(|| "lock".into());
        p.set_extension(ext);
        p
    };
    let file = OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(&lock_path)
        .map_err(|e| format!("Cannot create lock file {}: {}", lock_path.display(), e))?;
    file.try_lock_exclusive()
        .map_err(|_| format!(
            "Another instance is already running (lock file: {}).",
            lock_path.display()
        ))?;
    Ok(file)
}

#[tokio::main]
async fn main() {
    let _lock = match acquire_lock() {
        Ok(f) => f,
        Err(e) => {
            eprintln!("{} {}", "[ERROR]".red().bold(), e);
            std::process::exit(1);
        }
    };

    // Migrate legacy tokens from config file to OS keychain
    config::migrate_legacy_tokens();

    let cli = Cli::parse();

    match cli.command {
        Commands::Add(cmd) => match cmd {
            AddCommands::Pushbullet => cmd_add_pushbullet(),
            AddCommands::PwdManager => cmd_add_pwd_manager(),
        },
        Commands::Remove { name } => cmd_remove(&name),
        Commands::List => cmd_list(),
        Commands::Watch => cmd_watch().await,
        Commands::Doctor => cmd_doctor(),
        Commands::Reset => cmd_reset(),
    }
}

fn cmd_add_pushbullet() {
    let name: String = match dialoguer::Input::new()
        .with_prompt("Account name")
        .interact_text()
    {
        Ok(v) => v,
        Err(e) => {
            eprintln!("{} Failed to read input: {}", "[ERROR]".red().bold(), e);
            return;
        }
    };

    let token: String = match dialoguer::Input::new()
        .with_prompt("Pushbullet Access Token")
        .interact_text()
    {
        Ok(v) => v,
        Err(e) => {
            eprintln!("{} Failed to read input: {}", "[ERROR]".red().bold(), e);
            return;
        }
    };

    let bw_login_name: Option<String> = match dialoguer::Input::<String>::new()
        .with_prompt("Bitwarden login (optional, for E2E encryption)")
        .allow_empty(true)
        .interact_text()
    {
        Ok(v) if v.is_empty() => None,
        Ok(v) => Some(v),
        Err(_) => None,
    };

    if bw_login_name.is_some() && !check_bw() {
        eprintln!(
            "{} Bitwarden login provided but 'bw' CLI is not installed. Install from https://bitwarden.com/help/cli/",
            "[ERROR]".red().bold()
        );
        return;
    }

    // Store token in OS keychain, never in config file
    if let Err(e) = keychain::store_token(&name, &token) {
        eprintln!("{} Failed to store token in keychain: {}", "[ERROR]".red().bold(), e);
        return;
    }

    let account = config::AccountConfig { name, bw_login_name };
    match config::add_account(account) {
        Ok(()) => println!("{} Account added. Token stored in OS keychain.", "[OK]".green().bold()),
        Err(e) => eprintln!("{} Failed to add account: {}", "[ERROR]".red().bold(), e),
    }
}

fn cmd_add_pwd_manager() {
    let current = config::get_bitwarden_login_name();
    match current {
        Some(ref name) => println!(
            "{} Current Bitwarden login: {}",
            "[INFO]".cyan().bold(),
            name.yellow()
        ),
        None => println!(
            "{} No Bitwarden login configured.",
            "[INFO]".cyan().bold()
        ),
    }

    let name: String = match dialoguer::Input::new()
        .with_prompt("Bitwarden login name (empty to clear)")
        .allow_empty(true)
        .interact_text()
    {
        Ok(v) => v,
        Err(e) => {
            eprintln!("{} Failed to read input: {}", "[ERROR]".red().bold(), e);
            return;
        }
    };

    let new_value = if name.is_empty() { None } else { Some(name) };
    match config::set_bitwarden_login_name(new_value) {
        Ok(()) => println!("{} Bitwarden login updated.", "[OK]".green().bold()),
        Err(e) => eprintln!("{} Failed to update: {}", "[ERROR]".red().bold(), e),
    }
}

fn cmd_remove(name: &str) {
    match config::remove_account(name) {
        Ok(()) => {
            let _ = keychain::delete_token(name);
            println!("{} Account '{}' removed.", "[OK]".green().bold(), name);
        }
        Err(e) => eprintln!("{} Failed to remove account: {}", "[ERROR]".red().bold(), e),
    }
}

fn cmd_list() {
    let config = config::load_config();

    println!(
        "{} Pushbullet SMS Viewer Configuration",
        "[Config]".cyan().bold()
    );

    if let Some(ref bw) = config.bw_login_name {
        println!("  {} {}", "Shared Bitwarden Login:".yellow(), bw);
    }

    println!("  {} {}", "Accounts:".yellow(), config.accounts.len().to_string().cyan());

    for account in &config.accounts {
        let token_status = keychain::get_token(&account.name)
            .ok()
            .flatten()
            .map(|t| {
                if t.len() > 8 {
                    format!("{}...{}", &t[..4], &t[t.len()-4..])
                } else {
                    "••••".to_string()
                }
            })
            .unwrap_or_else(|| "no-keychain".to_string());
        let bw = account.bw_login_name.as_ref()
            .map(|n| format!(", bw: {}", n))
            .unwrap_or_default();
        println!("    - {} ({}{})", account.name.green(), token_status.dimmed(), bw.dimmed());
    }
}

async fn cmd_watch() {
    let cfg = config::load_config();

    if cfg.accounts.is_empty() {
        eprintln!(
            "{} No accounts configured. Use 'pbsms add pushbullet' to add one.",
            "[WARN]".yellow().bold()
        );
        return;
    }

    // Collect all unique bwLoginNames from top-level and per-account
    let mut bw_names: Vec<String> = Vec::new();
    if let Some(ref name) = cfg.bw_login_name {
        bw_names.push(name.clone());
    }
    for account in &cfg.accounts {
        if let Some(ref name) = account.bw_login_name
            && !bw_names.contains(name) {
                bw_names.push(name.clone());
            }
    }

    // Fetch all encryption keys in one batch (single Bitwarden session prompt)
    let bw_keys = if bw_names.is_empty() {
        std::collections::HashMap::new()
    } else {
        match tokio::task::spawn_blocking(move || bitwarden::get_encryption_keys(&bw_names))
            .await
            .unwrap_or(Err("spawn_blocking failed".into()))
        {
            Ok(keys) => keys,
            Err(e) => {
                eprintln!("{} Bitwarden error: {}", "[WARN]".yellow().bold(), e);
                std::collections::HashMap::new()
            }
        }
    };

    let shared_pwd = cfg.bw_login_name.as_ref().and_then(|n| bw_keys.get(n)).cloned();

    let (event_tx, event_rx) = tokio::sync::mpsc::channel(1000);
    let shutdown = Arc::new(tokio::sync::Notify::new());

    let account_names: Vec<String> = cfg.accounts.iter().map(|a| a.name.clone()).collect();

    let mut handles = Vec::new();
    for account in &cfg.accounts {
        let name = account.name.clone();
        let token = match keychain::get_token(&name) {
            Ok(Some(t)) => t,
            Ok(None) => {
                eprintln!("{} No token in keychain for '{}'. Add it again via 'pbsms add pushbullet'.", "[WARN]".yellow().bold(), name);
                continue;
            }
            Err(e) => {
                eprintln!("{} Failed to read token for '{}': {}", "[ERROR]".red().bold(), name, e);
                continue;
            }
        };
        let tx = event_tx.clone();
        let shutdown = shutdown.clone();

        let pwd = account.bw_login_name.as_ref()
            .and_then(|n| bw_keys.get(n))
            .cloned()
            .or_else(|| shared_pwd.clone());

        handles.push(tokio::spawn(async move {
            let s = stream::PushbulletStream::new(&name, &token, pwd, tx);
            s.run(shutdown).await;
        }));
    }

    let _ = ui::run_tui(account_names, event_rx, shutdown.clone()).await;

    // Wait for streams to finish (they have already been woken by shutdown)
    for handle in handles {
        let _ = tokio::time::timeout(Duration::from_millis(500), handle).await;
    }
}

fn check_bw() -> bool {
    Command::new("bw").arg("--version").output().is_ok()
}

fn cmd_doctor() {
    println!("{} pbsms Doctor", "[Diagnostics]".cyan().bold());
    println!();

    // Check Bitwarden CLI
    print!("{} Bitwarden CLI (bw)... ", "[CHECK]".cyan().bold());
    if check_bw() {
        println!("{}", "Found".green().bold());
    } else {
        println!("{} Not found — install from https://bitwarden.com/help/cli/", "[MISSING]".red().bold());
    }

    // Check config file
    let config_path = config::get_config_path();
    print!("{} Config file... ", "[CHECK]".cyan().bold());
    if config_path.exists() {
        println!("{}", config_path.display().to_string().green().bold());
    } else {
        println!("{} No config file found", "[MISSING]".yellow().bold());
        return;
    }

    // Validate config
    let cfg = config::load_config();
    print!("{} Config valid... ", "[CHECK]".cyan().bold());
    let account_count = cfg.accounts.len();
    let bw_count = cfg.accounts.iter().filter(|a| a.bw_login_name.is_some()).count()
        + if cfg.bw_login_name.is_some() { 1 } else { 0 };
    println!(
        "{} account(s), {} Bitwarden reference(s)",
        account_count.to_string().green().bold(),
        bw_count.to_string().yellow().bold()
    );

    // Validate each account token via keychain
    for account in &cfg.accounts {
        let token_in_kc = keychain::get_token(&account.name)
            .ok()
            .flatten()
            .map(|t| t.len() > 10)
            .unwrap_or(false);
        let bw = account.bw_login_name.as_ref()
            .map(|n| format!(", bw: {}", n))
            .unwrap_or_default();
        let status = if token_in_kc {
            "[OK]".green().bold()
        } else {
            "[MISSING]".red().bold()
        };
        println!("  {} {}{}", status, account.name, bw);
    }
}

fn cmd_reset() {
    let config_path = config::get_config_path();
    if !config_path.exists() {
        println!("{} No config file to reset.", "[INFO]".cyan().bold());
        return;
    }

    // Generate random confirmation string
    use ring::rand::{SecureRandom, SystemRandom};
    let rng = SystemRandom::new();
    let mut raw = [0u8; 6];
    if rng.fill(&mut raw).is_err() {
        eprintln!("{} Failed to generate random confirmation.", "[ERROR]".red().bold());
        return;
    }
    let code: String = raw.iter().map(|b| {
        let idx = (*b as usize) % 36;
        if idx < 10 { (b'0' + idx as u8) as char }
        else { (b'A' + (idx - 10) as u8) as char }
    }).collect();

    println!(
        "{} {}",
        "[WARNING]".red().bold(),
        format!("Destructive operation! This will delete {} and all accounts.", config_path.display()).yellow().bold()
    );
    println!();
    println!("  Type this code to confirm:  {}", code.green().bold());
    println!();

    let input: String = match dialoguer::Input::<String>::new()
        .with_prompt("Confirmation code")
        .interact_text()
    {
        Ok(v) => v,
        Err(e) => {
            eprintln!("{} Failed to read input: {}", "[ERROR]".red().bold(), e);
            return;
        }
    };

    if input.trim() != code {
        eprintln!("{} Confirmation code does not match. Reset aborted.", "[ERROR]".red().bold());
        return;
    }

    match config::reset_config() {
        Ok(()) => {
            // Clean up keychain tokens for all accounts
            let cfg = config::load_config();
            for account in &cfg.accounts {
                let _ = keychain::delete_token(&account.name);
            }
            println!("{} Configuration and keychain tokens have been reset.", "[OK]".green().bold());
        }
        Err(e) => eprintln!("{} Failed to reset: {}", "[ERROR]".red().bold(), e),
    }
}
