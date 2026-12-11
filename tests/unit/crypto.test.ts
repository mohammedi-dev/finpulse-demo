import { describe, it, expect } from "vitest";
import crypto from "crypto";
import {
  encryptSecret,
  decryptSecret,
  encryptJson,
  decryptJson,
  maskSecret,
} from "@/lib/crypto";

describe("AES-256-GCM Token Encryption Utility", () => {
  const testKey = crypto.randomBytes(32).toString("hex");
  const wrongKey = crypto.randomBytes(32).toString("hex");

  it("encrypts and decrypts strings cleanly with unique IVs", () => {
    const secret = "gc_live_secret_token_987654321";
    const enc1 = encryptSecret(secret, testKey);
    const enc2 = encryptSecret(secret, testKey);

    expect(enc1).not.toBe(secret);
    expect(enc1).not.toBe(enc2); // random 96-bit IV each call
    expect(enc1.startsWith("v1:")).toBe(true);

    expect(decryptSecret(enc1, testKey)).toBe(secret);
    expect(decryptSecret(enc2, testKey)).toBe(secret);
  });

  it("round-trips structured JSON credentials", () => {
    const creds = {
      accessToken: "ya29.test_access",
      refreshToken: "1//0g_test_refresh",
      expiresAt: "2026-12-31T00:00:00Z",
    };
    const encrypted = encryptJson(creds, testKey);
    const decrypted = decryptJson<typeof creds>(encrypted, testKey);
    expect(decrypted).toEqual(creds);
  });

  it("rejects wrong keys and tampered ciphertext/auth tags", () => {
    const encrypted = encryptSecret("sensitive-oauth-token", testKey);

    // Wrong key fails authentication tag check
    expect(() => decryptSecret(encrypted, wrongKey)).toThrow();

    // Tampered ciphertext fails authentication tag check
    const parts = encrypted.split(":");
    const tamperedData = Buffer.from(parts[3], "base64");
    tamperedData[0] ^= 0xff;
    parts[3] = tamperedData.toString("base64");
    expect(() => decryptSecret(parts.join(":"), testKey)).toThrow();
  });

  it("masks secrets safely for UI display", () => {
    expect(maskSecret("tr_finpulse_abcdef123456")).toBe("tr_fi••••••••3456");
    expect(maskSecret("short")).toBe("••••••••");
    expect(maskSecret("")).toBe("Not configured");
  });
});
