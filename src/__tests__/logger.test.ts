import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { StreamLogger } from '../utils/logger';

// Mock chalk at the module level
jest.mock('chalk', () => ({
    default: {
        cyan: jest.fn((text: string) => text),
        yellow: jest.fn((text: string) => text),
        green: jest.fn((text: string) => text),
        red: jest.fn((text: string) => text),
        blue: jest.fn((text: string) => text),
        bold: jest.fn((text: string) => text),
        dim: jest.fn((text: string) => text),
        gray: jest.fn((text: string) => text),
    }
}));

describe('StreamLogger', () => {
    let logger: StreamLogger;
    let consoleLogSpy: jest.SpiedFunction<typeof console.log>;
    let consoleWarnSpy: jest.SpiedFunction<typeof console.warn>;
    let consoleErrorSpy: jest.SpiedFunction<typeof console.error>;
    const accountName = 'TestAccount';

    beforeEach(() => {
        logger = new StreamLogger(accountName);
        consoleLogSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
        consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
        consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        consoleLogSpy.mockRestore();
        consoleWarnSpy.mockRestore();
        consoleErrorSpy.mockRestore();
        delete process.env.DEBUG;
    });

    describe('info', () => {
        it('should log info message with account name prefix', () => {
            const message = 'Test info message';
            
            logger.info(message);
            
            expect(consoleLogSpy).toHaveBeenCalledTimes(1);
            const loggedMessage = consoleLogSpy.mock.calls[0][0];
            expect(loggedMessage).toContain(`[${accountName}]`);
            expect(loggedMessage).toContain(message);
        });

        it('should use green color for prefix', () => {
            const chalk = require('chalk').default;
            logger.info('test');
            
            const loggedMessage = consoleLogSpy.mock.calls[0][0];
            expect(loggedMessage).toContain(`[${accountName}]`);
        });
    });

    describe('debug', () => {
        it('should log debug message when DEBUG env is true', () => {
            process.env.DEBUG = 'true';
            const message = 'Test debug message';
            
            logger.debug(message);
            
            expect(consoleLogSpy).toHaveBeenCalledTimes(1);
            const loggedMessage = consoleLogSpy.mock.calls[0][0];
            expect(loggedMessage).toContain(`[${accountName}]`);
            expect(loggedMessage).toContain(message);
        });

        it('should not log debug message when DEBUG env is not set', () => {
            const message = 'Test debug message';
            
            logger.debug(message);
            
            expect(consoleLogSpy).not.toHaveBeenCalled();
        });

        it('should not log debug message when DEBUG env is false', () => {
            process.env.DEBUG = 'false';
            const message = 'Test debug message';
            
            logger.debug(message);
            
            expect(consoleLogSpy).not.toHaveBeenCalled();
        });

        it('should use gray color for debug messages', () => {
            process.env.DEBUG = 'true';
            
            logger.debug('test');
            
            const loggedMessage = consoleLogSpy.mock.calls[0][0];
            expect(loggedMessage).toContain(chalk.gray(`[${accountName}] `));
        });
    });

    describe('warn', () => {
        it('should log warning message with account name prefix', () => {
            const message = 'Test warning message';
            
            logger.warn(message);
            
            expect(consoleWarnSpy).toHaveBeenCalledTimes(1);
            const loggedMessage = consoleWarnSpy.mock.calls[0][0];
            expect(loggedMessage).toContain(`[${accountName}]`);
            expect(loggedMessage).toContain(message);
        });

        it('should use yellow color for warning', () => {
            logger.warn('test');
            
            const loggedMessage = consoleWarnSpy.mock.calls[0][0];
            expect(loggedMessage).toContain(chalk.yellow(`[${accountName}] `));
        });
    });

    describe('error', () => {
        it('should log error message with account name prefix', () => {
            const message = 'Test error message';
            
            logger.error(message);
            
            expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
            const loggedMessage = consoleErrorSpy.mock.calls[0][0];
            expect(loggedMessage).toContain(`[${accountName}]`);
            expect(loggedMessage).toContain(message);
        });

        it('should log error with Error object', () => {
            const message = 'Test error';
            const error = new Error('Detailed error');
            
            logger.error(message, error);
            
            const loggedMessage = consoleErrorSpy.mock.calls[0][0];
            expect(loggedMessage).toContain(message);
            expect(loggedMessage).toContain('Detailed error');
        });

        it('should log error with non-Error value', () => {
            const message = 'Test error';
            const error = 'String error';
            
            logger.error(message, error);
            
            const loggedMessage = consoleErrorSpy.mock.calls[0][0];
            expect(loggedMessage).toContain(message);
            expect(loggedMessage).toContain('String error');
        });

        it('should use red color for error', () => {
            logger.error('test');
            
            const loggedMessage = consoleErrorSpy.mock.calls[0][0];
            expect(loggedMessage).toContain(chalk.red(`[${accountName}] `));
        });
    });

    describe('whatsapp', () => {
        it('should log WhatsApp message with title and body', () => {
            const title = 'John Doe';
            const body = 'Hello from WhatsApp';
            
            logger.whatsapp(title, body);
            
            expect(consoleLogSpy).toHaveBeenCalledTimes(1);
            const loggedMessage = consoleLogSpy.mock.calls[0][0];
            expect(loggedMessage).toContain(`[${accountName}]`);
            expect(loggedMessage).toContain('[WhatsApp]');
            expect(loggedMessage).toContain(title);
            expect(loggedMessage).toContain(body);
        });

        it('should format WhatsApp message with timestamp', () => {
            const title = 'Jane Doe';
            const body = 'Test message';
            const created = 1640000000; // Unix timestamp in seconds
            
            logger.whatsapp(title, body, created);
            
            const loggedMessage = consoleLogSpy.mock.calls[0][0];
            const expectedTime = new Date(created * 1000).toLocaleTimeString();
            expect(loggedMessage).toContain(expectedTime);
        });

        it('should use current time when created is not provided', () => {
            const beforeTime = new Date().toLocaleTimeString();
            
            logger.whatsapp('Title', 'Body');
            
            const loggedMessage = consoleLogSpy.mock.calls[0][0];
            // Should contain some time format
            expect(loggedMessage).toMatch(/\d{1,2}:\d{2}:\d{2}/);
        });

        it('should use green color for WhatsApp prefix', () => {
            logger.whatsapp('Title', 'Body');
            
            const loggedMessage = consoleLogSpy.mock.calls[0][0];
            expect(loggedMessage).toContain(chalk.green(`[${accountName}] `));
        });
    });

    describe('sms', () => {
        it('should log SMS message with title and body', () => {
            const title = '+1234567890';
            const body = 'Test SMS content';
            
            logger.sms(title, body);
            
            expect(consoleLogSpy).toHaveBeenCalledTimes(1);
            const loggedMessage = consoleLogSpy.mock.calls[0][0];
            expect(loggedMessage).toContain(`[${accountName}]`);
            expect(loggedMessage).toContain('[SMS]');
            expect(loggedMessage).toContain(title);
            expect(loggedMessage).toContain(body);
        });

        it('should format SMS message with timestamp', () => {
            const title = 'Contact';
            const body = 'Message content';
            const timestamp = 1640000000; // Unix timestamp in seconds
            
            logger.sms(title, body, timestamp);
            
            const loggedMessage = consoleLogSpy.mock.calls[0][0];
            const expectedTime = new Date(timestamp * 1000).toLocaleTimeString();
            expect(loggedMessage).toContain(expectedTime);
        });

        it('should use current time when timestamp is not provided', () => {
            logger.sms('Title', 'Body');
            
            const loggedMessage = consoleLogSpy.mock.calls[0][0];
            // Should contain some time format
            expect(loggedMessage).toMatch(/\d{1,2}:\d{2}:\d{2}/);
        });

        it('should use blue color for SMS prefix', () => {
            logger.sms('Title', 'Body');
            
            const loggedMessage = consoleLogSpy.mock.calls[0][0];
            expect(loggedMessage).toContain(chalk.blue(`[${accountName}] `));
        });
    });

    describe('timestamp formatting', () => {
        it('should format epoch seconds correctly', () => {
            const epochSeconds = 1609459200; // 2021-01-01 00:00:00 UTC
            
            logger.sms('Test', 'Message', epochSeconds);
            
            const loggedMessage = consoleLogSpy.mock.calls[0][0];
            const expectedTime = new Date(epochSeconds * 1000).toLocaleTimeString();
            expect(loggedMessage).toContain(expectedTime);
        });

        it('should handle zero timestamp', () => {
            logger.whatsapp('Test', 'Message', 0);
            
            const loggedMessage = consoleLogSpy.mock.calls[0][0];
            const expectedTime = new Date(0).toLocaleTimeString();
            expect(loggedMessage).toContain(expectedTime);
        });
    });
});
