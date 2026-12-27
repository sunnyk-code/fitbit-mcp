/**
 * Small helpers for talking to Google's OAuth endpoints.
 */

export const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo";

/**
 * Google Health API scopes we ask for. All read-only.
 * https://developers.google.com/health/setup
 */
export const HEALTH_SCOPES = [
	"https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly",
	"https://www.googleapis.com/auth/googlehealth.sleep.readonly",
	"https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly",
];

export const ALL_SCOPES = ["openid", "email", "profile", ...HEALTH_SCOPES].join(" ");

// Context from the auth process, encrypted & stored in the MCP auth token
// and handed to the MCP handler as ctx.props.
export type Props = {
	userId: string; // Google account id
	name: string;
	email: string;
};

export function getUpstreamAuthorizeUrl({
	clientId,
	redirectUri,
	state,
	scope = ALL_SCOPES,
}: {
	clientId: string;
	redirectUri: string;
	state: string;
	scope?: string;
}) {
	const upstream = new URL(GOOGLE_AUTH_URL);
	upstream.searchParams.set("client_id", clientId);
	upstream.searchParams.set("redirect_uri", redirectUri);
	upstream.searchParams.set("scope", scope);
	upstream.searchParams.set("response_type", "code");
	upstream.searchParams.set("state", state);
	// These two are what get us a refresh token, so the connection survives
	// past the 1-hour access token lifetime.
	upstream.searchParams.set("access_type", "offline");
	upstream.searchParams.set("prompt", "consent");
	upstream.searchParams.set("include_granted_scopes", "true");
	return upstream.href;
}

export interface GoogleTokens {
	access_token: string;
	refresh_token?: string;
	expires_in: number; // seconds
	scope?: string;
	token_type: string;
}

/** Exchange an authorization code for tokens. */
export async function exchangeCodeForTokens({
	clientId,
	clientSecret,
	code,
	redirectUri,
}: {
	clientId: string;
	clientSecret: string;
	code: string;
	redirectUri: string;
}): Promise<GoogleTokens> {
	const resp = await fetch(GOOGLE_TOKEN_URL, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			client_id: clientId,
			client_secret: clientSecret,
			code,
			grant_type: "authorization_code",
			redirect_uri: redirectUri,
		}).toString(),
	});
	if (!resp.ok) {
		throw new Error(`Google token exchange failed (${resp.status}): ${await resp.text()}`);
	}
	return (await resp.json()) as GoogleTokens;
}

/** Use a refresh token to get a fresh access token. */
export async function refreshAccessToken({
	clientId,
	clientSecret,
	refreshToken,
}: {
	clientId: string;
	clientSecret: string;
	refreshToken: string;
}): Promise<GoogleTokens> {
	const resp = await fetch(GOOGLE_TOKEN_URL, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			client_id: clientId,
			client_secret: clientSecret,
			refresh_token: refreshToken,
			grant_type: "refresh_token",
		}).toString(),
	});
	if (!resp.ok) {
		const result = await resp.json().catch(() => null) as {error?:string}|null;
		throw new Error(result?.error === "invalid_grant" ? "invalid_grant" : "Google refresh temporarily unavailable");
	}
	return (await resp.json()) as GoogleTokens;
}

export async function fetchGoogleUser(accessToken: string): Promise<{ id: string; name: string; email: string }> {
	const resp = await fetch(GOOGLE_USERINFO_URL, {
		headers: { Authorization: `Bearer ${accessToken}` },
	});
	if (!resp.ok) {
		throw new Error(`Failed to fetch Google user info (${resp.status}): ${await resp.text()}`);
	}
	const u = (await resp.json()) as { id: string; name?: string; email: string; verified_email?: boolean };
	if (!u.id || !u.email || u.verified_email !== true) throw new Error("Verified Google account required");
	return { id: u.id, name: u.name ?? u.email, email: u.email };
}
