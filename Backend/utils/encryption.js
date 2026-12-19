import crypto from 'node:crypto';

const PREFIX = 'enc:v1:';

function getKey() {
  const secret = process.env.DATA_ENCRYPTION_KEY || process.env.JWT_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('DATA_ENCRYPTION_KEY or JWT_SECRET must be configured');
    }
    return crypto.createHash('sha256').update('chatraj-development-encryption-key').digest();
  }
  return crypto.scryptSync(secret, 'chatraj-data-encryption', 32);
}

export function encryptSecret(value) {
  if (typeof value !== 'string' || value.length === 0) return value;
  if (value.startsWith(PREFIX)) return value;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${Buffer.concat([iv, tag, encrypted]).toString('base64')}`;
}

export function decryptSecret(value) {
  if (typeof value !== 'string' || value.length === 0) return value;
  if (!value.startsWith(PREFIX)) return value;
  try {
    const payload = Buffer.from(value.slice(PREFIX.length), 'base64');
    const iv = payload.subarray(0, 12);
    const tag = payload.subarray(12, 28);
    const encrypted = payload.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch (error) {
    throw new Error('Encrypted application secret could not be decrypted');
  }
}
