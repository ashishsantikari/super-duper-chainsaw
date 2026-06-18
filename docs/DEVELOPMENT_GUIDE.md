# pbsms

CLI tool to view SMS messages from multiple Pushbullet accounts.

## Overview

`pbsms` connects to one or more Pushbullet accounts and streams SMS events to your terminal via a ratatui TUI. It supports storing multiple account tokens and optional Bitwarden login names for E2E encrypted payloads.

## Tech

- Rust (edition 2024)
- clap for CLI, dialoguer for prompts
- reqwest for HTTP, tokio-tungstenite for WebSocket
- ring for crypto (PBKDF2 + AES-256-GCM)
- ratatui + crossterm for TUI

## Prerequisites

- Rust (edition 2024, MSRV 1.85+)
- cargo

## Install

Clone the repo and build:

```bash
git clone <repo-url>
cd pbsms
cargo build --release
```

The binary is at `target/release/pbsms`.

## Build

```bash
cargo build              # debug build
cargo build --release    # release build (optimized, 5MB binary)
```

## Run (development)

```bash
cargo run -- <command>   # runs from source
```

Or use the built binary:

```bash
./target/release/pbsms <command>
```

## Usage

The CLI exposes these commands:

- `pbsms add pushbullet` — Add a Pushbullet account interactively (prompts for name, token, optional Bitwarden login)
- `pbsms add pwd-manager` — Configure shared Bitwarden login name
- `pbsms remove <name>` — Remove a configured account
- `pbsms list` — List configured accounts
- `pbsms watch` — Start monitoring all accounts with TUI

Examples:

```bash
# Add interactively
cargo run -- add pushbullet

# List
cargo run -- list

# Start watching
cargo run -- watch
```

## Configuration

Accounts and app configuration are persisted to a single JSON file in the user's home directory:

- Location: `~/.pushbullet-sms.json`

Structure:

```json
{
    "accounts": [
        {
            "name": "personal",
            "token": "<pushbullet-token>",
            "bwLoginName": "optional-bitwarden-login"
        }
    ]
}
```

The `bwLoginName` is optional and used when you want to pull E2E encryption secrets from Bitwarden.

### Reuse Existing Local Config

By default, the CLI reads config from `~/.pushbullet-sms.json`.

For local/dev runs, you can explicitly point to any config file path:

```bash
PBSMS_CONFIG_PATH=~/.pushbullet-sms.json cargo run -- watch
```

## Internals / Code pointers

- CLI entry: [src/main.rs](../src/main.rs)
- Config storage and helpers: [src/config.rs](../src/config.rs)
- Streams and Pushbullet access: [src/stream.rs](../src/stream.rs)
- Crypto: [src/crypto.rs](../src/crypto.rs)
- Bitwarden integration: [src/bitwarden.rs](../src/bitwarden.rs)
- TUI: [src/ui.rs](../src/ui.rs)

## Development

- Use `cargo check` to verify compilation (fast)
- Use `cargo clippy` to check for lint warnings
- Use `cargo build --release` for optimized binary

## Testing

```bash
# Run all unit tests
cargo test

# Run with specific test name filter
cargo test stream
```

Note: Tests are currently a work in progress for the Rust migration.
