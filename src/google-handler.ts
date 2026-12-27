/**
 * Handles everything that isn't the /mcp endpoint:
 *  - the MCP OAuth flow (/authorize, /callback) which signs the user in with Google
 *  - the dashboard (/dashboard) and its own Google sign-in
 *  - the home page and privacy policy
 *
 * Based on Cloudflare's remote-mcp-google-oauth template (MIT).
 */
import type { AuthRequest, OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { Hono } from "hono";
import { buildTrend, getDailyRows, getSleep, getWorkouts } from "./data";
import { dashboardHtml, homeHtml, privacyHtml } from "./pages";
import { HealthClient } from "./health";
import { clearSessionCookie, createSessionCookie, readSession } from "./session";
import { getAccessToken, storeTokens, disconnect, NotConnectedError } from "./tokens";
import { exchangeCodeForTokens, fetchGoogleUser, getUpstreamAuthorizeUrl, type Props } from "./utils";
import {
	addApprovedClient,
	bindStateToSession,
	createOAuthState,
	generateCSRFProtection,
	isClientApproved,
	OAuthError,
	renderApprovalDialog,
	validateCSRFToken,
	validateOAuthState,
} from "./workers-oauth-utils";

export interface Env {
	OAUTH_KV: KVNamespace;
	OAUTH_PROVIDER: OAuthHelpers;
	OWNER_EMAIL: string;
	GOOGLE_CLIENT_ID: string;
	GOOGLE_CLIENT_SECRET: string;
	COOKIE_ENCRYPTION_KEY: string;
}

const app = new Hono<{ Bindings: Env }>();

app.use("*", async (c, next) => {
	if (!c.env.OWNER_EMAIL || !c.env.GOOGLE_CLIENT_ID || !c.env.GOOGLE_CLIENT_SECRET ||
		!c.env.COOKIE_ENCRYPTION_KEY || c.env.COOKIE_ENCRYPTION_KEY.length < 32) {
		return c.text("Connector setup incomplete", 503);
	}
	await next();
});

const SERVER_INFO = {
	name: "Fitbit MCP",
	description: "Lets the approved client read your Fitbit / Pixel Watch data (steps, sleep, heart rate, workouts) via Google Health. Read-only.",
};

// ---------- Public pages ----------

app.get("/", (c) => c.html(homeHtml(new URL(c.req.url).origin)));
app.get("/privacy", (c) => c.html(privacyHtml(new URL(c.req.url).origin)));
app.get("/health", (c) => c.json({ ok: true }));

// ---------- MCP OAuth: /authorize ----------

app.get("/authorize", async (c) => {
	const oauthReqInfo = await c.env.OAUTH_PROVIDER.parseAuthRequest(c.req.raw);
	const { clientId } = oauthReqInfo;
	if (!clientId) return c.text("Invalid request", 400);

	if (await isClientApproved(c.req.raw, clientId, c.env.COOKIE_ENCRYPTION_KEY)) {
		const { stateToken } = await createOAuthState(oauthReqInfo, c.env.OAUTH_KV);
		const { setCookie } = await bindStateToSession(stateToken);
		return redirectToGoogle(c.req.raw, c.env, stateToken, { "Set-Cookie": setCookie });
	}

	const { token: csrfToken, setCookie } = generateCSRFProtection();
	return renderApprovalDialog(c.req.raw, {
		client: await c.env.OAUTH_PROVIDER.lookupClient(clientId),
		csrfToken,
		server: SERVER_INFO,
		setCookie,
		state: { oauthReqInfo },
	});
});

app.post("/authorize", async (c) => {
	try {
		const formData = await c.req.raw.formData();
		validateCSRFToken(formData, c.req.raw);

		const encodedState = formData.get("state");
		if (!encodedState || typeof encodedState !== "string") return c.text("Missing state in form data", 400);

		let state: { oauthReqInfo?: AuthRequest };
		try {
			state = JSON.parse(atob(encodedState));
		} catch {
			return c.text("Invalid state data", 400);
		}
		if (!state.oauthReqInfo?.clientId) return c.text("Invalid request", 400);

		const approvedClientCookie = await addApprovedClient(c.req.raw, state.oauthReqInfo.clientId, c.env.COOKIE_ENCRYPTION_KEY);
		const { stateToken } = await createOAuthState(state.oauthReqInfo, c.env.OAUTH_KV);
		const { setCookie: sessionBindingCookie } = await bindStateToSession(stateToken);

		const headers = new Headers();
		headers.append("Set-Cookie", approvedClientCookie);
		headers.append("Set-Cookie", sessionBindingCookie);
		return redirectToGoogle(c.req.raw, c.env, stateToken, Object.fromEntries(headers));
	} catch (error: any) {
		console.error("POST /authorize error:", error);
		if (error instanceof OAuthError) return error.toResponse();
		return c.text(`Internal server error: ${error.message}`, 500);
	}
});

function redirectToGoogle(request: Request, env: Env, stateToken: string, headers: Record<string, string> = {}) {
	return new Response(null, {
		status: 302,
		headers: {
			...headers,
			location: getUpstreamAuthorizeUrl({
				clientId: env.GOOGLE_CLIENT_ID,
				redirectUri: new URL("/callback", request.url).href,
				state: stateToken,
			}),
		},
	});
}

// ---------- Google callback (shared by MCP flow and dashboard flow) ----------

app.get("/callback", async (c) => {
	const url = new URL(c.req.url);
	const code = url.searchParams.get("code");
	const state = url.searchParams.get("state") ?? "";
	const googleError = url.searchParams.get("error");
	if (googleError) return c.text(`Google sign-in failed: ${googleError}`, 400);
	if (!code) return c.text("Missing code", 400);

	// Dashboard sign-in?
	if (state.startsWith("dash_")) {
		const ok = await c.env.OAUTH_KV.get(`dash:state:${state}`);
		if (!ok) return c.text("Invalid or expired state", 400);
		await c.env.OAUTH_KV.delete(`dash:state:${state}`);
		const user = await completeGoogleLogin(c.env, c.req.url, code);
		const cookie = await createSessionCookie(c.env.COOKIE_ENCRYPTION_KEY, user.id);
		return new Response(null, { status: 302, headers: { Location: "/dashboard", "Set-Cookie": cookie } });
	}

	// MCP client flow.
	let oauthReqInfo: AuthRequest;
	let clearCookie: string;
	try {
		const result = await validateOAuthState(c.req.raw, c.env.OAUTH_KV);
		oauthReqInfo = result.oauthReqInfo;
		clearCookie = result.clearCookie;
	} catch (error: any) {
		if (error instanceof OAuthError) return error.toResponse();
		return c.text("Internal server error", 500);
	}
	if (!oauthReqInfo.clientId) return c.text("Invalid OAuth request data", 400);

	const user = await completeGoogleLogin(c.env, c.req.url, code);

	const { redirectTo } = await c.env.OAUTH_PROVIDER.completeAuthorization({
		metadata: { label: user.name },
		props: { userId: user.id, name: user.name, email: user.email } satisfies Props,
		request: oauthReqInfo,
		scope: oauthReqInfo.scope,
		userId: user.id,
	});

	const headers = new Headers({ Location: redirectTo });
	if (clearCookie) headers.set("Set-Cookie", clearCookie);
	return new Response(null, { status: 302, headers });
});

/** Exchange the code, store tokens in KV, return the Google user. */
async function completeGoogleLogin(env: Env, requestUrl: string, code: string) {
	const tokens = await exchangeCodeForTokens({
		clientId: env.GOOGLE_CLIENT_ID,
		clientSecret: env.GOOGLE_CLIENT_SECRET,
		code,
		redirectUri: new URL("/callback", requestUrl).href,
	});
	const user = await fetchGoogleUser(tokens.access_token);
	if (!env.OWNER_EMAIL || user.email.toLowerCase() !== env.OWNER_EMAIL.trim().toLowerCase()) throw new Error("Private connector");
	await storeTokens(env, user.id, tokens);
	return user;
}

// ---------- Dashboard ----------

app.get("/dashboard/login", async (c) => {
	const state = `dash_${crypto.randomUUID()}`;
	await c.env.OAUTH_KV.put(`dash:state:${state}`, "1", { expirationTtl: 600 });
	return c.redirect(
		getUpstreamAuthorizeUrl({
			clientId: c.env.GOOGLE_CLIENT_ID,
			redirectUri: new URL("/callback", c.req.url).href,
			state,
		}),
	);
});

app.get("/dashboard/logout", (c) => new Response(null, { status: 302, headers: { Location: "/", "Set-Cookie": clearSessionCookie } }));

app.post("/dashboard/disconnect", async (c) => {
	const userId = await readSession(c.env.COOKIE_ENCRYPTION_KEY, c.req.raw);
	if (userId) await disconnect(c.env, userId);
	return new Response(null, { status: 302, headers: { Location: "/", "Set-Cookie": clearSessionCookie } });
});

app.get("/dashboard", async (c) => {
	const userId = await readSession(c.env.COOKIE_ENCRYPTION_KEY, c.req.raw);
	if (!userId) return c.redirect("/dashboard/login");
	return c.html(dashboardHtml());
});

app.get("/dashboard/data", async (c) => {
	const userId = await readSession(c.env.COOKIE_ENCRYPTION_KEY, c.req.raw);
	if (!userId) return c.json({ error: "not_signed_in" }, 401);
	const days = Math.min(90, Math.max(7, Number(c.req.query("days") ?? 30)));
	try {
		const client = new HealthClient(await getAccessToken(c.env, userId));
		const [rows, sleep, workouts] = await Promise.all([getDailyRows(client, days * 2), getSleep(client, days), getWorkouts(client, days)]);
		return c.json({ days, trend: buildTrend(rows, days), sleep, workouts, generatedAt: new Date().toISOString() });
	} catch (err: any) {
		if (err instanceof NotConnectedError) return c.json({ error: "not_connected", message: err.message }, 401);
		return c.json({ error: "upstream", message: "Google Health request failed" }, 502);
	}
});

export { app as GoogleHandler };
