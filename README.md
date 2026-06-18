# pbsms — Pushbullet SMS Viewer

> [!NOTE]
> If you find this tool useful, please **star this repository**! It helps others in need find this solution.

A CLI tool to view SMS messages from multiple Pushbullet accounts in your terminal.

## Why use this?

### The Problem
For expats living outside their home country, receiving SMS (Often required for OTPs on banking, government services, etc.) on a home country SIM card while in an international roaming area can be an unjustified expense. Maintaining active roaming plans just to receive a few text messages is costly.

### The Solution
`pbsms` solves this by giving you real-time access to your SMS remotely using **Pushbullet**.

While official Pushbullet clients exist, they can introduce friction when managing multiple accounts or handling End-to-End (E2E) encryption across devices. This app leverages the existing Pushbullet infrastructure to deliver your SMS messages to your terminal in real-time, handling decryption seamlessly.

### Is this for everyone?
**No.** If you have a single device and simply want to manually read a text message now and then, the official Pushbullet app or browser extension is likely enough for you.

**This tool is for you if:**
- You need a **middleware** to build automated workflows.
- You want to programmatically **fetch OTPs** to trigger async operations.
- You want to integrate SMS data with **LLMs** (Large Language Models) for analysis.
- You are building automated systems like **algorithmic trading bots** that need to react to SMS alerts or confirmations.

### Why Terminal / CLI?
You might wonder why this isn't a browser-based web application with a pretty UI. The choice is intentional:

1. **Data Sovereignty & Security**: A web-based application would typically require cloud services to host the frontend and potentially proxy data. This would require **me** (the developer) to handle your sensitive SMS data, introducing significant data governance and security risks.
2. **Privacy**: By keeping this a strictly local CLI application, your data never touches my servers. It goes directly from Pushbullet API -> Your Terminal.
3. **Governance**: I want to strictly avoid being a custodian of user data.

## Installation

### Prerequisites
- Rust toolchain (1.85+)
- Bitwarden CLI (`bw`)

### Build from source

```bash
git clone <repo-url>
cd pbsms
cargo build --release
```

The binary is at `target/release/pbsms`. Optionally copy it to your PATH:

```bash
cp target/release/pbsms /usr/local/bin/
```

## Setup

### 1. Pushbullet Setup
Pushbullet is the service that mirrors your SMS from your Android phone to the cloud.

1. **Create an Account**: Go to [pushbullet.com](https://www.pushbullet.com/) and sign up (Google or Facebook login).
2. **Install Android App**: Download the Pushbullet app from the Google Play Store on the phone that has the SIM card you want to monitor.
3. **Enable SMS Sync**:
   - Open the Android app and sign in with the *same account*.
   - Go to the "SMS" tab/settings.
   - Enable **SMS Synchronization**. You will need to grant the app permissions to "Send and view SMS messages".
4. **Get Access Token**:
   - Go back to [pushbullet.com](https://www.pushbullet.com/) on your computer.
   - Go to **Settings** > **Account**.
   - Scroll down to **Access Tokens** and click **Create Access Token**.
   - **Save this token** securely. You will need it to configure `pbsms`.
5. **Enable End-to-End Encryption (REQUIRED)**:
   > [!IMPORTANT]
   > **Encryption is MANDATORY**. This app will NOT function if encryption is disabled.
   - In the mobile app: Settings > End-to-End Encryption. Set a master password.
   - In the web settings: Enable encryption and enter the *same* password.

### 2. Bitwarden Setup (REQUIRED)
You **must** use Bitwarden to store your Pushbullet encryption password. This is a non-negotiable security requirement.

1. **Install Bitwarden CLI**:
   - macOS: `brew install bitwarden-cli`
   - Windows/Linux: See [official docs](https://bitwarden.com/help/cli/).
2. **Get API Key (for CLI login)**:
   - Log in to the [Bitwarden Web Vault](https://vault.bitwarden.com/).
   - Go to **Settings** > **Security** > **Keys**.
   - Click **View API Key**. You will see `client_id` and `client_secret`.
3. **Login via CLI**:
   ```bash
   bw login
   # It will ask for your client_id and client_secret
   ```
4. **Store your Pushbullet Password**:
   - Create a new **Login** item in Bitwarden (e.g., named "Pushbullet Encryption").
   - **Critical**: Put your Pushbullet Encryption Password (from step 1.5) in the **Password** field of this item.
   - The CLI will search for this item by name to retrieve the password securely.

## Usage

### 1. Add an Account

```bash
pbsms add pushbullet
```

You will be prompted for:
- Account name (e.g., "work-sim")
- Pushbullet Access Token
- Bitwarden login name (optional, for E2E encryption)

### 2. List Accounts

```bash
pbsms list
```

### 3. Watch for SMS

```bash
pbsms watch
```

Launches a TUI with:
- **Left panel**: Account list with live status indicators (connected, connecting, error)
- **Right panel**: Scrolling event log with color-coded messages
- **Exit**: Press `q` or `Ctrl+C`

## Privacy & Security
- **Encryption**: Supports Pushbullet's End-to-End encryption (AES-256-GCM via `ring`).
- **Local Storage**: Your tokens are stored locally in `~/.pushbullet-sms.json`.
- **Open Source**: The Rust source code is fully open.
- **No Logging**: The code does not log any sensitive information.
- **No Tracking**: The code does not track usage behavior.
- **Secure Encryption Key**: The code uses a secure encryption key in Bitwarden to decrypt your Pushbullet messages.
- **One-time Bitwarden prompt**: Session key cached via `OnceLock` — master password entered once per process.
