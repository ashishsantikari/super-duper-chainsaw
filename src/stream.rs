use std::sync::Arc;
use std::time::Duration;

use futures_util::StreamExt;
use tokio::sync::{mpsc, Notify};
use tokio_tungstenite::connect_async;
use tokio_tungstenite::tungstenite::Message;

use crate::crypto;
use crate::pushbullet::PushbulletClient;
use crate::ui::{AccountStatus, MessageKind, UiEvent};

const BASE_RETRY_DELAY_MS: u64 = 5000;
const MAX_RETRY_DELAY_MS: u64 = 60000;
const STALE_CONNECTION_TIMEOUT_SECS: u64 = 90;

pub struct PushbulletStream {
    name: String,
    token: String,
    encryption_password: Option<String>,
    tx: mpsc::Sender<UiEvent>,
}

impl PushbulletStream {
    pub fn new(
        name: &str,
        token: &str,
        encryption_password: Option<String>,
        tx: mpsc::Sender<UiEvent>,
    ) -> Self {
        Self {
            name: name.to_string(),
            token: token.to_string(),
            encryption_password,
            tx,
        }
    }

    fn send(&self, event: UiEvent) {
        let _ = self.tx.try_send(event);
    }

    fn log(&self, text: String) {
        self.send(UiEvent::Log {
            name: self.name.clone(),
            text,
        });
    }

    fn status(&self, status: AccountStatus) {
        self.send(UiEvent::Status {
            name: self.name.clone(),
            status,
        });
    }

    pub async fn run(&self, shutdown: Arc<Notify>) {
        let user_iden = match self.initialize().await {
            Some(iden) => iden,
            None => return,
        };

        let encryption_key = self.encryption_password.as_ref().map(|pwd| {
            self.log("E2E Encryption configured. Deriving key...".to_string());
            let key = crypto::derive_encryption_key(pwd, &user_iden);
            self.log("E2E Encryption key derived.".to_string());
            key
        });

        let mut reconnect_attempts = 0u32;
        loop {
            tokio::select! {
                _ = shutdown.notified() => {
                    self.status(AccountStatus::Shutdown);
                    return;
                }
                result = self.connect(encryption_key.as_deref()) => {
                    match result {
                        ConnectOutcome::InitialConnectFailed => {},
                        ConnectOutcome::Disconnected => reconnect_attempts = 0,
                    }
                }
            }

            reconnect_attempts += 1;

            let delay_ms = std::cmp::min(
                BASE_RETRY_DELAY_MS * 2u64.pow(reconnect_attempts.saturating_sub(1)),
                MAX_RETRY_DELAY_MS,
            );
            self.status(AccountStatus::Reconnecting(reconnect_attempts));
            self.log(format!(
                "Reconnect attempt {} scheduled in {}s.",
                reconnect_attempts,
                delay_ms / 1000
            ));

            tokio::select! {
                _ = shutdown.notified() => {
                    self.status(AccountStatus::Shutdown);
                    return;
                }
                _ = tokio::time::sleep(Duration::from_millis(delay_ms)) => {}
            }
        }
    }

    async fn initialize(&self) -> Option<String> {
        self.status(AccountStatus::Connecting);
        let client = PushbulletClient::new(&self.token);
        match client.get_current_user().await {
            Ok(user) => {
                self.status(AccountStatus::Connected);
                self.log("Connected to Pushbullet API.".to_string());
                Some(user.iden)
            }
            Err(e) => {
                let err_msg = e.to_string();
                if err_msg.contains("401") {
                    let msg = format!(
                        "Pushbullet token is invalid or expired (401). Update '{}' account token.",
                        self.name
                    );
                    self.log(format!("Initialization failed: {}", msg));
                    self.status(AccountStatus::Error(msg));
                } else {
                    self.log(format!("Initialization failed: {}", err_msg));
                    self.status(AccountStatus::Error(err_msg));
                }
                None
            }
        }
    }

