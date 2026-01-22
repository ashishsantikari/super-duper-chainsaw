import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { PushbulletStream, StreamOptions } from '../api/stream.ts';
import { PushbulletClient } from '../api/pushbullet.ts';
import { getEncryptionKey } from '../api/bitwarden.ts';
import { deriveKey, decryptSms } from '../api/crypto.ts';
import WebSocket from 'ws';

// Mock dependencies
jest.mock('ws');
jest.mock('../api/pushbullet.ts');
jest.mock('../api/bitwarden.ts');
jest.mock('../api/crypto.ts');
jest.mock('chalk', () => ({
    default: {
        cyan: (text: string) => text,
        yellow: (text: string) => text,
        green: (text: string) => text,
        red: (text: string) => text,
        blue: (text: string) => text,
        bold: (text: string) => text,
        dim: (text: string) => text
    }
}));
jest.mock('ora', () => ({
    default: jest.fn(() => ({
        start: jest.fn().mockReturnThis(),
        succeed: jest.fn().mockReturnThis(),
        fail: jest.fn().mockReturnThis(),
        isSpinning: false
    }))
}));

const mockWebSocket = WebSocket as jest.MockedClass<typeof WebSocket>;
const mockPushbulletClient = PushbulletClient as jest.MockedClass<typeof PushbulletClient>;
const mockGetEncryptionKey = getEncryptionKey as jest.MockedFunction<typeof getEncryptionKey>;
const mockDeriveKey = deriveKey as jest.MockedFunction<typeof deriveKey>;
const mockDecryptSms = decryptSms as jest.MockedFunction<typeof decryptSms>;

