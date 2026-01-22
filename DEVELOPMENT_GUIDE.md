# sms-viewer

CLI tool to view SMS messages from multiple Pushbullet accounts.

## Overview

`sms-viewer` (exposed as the `pbsms` CLI) connects to one or more Pushbullet accounts and streams SMS events to your terminal. It supports storing multiple account tokens and optional Bitwarden login names for E2E encrypted payloads.

## Tech

- Node.js + TypeScript
- Commander for CLI, Inquirer for prompts

## Prerequisites

- Node.js (v25+ recommended)
- npm

## Install

Clone the repo and install dependencies:

```bash
git clone <repo-url>
cd sms-viewer
npm install
```

## Build

```bash
npm run build
```

This runs `tsc` and emits `dist/index.js` for the packaged CLI.

## Run (development)

You can run directly against the TypeScript source during development:

```bash
npm run dev
```

Or run the script directly (the project allows importing `.ts` files):

```bash
npm start
```

## Install CLI globally (optional)

After building, link the package to use the `pbsms` command globally:

```bash
npm link
# then run:
pbsms --help
```

## Usage

The CLI exposes these commands (see `src/index.ts`):

- `pbsms add [name] [token] [bw_login_name]` — Add a Pushbullet account. If arguments are missing the CLI will prompt you interactively.
- `pbsms remove <name>` — Remove a configured account.
- `pbsms list` — List configured accounts.
- `pbsms watch` — Start monitoring all configured accounts for SMS events.

Examples:

```bash
# Add interactively
pbsms add

# Add non-interactively
pbsms add personal pb_token_ABC my-bitwarden-login

# List
pbsms list

# Start watching
pbsms watch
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

## Internals / Code pointers

- CLI entry: [src/index.ts](src/index.ts)
- Config storage and helpers: [src/config/index.ts](src/config/index.ts)
- Streams and Pushbullet access: [src/api/stream.ts](src/api/stream.ts)

## Development

- Use `npm run dev` to run directly from source.
- Use `npm run build` then `node dist/index.js` to run the built artifact.

## Testing

The project includes comprehensive unit tests and end-to-end tests:

```bash
# Run all tests
npm test

# Run only E2E tests (no mocking)
npm test -- e2e

# Run with coverage
npm run test:coverage

# Run in watch mode
npm run test:watch
```

### Test Coverage

- **Unit Tests**: Test individual modules with mocking
  - [config.test.ts](src/__tests__/config.test.ts) - Configuration management
  - [crypto.test.ts](src/__tests__/crypto.test.ts) - Encryption/decryption
  - [pushbullet.test.ts](src/__tests__/pushbullet.test.ts) - API client

- **End-to-End Tests**: Test real functionality without mocking
  - [config.e2e.test.ts](src/__tests__/e2e/config.e2e.test.ts) - Real file system operations
  - [crypto.e2e.test.ts](src/__tests__/e2e/crypto.e2e.test.ts) - Real encryption workflows
  - [integration.e2e.test.ts](src/__tests__/e2e/integration.e2e.test.ts) - Complete workflows

### Test Results

- ✅ **80 tests passing** 
- ✅ **6 test suites passing** (includes 3 E2E test suites)
- 📦 E2E tests validate real-world scenarios without mocks

## License



