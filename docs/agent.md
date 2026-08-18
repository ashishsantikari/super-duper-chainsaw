# pbsms — Agent Context

## Overview

`pbsms` is a Rust CLI tool that streams SMS from Android phones to the terminal via Pushbullet's real-time API. Designed for expats needing OTP access from home-country SIMs without roaming costs.

## Tech Stack

- **Language:** Rust (edition 2024)
- **CLI:** clap v4 (derive)
- **HTTP:** reqwest v0.12 (rustls-tls)
- **WebSocket:** tokio-tungstenite v0.24
- **Encryption:** ring v0.17 (PBKDF2-HMAC-SHA256 + AES-256-GCM)
- **TUI:** ratatui v0.29 + crossterm v0.28
- **Prompts:** dialoguer v0.11
- **Config:** serde_json

## Project Structure

```
src/
  main.rs              — CLI entry point (clap)
  config.rs            — Config CRUD (~/.pushbullet-sms.json, metadata only)
  keychain.rs          — OS keychain storage via keyring
  pushbullet.rs        — Pushbullet REST client (GET /v2/users/me)
  stream.rs            — WebSocket stream per account
  crypto.rs            — PBKDF2 key derivation + AES-256-GCM decrypt
  bitwarden.rs         — Bitwarden CLI integration
  ui.rs                — TUI with account list + inline event log
```

## Key Files

| File | Purpose |
|---|---|
| `src/main.rs` | CLI commands: `add`, `remove`, `list`, `watch`, `doctor`, `reset` |
| `src/config.rs` | JSON config store (no tokens — metadata only) |
| `src/keychain.rs` | `store_token` / `get_token` / `delete_token` via OS keychain |
| `src/pushbullet.rs` | Fetches `userIden` from Pushbullet for key derivation |
| `src/stream.rs` | WebSocket connection, auto-reconnect, push event routing |
| `src/crypto.rs` | `derive_key(password, userIden)` + `decrypt_sms(data, key)` |
| `src/bitwarden.rs` | `bw status`, `bw unlock`, `bw sync`, `bw get password` |
| `src/ui.rs` | ratatui unified list (account header + inline messages) |

## Data Flow (watch)

1. Load accounts from config
2. Collect unique `bwLoginName` values → batch-fetch encryption passwords from Bitwarden (`getEncryptionKeys`)
3. Per account: spawn async task → fetch `userIden` via Pushbullet REST API → derive AES key → open WebSocket to `wss://stream.pushbullet.com/websocket/<token>`
4. On push event: decrypt if encrypted → send `UiEvent::Message` to TUI channel
5. TUI renders accounts (left panel) with live status indicators and messages (right panel)
6. Reconnect on close (exponential backoff 5s–60s); force reconnect after 90s inactivity
7. Ctrl+C / `q` to quit — signals all streams, waits for clean shutdown

## Config Format

`~/.pushbullet-sms.json`:
```json
{ "accounts": [{ "name": "work-sim", "token": "o...", "bwLoginName": "Pushbullet Encryption" }] }
```

## Environment Variables

| Variable | Purpose |
|---|---|
| `PBSMS_CONFIG_PATH` | Custom config file path |
| `BW_SESSION` | Pre-existing Bitwarden session (skip unlock prompt) |

## Conventions

- **Async runtime:** tokio (multi-thread)
- **Modules:** One `.rs` file per module, flat under `src/`
- **Error handling:** Return `Result<T, String>`, handle at CLI command level
- **Encryption:** Two payload formats supported — JSON `{iv, tag, ciphertext}` (base64) and packed binary `Version(1)+Tag(16)+IV(12)+Ciphertext`
- **Naming:** snake_case for functions/variables, PascalCase for types
- **Token storage:** OS keychain via `keyring`, never in config file
- **Migration:** `migrate_legacy_tokens()` strips `token` fields from config on first run
- **Channel-based TUI:** Streams send `UiEvent` enums through `tokio::sync::mpsc`; TUI event loop renders via ratatui
- **Shutdown:** `std::sync::Arc<tokio::sync::Notify>` for graceful Ctrl+C handling
- **Process lock:** `fs2` exclusive file lock prevents concurrent instances
