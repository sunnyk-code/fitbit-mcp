/**
 * Tiny signed-cookie session for the /dashboard page.
 * Value: base64url(userId).expiresAt.signature
 */

const COOKIE = "__Host-FITBIT_SESSION";
const TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

async function hmac(key: string, data: string): Promise<string> {
	const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(data));
	return b64url(new Uint8Array(sig));
}

function b64url(bytes: Uint8Array): string {
	let s = "";
	for (const b of bytes) s += String.fromCharCode(b);
	return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(s: string): string {
	const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
	return atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
}

export async function createSessionCookie(secret: string, userId: string): Promise<string> {
	const exp = Math.floor(Date.now() / 1000) + TTL_SECONDS;
	const payload = `${b64url(new TextEncoder().encode(userId))}.${exp}`;
	const sig = await hmac(secret, payload);
	return `${COOKIE}=${payload}.${sig}; HttpOnly; Secure; Path=/; SameSite=Lax; Max-Age=${TTL_SECONDS}`;
}

export const clearSessionCookie = `${COOKIE}=; HttpOnly; Secure; Path=/; SameSite=Lax; Max-Age=0`;

export async function readSession(secret: string, request: Request): Promise<string | null> {
	const header = request.headers.get("Cookie") ?? "";
	const m = header.split(";").map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`));
	if (!m) return null;
	const [payloadUser, exp, sig] = m.slice(COOKIE.length + 1).split(".");
	if (!payloadUser || !exp || !sig) return null;
	if (Number(exp) < Date.now() / 1000) return null;
	const expected = await hmac(secret, `${payloadUser}.${exp}`);
	if (expected.length !== sig.length) return null;
	// constant-time-ish compare
	let diff = 0;
	for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
	if (diff !== 0) return null;
	return b64urlDecode(payloadUser);
}
