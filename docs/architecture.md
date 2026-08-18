# pbsms — Architecture

## Overview

`pbsms` is a Rust CLI application that bridges the Pushbullet real-time notification stream to your terminal. It connects to Pushbullet's WebSocket API, decrypts End-to-End encrypted payloads (if configured), and renders SMS and WhatsApp messages via a ratatui-based terminal UI.

## System Diagram

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       ┌──────────────────────┐                              │
│                       │  Process Lock (fs2)   │  ← single-instance guard    │
│                       └──────┬───────────────┘                              │
│                              │                                              │
│                            CLI (clap derive)                                │
│                            src/main.rs                                      │
│                                                                             │
│  ┌──────────┐  ┌──────────────┐  ┌──────────┐  ┌──────┐  ┌───────┐       │
│  │ add      │  │ remove <name>│  │ list     │  │doctor│  │ reset │       │
│  │ pushbullet│  │              │  │          │  │      │  │       │       │
│  │ pwd-man.│  │              │  │          │  │      │  │       │       │
│  └────┬─────┘  └──────┬───────┘  └────┬─────┘  └──┬───┘  └───┬───┘       │
│       │               │               │          │          │            │
│       ▼               ▼               ▼          ▼          ▼            │
│  ┌─────────────────────────────────────────────────────────────────┐     │
│  │                     OS Keychain (keyring)                        │     │
│  │  macOS Keychain / Linux Secret Service / Windows Credential Mgr │     │
│  └─────────────────────────────────────────────────────────────────┘     │
│       │               │               │                                  │
│       ▼               ▼               ▼                                  │
│  ┌─────────────────────────────────────────────────────────────────┐     │
│  │                  Config Module (src/config.rs)                    │     │
│  │  Storage: ~/.pushbullet-sms.json (metadata only, no tokens)      │     │
│  │  ┌────────────┐ ┌────────────┐ ┌───────────┐ ┌────────────────┐ │     │
│  │  │ loadConfig │ │ saveConfig │ │ addAccount│ │ removeAccount  │ │     │
│  │  └────────────┘ └────────────┘ └───────────┘ └────────────────┘ │     │
│  └─────────────────────────────────────────────────────────────────┘     │
│                              │                                           │
│                              ▼                                           │
│  ┌─────────────────────────────────────────────────────────────────┐     │
│  │  watch: loadConfig → batch Bitwarden keys → stream per account  │     │
│  │         → run_tui() (ratatui event loop)                         │     │
│  └─────────────────────────────────────────────────────────────────┘     │
└─────────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                         Config Module (src/config.rs)                       │
│                                                                             │
│  Storage: ~/.pushbullet-sms.json (overridable via PBSMS_CONFIG_PATH)        │
│                                                                             │
│  ┌──────────────┐  ┌──────────────┐  ┌───────────────┐  ┌────────────────┐ │
│  │ loadConfig   │  │ saveConfig   │  │ addAccount    │  │ removeAccount  │ │
│  └──────────────┘  └──────────────┘  └───────────────┘  └────────────────┘ │
└─────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────┐
│                        Watch Mode Data Flow                                 │
│                                                                             │
│  ┌──────────┐   ┌──────────────┐   ┌──────────────────┐   ┌──────────────┐ │
│  │ Config   │──▶│ Bitwarden    │──▶│ PushbulletClient │──▶│ WebSocket    │ │
│  │ Load     │   │ (batch keys) │   │ (GET /v2/users/  │   │ Stream       │ │
│  │          │   │              │   │  me → userIden)  │   │ wss://...    │ │
│  └──────────┘   └──────────────┘   └──────────────────┘   └──────┬───────┘ │
│                                                                   │         │
│                                          ┌──────────────────┐    │         │
│                                          │  Crypto Module   │◀───┘         │
│                                          │  (decrypt_sms)   │              │
│                                          └────────┬─────────┘              │
│                                                   │                        │
│                                          ┌────────▼─────────┐              │
│                                          │   TUI Channel    │              │
│                                          │   (mpsc sender)  │              │
│                                          └────────┬─────────┘              │
│                                                   │                        │
│                                          ┌────────▼─────────┐              │
│                                          │  ratatui TUI     │              │
│                                          │  (src/ui.rs)     │              │
│                                          │  account list    │              │
│                                          │  + event log     │              │
│                                          └──────────────────┘              │
└─────────────────────────────────────────────────────────────────────────────┘
```

## Module Descriptions

### 1. CLI Layer (`src/main.rs`)

Entry point using clap derive. Defines four commands:

| Command | Description |
|---|---|
| `add pushbullet` | Interactive prompt for name + token; calls `addAccount()` |
| `add pwd-manager` | Prompts for shared Bitwarden login name |
| `remove <name>` | Removes account via `removeAccount()` |
| `list` | Displays all accounts with partially masked tokens |
| `watch` | Loads config, batch-fetches Bitwarden keys, spawns per-account stream tasks + TUI event loop |

`watch` flow:
1. Load config → extract unique `bwLoginName` values (per-account + shared)
2. Call `getEncryptionKeys()` (batch) via `spawn_blocking` → single Bitwarden session prompt
3. Map passwords back to accounts
4. Create `mpsc::channel` for `UiEvent`s
5. Spawn one `PushbulletStream` task per account, each with an event sender
6. Run `run_tui()` — ratatui event loop, waits for Ctrl+C/`q`

### 2. Keychain Module (`src/keychain.rs`)

Cross-platform OS keychain integration via `keyring`:

- `store_token(name, token)` — stores Pushbullet token in system keychain
- `get_token(name)` — retrieves token from system keychain
- `delete_token(name)` — removes token from system keychain

Backends:
- **macOS:** Keychain (Security Framework)
- **Linux:** Secret Service (D-Bus / gnome-keyring)
- **Windows:** Credential Manager (WinAPI)

### 3. Config Module (`src/config.rs`)

Flat-file JSON persistence with serde. Stores only metadata — tokens are kept in the OS keychain.

- `resolveConfigPath()` — resolves `~/.pushbullet-sms.json` or `PBSMS_CONFIG_PATH` env var
- `loadConfig()` — reads and parses JSON; returns `AppConfig::default()` if missing
- `saveConfig()` — writes JSON with 2-space indent, creates parent directories
- `addAccount()` — upserts by account name (overwrites bwLoginName on match)
- `removeAccount()` — filters out by name
- `migrate_legacy_tokens()` — scans config for plaintext `token` fields, moves them to keychain, strips from JSON
- `get_config_path()` — returns resolved config path
- `reset_config()` — deletes config file

Schema (no token field):
```rust
struct AccountConfig {
    name: String,
    bw_login_name: Option<String>,
}
```

### 4. Pushbullet REST Client (`src/pushbullet.rs`)

Minimal reqwest-based client. Single endpoint:

- `GET https://api.pushbullet.com/v2/users/me` with `Access-Token` header
- Returns `{ iden, email, name }` — `iden` is used as salt for PBKDF2 key derivation

