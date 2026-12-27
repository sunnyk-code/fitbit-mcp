#!/usr/bin/env node
/**
 * One-time setup: creates the KV namespace, writes its id into wrangler.jsonc,
 * and stores your Google credentials as Worker secrets.
 *
 * Usage:  npm run setup
 */
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { randomBytes } from "node:crypto";

const rl = createInterface({ input: process.stdin, output: process.stdout });
const ask = async (q, def) => {
	const a = (await rl.question(def ? `${q} [${def}]: ` : `${q}: `)).trim();
	return a || def || "";
};
const run = (cmd, opts = {}) => execSync(cmd, { stdio: opts.quiet ? "pipe" : "inherit", encoding: "utf8", ...opts });

console.log(`
fitbit-mcp setup
================
You'll need, from Google Cloud Console (see README, step 1):
  • OAuth client ID     (ends with .apps.googleusercontent.com)
  • OAuth client secret

And a Cloudflare account (free). If you're not logged in, a browser window will open.
`);

// 1. Cloudflare login
try {
	run("npx wrangler whoami", { quiet: true });
} catch {
	console.log("Logging in to Cloudflare…");
	run("npx wrangler login");
}

// 2. KV namespace
const cfg = readFileSync("wrangler.jsonc", "utf8");
if (cfg.includes("<Add-KV-ID>")) {
	console.log("\nCreating KV namespace OAUTH_KV…");
	const out = run("npx wrangler kv namespace create OAUTH_KV", { quiet: true });
	const id = /"?id"?\s*[:=]\s*"([a-f0-9]{32})"/i.exec(out)?.[1];
	if (!id) {
		console.error("Couldn't read the KV namespace id from wrangler output:\n" + out);
		process.exit(1);
	}
	writeFileSync("wrangler.jsonc", cfg.replace("<Add-KV-ID>", id));
	console.log(`KV namespace created: ${id}`);
} else {
	console.log("KV namespace already configured.");
}

// 3. Secrets
const clientId = await ask("Google OAuth client ID");
const owner = await ask("Google email linked to Fitbit");
if (!clientId || !owner.includes("@")) {
	console.error("Client ID and owner email are required.");
	process.exit(1);
}
const cookieKey = randomBytes(32).toString("hex");
for (const [name, value] of [
	["GOOGLE_CLIENT_ID", clientId],
	["OWNER_EMAIL", owner],
	["COOKIE_ENCRYPTION_KEY", cookieKey],
]) {
	run(`npx wrangler secret put ${name}`, { input: value, quiet: true });
	console.log(`Secret set: ${name}`);
}

rl.close();
run("npx wrangler secret put GOOGLE_CLIENT_SECRET");
// 4. Deploy
console.log("\nDeploying…");
const deployOut = run("npx wrangler deploy", { quiet: true });
process.stdout.write(deployOut);
const url = /https:\/\/[\w.-]+\.workers\.dev/.exec(deployOut)?.[0];

console.log(`
Done!
${url ? `Your server is live at: ${url}` : "Find your URL in the wrangler output above."}

Next:
  1. In Google Cloud Console → your OAuth client → Authorised redirect URIs, add:
       ${url ?? "<your-worker-url>"}/callback
  2. Ask Muse to connect a custom MCP server at:
       ${url ?? "<your-worker-url>"}/mcp
  3. Click Connect and sign in with Google.
`);
rl.close();
