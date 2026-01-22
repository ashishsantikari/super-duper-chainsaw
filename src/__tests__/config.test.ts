import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { loadConfig, saveConfig, addAccount, removeAccount, AccountConfig, AppConfig } from '../config/index.ts';

// Mock fs module
jest.mock('fs');
const mockFs = fs as jest.Mocked<typeof fs>;

describe('Config Module', () => {
    const mockConfigPath = path.join(os.homedir(), '.pushbullet-sms.json');
    let consoleErrorSpy: jest.SpiedFunction<typeof console.error>;

    beforeEach(() => {
        jest.clearAllMocks();
        consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        consoleErrorSpy.mockRestore();
    });

    describe('loadConfig', () => {
        it('should return empty accounts array when config file does not exist', () => {
            mockFs.existsSync.mockReturnValue(false);
            
            const config = loadConfig();
            
            expect(config).toEqual({ accounts: [] });
            expect(mockFs.existsSync).toHaveBeenCalledWith(mockConfigPath);
        });

        it('should load and parse config file when it exists', () => {
            const mockConfig: AppConfig = {
                accounts: [
                    { name: 'test1', token: 'token1', bwLoginName: 'bw1' },
                    { name: 'test2', token: 'token2' }
                ]
            };

            mockFs.existsSync.mockReturnValue(true);
            mockFs.readFileSync.mockReturnValue(JSON.stringify(mockConfig));
            
            const config = loadConfig();
            
            expect(config).toEqual(mockConfig);
            expect(mockFs.readFileSync).toHaveBeenCalledWith(mockConfigPath, 'utf-8');
        });

        it('should return empty accounts array and log error on parse failure', () => {
            mockFs.existsSync.mockReturnValue(true);
            mockFs.readFileSync.mockReturnValue('invalid json');
            
            const config = loadConfig();
            
            expect(config).toEqual({ accounts: [] });
            expect(consoleErrorSpy).toHaveBeenCalled();
        });

        it('should handle read error gracefully', () => {
            mockFs.existsSync.mockReturnValue(true);
            mockFs.readFileSync.mockImplementation(() => {
                throw new Error('Read error');
            });
            
            const config = loadConfig();
            
            expect(config).toEqual({ accounts: [] });
            expect(consoleErrorSpy).toHaveBeenCalledWith('Error loading config:', expect.any(Error));
        });
    });

    describe('saveConfig', () => {
        it('should save config to file with proper formatting', () => {
            const config: AppConfig = {
                accounts: [
                    { name: 'test', token: 'token123' }
                ]
            };

            saveConfig(config);
            
            expect(mockFs.writeFileSync).toHaveBeenCalledWith(
                mockConfigPath,
                JSON.stringify(config, null, 2),
                'utf-8'
            );
        });

        it('should handle write error gracefully', () => {
            mockFs.writeFileSync.mockImplementation(() => {
                throw new Error('Write error');
            });

            const config: AppConfig = { accounts: [] };
            
            saveConfig(config);
            
            expect(consoleErrorSpy).toHaveBeenCalledWith('Error saving config:', expect.any(Error));
        });
    });

    describe('addAccount', () => {
        it('should add new account to empty config', () => {
            mockFs.existsSync.mockReturnValue(false);
            
            const account: AccountConfig = {
                name: 'newAccount',
                token: 'newToken',
                bwLoginName: 'bwLogin'
            };

            addAccount(account);
            
            expect(mockFs.writeFileSync).toHaveBeenCalledWith(
                mockConfigPath,
                expect.stringContaining('"name": "newAccount"'),
                'utf-8'
            );
        });

        it('should add new account to existing config', () => {
            const existingConfig: AppConfig = {
                accounts: [
                    { name: 'existing', token: 'existingToken' }
                ]
            };

            mockFs.existsSync.mockReturnValue(true);
            mockFs.readFileSync.mockReturnValue(JSON.stringify(existingConfig));
            
            const newAccount: AccountConfig = {
                name: 'newAccount',
                token: 'newToken'
            };

            addAccount(newAccount);
            
            const savedConfig = JSON.parse(
                (mockFs.writeFileSync as jest.MockedFunction<typeof fs.writeFileSync>).mock.calls[0][1] as string
            );
            
            expect(savedConfig.accounts).toHaveLength(2);
            expect(savedConfig.accounts[1]).toEqual(newAccount);
        });

        it('should update existing account with same name', () => {
            const existingConfig: AppConfig = {
                accounts: [
                    { name: 'test', token: 'oldToken', bwLoginName: 'oldBw' }
                ]
            };

            mockFs.existsSync.mockReturnValue(true);
            mockFs.readFileSync.mockReturnValue(JSON.stringify(existingConfig));
            
            const updatedAccount: AccountConfig = {
                name: 'test',
                token: 'newToken',
                bwLoginName: 'newBw'
            };

            addAccount(updatedAccount);
            
            const savedConfig = JSON.parse(
                (mockFs.writeFileSync as jest.MockedFunction<typeof fs.writeFileSync>).mock.calls[0][1] as string
            );
            
            expect(savedConfig.accounts).toHaveLength(1);
            expect(savedConfig.accounts[0]).toEqual(updatedAccount);
        });

        it('should handle account without bwLoginName', () => {
            mockFs.existsSync.mockReturnValue(false);
            
            const account: AccountConfig = {
                name: 'simpleAccount',
                token: 'simpleToken'
            };

            addAccount(account);
            
            const savedConfig = JSON.parse(
                (mockFs.writeFileSync as jest.MockedFunction<typeof fs.writeFileSync>).mock.calls[0][1] as string
            );
            
            expect(savedConfig.accounts[0]).toEqual(account);
            expect(savedConfig.accounts[0].bwLoginName).toBeUndefined();
        });
    });

    describe('removeAccount', () => {
        it('should remove account by name', () => {
            const existingConfig: AppConfig = {
                accounts: [
                    { name: 'account1', token: 'token1' },
                    { name: 'account2', token: 'token2' },
                    { name: 'account3', token: 'token3' }
                ]
            };

            mockFs.existsSync.mockReturnValue(true);
            mockFs.readFileSync.mockReturnValue(JSON.stringify(existingConfig));
            
            removeAccount('account2');
            
            const savedConfig = JSON.parse(
                (mockFs.writeFileSync as jest.MockedFunction<typeof fs.writeFileSync>).mock.calls[0][1] as string
            );
            
            expect(savedConfig.accounts).toHaveLength(2);
            expect(savedConfig.accounts.find((a: AccountConfig) => a.name === 'account2')).toBeUndefined();
            expect(savedConfig.accounts.map((a: AccountConfig) => a.name)).toEqual(['account1', 'account3']);
        });

        it('should handle removing non-existent account', () => {
            const existingConfig: AppConfig = {
                accounts: [
                    { name: 'account1', token: 'token1' }
                ]
            };

            mockFs.existsSync.mockReturnValue(true);
            mockFs.readFileSync.mockReturnValue(JSON.stringify(existingConfig));
            
            removeAccount('nonExistent');
            
            const savedConfig = JSON.parse(
                (mockFs.writeFileSync as jest.MockedFunction<typeof fs.writeFileSync>).mock.calls[0][1] as string
            );
            
            expect(savedConfig.accounts).toHaveLength(1);
            expect(savedConfig.accounts[0].name).toBe('account1');
        });

        it('should handle removing from empty config', () => {
            mockFs.existsSync.mockReturnValue(false);
            
            removeAccount('anyAccount');
            
            const savedConfig = JSON.parse(
                (mockFs.writeFileSync as jest.MockedFunction<typeof fs.writeFileSync>).mock.calls[0][1] as string
            );
            
            expect(savedConfig.accounts).toHaveLength(0);
        });
    });
});
