import { spawn } from 'child_process';
import chalk from 'chalk';
import inquirer from 'inquirer';

// Helper to run command safely without shell execution
function runSpaw(command: string, args: string[], options: any = {}): Promise<string> {
    return new Promise((resolve, reject) => {
        const child = spawn(command, args, options);
        let stdout = '';
        let stderr = '';

        if (child.stdout) {
            child.stdout.on('data', d => { stdout += d.toString(); });
        }
        if (child.stderr) {
            child.stderr.on('data', d => { stderr += d.toString(); });
        }

        child.on('error', reject);
        child.on('close', code => {
            if (code === 0) {
                resolve(stdout.trim());
            } else {
                const err = new Error(`Command failed with code ${code}`);
                (err as any).stderr = stderr;
                reject(err);
            }
        });
    });
}

export async function getEncryptionKey(bwLoginName: string): Promise<string | null> {
    try {
        console.log(chalk.cyan(`[Bitwarden] Checking vault status...`));
        
        let status = 'unknown';
        try {
            const statusJson = await runSpaw('bw', ['status'], { env: process.env });
            const statusObj = JSON.parse(statusJson);
            status = statusObj.status;
        } catch (e) {
            console.warn(chalk.yellow('[Bitwarden] Could not check status. Assuming locked/unauthenticated.'));
        }

        let sessionKey = process.env.BW_SESSION || '';

        if (status === 'locked' || status === 'unauthenticated') {
            console.log(chalk.yellow(`[Bitwarden] Vault is ${status}. Please unlock.`));
            
            const answer = await inquirer.prompt([{
                type: 'password',
                name: 'password',
                message: 'Master Password:',
                mask: '*'
            }]);

            try {
                // Pass password as argument safely
                const session = await runSpaw('bw', ['unlock', answer.password, '--raw'], { 
                    env: process.env 
                });
                
                sessionKey = session;
                console.log(chalk.green('[Bitwarden] Vault unlocked. Session key acquired.'));
                
                console.log(chalk.cyan('[Bitwarden] Syncing vault...'));
                await runSpaw('bw', ['sync'], { env: { ...process.env, BW_SESSION: sessionKey } });

            } catch (unlockError: any) {
                console.error(chalk.red('[Bitwarden] Failed to unlock vault.'));
                if (unlockError.stderr) {
                    console.error(unlockError.stderr);
                }
                return null;
            }
        }

        console.log(chalk.cyan(`[Bitwarden] Fetching item ${bwLoginName}...`));
        
        const env = { ...process.env };
        if (sessionKey) {
            env['BW_SESSION'] = sessionKey;
        }

        try {
            const item = await runSpaw('bw', ['get', 'password', bwLoginName], { env: env });
            if (!item) {
                console.warn(chalk.yellow('[Bitwarden] Item returned empty response.'));
                return null;
            }
            return item;

        } catch (getError: any) {
            console.error(chalk.red(`[Bitwarden] Error fetching item.`));
             if (getError.stderr) {
                console.error(getError.stderr);
            }
            return null;
        }

    } catch (error) {
        console.error(chalk.red(`Error in Bitwarden flow:`), error instanceof Error ? error.message : error);
        return null;
    }
}
