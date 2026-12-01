import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import * as argon2 from "argon2";
import AppError from "../../utils/errorHandler";
import { getOrThrow } from "../../utils/helper";

export const opaqueToken = () => randomBytes(32).toString("base64url");
export const tokenHash = (value: string) => createHash("sha256").update(value).digest("hex");
export const hashPassword = async (password: string, minimum = 12): Promise<string> => {
	if (typeof password !== "string" || password.length < minimum || password.length > 128 || !/\S/.test(password)) {
		throw new AppError(400, `Use a password between ${minimum} and 128 characters.`);
	}
	return argon2.hash(password, { type: argon2.argon2id, memoryCost: 65536, timeCost: 3, parallelism: 1 });
};
export const verifyPassword = async (hash: string | null, password: string): Promise<boolean> => {
	if (!hash) {
		// Keep unknown identities on the same expensive password path without storing a reusable credential.
		await argon2.hash(password, { type: argon2.argon2id, memoryCost: 65536, timeCost: 3, parallelism: 1 });
		return false;
	}
	try { return await argon2.verify(hash, password); } catch { return false; }
};

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const newTotpSecret = (): string => {
	const bytes = randomBytes(20);
	let bits = "";
	for (const byte of bytes) bits += byte.toString(2).padStart(8, "0");
	return bits.match(/.{5}/g)!.map(chunk => alphabet[Number.parseInt(chunk, 2)]).join("");
};
const secretBytes = (secret: string): Buffer => {
	const bits = [...secret].map(char => alphabet.indexOf(char).toString(2).padStart(5,"0")).join("");
	return Buffer.from(bits.match(/.{8}/g)!.map(byte => Number.parseInt(byte,2)));
};
/** RFC 6238: SHA-1, six digits, 30-second period, one step of clock tolerance. */
export const verifyTotp = (secret: string, code: string): number | null => {
	if (!/^\d{6}$/.test(code)) return null;
	const current = Math.floor(Date.now() / 30000);
	for (const step of [current, current - 1, current + 1]) {
		const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(step));
		const digest = createHmac("sha1",secretBytes(secret)).update(counter).digest();
		const offset = digest[digest.length - 1] & 15;
		const expected = ((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).toString().padStart(6,"0");
		if (timingSafeEqual(Buffer.from(expected),Buffer.from(code))) return step;
	}
	return null;
};
const encryptionKey = () => {
	const value = getOrThrow("AUTH_ENCRYPTION_KEY");
	if (!/^[a-fA-F0-9]{64}$/.test(value)) throw new Error("AUTH_ENCRYPTION_KEY must be 32 random bytes encoded as hex.");
	return Buffer.from(value,"hex");
};
export const encryptSecret = (secret: string): string => {
	const iv = randomBytes(12); const cipher = createCipheriv("aes-256-gcm",encryptionKey(),iv);
	cipher.setAAD(Buffer.from("orbithr:totp:v1"));
	const encrypted = Buffer.concat([cipher.update(secret,"utf8"),cipher.final()]);
	return [iv,cipher.getAuthTag(),encrypted].map(part => part.toString("base64url")).join(".");
};
export const decryptSecret = (value: string): string => {
	const [iv,tag,data] = value.split(".").map(part => Buffer.from(part,"base64url"));
	const cipher = createDecipheriv("aes-256-gcm",encryptionKey(),iv); cipher.setAAD(Buffer.from("orbithr:totp:v1")); cipher.setAuthTag(tag);
	return Buffer.concat([cipher.update(data),cipher.final()]).toString("utf8");
};
