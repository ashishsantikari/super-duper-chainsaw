import { Command } from 'commander';
import { addAccount, removeAccount, loadConfig } from './config/index.ts';
import { PushbulletStream } from './api/stream.ts';
import chalk from 'chalk';
import ora from 'ora';
import inquirer from 'inquirer';

const program = new Command();

program
    .name('pbsms')
    .description('View SMSes from multiple Pushbullet accounts')
    .version('1.0.0');

program
    .command('add')
    .description('Add a Pushbullet account')
    .argument('[name]', 'Short name for the account')
    .argument('[token]', 'Pushbullet Access Token')
    .argument('[bw_login_name]', 'Bitwarden login name for E2E encryption password')
    .action(async (name, token, bw_login_name) => {
        let answers = { name, token, bwLoginName: bw_login_name };

        if (!name || !token) {
            const questions = [];
            if (!name) {
                questions.push({
                    type: 'input',
                    name: 'name',
                    message: 'Enter a short name for this account:',
                    validate: (input: string) => input.length > 0 ? true : 'Name is required'
                });
            }
            if (!token) {
                 questions.push({
                    type: 'input',
                    name: 'token',
                    message: 'Enter Pushbullet Access Token:',
                    validate: (input: string) => input.length > 0 ? true : 'Token is required'
                });
            }
            if (!bw_login_name) {
                 questions.push({
                    type: 'input',
                    name: 'bwLoginName',
                    message: 'Enter Bitwarden Login Name (optional, for E2E encryption):',
                });
            }

            const promptAnswers = await inquirer.prompt(questions);
            answers = { ...answers, ...promptAnswers };
            
            // If the user didn't provide bwLoginName in args but provided in prompt (or left it empty)
            if (!bw_login_name && promptAnswers.bwLoginName) {
                answers.bwLoginName = promptAnswers.bwLoginName;
            }
        }
        
        if (answers.name && answers.token) {
             addAccount({ name: answers.name, token: answers.token, bwLoginName: answers.bwLoginName || undefined });
             console.log(chalk.green(`Account '${answers.name}' added successfully.`));
        } else {
             console.log(chalk.red('Account addition cancelled or incomplete.'));
        }
    });

program
    .command('remove')
    .description('Remove a Pushbullet account')
    .argument('<name>', 'Name of the account to remove')
    .action((name) => {
        removeAccount(name);
        console.log(chalk.yellow(`Account '${name}' removed.`));
    });

program
    .command('list')
    .description('List all configured accounts')
    .action(() => {
        const config = loadConfig();
        if (config.accounts.length === 0) {
            console.log('No accounts configured.');
            return;
        }
        console.log(chalk.bold('Configured Accounts:'));
        config.accounts.forEach(acc => {
            console.log(`- ${chalk.blue(acc.name)} (Token: ${acc.token.substring(0, 4)}...${acc.token.substring(acc.token.length - 4)}${acc.bwLoginName ? `, BW: ${acc.bwLoginName}` : ''})`);
        });
    });

program
    .command('watch')
    .description('Start monitoring all accounts for SMS events')
    .action(async () => {
        const config = loadConfig();
        if (config.accounts.length === 0) {
            console.log(chalk.red('No accounts configured. Use "add" command first.'));
            return;
        }

        console.log(chalk.cyan('Starting monitor for all accounts... Press Ctrl+C to stop.\n'));

        const streams = config.accounts.map(acc => new PushbulletStream(acc));
        
        for (const stream of streams) {
            await stream.start();
        }
    });

program.parse();