### 5. Encryption Module (`src/crypto.rs`)

Handles Pushbullet's End-to-End encryption protocol using `ring`.

**Key Derivation (`derive_key`):**
- Algorithm: PBKDF2-HMAC-SHA256
- Salt: `userIden` (from Pushbullet `/v2/users/me`)
- Iterations: 30,000
- Output: 256-bit key (32 bytes)

**Decryption (`decrypt_sms_with_key`, `decrypt_sms`):**
- Algorithm: AES-256-GCM
- Supports two payload formats:
  - **Packed format:** Base64-decoded buffer → `Version(1 byte) + AuthTag(16 bytes) + IV(12 bytes) + Ciphertext`
  - **JSON format:** `{ tag (base64), iv (base64), ciphertext (base64) }`
- `decrypt_sms_with_key` uses a pre-derived key (caller caches derivation result)
- Returns `None` on any decryption failure

### 6. Bitwarden Integration (`src/bitwarden.rs`)

Interfaces with the Bitwarden CLI (`bw`) via `std::process::Command`.

**Session Management:**
1. Check `BW_SESSION` env var first
2. Check vault status via `bw status`
3. Prompt for master password via dialoguer → `bw unlock --raw`
4. Cache session key in `OnceLock<Result<String, String>>` — exactly one prompt per process lifetime

**Batch Password Fetch (`getEncryptionKeys`):**
- Deduplicates login names
- `OnceLock` ensures single vault unlock across concurrent calls
- Returns `HashMap<String, String>` of login names to passwords

