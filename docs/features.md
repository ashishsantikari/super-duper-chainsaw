# pbsms — Features

## Account Management

| Feature | Command | Details |
|---|---|---|
| Add account interactively | `pbsms add pushbullet` | Prompts for name, token, optional Bitwarden login |
| List all accounts | `pbsms list` | Shows names with partially masked tokens and linked Bitwarden login names |
| Remove an account | `pbsms remove <name>` | Deletes account from config |
| Update account | (via add) | Re-adding same name overwrites existing entry |
| Configure shared Bitwarden | `pbsms add pwd-manager` | Set shared Bitwarden login name (fallback if per-account not set) |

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
| Split-panel TUI | Account status (left) + scrolling event log (right) via ratatui |
| Status indicators | Live `●` connected / `◐` connecting / `✗` error / `○` disconnected |
| Color-coded messages | SMS (cyan), WhatsApp (green), status (white), errors (red) |
| Exit methods | Ctrl+C or `q` key — graceful shutdown of all streams |
| Alternate screen | Uses crossterm alternate screen buffer; restores terminal on exit |

## Configuration

| Feature | Details |
|---|---|
| Config file | `~/.pushbullet-sms.json` by default |
| Custom config path | `PBSMS_CONFIG_PATH` env variable |
| JSON format | Simple schema with accounts array (serde) |
| Auto-creating directories | Creates parent directories on first save |

## Developer Experience

| Feature | Details |
|---|---|
| Rust source | Full type safety with strict compiler |
| clap derive | Type-safe CLI argument parsing |
| tokio async runtime | Multi-threaded async for concurrent streams |
| ratatui TUI | Rich terminal UI with live updates |
| cargo build | Single binary, no runtime dependencies |
| OS-native executable | Compiled binary for target platform (macOS, Linux, Windows) |

## Security Features

| Feature | Details |
|---|---|
| Local-only data | Sensitive data never leaves the user's machine |
| No telemetry | No usage tracking or analytics |
| Minimal data storage | Only Pushbullet tokens stored locally (no message history) |
| Token masking | Tokens partially masked in `list` output |
| Bitwarden password storage | Encryption master password stored in Bitwarden, not local config |
| Secure CLI spawns | `std::process::Command` used (no shell injection) |
| Error handling | Errors caught and logged without crashing process |
| OnceLock session caching | Bitwarden session initialized exactly once per process |
