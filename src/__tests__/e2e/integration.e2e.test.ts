import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { loadConfig, addAccount, removeAccount } from '../../config/index';
import { deriveKey, decryptSms } from '../../api/crypto';
import { createCipheriv, randomBytes } from 'crypto';

describe('Integration E2E Tests', () => {
    const originalConfigPath = path.join(os.homedir(), '.pushbullet-sms.json');

    beforeEach(() => {
        // Backup original config
        if (fs.existsSync(originalConfigPath)) {
            fs.copyFileSync(originalConfigPath, `${originalConfigPath}.backup`);
            fs.unlinkSync(originalConfigPath);
        }
    });

    afterEach(() => {
        // Restore original config
        if (fs.existsSync(`${originalConfigPath}.backup`)) {
            fs.copyFileSync(`${originalConfigPath}.backup`, originalConfigPath);
            fs.unlinkSync(`${originalConfigPath}.backup`);
        } else if (fs.existsSync(originalConfigPath)) {
            fs.unlinkSync(originalConfigPath);
        }
    });

    describe('Complete workflow: Account management + Encryption', () => {
        it('should manage account and use its data for encryption', () => {
            // Step 1: Add account with encryption details
            const account = {
                name: 'testAccount',
                token: 'o.test_token_12345',
                bwLoginName: 'encryption_password_entry'
            };

            addAccount(account);

            // Step 2: Load config and verify
            const config = loadConfig();
            expect(config.accounts).toHaveLength(1);
            expect(config.accounts[0].name).toBe('testAccount');

            // Step 3: Simulate encryption with derived key
            const password = 'test_encryption_password';
            const userIden = 'user_identifier_12345';
            const encryptionKey = deriveKey(password, userIden);

            // Step 4: Encrypt a message
            const plaintext = JSON.stringify({
                type: 'sms_changed',
                notifications: [{
                    title: '+1234567890',
                    body: 'Test message',
                    timestamp: Date.now()
                }]
            });

            const keyBuffer = Buffer.from(encryptionKey, 'binary');
            const iv = randomBytes(12);
            const cipher = createCipheriv('aes-256-gcm', keyBuffer, iv);
            let encrypted = cipher.update(plaintext, 'utf8');
            encrypted = Buffer.concat([encrypted, cipher.final()]);
            const tag = cipher.getAuthTag();

            const encryptedData = {
                iv: iv.toString('base64'),
                tag: tag.toString('base64'),
                ciphertext: encrypted.toString('base64')
            };

            // Step 5: Decrypt and verify
            const decrypted = decryptSms(encryptedData, encryptionKey);
            expect(decrypted).toBe(plaintext);

            // Step 6: Remove account
            removeAccount('testAccount');
            const updatedConfig = loadConfig();
            expect(updatedConfig.accounts).toHaveLength(0);
        });

        it('should handle multiple accounts with different encryption keys', () => {
            // Add multiple accounts
            const accounts = [
                { name: 'account1', token: 'token1', bwLoginName: 'bw1' },
                { name: 'account2', token: 'token2', bwLoginName: 'bw2' },
                { name: 'account3', token: 'token3' }, // No encryption
            ];

            accounts.forEach(acc => addAccount(acc));

            const config = loadConfig();
            expect(config.accounts).toHaveLength(3);

            // Derive different keys for different accounts
            const key1 = deriveKey('password1', 'user1');
            const key2 = deriveKey('password2', 'user2');

            // Test messages for each account
            const message1 = 'Message for account 1';
            const message2 = 'Message for account 2';

            // Encrypt with respective keys
            const encrypt = (msg: string, key: string) => {
                const keyBuffer = Buffer.from(key, 'binary');
                const iv = randomBytes(12);
                const cipher = createCipheriv('aes-256-gcm', keyBuffer, iv);
                let encrypted = cipher.update(msg, 'utf8');
                encrypted = Buffer.concat([encrypted, cipher.final()]);
                const tag = cipher.getAuthTag();
                return {
                    iv: iv.toString('base64'),
                    tag: tag.toString('base64'),
                    ciphertext: encrypted.toString('base64')
                };
            };

            const encrypted1 = encrypt(message1, key1);
            const encrypted2 = encrypt(message2, key2);

            // Decrypt with correct keys
            expect(decryptSms(encrypted1, key1)).toBe(message1);
            expect(decryptSms(encrypted2, key2)).toBe(message2);

            // Decrypt with wrong keys should fail
            expect(decryptSms(encrypted1, key2)).toBeNull();
            expect(decryptSms(encrypted2, key1)).toBeNull();
        });
    });

    describe('Error recovery scenarios', () => {
        it('should handle config corruption gracefully', () => {
            // Create corrupted config
            fs.writeFileSync(originalConfigPath, 'corrupted json {', 'utf-8');

            // Should return empty config instead of crashing
            const config = loadConfig();
            expect(config.accounts).toEqual([]);

            // Should be able to recover by adding new account
            addAccount({
                name: 'recovery',
                token: 'token'
            });

            const newConfig = loadConfig();
            expect(newConfig.accounts).toHaveLength(1);
        });

        it('should handle encryption with wrong key gracefully', () => {
            const correctKey = deriveKey('correct', 'user1');
            const wrongKey = deriveKey('wrong', 'user2');

            const message = 'Secret message';
            const keyBuffer = Buffer.from(correctKey, 'binary');
            const iv = randomBytes(12);
            const cipher = createCipheriv('aes-256-gcm', keyBuffer, iv);
            let encrypted = cipher.update(message, 'utf8');
            encrypted = Buffer.concat([encrypted, cipher.final()]);
            const tag = cipher.getAuthTag();

            const encryptedData = {
                iv: iv.toString('base64'),
                tag: tag.toString('base64'),
                ciphertext: encrypted.toString('base64')
            };

            // Should return null instead of crashing
            const decrypted = decryptSms(encryptedData, wrongKey);
            expect(decrypted).toBeNull();

            // Should work with correct key
            const correctDecrypted = decryptSms(encryptedData, correctKey);
            expect(correctDecrypted).toBe(message);
        });
    });
});