describe('PushbulletStream', () => {
    let stream: PushbulletStream;
    let mockWsInstance: any;
    let consoleLogSpy: jest.SpiedFunction<typeof console.log>;
    let consoleWarnSpy: jest.SpiedFunction<typeof console.warn>;
    let consoleErrorSpy: jest.SpiedFunction<typeof console.error>;

    const defaultOptions: StreamOptions = {
        name: 'TestAccount',
        token: 'test_token_123'
    };

    beforeEach(() => {
        jest.clearAllMocks();
        jest.useFakeTimers();
        
        consoleLogSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
        consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
        consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

        // Mock WebSocket instance
        mockWsInstance = {
            on: jest.fn(),
            send: jest.fn(),
            close: jest.fn()
        };
        mockWebSocket.mockImplementation(() => mockWsInstance);

        delete process.env.DEBUG;
    });

    afterEach(() => {
        jest.useRealTimers();
        consoleLogSpy.mockRestore();
        consoleWarnSpy.mockRestore();
        consoleErrorSpy.mockRestore();
    });

    describe('constructor', () => {
        it('should create instance with provided options', () => {
            stream = new PushbulletStream(defaultOptions);
            expect(stream).toBeInstanceOf(PushbulletStream);
        });

        it('should create instance with E2E encryption options', () => {
            const optionsWithE2E: StreamOptions = {
                ...defaultOptions,
                bwLoginName: 'bitwarden-login'
            };
            stream = new PushbulletStream(optionsWithE2E);
            expect(stream).toBeInstanceOf(PushbulletStream);
        });
    });

    describe('start', () => {
        it('should fetch user info and start connection', async () => {
            const mockUser = {
                iden: 'user123',
                email: 'test@example.com',
                name: 'Test User'
            };

            const mockGetCurrentUser = jest.fn().mockResolvedValue(mockUser);
            (mockPushbulletClient as any).prototype.getCurrentUser = mockGetCurrentUser;

            stream = new PushbulletStream(defaultOptions);
            await stream.start();

            expect(mockPushbulletClient).toHaveBeenCalledWith(defaultOptions.token);
            expect(mockGetCurrentUser).toHaveBeenCalled();
            expect(mockWebSocket).toHaveBeenCalledWith(
                `wss://stream.pushbullet.com/websocket/${defaultOptions.token}`
            );
        });

        it('should fetch encryption key when bwLoginName is provided', async () => {
            const mockUser = {
                iden: 'user123',
                email: 'test@example.com',
                name: 'Test User'
            };
            const mockPassword = 'encryption-password';
            const mockKey = 'derived-key';

            const mockGetCurrentUser = jest.fn().mockResolvedValue(mockUser);
            (mockPushbulletClient as any).prototype.getCurrentUser = mockGetCurrentUser;
            mockGetEncryptionKey.mockResolvedValue(mockPassword);
            mockDeriveKey.mockReturnValue(mockKey);

            const optionsWithE2E: StreamOptions = {
                ...defaultOptions,
                bwLoginName: 'bw-login'
            };

            stream = new PushbulletStream(optionsWithE2E);
            await stream.start();

            expect(mockGetEncryptionKey).toHaveBeenCalledWith('bw-login');
            expect(mockDeriveKey).toHaveBeenCalledWith(mockPassword, mockUser.iden);
        });

        it('should handle encryption key retrieval failure', async () => {
            const mockUser = {
                iden: 'user123',
                email: 'test@example.com',
                name: 'Test User'
            };

            const mockGetCurrentUser = jest.fn().mockResolvedValue(mockUser);
            (mockPushbulletClient as any).prototype.getCurrentUser = mockGetCurrentUser;
            mockGetEncryptionKey.mockResolvedValue(null);

            const optionsWithE2E: StreamOptions = {
                ...defaultOptions,
                bwLoginName: 'bw-login'
            };

            stream = new PushbulletStream(optionsWithE2E);
            await stream.start();

            expect(consoleWarnSpy).toHaveBeenCalledWith(
                expect.stringContaining('Could not retrieve password')
            );
        });

        it('should handle initialization errors', async () => {
            const mockGetCurrentUser = jest.fn().mockRejectedValue(
                new Error('API Error')
            );
            (mockPushbulletClient as any).prototype.getCurrentUser = mockGetCurrentUser;

            stream = new PushbulletStream(defaultOptions);
            await stream.start();

            expect(consoleErrorSpy).toHaveBeenCalled();
        });
    });

    describe('WebSocket connection', () => {
        beforeEach(async () => {
            const mockUser = {
                iden: 'user123',
                email: 'test@example.com',
                name: 'Test User'
            };
            const mockGetCurrentUser = jest.fn().mockResolvedValue(mockUser);
            (mockPushbulletClient as any).prototype.getCurrentUser = mockGetCurrentUser;
            
            stream = new PushbulletStream(defaultOptions);
            await stream.start();
        });

        it('should handle open event', () => {
            const openHandler = mockWsInstance.on.mock.calls.find(
                (call: any[]) => call[0] === 'open'
            )?.[1];

            expect(openHandler).toBeDefined();
            if (openHandler) {
                openHandler();
                expect(consoleLogSpy).toHaveBeenCalled();
            }
        });

        it('should handle close event and reconnect', () => {
            const closeHandler = mockWsInstance.on.mock.calls.find(
                (call: any[]) => call[0] === 'close'
            )?.[1];

            expect(closeHandler).toBeDefined();
            if (closeHandler) {
                closeHandler(1000, 'Normal closure');
                
                expect(consoleWarnSpy).toHaveBeenCalledWith(
                    expect.stringContaining('Connection closed')
                );
                
                // Fast-forward timer to trigger reconnect
                jest.advanceTimersByTime(5000);
                
                // Should attempt to reconnect
                expect(mockWebSocket).toHaveBeenCalledTimes(2);
            }
        });

        it('should handle error event', () => {
            const errorHandler = mockWsInstance.on.mock.calls.find(
                (call: any[]) => call[0] === 'error'
            )?.[1];

            expect(errorHandler).toBeDefined();
            if (errorHandler) {
                const testError = new Error('Connection error');
                errorHandler(testError);
                expect(consoleErrorSpy).toHaveBeenCalled();
            }
        });
    });

    describe('message handling', () => {
        beforeEach(async () => {
            const mockUser = {
                iden: 'user123',
                email: 'test@example.com',
                name: 'Test User'
            };
            const mockGetCurrentUser = jest.fn().mockResolvedValue(mockUser);
            (mockPushbulletClient as any).prototype.getCurrentUser = mockGetCurrentUser;
            
            stream = new PushbulletStream(defaultOptions);
            await stream.start();
        });

        function getMessageHandler(): Function {
            return mockWsInstance.on.mock.calls.find(
                (call: any[]) => call[0] === 'message'
            )?.[1];
        }

        it('should handle nop messages', () => {
            const messageHandler = getMessageHandler();
            const nopMessage = JSON.stringify({ type: 'nop' });

            messageHandler(nopMessage);

            // Should log debug message if DEBUG is enabled
            process.env.DEBUG = 'true';
            messageHandler(nopMessage);
        });

        it('should handle tickle messages', () => {
            const messageHandler = getMessageHandler();
            const tickleMessage = JSON.stringify({ type: 'tickle', subtype: 'push' });

            messageHandler(tickleMessage);

            // Should handle without errors
            expect(consoleErrorSpy).not.toHaveBeenCalled();
        });

        it('should handle WhatsApp mirror messages', () => {
            const messageHandler = getMessageHandler();
            const whatsappMessage = JSON.stringify({
                type: 'push',
                push: {
                    type: 'mirror',
                    application_name: 'WhatsApp',
                    title: 'John Doe',
                    body: 'Hello from WhatsApp',
                    created: 1640000000
                }
            });

            messageHandler(whatsappMessage);

            expect(consoleLogSpy).toHaveBeenCalled();
        });

        it('should handle SMS changed messages', () => {
            const messageHandler = getMessageHandler();
            const smsMessage = JSON.stringify({
                type: 'push',
                push: {
                    type: 'sms_changed',
                    notifications: [
                        {
                            title: '+1234567890',
                            body: 'Test SMS',
                            timestamp: 1640000000
                        }
                    ]
                }
            });

            messageHandler(smsMessage);

            expect(consoleLogSpy).toHaveBeenCalled();
        });

        it('should handle SMS changed with multiple notifications', () => {
            const messageHandler = getMessageHandler();
            const smsMessage = JSON.stringify({
                type: 'push',
                push: {
                    type: 'sms_changed',
                    notifications: [
                        {
                            title: 'Contact 1',
                            body: 'Message 1',
                            timestamp: 1640000000
                        },
                        {
                            title: 'Contact 2',
                            body: 'Message 2',
                            timestamp: 1640000001
                        }
                    ]
                }
            });

            messageHandler(smsMessage);

            // Should log both messages
            expect(consoleLogSpy).toHaveBeenCalledTimes(2);
        });

        it('should handle encrypted messages when encryption key is available', async () => {
            // Setup with encryption
            const mockUser = { iden: 'user123', email: 'test@example.com', name: 'Test' };
            const mockPassword = 'password';
            const mockKey = 'encryption-key';
            const mockGetCurrentUser = jest.fn().mockResolvedValue(mockUser);
            (mockPushbulletClient as any).prototype.getCurrentUser = mockGetCurrentUser
            mockPushbulletClient.prototype.getCurrentUser = jest.fn().mockResolvedValue(mockUser);
            mockGetEncryptionKey.mockResolvedValue(mockPassword);
            mockDeriveKey.mockReturnValue(mockKey);

            const encryptedStream = new PushbulletStream({
                ...defaultOptions,
                bwLoginName: 'bw-login'
            });
            await encryptedStream.start();

            const messageHandler = mockWsInstance.on.mock.calls.find(
                (call: any[]) => call[0] === 'message'
            )?.[1];

            const decryptedPayload = {
                type: 'sms_changed',
                notifications: [{
                    title: 'Decrypted',
                    body: 'Secret message',
                    timestamp: 1640000000
                }]
            };

            mockDecryptSms.mockReturnValue(JSON.stringify(decryptedPayload));

            const encryptedMessage = JSON.stringify({
                type: 'push',
                push: {
                    encrypted: true,
                    ciphertext: 'encrypted_data'
                }
            });

            messageHandler(encryptedMessage);

            expect(mockDecryptSms).toHaveBeenCalled();
            expect(consoleLogSpy).toHaveBeenCalled();
        });

        it('should warn when encrypted message received without encryption key', () => {
            const messageHandler = getMessageHandler();
            const encryptedMessage = JSON.stringify({
                type: 'push',
                push: {
                    encrypted: true,
                    ciphertext: 'encrypted_data'
                }
            });

            messageHandler(encryptedMessage);

            expect(consoleWarnSpy).toHaveBeenCalledWith(
                expect.stringContaining('Received encrypted content')
            );
        });

        it('should handle decryption failure', async () => {
            // Setup with encryption
            const mockUser = { iden: 'user123', email: 'test@example.com', name: 'Test' };
            const mockPassword = 'password';
            const mockKey = 'encryption-key';
            const mockGetCurrentUser = jest.fn().mockResolvedValue(mockUser);
            (mockPushbulletClient as any).prototype.getCurrentUser = mockGetCurrentUser
            mockPushbulletClient.prototype.getCurrentUser = jest.fn().mockResolvedValue(mockUser);
            mockGetEncryptionKey.mockResolvedValue(mockPassword);
            mockDeriveKey.mockReturnValue(mockKey);

            const encryptedStream = new PushbulletStream({
                ...defaultOptions,
                bwLoginName: 'bw-login'
            });
            await encryptedStream.start();

            const messageHandler = mockWsInstance.on.mock.calls.find(
                (call: any[]) => call[0] === 'message'
            )?.[1];

            mockDecryptSms.mockReturnValue(null);

            const encryptedMessage = JSON.stringify({
                type: 'push',
                push: {
                    encrypted: true,
                    ciphertext: 'bad_encrypted_data'
                }
            });

            messageHandler(encryptedMessage);

            expect(consoleErrorSpy).toHaveBeenCalledWith(
                expect.stringContaining('Decryption failed')
            );
        });

        it('should handle invalid JSON in message', () => {
            const messageHandler = getMessageHandler();
            messageHandler('invalid json {');

            expect(consoleErrorSpy).toHaveBeenCalled();
        });

        it('should handle unknown message types', () => {
            const messageHandler = getMessageHandler();
            const unknownMessage = JSON.stringify({
                type: 'unknown_type',
                data: 'something'
            });

            process.env.DEBUG = 'true';
            messageHandler(unknownMessage);

            // Should not throw error
            expect(consoleErrorSpy).not.toHaveBeenCalledWith(
                expect.stringContaining('Failed to parse')
            );
        });

        it('should log raw messages when DEBUG is enabled', () => {
            process.env.DEBUG = 'true';
            
            const messageHandler = getMessageHandler();
            const testMessage = JSON.stringify({ type: 'nop' });

            messageHandler(testMessage);

            expect(consoleLogSpy).toHaveBeenCalledWith(
                expect.stringContaining('Raw message')
            );
        });
    });
});
