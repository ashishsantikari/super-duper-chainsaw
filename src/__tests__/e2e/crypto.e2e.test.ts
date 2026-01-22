import { describe, it, expect } from '@jest/globals';
import { deriveKey, decryptSms } from '../../api/crypto';
import { createCipheriv, randomBytes } from 'crypto';

describe('Crypto E2E Tests', () => {
    // Helper function to encrypt messages (defined at describe level)
    function encryptMessage(plaintext: string, key: string) {
        const keyBuffer = Buffer.from(key, 'binary');
        const iv = randomBytes(12);
        const cipher = createCipheriv('aes-256-gcm', keyBuffer, iv);

        let encrypted = cipher.update(plaintext, 'utf8');
        encrypted = Buffer.concat([encrypted, cipher.final()]);
        const tag = cipher.getAuthTag();

        return {
            iv: iv.toString('base64'),
            tag: tag.toString('base64'),
            ciphertext: encrypted.toString('base64'),
            version: '1'
        };
    }

    describe('Key derivation with real PBKDF2', () => {
        it('should derive consistent keys from same inputs', () => {
            const password = 'mySecurePassword123!';
            const userIden = 'user_identifier_12345';

            const key1 = deriveKey(password, userIden);
            const key2 = deriveKey(password, userIden);

            expect(key1).toBe(key2);
            expect(Buffer.from(key1, 'binary').length).toBe(32);
        });

        it('should derive different keys for different passwords', () => {
            const userIden = 'same_user';

            const key1 = deriveKey('password1', userIden);
            const key2 = deriveKey('password2', userIden);
            const key3 = deriveKey('password3', userIden);

            expect(key1).not.toBe(key2);
            expect(key2).not.toBe(key3);
            expect(key1).not.toBe(key3);
        });

        it('should derive different keys for different user identifiers', () => {
            const password = 'samePassword';

            const key1 = deriveKey(password, 'user1');
            const key2 = deriveKey(password, 'user2');
            const key3 = deriveKey(password, 'user3');

            expect(key1).not.toBe(key2);
            expect(key2).not.toBe(key3);
            expect(key1).not.toBe(key3);
        });

        it('should handle very long passwords', () => {
            const longPassword = 'a'.repeat(1000);
            const userIden = 'test_user';

            const key = deriveKey(longPassword, userIden);

            expect(Buffer.from(key, 'binary').length).toBe(32);
        });

        it('should handle Unicode in passwords', () => {
            const unicodePassword = '密码🔐password パスワード';
            const userIden = 'unicode_user';

            const key = deriveKey(unicodePassword, userIden);

            expect(Buffer.from(key, 'binary').length).toBe(32);
        });
    });

    describe('End-to-end encryption and decryption', () => {
        function encryptMessage(plaintext: string, key: string) {
            const keyBuffer = Buffer.from(key, 'binary');
            const iv = randomBytes(12);
            const cipher = createCipheriv('aes-256-gcm', keyBuffer, iv);

            let encrypted = cipher.update(plaintext, 'utf8');
            encrypted = Buffer.concat([encrypted, cipher.final()]);
            const tag = cipher.getAuthTag();

            return {
                iv: iv.toString('base64'),
                tag: tag.toString('base64'),
                ciphertext: encrypted.toString('base64'),
                version: '1'
            };
        }

        function encryptMessagePacked(plaintext: string, key: string) {
            const keyBuffer = Buffer.from(key, 'binary');
            const iv = randomBytes(12);
            const cipher = createCipheriv('aes-256-gcm', keyBuffer, iv);

            let encrypted = cipher.update(plaintext, 'utf8');
            encrypted = Buffer.concat([encrypted, cipher.final()]);
            const tag = cipher.getAuthTag();

            const packed = Buffer.concat([
                Buffer.from('1', 'utf8'),
                tag,
                iv,
                encrypted
            ]);

            return packed.toString('base64');
        }

        it('should encrypt and decrypt simple messages', () => {
            const password = 'testPassword123';
            const userIden = 'testUser';
            const key = deriveKey(password, userIden);

            const messages = [
                'Hello, World!',
                'Test SMS message',
                'Another test message with more content',
            ];

            messages.forEach(message => {
                const encrypted = encryptMessage(message, key);
                const decrypted = decryptSms(encrypted, key);
                expect(decrypted).toBe(message);
            });
        });

        it('should encrypt and decrypt JSON payloads', () => {
            const password = 'jsonPassword';
            const userIden = 'jsonUser';
            const key = deriveKey(password, userIden);

            const payload = {
                type: 'sms_changed',
                notifications: [
                    {
                        title: '+1234567890',
                        body: 'Test SMS content',
                        timestamp: 1640000000
                    }
                ]
            };

            const plaintext = JSON.stringify(payload);
            const encrypted = encryptMessage(plaintext, key);
            const decrypted = decryptSms(encrypted, key);

            expect(decrypted).toBe(plaintext);
            expect(JSON.parse(decrypted!)).toEqual(payload);
        });

        it('should handle packed format encryption', () => {
            const password = 'packedPassword';
            const userIden = 'packedUser';
            const key = deriveKey(password, userIden);

            const message = 'Packed format test message';
            const packed = encryptMessagePacked(message, key);
            const decrypted = decryptSms(packed, key);

            expect(decrypted).toBe(message);
        });

        it('should handle packed format as object', () => {
            const password = 'packedObjPassword';
            const userIden = 'packedObjUser';
            const key = deriveKey(password, userIden);

            const message = 'Packed object format';
            const packed = encryptMessagePacked(message, key);
            const decrypted = decryptSms({ ciphertext: packed }, key);

            expect(decrypted).toBe(message);
        });

        it('should handle long messages', () => {
            const password = 'longMessagePassword';
            const userIden = 'longMessageUser';
            const key = deriveKey(password, userIden);

            const longMessage = 'a'.repeat(10000);
            const encrypted = encryptMessage(longMessage, key);
            const decrypted = decryptSms(encrypted, key);

            expect(decrypted).toBe(longMessage);
        });

        it('should handle Unicode messages', () => {
            const password = 'unicodePassword';
            const userIden = 'unicodeUser';
            const key = deriveKey(password, userIden);

            const unicodeMessages = [
                'Hello 世界',
                'Emoji test 🎉🔐💬',
                'Mixed: Hello مرحبا 你好 Привет',
                '日本語のテストメッセージです',
            ];

            unicodeMessages.forEach(message => {
                const encrypted = encryptMessage(message, key);
                const decrypted = decryptSms(encrypted, key);
                expect(decrypted).toBe(message);
            });
        });

        it('should fail with wrong key', () => {
            const key1 = deriveKey('password1', 'user1');
            const key2 = deriveKey('password2', 'user2');

            const message = 'Secret message';
            const encrypted = encryptMessage(message, key1);
            const decrypted = decryptSms(encrypted, key2);

            expect(decrypted).toBeNull();
        });

        it('should fail with corrupted ciphertext', () => {
            const password = 'testPassword';
            const userIden = 'testUser';
            const key = deriveKey(password, userIden);

            const message = 'Test message';
            const encrypted = encryptMessage(message, key);

            // Corrupt the ciphertext
            const buffer = Buffer.from(encrypted.ciphertext, 'base64');
            buffer[0] = buffer[0] ^ 0xFF;
            encrypted.ciphertext = buffer.toString('base64');

            const decrypted = decryptSms(encrypted, key);
            expect(decrypted).toBeNull();
        });

        it('should fail with corrupted IV', () => {
            const password = 'testPassword';
            const userIden = 'testUser';
            const key = deriveKey(password, userIden);

            const message = 'Test message';
            const encrypted = encryptMessage(message, key);

            // Corrupt the IV
            encrypted.iv = Buffer.from('corrupted_iv').toString('base64');

            const decrypted = decryptSms(encrypted, key);
            expect(decrypted).toBeNull();
        });

        it('should handle multiple encrypt/decrypt cycles', () => {
            const password = 'cyclePassword';
            const userIden = 'cycleUser';
            const key = deriveKey(password, userIden);

            let message = 'Original message';

            for (let i = 0; i < 10; i++) {
                const encrypted = encryptMessage(message, key);
                const decrypted = decryptSms(encrypted, key);
                expect(decrypted).toBe(message);
                message = `Iteration ${i}: ${message}`;
            }
        });
    });

    describe('Real-world scenarios', () => {
        it('should handle typical Pushbullet SMS payload', () => {
            const password = 'pbPassword';
            const userIden = 'pb_user_12345';
            const key = deriveKey(password, userIden);

            const smsPayload = {
                type: 'sms_changed',
                notifications: [
                    {
                        title: 'Mom',
                        body: 'Don\'t forget to call me!',
                        timestamp: 1640000000,
                        thread_id: '12345',
                    },
                    {
                        title: '+1-555-0123',
                        body: 'Your verification code is 123456',
                        timestamp: 1640000010,
                        thread_id: '67890',
                    }
                ]
            };

            const plaintext = JSON.stringify(smsPayload);
            const encrypted = encryptMessage(plaintext, key);
            const decrypted = decryptSms(encrypted, key);

            expect(decrypted).toBe(plaintext);
            const parsed = JSON.parse(decrypted!);
            expect(parsed.notifications).toHaveLength(2);
            expect(parsed.notifications[0].body).toBe('Don\'t forget to call me!');
        });

        it('should handle typical Pushbullet WhatsApp payload', () => {
            const password = 'waPassword';
            const userIden = 'wa_user_54321';
            const key = deriveKey(password, userIden);

            const whatsappPayload = {
                type: 'mirror',
                application_name: 'WhatsApp',
                title: 'John Doe',
                body: 'Hey! Are we still meeting at 5?',
                created: 1640000000,
                package_name: 'com.whatsapp',
            };

            const plaintext = JSON.stringify(whatsappPayload);
            const encrypted = encryptMessage(plaintext, key);
            const decrypted = decryptSms(encrypted, key);

            expect(decrypted).toBe(plaintext);
            const parsed = JSON.parse(decrypted!);
            expect(parsed.application_name).toBe('WhatsApp');
            expect(parsed.title).toBe('John Doe');
        });

        it('should maintain data integrity across format conversions', () => {
            const password = 'integrityPassword';
            const userIden = 'integrityUser';
            const key = deriveKey(password, userIden);

            const data = {
                numbers: [1, 2, 3, 4, 5],
                nested: {
                    deep: {
                        value: 'test'
                    }
                },
                unicode: '测试🔐',
                special: 'chars!@#$%^&*()',
                nullValue: null,
                boolTrue: true,
                boolFalse: false,
            };

            const plaintext = JSON.stringify(data);
            const encrypted = encryptMessage(plaintext, key);
            const decrypted = decryptSms(encrypted, key);

            expect(decrypted).toBe(plaintext);
            expect(JSON.parse(decrypted!)).toEqual(data);
        });
    });
});
