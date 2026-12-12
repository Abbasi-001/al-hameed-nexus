import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual, createHash } from "node:crypto";

/** AES-256-GCM authenticated encryption for secrets (AI keys, backups). Key lives OUTSIDE the DB. */
const ALG = "aes-256-gcm";

function loadKey(raw: string | undefined, name: string): Buffer {
  if (!raw) throw new Error(`${name} is not configured`);
  const key = Buffer.from(raw, "base64");
  if (key.length < 32) throw new Error(`${name} must be at least 32 bytes (base64)`);
  return key.subarray(0, 32);
}

export function encryptionKey(): Buffer {
  return loadKey(process.env.NEXUS_ENCRYPTION_KEY, "NEXUS_ENCRYPTION_KEY");
}

/** Output format: v1.<keyId>.<iv>.<tag>.<ciphertext> (base64url parts). */
export function encryptSecret(plain: string, key: Buffer = encryptionKey(), keyId = "k1"): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALG, key, iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", keyId, iv.toString("base64url"), tag.toString("base64url"), ct.toString("base64url")].join(".");
}

export function decryptSecret(payload: string, key: Buffer = encryptionKey()): string {
  const [v, , iv, tag, ct] = payload.split(".");
  if (v !== "v1" || !iv || !tag || !ct) throw new Error("Invalid encrypted payload");
  const decipher = createDecipheriv(ALG, key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8");
}

/** Re-encrypt under a new key (key rotation). */
export function rotateSecret(payload: string, oldKey: Buffer, newKey: Buffer, newKeyId: string): string {
  return encryptSecret(decryptSecret(payload, oldKey), newKey, newKeyId);
}

/** Show only the edges of a secret: AIza************1234 */
export function redactSecret(secret: string): string {
  if (secret.length <= 8) return "*".repeat(secret.length);
  return `${secret.slice(0, 4)}${"*".repeat(12)}${secret.slice(-4)}`;
}

export function newToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** Session/invitation tokens are stored only as HMAC hashes. */
export function hashToken(token: string): string {
  const secret = process.env.NEXUS_SESSION_SECRET;
  if (!secret || Buffer.from(secret, "base64").length < 32) throw new Error("NEXUS_SESSION_SECRET is not configured");
  return createHmac("sha256", Buffer.from(secret, "base64")).update(token).digest("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}
