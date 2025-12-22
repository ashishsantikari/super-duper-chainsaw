import WebSocket from 'ws';
import { PushbulletClient } from './pushbullet.ts';
import { deriveKey, decryptSms } from './crypto.ts';
import { getEncryptionKey } from './bitwarden.ts';
import chalk from 'chalk';
import ora from 'ora';
import { StreamLogger } from '../utils/logger.ts';

export interface StreamOptions {
    name: string;
    token: string;
    bwLoginName?: string;
}

export class PushbulletStream {
    private ws: WebSocket | null = null;
    private options: StreamOptions;
    private userIden: string | null = null;
    private encryptionKey: string | null = null;
    private logger: StreamLogger;

    constructor(options: StreamOptions) {
        this.options = options;
        this.logger = new StreamLogger(options.name);
    }

    async start() {
        try {
            const client = new PushbulletClient(this.options.token);
            const user = await client.getCurrentUser();
            this.userIden = user.iden;

            if (this.options.bwLoginName) {
                console.log(chalk.cyan(`[${this.options.name}] E2E Encryption configured. Checking Bitwarden...`));

                const password = await getEncryptionKey(this.options.bwLoginName);
                
                if (password) {
                    this.encryptionKey = deriveKey(password, this.userIden);
                    console.log(chalk.green(`[${this.options.name}] E2E Encryption key retrieved.`));
                } else {
                    console.warn(chalk.yellow(`[${this.options.name}] Could not retrieve password. E2E decryption will be disabled.`));
                }
            }

            this.connect();
        } catch (error) {
            this.logger.error('Initialization failed:', error);
        }
    }

    private connect() {
        const url = `wss://stream.pushbullet.com/websocket/${this.options.token}`;
        const spinner = ora(`[${this.options.name}] Connecting to stream...`).start();
        this.ws = new WebSocket(url);

        this.ws.on('open', () => {
            spinner.succeed(chalk.green(`[${this.options.name}] Connected to stream.`));
        });

        this.ws.on('message', (data: string) => {
            if (process.env.DEBUG === 'true') {
                this.logger.debug(`Raw message: ${data}`);
            }
            try {
                const message = JSON.parse(data);
                this.handleMessage(message);
            } catch (error) {
                this.logger.error('Failed to parse message:', error);
            }
        });

        this.ws.on('close', (code, reason) => {
            if (spinner.isSpinning) {
                spinner.fail(chalk.red(`[${this.options.name}] Connection failed immediately.`));
            }
            this.logger.warn(`Connection closed (Code: ${code}, Reason: ${reason}). Reconnecting in 5s...`);
            setTimeout(() => this.connect(), 5000);
        });

        this.ws.on('error', (error) => {
            if (spinner.isSpinning) {
                spinner.fail(chalk.red(`[${this.options.name}] Connection error.`));
            }
            this.logger.error('WebSocket error:', error);
        });
    }

    private handleMessage(message: any) {
        if (message.type === 'nop') {
            this.logger.debug('NOP/Keepalive received');
            return; 
        }

        if (message.type === 'tickle') {
             this.logger.debug(`Tickle received: ${message.subtype}`);
             return;
        }

        if (message.type === 'push' || message.type === 'ephemeral') {
            let payload = message.push || message.ephemeral;

            // Check for encryption
            if (payload.encrypted || payload.ciphertext) {
                if (this.encryptionKey) {
                    const decrypted = decryptSms(payload, this.encryptionKey);
                    
                    if (decrypted) {
                        try {
                            payload = JSON.parse(decrypted);
                            this.processDecryptedMessage(payload);
                        } catch (e) {
                            this.logger.warn('Decrypted content is not valid JSON.');
                        }
                    } else {
                        this.logger.error('Decryption failed. Cannot process message.');
                        return; 
                    }
                } else {
                    this.logger.warn('Received encrypted content but no encryption key is available.');
                    return; 
                }
            } else {
                 this.processDecryptedMessage(payload);
            }
        } else {
            this.logger.debug(`Unknown message type: ${message.type}`);
        }
    }

    private processDecryptedMessage(payload: any) {
        if (payload.type === 'mirror' && payload.application_name === 'WhatsApp') {
            this.logger.whatsapp(payload.title, payload.body, payload.created);
        }
        else if (payload.type === 'sms_changed') {
            const notifications = payload.notifications || [];
            if (notifications.length > 0) {
                notifications.forEach((note: any) => {
                    this.logger.sms(note.title, note.body, note.timestamp);
                });
            }
        }
    }
}
