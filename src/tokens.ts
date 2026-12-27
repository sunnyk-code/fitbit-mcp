/**
 * Per-user Google token storage in Workers KV.
 *
 * We keep the long-lived refresh token, and cache the short-lived access
 * token with a TTL so we don't hit Google's token endpoint on every call.
 */
import { refreshAccessToken, type GoogleTokens } from "./utils";

const REFRESH_KEY = (userId: string) => `google:refresh:${userId}`;
const ACCESS_KEY = (userId: string) => `google:access:${userId}`;

export interface TokenEnv {
	OAUTH_KV: KVNamespace;
	GOOGLE_CLIENT_ID: string;
	GOOGLE_CLIENT_SECRET: string;
}

export async function storeTokens(env: TokenEnv, userId: string, tokens: GoogleTokens): Promise<void> {
	if (tokens.refresh_token) {
		await env.OAUTH_KV.put(REFRESH_KEY(userId), tokens.refresh_token);
	}
	await cacheAccessToken(env, userId, tokens);
}

async function cacheAccessToken(env: TokenEnv, userId: string, tokens: GoogleTokens): Promise<void> {
	// Leave a 5-minute safety margin; KV TTL minimum is 60s.
	const ttl = Math.max(60, (tokens.expires_in ?? 3600) - 300);
	await env.OAUTH_KV.put(ACCESS_KEY(userId), tokens.access_token, { expirationTtl: ttl });
}

export class NotConnectedError extends Error {
	constructor() {
		super(
			"This Google account isn't connected to Fitbit data yet, or the connection expired. " +
				"Remove the connector in Muse and add it again to sign in with Google.",
		);
		this.name = "NotConnectedError";
	}
}

/** Returns a valid Google access token for the user, refreshing if needed. */
export async function getAccessToken(env: TokenEnv, userId: string): Promise<string> {
	const cached = await env.OAUTH_KV.get(ACCESS_KEY(userId));
	if (cached) return cached;

	const refreshToken = await env.OAUTH_KV.get(REFRESH_KEY(userId));
	if (!refreshToken) throw new NotConnectedError();

	let tokens: GoogleTokens;
	try {
		tokens = await refreshAccessToken({
			clientId: env.GOOGLE_CLIENT_ID,
			clientSecret: env.GOOGLE_CLIENT_SECRET,
			refreshToken,
		});
	} catch (err) {
		if (!(err instanceof Error) || err.message !== "invalid_grant") throw err;
		// A revoked / expired refresh token (e.g. Google "Testing" apps expire after 7 days).
		await env.OAUTH_KV.delete(REFRESH_KEY(userId));
		throw new NotConnectedError();
	}
	await cacheAccessToken(env, userId, tokens);
	return tokens.access_token;
}

export async function disconnect(env: TokenEnv, userId: string): Promise<void> {
	await Promise.all([env.OAUTH_KV.delete(REFRESH_KEY(userId)), env.OAUTH_KV.delete(ACCESS_KEY(userId))]);
}
