import crypto from "crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12; // 96-bit recommended nonce for GCM
const AUTH_TAG_LENGTH = 16;

function resolveKey(rawKey?: string): Buffer {
  const keyStr = rawKey ?? process.env.ENCRYPTION_KEY;
  if (!keyStr || keyStr.trim().length < 16) {
    throw new Error(
      "ENCRYPTION_KEY is missing or too short. Provide a 64-character hex string (32 bytes)."
    );
  }
  const trimmed = keyStr.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }
  // Deterministic 32-byte key derivation if passphrase is supplied
  return crypto.createHash("sha256").update(trimmed, "utf8").digest();
}

/**
 * Encrypts a UTF-8 plaintext string using AES-256-GCM.
 * Output format: `v1:<iv_base64>:<authTag_base64>:<ciphertext_base64>`
 */
export function encryptSecret(plaintext: string, overrideKey?: string): string {
  const key = resolveKey(overrideKey);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return [
    "v1",
    iv.toString("base64"),
    authTag.toString("base64"),
    encrypted.toString("base64"),
  ].join(":");
}

/**
 * Decrypts a string encrypted by `encryptSecret`.
 * Throws if the format is invalid, key is wrong, or ciphertext/tag was tampered with.
 */
export function decryptSecret(payload: string, overrideKey?: string): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Invalid encrypted payload format.");
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const key = resolveKey(overrideKey);
  const iv = Buffer.from(ivB64, "base64");
  const authTag = Buffer.from(tagB64, "base64");
  const ciphertext = Buffer.from(dataB64, "base64");

  if (iv.length !== IV_LENGTH || authTag.length !== AUTH_TAG_LENGTH) {
    throw new Error("Corrupted AES-256-GCM IV or authentication tag.");
  }

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function encryptJson<T>(data: T, overrideKey?: string): string {
  return encryptSecret(JSON.stringify(data), overrideKey);
}

export function decryptJson<T>(payload: string, overrideKey?: string): T {
  const raw = decryptSecret(payload, overrideKey);
  return JSON.parse(raw) as T;
}

export function maskSecret(secret: string | undefined | null): string {
  if (!secret) return "Not configured";
  if (secret.length <= 8) return "••••••••";
  return `${secret.slice(0, 5)}••••••••${secret.slice(-4)}`;
}
