import { pbkdf2Sync, createDecipheriv } from 'crypto';

export interface DecryptionParams {
    key: string; // The derived key (binary string or buffer)
    cipherText: string; // The "ciphertext" from Pushbullet
}

/**
 * Derives the 256-bit AES key from a password and user iden.
 * Pushbullet uses PBKDF2 with HMAC-SHA256, 30,000 iterations.
 */
export function deriveKey(password: string, userIden: string): string {
    const salt = userIden;
    const iterations = 30000;
    const keyLength = 32; // 256 bits
    const digest = 'sha256';

    const derivedKey = pbkdf2Sync(
        password,
        salt,
        iterations,
        keyLength,
        digest
    );

    // Return as binary string to maintain compatibility with existing flow types, 
    // or better yet, return Buffer. But existing code might expect string. 
    // Let's stick to Buffer internally but return string if needed? 
    // Actually, createDecipheriv accepts Buffer. Let's return the Buffer as a string 'binary' 
    // or just change the return type to Buffer likely, but let's check callers.
    // Callers in stream.ts assign to `this.encryptionKey` which is string | null.
    // Changing to binary string is safest for minimal refactor.
    return derivedKey.toString('binary');
}

/**
 * Decrypts Pushbullet ephemeral data using AES-256-GCM.
 * The cipherText is expected to be a JSON string containing:
 * { version: "1", tag: "<base64>", iv: "<base64>", ciphertext: "<base64>" }
 */
export function decryptSms(encryptedData: any, key: string): string | null {
    try {
        let tag: Buffer;
        let iv: Buffer;
        let encryptedBuffer: Buffer;

        // Check if encryptedData is the packed base64 string format (Version + Tag + IV + Ciphertext)
        if (typeof encryptedData === 'string' || (encryptedData && typeof encryptedData.ciphertext === 'string' && !encryptedData.iv)) {
            const rawCiphertext = typeof encryptedData === 'string' ? encryptedData : encryptedData.ciphertext;
            const buffer = Buffer.from(rawCiphertext, 'base64');
            
            // Format: Version (1 byte) + Tag (16 bytes) + IV (12 bytes) + Ciphertext
            // Verify version
            const version = buffer.toString('utf8', 0, 1);
            
            if (version !== '1') {
                console.error(`Unsupported encryption version: ${version}`);
                return null;
            }

            tag = buffer.subarray(1, 17); // 16 bytes tag
            iv = buffer.subarray(17, 29); // 12 bytes IV
            encryptedBuffer = buffer.subarray(29); // The rest is ciphertext
        } 
        // Handle legacy/JSON format { tag, iv, ciphertext }
        else if (encryptedData && encryptedData.tag && encryptedData.iv && encryptedData.ciphertext) {
            tag = Buffer.from(encryptedData.tag, 'base64');
            iv = Buffer.from(encryptedData.iv, 'base64');
            encryptedBuffer = Buffer.from(encryptedData.ciphertext, 'base64');
        } else {
             console.error('Invalid encrypted data format.');
             return null;
        }

        const keyBuffer = Buffer.from(key, 'binary');
        
        const decipher = createDecipheriv('aes-256-gcm', keyBuffer, iv);
        decipher.setAuthTag(tag);

        let decrypted = decipher.update(encryptedBuffer, undefined, 'utf8');
        decrypted += decipher.final('utf8');

        return decrypted;
    } catch (error) {
        console.error('Error during decryption:', error);
        return null;
    }
}

