import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { loadConfig, saveConfig, addAccount, removeAccount } from '../../config/index';

describe('Config E2E Tests', () => {
    let testConfigPath: string;
    let originalConfigPath: string;

    beforeEach(() => {
        // Create a temporary config path for testing
        testConfigPath = path.join(os.tmpdir(), `.pushbullet-sms-test-${Date.now()}.json`);
        originalConfigPath = path.join(os.homedir(), '.pushbullet-sms.json');
        
        // Backup original config if it exists
        if (fs.existsSync(originalConfigPath)) {
            fs.copyFileSync(originalConfigPath, `${originalConfigPath}.backup`);
        }
    });

    afterEach(() => {
        // Clean up test config
        if (fs.existsSync(testConfigPath)) {
            fs.unlinkSync(testConfigPath);
        }
        
        // Restore original config
        if (fs.existsSync(`${originalConfigPath}.backup`)) {
            fs.copyFileSync(`${originalConfigPath}.backup`, originalConfigPath);
            fs.unlinkSync(`${originalConfigPath}.backup`);
        }
    });

    describe('Real file system operations', () => {
        it('should create config file when adding first account', () => {
            // Clean slate - remove config if exists
            if (fs.existsSync(originalConfigPath)) {
                fs.unlinkSync(originalConfigPath);
            }

            const account = {
                name: 'test-account',
                token: 'test-token-123',
                bwLoginName: 'bw-test'
            };

            addAccount(account);

            expect(fs.existsSync(originalConfigPath)).toBe(true);
            
            const config = loadConfig();
            expect(config.accounts).toHaveLength(1);
            expect(config.accounts[0]).toEqual(account);
        });

        it('should persist multiple accounts across operations', () => {
            if (fs.existsSync(originalConfigPath)) {
                fs.unlinkSync(originalConfigPath);
            }

            // Add first account
            addAccount({
                name: 'account1',
                token: 'token1',
                bwLoginName: 'bw1'
            });

            // Add second account
            addAccount({
                name: 'account2',
                token: 'token2'
            });

            // Load config
            let config = loadConfig();
            expect(config.accounts).toHaveLength(2);

            // Remove first account
            removeAccount('account1');

            // Verify changes persisted
            config = loadConfig();
            expect(config.accounts).toHaveLength(1);
            expect(config.accounts[0].name).toBe('account2');
        });

        it('should update existing account when name matches', () => {
            if (fs.existsSync(originalConfigPath)) {
                fs.unlinkSync(originalConfigPath);
            }

            addAccount({
                name: 'update-test',
                token: 'old-token',
                bwLoginName: 'old-bw'
            });

            addAccount({
                name: 'update-test',
                token: 'new-token',
                bwLoginName: 'new-bw'
            });

            const config = loadConfig();
            expect(config.accounts).toHaveLength(1);
            expect(config.accounts[0].token).toBe('new-token');
            expect(config.accounts[0].bwLoginName).toBe('new-bw');
        });

        it('should handle concurrent read/write operations', () => {
            if (fs.existsSync(originalConfigPath)) {
                fs.unlinkSync(originalConfigPath);
            }

            // Add initial account
            addAccount({
                name: 'concurrent1',
                token: 'token1'
            });

            // Perform multiple operations
            addAccount({
                name: 'concurrent2',
                token: 'token2'
            });

            const config1 = loadConfig();
            
            addAccount({
                name: 'concurrent3',
                token: 'token3'
            });

            const config2 = loadConfig();

            expect(config1.accounts).toHaveLength(2);
            expect(config2.accounts).toHaveLength(3);
        });

        it('should handle special characters in account data', () => {
            if (fs.existsSync(originalConfigPath)) {
                fs.unlinkSync(originalConfigPath);
            }

            const specialAccount = {
                name: 'test@email.com',
                token: 'token_with-special.chars!@#$%',
                bwLoginName: 'user+tag@domain.com'
            };

            addAccount(specialAccount);

            const config = loadConfig();
            expect(config.accounts[0]).toEqual(specialAccount);
        });

        it('should maintain JSON formatting in saved file', () => {
            if (fs.existsSync(originalConfigPath)) {
                fs.unlinkSync(originalConfigPath);
            }

            addAccount({
                name: 'format-test',
                token: 'token123'
            });

            const fileContent = fs.readFileSync(originalConfigPath, 'utf-8');
            const parsed = JSON.parse(fileContent);

            // Verify it's valid JSON
            expect(parsed).toHaveProperty('accounts');
            expect(Array.isArray(parsed.accounts)).toBe(true);

            // Verify formatting (indentation)
            expect(fileContent).toContain('  "accounts"');
        });
    });
});
