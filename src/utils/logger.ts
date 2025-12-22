import chalk from 'chalk';

export class StreamLogger {
    private name: string;

    constructor(name: string) {
        this.name = name;
    }

    private getTimestamp(epochSeconds?: number): string {
        return epochSeconds 
            ? new Date(epochSeconds * 1000).toLocaleTimeString() 
            : new Date().toLocaleTimeString();
    }

    private formatPrefix(colorFn: (text: string) => string): string {
        return colorFn(`[${this.name}] `);
    }

    info(message: string) {
        console.log(`${this.formatPrefix(chalk.green)}${message}`);
    }

    debug(message: string) {
        if (process.env.DEBUG === 'true') {
            console.log(`${this.formatPrefix(chalk.gray)}${chalk.gray(message)}`);
        }
    }

    warn(message: string) {
        console.warn(`${this.formatPrefix(chalk.yellow)}${chalk.yellow(message)}`);
    }

    error(message: string, error?: any) {
        const errStr = error instanceof Error ? error.message : String(error);
        console.error(`${this.formatPrefix(chalk.red)}${chalk.red(message)} ${errStr}`);
    }

    whatsapp(title: string, body: string, created?: number) {
        const time = this.getTimestamp(created);
        console.log(
            this.formatPrefix(chalk.green) +
            chalk.dim(`[${time}] `) +
            chalk.bold(`[WhatsApp] ${title}: `) +
            body
        );
    }

    sms(title: string, body: string, timestamp?: number) {
        const time = this.getTimestamp(timestamp);
        console.log(
            this.formatPrefix(chalk.blue) +
            chalk.dim(`[${time}] `) +
            chalk.bold(`[SMS] ${title}: `) +
            body
        );
    }
}
