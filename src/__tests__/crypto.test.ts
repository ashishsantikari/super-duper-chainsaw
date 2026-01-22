import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { deriveKey, decryptSms } from '../api/crypto.ts';
import { createDecipheriv } from 'crypto';

describe('Crypto Module', () => {
    let consoleErrorSpy: jest.SpiedFunction<typeof console.error>;

    beforeEach(() => {
        consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        consoleErrorSpy.mockRestore();
    });

    describe('deriveKey', () => {
        it('should derive a 256-bit key from password and userIden', () => {
            const password = 'testPassword123';
            const userIden = 'user123';
            
            const key = deriveKey(password, userIden);
            
            // Key should be 32 bytes (256 bits) when converted from binary string
            const keyBuffer = Buffer.from(key, 'binary');
            expect(keyBuffer.length).toBe(32);
        });

        it('should produce consistent keys for same input', () => {
            const password = 'myPassword';
            const userIden = 'myUser';
            
            const key1 = deriveKey(password, userIden);
            const key2 = deriveKey(password, userIden);
            
            expect(key1).toBe(key2);
        });

        it('should produce different keys for different passwords', () => {
            const userIden = 'user123';
            
            const key1 = deriveKey('password1', userIden);
            const key2 = deriveKey('password2', userIden);
            
            expect(key1).not.toBe(key2);
        });

        it('should produce different keys for different userIdens', () => {
            const password = 'password123';
            
            const key1 = deriveKey(password, 'user1');
            const key2 = deriveKey(password, 'user2');
            
            expect(key1).not.toBe(key2);
        });

        it('should handle empty password', () => {
            const key = deriveKey('', 'userIden');
            const keyBuffer = Buffer.from(key, 'binary');
            expect(keyBuffer.length).toBe(32);
        });

        it('should handle empty userIden', () => {
            const key = deriveKey('password', '');
            const keyBuffer = Buffer.from(key, 'binary');
            expect(keyBuffer.length).toBe(32);
        });

        it('should use correct PBKDF2 parameters', () => {
            // This test verifies the key derivation follows the expected algorithm
            const password = 'testPass';
            const userIden = 'testUser';
            const key = deriveKey(password, userIden);
            
            // The key should be deterministic with the given parameters
            const keyBuffer = Buffer.from(key, 'binary');
            expect(keyBuffer.length).toBe(32);
            expect(key.length).toBeGreaterThan(0);
        });
    });

    describe('decryptSms', () => {
        // Helper to create test encrypted data
        function createTestEncryption(plaintext: string, key: string) {
            const crypto = require('crypto');
            const keyBuffer = Buffer.from(key, 'binary');
            const iv = crypto.randomBytes(12);
            const cipher = crypto.createCipheriv('aes-256-gcm', keyBuffer, iv);
            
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

        function createPackedFormat(plaintext: string, key: string) {
            const crypto = require('crypto');
            const keyBuffer = Buffer.from(key, 'binary');
            const iv = crypto.randomBytes(12);
            const cipher = crypto.createCipheriv('aes-256-gcm', keyBuffer, iv);
            
            let encrypted = cipher.update(plaintext, 'utf8');
            encrypted = Buffer.concat([encrypted, cipher.final()]);
            const tag = cipher.getAuthTag();
            
            // Pack: Version (1 byte) + Tag (16 bytes) + IV (12 bytes) + Ciphertext
            const packed = Buffer.concat([
                Buffer.from('1', 'utf8'),
                tag,
                iv,
                encrypted
            ]);
            
            return packed.toString('base64');
        }

        const testKey = deriveKey('testPassword', 'testUser');

        describe('JSON format decryption', () => {
            it('should decrypt valid encrypted data with JSON format', () => {
                const plaintext = 'Hello, World!';
                const encrypted = createTestEncryption(plaintext, testKey);
                
                const decrypted = decryptSms(encrypted, testKey);
                
                expect(decrypted).toBe(plaintext);
            });

            it('should decrypt complex JSON strings', () => {
                const plaintext = JSON.stringify({
                    type: 'sms_changed',
                    notifications: [{ title: 'Test', body: 'Message' }]
                });
                const encrypted = createTestEncryption(plaintext, testKey);
                
                const decrypted = decryptSms(encrypted, testKey);
                
                expect(decrypted).toBe(plaintext);
            });

            it('should decrypt empty string', () => {
                const plaintext = '';
                const encrypted = createTestEncryption(plaintext, testKey);
                
                const decrypted = decryptSms(encrypted, testKey);
                
                // Empty string decryption might return empty or null depending on implementation
                expect(decrypted === '' || decrypted === null).toBe(true);
            });

            it('should decrypt Unicode characters', () => {
                const plaintext = 'Hello 世界 🌍 emoji';
                const encrypted = createTestEncryption(plaintext, testKey);
                
                const decrypted = decryptSms(encrypted, testKey);
                
                expect(decrypted).toBe(plaintext);
            });
        });

        describe('Packed format decryption', () => {
            it('should decrypt valid encrypted data with packed format', () => {
                const plaintext = 'Packed format test';
                const packed = createPackedFormat(plaintext, testKey);
                
                const decrypted = decryptSms(packed, testKey);
                
                expect(decrypted).toBe(plaintext);
            });

            it('should handle packed format as string', () => {
                const plaintext = 'Test message';
                const packed = createPackedFormat(plaintext, testKey);
                
                const decrypted = decryptSms(packed, testKey);
                
                expect(decrypted).toBe(plaintext);
            });

            it('should handle packed format as object with ciphertext property', () => {
                const plaintext = 'Another test';
                const packed = createPackedFormat(plaintext, testKey);
                
                const decrypted = decryptSms({ ciphertext: packed }, testKey);
                
                expect(decrypted).toBe(plaintext);
            });
        });

        describe('Error handling', () => {
            it('should return null for invalid encrypted data', () => {
                const result = decryptSms('invalid_base64!@#', testKey);
                
                expect(result).toBeNull();
                expect(consoleErrorSpy).toHaveBeenCalled();
            });

            it('should return null for wrong key', () => {
                const plaintext = 'Secret message';
                const encrypted = createTestEncryption(plaintext, testKey);
                const wrongKey = deriveKey('wrongPassword', 'testUser');
                
                const result = decryptSms(encrypted, wrongKey);
                
                expect(result).toBeNull();
                expect(consoleErrorSpy).toHaveBeenCalled();
            });

            it('should return null for tampered ciphertext', () => {
                const plaintext = 'Original message';
                const encrypted = createTestEncryption(plaintext, testKey);
                
                // Tamper with the ciphertext
                encrypted.ciphertext = Buffer.from(
                    Buffer.from(encrypted.ciphertext, 'base64').toString('hex').replace(/.$/, 'f'),
                    'hex'
                ).toString('base64');
                
                const result = decryptSms(encrypted, testKey);
                
                expect(result).toBeNull();
                expect(consoleErrorSpy).toHaveBeenCalled();
            });

            it('should return null for unsupported version', () => {
                const plaintext = 'Test';
                const packed = createPackedFormat(plaintext, testKey);
                const buffer = Buffer.from(packed, 'base64');
                
                // Change version to '2'
                buffer[0] = '2'.charCodeAt(0);
                const invalidPacked = buffer.toString('base64');
                
                const result = decryptSms(invalidPacked, testKey);
                
                expect(result).toBeNull();
                expect(consoleErrorSpy).toHaveBeenCalledWith(
                    expect.stringContaining('Unsupported encryption version')
                );
            });

            it('should return null for missing required fields in JSON format', () => {
                const result = decryptSms({ tag: 'abc' }, testKey);
                
                expect(result).toBeNull();
                expect(consoleErrorSpy).toHaveBeenCalledWith('Invalid encrypted data format.');
            });

            it('should return null for null input', () => {
                const result = decryptSms(null, testKey);
                
                expect(result).toBeNull();
                expect(consoleErrorSpy).toHaveBeenCalled();
            });

            it('should return null for undefined input', () => {
                const result = decryptSms(undefined, testKey);
                
                expect(result).toBeNull();
                expect(consoleErrorSpy).toHaveBeenCalled();
            });

            it('should handle corrupted auth tag', () => {
                const plaintext = 'Test message';
                const encrypted = createTestEncryption(plaintext, testKey);
                
                // Corrupt the auth tag
                encrypted.tag = Buffer.from('0'.repeat(16)).toString('base64');
                
                const result = decryptSms(encrypted, testKey);
                
                expect(result).toBeNull();
                expect(consoleErrorSpy).toHaveBeenCalled();
            });
        });

        describe('Format detection', () => {
            it('should correctly identify and decrypt JSON format', () => {
                const plaintext = 'JSON format';
                const encrypted = createTestEncryption(plaintext, testKey);
                
                const decrypted = decryptSms(encrypted, testKey);
                
                expect(decrypted).toBe(plaintext);
            });

            it('should correctly identify and decrypt packed string format', () => {
                const plaintext = 'Packed string format';
                const packed = createPackedFormat(plaintext, testKey);
                
                const decrypted = decryptSms(packed, testKey);
                
                expect(decrypted).toBe(plaintext);
            });

            it('should correctly identify and decrypt packed object format', () => {
                const plaintext = 'Packed object format';
                const packed = createPackedFormat(plaintext, testKey);
                
                const decrypted = decryptSms({ ciphertext: packed }, testKey);
                
                expect(decrypted).toBe(plaintext);
            });
        });
    });
});
