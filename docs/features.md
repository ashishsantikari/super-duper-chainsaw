# pbsms — Features

## Account Management

| Feature | Command | Details |
|---|---|---|
| Add account interactively | `pbsms add pushbullet` | Prompts for name, token, optional Bitwarden login; token stored in OS keychain |
| List all accounts | `pbsms list` | Shows names with partially masked tokens (from keychain) and linked Bitwarden login names |
| Remove an account | `pbsms remove <name>` | Deletes account from config and removes token from OS keychain |
| Update account | (via add) | Re-adding same name overwrites existing entry |
| Configure shared Bitwarden | `pbsms add pwd-manager` | Set shared Bitwarden login name (fallback if per-account not set) |
| Doctor | `pbsms doctor` | Checks Bitwarden CLI presence, config file health, per-account token status |
| Reset | `pbsms reset` | Destructive reset — confirms with random string, deletes config + all keychain entries |

## Real-Time SMS Streaming

| Feature | Details |
|---|---|
| Start monitoring | `pbsms watch` — opens WebSocket connections for all configured accounts, launches TUI |
| SMS display | Cyan color, `SMS` tag, sender title, body, and timestamp |
| WhatsApp display | Green color, `WA` tag, sender title, body, and timestamp |
| Multi-account support | Multiple Pushbullet accounts streamed simultaneously |
| Per-account status | Status indicator next to each account name in TUI |
| Timestamp formatting | Epoch seconds converted to UTC time string in event log |

## End-to-End Encryption

| Feature | Details |
|---|---|
| PBKDF2 key derivation | HMAC-SHA256, 30,000 iterations, 256-bit output (via `ring`) |
| AES-256-GCM decryption | Industry-standard authenticated encryption (via `ring`) |
| Dual payload format support | Decrypts both packed binary and legacy JSON encrypted formats |
| Per-account key derivation | Key derived from encryption password + Pushbullet `userIden` |
| Pre-derived key caching | Key derived once at stream init, reused for all messages (avoids per-message PBKDF2) |
| Graceful handling | Logs error and skips message on decryption failure |

## Bitwarden Integration

| Feature | Details |
|---|---|
| Automated vault unlock | Detects locked/unauthenticated state and prompts for master password |
| Session caching | Caches `BW_SESSION` via `OnceLock` — single prompt per process lifetime |
| Batch password fetch | Fetches all encryption keys in one blocking call (deduplicated) |
| Environment variable support | `BW_SESSION` pre-existing session skips unlock prompt |
| Vault sync | Runs `bw sync` after unlocking |
| Per-account Bitwarden login | Each account can have its own `bwLoginName`; takes precedence over shared |
| Shared Bitwarden login | Single `bwLoginName` at config root used as fallback |
| Early validation | `add pushbullet` checks `bw` CLI is installed if Bitwarden login provided |

## Connection Resilience

| Feature | Details |
|---|---|
| WebSocket auto-reconnect | Exponential backoff: 5s → 10s → 20s → 40s → 60s max |
| Stale connection detection | 90-second inactivity timeout forces reconnect |
| Auth failure detection | 401 errors logged as fatal per account (no reconnect loop) |
| Graceful error recovery | Each account stream operates independently |
| Counter reset on successful connect | Reconnect counter resets to 0 when WebSocket successfully connects |

## Terminal UI

| Feature | Details |
|---|---|
| Account list with status | Live indicators: `●` connected / `◐` connecting / `✗` error / `○` disconnected |
| Scrolling event log | Color-coded: SMS (cyan), WhatsApp (green), status (white), errors (red) |
| Exit methods | `Ctrl+C` or `q` key — graceful shutdown of all streams via `Arc<Notify>` |
| Alternate screen | Uses crossterm alternate screen buffer; restores terminal on exit |

## Configuration

| Feature | Details |
|---|---|
| Config file | `~/.pushbullet-sms.json` by default (metadata only — no tokens) |
| Custom config path | `PBSMS_CONFIG_PATH` env variable |
| JSON format | Accounts array with name + optional bwLoginName |
| Auto-creating directories | Creates parent directories on first save |
| Token storage | OS keychain (macOS Keychain, Linux Secret Service, Windows Credential Manager) via `keyring` |
| Legacy migration | Existing plaintext tokens auto-migrated to keychain on first run |

## Process Safety

| Feature | Details |
|---|---|
| Single-instance lock | Exclusive file lock via `fs2` — prevents concurrent `pbsms` instances |
| Lock file | `~/.pushbullet-sms.lock` (derived from config path) |
| Automatic cleanup | Lock released when process exits (RAII) |

## Developer Experience

| Feature | Details |
|---|---|
| Rust source | Full type safety with strict compiler, edition 2024 |
| clap derive | Type-safe CLI argument parsing |
| tokio async runtime | Multi-threaded async for concurrent streams |
| ratatui TUI | Rich terminal UI with live updates via mpsc event channel |
| cargo build | Single binary, no runtime dependencies |
| OS-native executable | Compiled binary for target platform (macOS, Linux, Windows) |

## Security Features

| Feature | Details |
|---|---|
| OS keychain token storage | Pushbullet tokens stored in system keychain, never in config file |
| Auto-migration | Legacy tokens in config are moved to keychain on first run (idempotent) |
| No telemetry | No usage tracking or analytics |
| Minimal data storage | Account names + optional Bitwarden login in config (no secrets) |
| Token masking | Tokens partially masked in `list` output (read from keychain) |
| Bitwarden password storage | Encryption master password stored in Bitwarden, not local config |
| Secure CLI spawns | `std::process::Command` used (no shell injection) |
| Error handling | Errors caught and logged without crashing process |
| OnceLock session caching | Bitwarden session initialized exactly once per process |
| Single-instance lock | File lock prevents concurrent access to config and keychain |
| Destructive reset guard | `reset` requires typing a random confirmation code |
