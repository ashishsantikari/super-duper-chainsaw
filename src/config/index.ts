import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

export interface AccountConfig {
    name: string;
    token: string;
    bwLoginName?: string;
}

export interface AppConfig {
    accounts: AccountConfig[];
}

const CONFIG_PATH = path.join(os.homedir(), '.pushbullet-sms.json');

export function loadConfig(): AppConfig {
    if (!fs.existsSync(CONFIG_PATH)) {
        return { accounts: [] };
    }
    try {
        const data = fs.readFileSync(CONFIG_PATH, 'utf-8');
        return JSON.parse(data);
    } catch (error) {
        console.error('Error loading config:', error);
        return { accounts: [] };
    }
}

export function saveConfig(config: AppConfig): void {
    try {
        fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf-8');
    } catch (error) {
        console.error('Error saving config:', error);
    }
}

export function addAccount(account: AccountConfig): void {
    const config = loadConfig();
    const existingIndex = config.accounts.findIndex(a => a.name === account.name);
    if (existingIndex > -1) {
        config.accounts[existingIndex] = account;
    } else {
        config.accounts.push(account);
    }
    saveConfig(config);
}

export function removeAccount(name: string): void {
    const config = loadConfig();
    config.accounts = config.accounts.filter(a => a.name !== name);
    saveConfig(config);
}