### 7. WebSocket Stream (`src/stream.rs`)

Core streaming component. One instance per Pushbullet account.

**Initialization (`run()`):**
1. Fetch `userIden` via Pushbullet REST API
2. If encryption password configured: derive AES key from password + `userIden` (once, not per message)
3. Open WebSocket to `wss://stream.pushbullet.com/websocket/<token>`

**Event Handling:**
| Message Type | Action |
|---|---|
| `nop` | Keepalive — ignored |
| `tickle` | Data update notification — ignored |
| `push` / `ephemeral` | Decrypt if encrypted; send `UiEvent::Message` via channel |
| *(unknown)* | Ignored |

**Decrypted Message Routing:**
| Payload Type | Action |
|---|---|
| `mirror` + `application_name === 'WhatsApp'` | Send `MessageKind::WhatsApp` event |
| `sms_changed` | Iterate `notifications[]` → send `MessageKind::Sms` events |

**Connection Management:**
- **Auto-reconnect:** Exponential backoff starting at 5s, doubling per attempt, max 60s
- **Stale connection detection:** 90-second inactivity timeout → force reconnect
- **Auth failure:** 401 during init → `AccountStatus::Error`, stream stops (no reconnect loop)
- **Shutdown:** `Arc<Notify>` signals all streams; tasks check in `select!` loop

### 8. TUI (`src/ui.rs`)

ratatui + crossterm terminal UI with split-panel layout:

- **Left panel:** Account list with live status indicators
  - `●` green — connected
  - `◐` yellow — connecting / reconnecting
  - `✗` red — error
  - `○` gray — disconnected / shutdown
- **Right panel:** Scrolling event log with color-coded entries
  - Cyan — SMS messages
  - Green — WhatsApp messages
  - White — status logs (connect, reconnect, etc.)
- **Input:** Raw stdin read for Ctrl+C / `q` / `Q` to quit
- **Architecture:** `mpsc::Receiver<UiEvent>` feeds events from stream tasks; 200ms tick for periodic redraw

### 9. Diagnostics & Recovery

**Doctor (`pbsms doctor`):**
- Checks Bitwarden CLI (`bw --version`) is installed
- Verifies config file exists and is valid JSON
- Checks each account has a token in the OS keychain
- Reports account count and Bitwarden references

**Reset (`pbsms reset`):**
- Generates a random 6-character alphanumeric code via `ring::rand`
- Requires user to type the code back as confirmation
- Deletes config file (`~/.pushbullet-sms.json`)
- Removes all account tokens from OS keychain
- Aborts on mismatch (no changes made)

### 10. Process Lock

At startup, `main()` acquires an exclusive file lock via `fs2`:

1. Opens (or creates) `~/.pushbullet-sms.lock` (derived from config path + `.lock` extension)
2. Calls `try_lock_exclusive()` — `flock` on Unix, `LockFileEx` on Windows
3. If another instance holds the lock, prints error and exits with code 1
4. Lock automatically released on process exit (file handle dropped via RAII)
5. Legacy token migration (`migrate_legacy_tokens()`) runs immediately after lock is acquired

## Error Handling Strategy

- File I/O errors in config module silently default to empty state
- Bitwarden CLI failures return `Err(String)`; caller decides to continue without encryption
- WebSocket errors are non-fatal; stream auto-reconnects (counter reset on successful connect)
- 401 during stream init is fatal for that account (invalid token) — no reconnect
- Decryption failures log and skip the message

## Encryption Standards

- **Key Derivation:** PBKDF2-HMAC-SHA256, 30000 iterations, salt = `userIden`
- **Cipher:** AES-256-GCM
- **Auth Tag:** 16 bytes (GCM)
- **Nonce/IV:** 12 bytes
- **Packed Format Version:** 1 byte (value `"1"`)
- **Payload Formats:** Packed binary (Pushbullet API default) and legacy JSON (tag/iv/ciphertext in base64)

## Configuration

- **Default path:** `~/.pushbullet-sms.json`
- **Override:** `PBSMS_CONFIG_PATH` env var
- **Content:** `{ accounts: [{ name, token, bwLoginName? }] }`
