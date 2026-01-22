import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { getEncryptionKey } from '../api/bitwarden.ts';
import { spawn } from 'child_process';
import inquirer from 'inquirer';
import chalk from 'chalk';

// Mock child_process spawn
jest.mock('child_process');
const mockSpawn = spawn as jest.MockedFunction<typeof spawn>;

// Mock inquirer
jest.mock('inquirer');
const mockInquirer = inquirer as jest.Mocked<typeof inquirer>;

// Mock chalk
jest.mock('chalk', () => ({
    default: {
        cyan: (text: string) => text,
        yellow: (text: string) => text,
        green: (text: string) => text,
        red: (text: string) => text
    }
}));

describe('Bitwarden Module', () => {
    let consoleLogSpy: jest.SpiedFunction<typeof console.log>;
    let consoleWarnSpy: jest.SpiedFunction<typeof console.warn>;
    let consoleErrorSpy: jest.SpiedFunction<typeof console.error>;

    beforeEach(() => {
        jest.clearAllMocks();
        consoleLogSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
        consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
        consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
        delete process.env.BW_SESSION;
    });

    afterEach(() => {
        consoleLogSpy.mockRestore();
        consoleWarnSpy.mockRestore();
        consoleErrorSpy.mockRestore();
        delete process.env.BW_SESSION;
    });

    // Helper to create mock spawn
    function createMockSpawnProcess(stdout: string = '', stderr: string = '', exitCode: number = 0) {
        const mockProcess = {
            stdout: {
                on: jest.fn((event: string, handler: Function) => {
                    if (event === 'data' && stdout) {
                        handler(Buffer.from(stdout));
                    }
                })
            },
            stderr: {
                on: jest.fn((event: string, handler: Function) => {
                    if (event === 'data' && stderr) {
                        handler(Buffer.from(stderr));
                    }
                })
            },
            on: jest.fn((event: string, handler: Function) => {
                if (event === 'close') {
                    handler(exitCode);
                }
            })
        };
        return mockProcess as any;
    }

    describe('getEncryptionKey', () => {
        describe('when vault is unlocked', () => {
            it('should fetch password when vault is already unlocked', async () => {
                const bwLoginName = 'test-login';
                const expectedPassword = 'myEncryptionPassword';

                // Mock status check - unlocked
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess(JSON.stringify({ status: 'unlocked' }))
                );

                // Mock get password
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess(expectedPassword)
                );

                const result = await getEncryptionKey(bwLoginName);

                expect(result).toBe(expectedPassword);
                expect(mockSpawn).toHaveBeenCalledTimes(2);
                expect(mockSpawn).toHaveBeenNthCalledWith(1, 'bw', ['status'], expect.any(Object));
                expect(mockSpawn).toHaveBeenNthCalledWith(2, 'bw', ['get', 'password', bwLoginName], expect.any(Object));
            });

            it('should use existing BW_SESSION environment variable', async () => {
                const bwLoginName = 'test-login';
                const expectedPassword = 'password123';
                const sessionKey = 'existing-session-key';

                process.env.BW_SESSION = sessionKey;

                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess(JSON.stringify({ status: 'unlocked' }))
                );

                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess(expectedPassword)
                );

                const result = await getEncryptionKey(bwLoginName);

                expect(result).toBe(expectedPassword);
                expect(mockSpawn).toHaveBeenNthCalledWith(
                    2,
                    'bw',
                    ['get', 'password', bwLoginName],
                    expect.objectContaining({
                        env: expect.objectContaining({
                            BW_SESSION: sessionKey
                        })
                    })
                );
            });
        });

        describe('when vault is locked', () => {
            it('should unlock vault and fetch password', async () => {
                const bwLoginName = 'test-login';
                const masterPassword = 'masterPass123';
                const sessionKey = 'new-session-key';
                const expectedPassword = 'encryptionPassword';

                // Mock status check - locked
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess(JSON.stringify({ status: 'locked' }))
                );

                // Mock inquirer prompt
                (mockInquirer.prompt as jest.MockedFunction<typeof inquirer.prompt>).mockResolvedValue({
                    password: masterPassword
                } as any);

                // Mock unlock command
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess(sessionKey)
                );

                // Mock sync command
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess('')
                );

                // Mock get password
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess(expectedPassword)
                );

                const result = await getEncryptionKey(bwLoginName);

                expect(result).toBe(expectedPassword);
                expect(mockInquirer.prompt).toHaveBeenCalled();
                expect(mockSpawn).toHaveBeenCalledWith('bw', ['unlock', masterPassword, '--raw'], expect.any(Object));
                expect(mockSpawn).toHaveBeenCalledWith('bw', ['sync'], expect.objectContaining({
                    env: expect.objectContaining({ BW_SESSION: sessionKey })
                }));
            });

            it('should return null if unlock fails', async () => {
                const bwLoginName = 'test-login';
                const masterPassword = 'wrongPassword';

                // Mock status check - locked
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess(JSON.stringify({ status: 'locked' }))
                );

                // Mock inquirer prompt
                (mockInquirer.prompt as jest.MockedFunction<typeof inquirer.prompt>).mockResolvedValue({
                    password: masterPassword
                } as any);

                // Mock unlock command failure
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess('', 'Invalid credentials', 1)
                );

                const result = await getEncryptionKey(bwLoginName);

                expect(result).toBeNull();
                expect(consoleErrorSpy).toHaveBeenCalledWith(
                    expect.stringContaining('Failed to unlock vault')
                );
            });
        });

        describe('when vault is unauthenticated', () => {
            it('should prompt for password and unlock vault', async () => {
                const bwLoginName = 'test-login';
                const masterPassword = 'masterPass';
                const sessionKey = 'session-key-123';
                const expectedPassword = 'encryption-key';

                // Mock status check - unauthenticated
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess(JSON.stringify({ status: 'unauthenticated' }))
                );

                // Mock inquirer prompt
                (mockInquirer.prompt as jest.MockedFunction<typeof inquirer.prompt>).mockResolvedValue({
                    password: masterPassword
                } as any);

                // Mock unlock
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess(sessionKey)
                );

                // Mock sync
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess('')
                );

                // Mock get password
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess(expectedPassword)
                );

                const result = await getEncryptionKey(bwLoginName);

                expect(result).toBe(expectedPassword);
            });
        });

        describe('error handling', () => {
            it('should handle status check failure gracefully', async () => {
                const bwLoginName = 'test-login';
                const masterPassword = 'pass123';
                const sessionKey = 'session';
                const expectedPassword = 'password';

                // Mock status check failure
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess('', 'Error checking status', 1)
                );

                // Mock inquirer prompt (will be shown since status is unknown)
                (mockInquirer.prompt as jest.MockedFunction<typeof inquirer.prompt>).mockResolvedValue({
                    password: masterPassword
                } as any);

                // Mock unlock
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess(sessionKey)
                );

                // Mock sync
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess('')
                );

                // Mock get password
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess(expectedPassword)
                );

                const result = await getEncryptionKey(bwLoginName);

                expect(consoleWarnSpy).toHaveBeenCalledWith(
                    expect.stringContaining('Could not check status')
                );
                expect(result).toBe(expectedPassword);
            });

            it('should return null if get password fails', async () => {
                const bwLoginName = 'non-existent-login';

                // Mock status check - unlocked
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess(JSON.stringify({ status: 'unlocked' }))
                );

                // Mock get password failure
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess('', 'Item not found', 1)
                );

                const result = await getEncryptionKey(bwLoginName);

                expect(result).toBeNull();
                expect(consoleErrorSpy).toHaveBeenCalledWith(
                    expect.stringContaining('Error fetching item')
                );
            });

            it('should return null if get password returns empty', async () => {
                const bwLoginName = 'test-login';

                // Mock status check - unlocked
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess(JSON.stringify({ status: 'unlocked' }))
                );

                // Mock get password returns empty
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess('')
                );

                const result = await getEncryptionKey(bwLoginName);

                expect(result).toBeNull();
                expect(consoleWarnSpy).toHaveBeenCalledWith(
                    expect.stringContaining('Item returned empty response')
                );
            });

            it('should handle unexpected errors', async () => {
                const bwLoginName = 'test-login';

                // Mock spawn to throw error
                mockSpawn.mockImplementation(() => {
                    throw new Error('Unexpected spawn error');
                });

                const result = await getEncryptionKey(bwLoginName);

                expect(result).toBeNull();
                expect(consoleErrorSpy).toHaveBeenCalled();
            });
        });

        describe('sync operation', () => {
            it('should sync vault after unlocking', async () => {
                const bwLoginName = 'test-login';
                const masterPassword = 'pass';
                const sessionKey = 'session-xyz';
                const expectedPassword = 'pwd';

                // Mock status - locked
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess(JSON.stringify({ status: 'locked' }))
                );

                // Mock prompt
                (mockInquirer.prompt as jest.MockedFunction<typeof inquirer.prompt>).mockResolvedValue({
                    password: masterPassword
                } as any);

                // Mock unlock
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess(sessionKey)
                );

                // Mock sync
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess('Syncing complete.')
                );

                // Mock get password
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess(expectedPassword)
                );

                await getEncryptionKey(bwLoginName);

                expect(mockSpawn).toHaveBeenCalledWith(
                    'bw',
                    ['sync'],
                    expect.objectContaining({
                        env: expect.objectContaining({ BW_SESSION: sessionKey })
                    })
                );
                expect(consoleLogSpy).toHaveBeenCalledWith(
                    expect.stringContaining('Syncing vault')
                );
            });
        });

        describe('inquirer prompt', () => {
            it('should prompt for master password with correct configuration', async () => {
                const bwLoginName = 'test';
                const masterPassword = 'master-password';
                const sessionKey = 'session';
                const expectedPassword = 'pass';

                // Mock status - locked
                mockSpawn.mockReturnValueOnce(
                    createMockSpawnProcess(JSON.stringify({ status: 'locked' }))
                );

                // Mock prompt
                (mockInquirer.prompt as jest.MockedFunction<typeof inquirer.prompt>).mockResolvedValue({
                    password: masterPassword
                } as any);

                // Mock unlock, sync, get
                mockSpawn.mockReturnValueOnce(createMockSpawnProcess(sessionKey));
                mockSpawn.mockReturnValueOnce(createMockSpawnProcess(''));
                mockSpawn.mockReturnValueOnce(createMockSpawnProcess(expectedPassword));

                await getEncryptionKey(bwLoginName);

                expect(mockInquirer.prompt).toHaveBeenCalledWith([{
                    type: 'password',
                    name: 'password',
                    message: 'Master Password:',
                    mask: '*'
                }]);
            });
        });
    });
});
