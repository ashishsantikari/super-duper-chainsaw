mod bitwarden;
mod config;
mod crypto;
mod pushbullet;
mod stream;
mod ui;

use std::sync::Arc;
use std::time::Duration;

use clap::{Parser, Subcommand};
use colored::*;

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
}

#[derive(Subcommand)]
enum AddCommands {
    /// Add a new Pushbullet account
    Pushbullet,
    /// Configure a shared Bitwarden login for all accounts
    #[command(name = "pwd-manager")]
    PwdManager,
}

#[tokio::main]
async fn main() {
    let cli = Cli::parse();

    match cli.command {
        Commands::Add(cmd) => match cmd {
            AddCommands::Pushbullet => cmd_add_pushbullet(),
            AddCommands::PwdManager => cmd_add_pwd_manager(),
        },
        Commands::Remove { name } => cmd_remove(&name),
        Commands::List => cmd_list(),
        Commands::Watch => cmd_watch().await,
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

    let account = config::AccountConfig { name, token, bw_login_name };
    match config::add_account(account) {
        Ok(()) => println!("{} Account added successfully.", "[OK]".green().bold()),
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
        Ok(()) => println!("{} Account '{}' removed.", "[OK]".green().bold(), name),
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
        let masked = if account.token.len() > 8 {
            let prefix = &account.token[..4];
            let suffix = &account.token[account.token.len() - 4..];
            format!("{}...{}", prefix, suffix)
        } else {
            "****".to_string()
        };
        let bw = account.bw_login_name.as_ref()
            .map(|n| format!(", bw: {}", n))
            .unwrap_or_default();
        println!("    - {} ({}{})", account.name.green(), masked.dimmed(), bw.dimmed());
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
        let token = account.token.clone();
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
