/**
 * fitbit-mcp — a remote MCP server that gives Claude (or any MCP client)
 * read access to your Fitbit / Pixel Watch data through the Google Health API.
 *
 * Request flow:
 *   /mcp        -> protected by OAuthProvider; builds a fresh McpServer per request
 *   everything else -> GoogleHandler (Hono): OAuth screens, dashboard, home page
 */
import OAuthProvider from "@cloudflare/workers-oauth-provider";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { GoogleHandler, type Env } from "./google-handler";
import { buildServer } from "./tools";
import type { Props } from "./utils";

const apiHandler = {
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		const props = (ctx as ExecutionContext & { props?: Props }).props;
		if (!props?.userId || !env.OWNER_EMAIL || props.email?.toLowerCase() !== env.OWNER_EMAIL.trim().toLowerCase()) return new Response("Unauthorized", { status: 401 });
		// Stateless: a new server per request.
		const server = buildServer(env, props);
		if (new URL(request.url).pathname !== "/mcp") return new Response(null, {status:404});
		if (request.method !== "POST") return new Response(null, {status:405, headers:{Allow:"POST"}});
		const transport = new WebStandardStreamableHTTPServerTransport({
			sessionIdGenerator: undefined, enableJsonResponse: true,
		});
		await server.connect(transport);
		return transport.handleRequest(request);
	},
};

export default new OAuthProvider({
	apiRoute: "/mcp",
	apiHandler: apiHandler as any,
	defaultHandler: GoogleHandler as any,
	authorizeEndpoint: "/authorize",
	tokenEndpoint: "/token",
	clientRegistrationEndpoint: "/register",
	scopesSupported: ["health:read"],
	// Keep the MCP-side tokens long-lived so users aren't re-prompted; Google refresh tokens
	// are stored separately in KV.
	accessTokenTTL: 60 * 60 * 24, // 1 day
	refreshTokenTTL: 60 * 60 * 24 * 90, // 90 days
});