    async fn connect(
        &self,
        encryption_key: Option<&[u8]>,
    ) -> ConnectOutcome {
        let url = format!(
            "wss://stream.pushbullet.com/websocket/{}",
            self.token
        );

        self.log("Connecting to stream...".to_string());

        let ws_result = connect_async(&url).await;
        let (ws_stream, _) = match ws_result {
            Ok(r) => r,
            Err(e) => {
                self.log(format!("Connection failed: {}", e));
                return ConnectOutcome::InitialConnectFailed;
            }
        };

        self.status(AccountStatus::Connected);
        self.log("Connected to stream.".to_string());

        let (_, mut read) = ws_stream.split();

        loop {
            let result = tokio::time::timeout(
                Duration::from_secs(STALE_CONNECTION_TIMEOUT_SECS),
                read.next(),
            )
            .await;

            match result {
                Ok(Some(Ok(msg))) => {
                    match msg {
                        Message::Text(text) => {
                            self.handle_message(&text, encryption_key);
                        }
                        Message::Ping(_payload) => {}
                        Message::Close(_) => {
                            self.log("Connection closed by server.".to_string());
                            return ConnectOutcome::Disconnected;
                        }
                        _ => {}
                    }
                }
                Ok(Some(Err(e))) => {
                    self.log(format!("WebSocket error: {}", e));
                    return ConnectOutcome::Disconnected;
                }
                Ok(None) => {
                    self.log("WebSocket stream ended.".to_string());
                    return ConnectOutcome::Disconnected;
                }
                Err(_elapsed) => {
                    self.log("No message received for 90s. Reconnecting...".to_string());
                    return ConnectOutcome::Disconnected;
                }
            }
        }
    }

    fn handle_message(
        &self,
        text: &str,
        encryption_key: Option<&[u8]>,
    ) {
        let msg: serde_json::Value = match serde_json::from_str(text) {
            Ok(v) => v,
            Err(_) => {
                self.log("Failed to parse message as JSON.".to_string());
                return;
            }
        };

        let msg_type = msg.get("type").and_then(|t| t.as_str()).unwrap_or("");

        match msg_type {
            "nop" | "tickle" => {}
            "push" | "ephemeral" => {
                if let Some(push) = msg.get("push") {
                    self.handle_push(push, encryption_key);
                }
            }
            _ => {}
        }
    }

    fn handle_push(
        &self,
        push: &serde_json::Value,
        encryption_key: Option<&[u8]>,
    ) {
        let is_encrypted = push
            .get("encrypted")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);

        let has_ciphertext = push.get("ciphertext").and_then(|v| v.as_str()).is_some();

        let payload = if is_encrypted || has_ciphertext {
            match encryption_key {
                Some(key) => {
                    let ciphertext = push
                        .get("ciphertext")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    match crypto::decrypt_sms_with_key(ciphertext, key) {
                        Some(decrypted) => match serde_json::from_str::<serde_json::Value>(&decrypted) {
                            Ok(v) => Some(v),
                            Err(_) => {
                                self.log("Decryption failed: decrypted content is not valid JSON.".to_string());
                                return;
                            }
                        },
                        None => {
                            self.log("Decryption failed: decrypted content is empty.".to_string());
                            return;
                        }
                    }
                }
                None => {
                    self.log("Received encrypted content but no encryption password configured.".to_string());
                    return;
                }
            }
        } else {
            Some(push.clone())
        };

        if let Some(payload) = payload {
            self.process_decrypted_message(&payload);
        }
    }

    fn process_decrypted_message(&self, payload: &serde_json::Value) {
        let push_type = payload
            .get("type")
            .and_then(|t| t.as_str())
            .unwrap_or("");

        match push_type {
            "mirror" => {
                let app_name = payload
                    .get("application_name")
                    .and_then(|a| a.as_str())
                    .unwrap_or("");
                if app_name == "WhatsApp" {
                    let title = payload.get("title").and_then(|t| t.as_str()).unwrap_or("").to_string();
                    let body = payload.get("body").and_then(|b| b.as_str()).unwrap_or("").to_string();
                    let timestamp = payload.get("created").and_then(|c| c.as_i64());
                    self.send(UiEvent::Message {
                        name: self.name.clone(),
                        kind: MessageKind::WhatsApp { title, body },
                        timestamp,
                    });
                }
            }
            "sms_changed" => {
                if let Some(notifications) = payload.get("notifications").and_then(|n| n.as_array()) {
                    for notification in notifications {
                        let title = notification.get("title").and_then(|t| t.as_str()).unwrap_or("").to_string();
                        let body = notification.get("body").and_then(|b| b.as_str()).unwrap_or("").to_string();
                        let timestamp = notification.get("timestamp").and_then(|t| t.as_i64());
                        self.send(UiEvent::Message {
                            name: self.name.clone(),
                            kind: MessageKind::Sms { title, body },
                            timestamp,
                        });
                    }
                }
            }
            _ => {}
        }
    }
}

enum ConnectOutcome {
    InitialConnectFailed,
    Disconnected,
}
