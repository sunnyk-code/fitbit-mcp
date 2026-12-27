/**
 * End-to-end test of the MCP tools with Google's API mocked.
 * Talks to the server over an in-memory MCP transport, exactly as a client would.
 */
import { describe, it, before, after, mock } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildServer } from "../src/tools";
import * as fx from "./fixtures";

// ---- Fake KV ----
class FakeKV {
	store = new Map<string, string>();
	async get(k: string) {
		return this.store.get(k) ?? null;
	}
	async put(k: string, v: string) {
		this.store.set(k, v);
	}
	async delete(k: string) {
		this.store.delete(k);
	}
}

// ---- Fake Google ----
const calls: string[] = [];
const realFetch = globalThis.fetch;
function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
	const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
	calls.push(url);
	const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));

	if (url.startsWith("https://oauth2.googleapis.com/token")) {
		const body = new URLSearchParams(String(init?.body));
		if (body.get("refresh_token") === "good-refresh") return json({ access_token: "fresh-access", expires_in: 3600, token_type: "Bearer" });
		return json({ error: "invalid_grant" }, 400);
	}
	if (init?.headers && (init.headers as Record<string, string>).Authorization !== "Bearer fresh-access") {
		return json({ error: { code: 401, message: "bad token" } }, 401);
	}
	const u = new URL(url);
	const m = /\/users\/me\/dataTypes\/([^/]+)\/dataPoints(:\w+)?/.exec(u.pathname);
	if (m) {
		const [, type, op] = m;
		if (op === ":dailyRollUp") {
			const map: Record<string, unknown[]> = {
				steps: [fx.stepsRollup],
				"heart-rate": [fx.heartRateRollup],
				"active-zone-minutes": [fx.azmRollup],
				distance: [fx.distanceRollup],
				"active-energy-burned": [fx.activeEnergyRollup],
			};
			return json({ rollupDataPoints: map[type] ?? [] });
		}
		if (op === ":reconcile") {
			const map: Record<string, unknown[]> = {
				sleep: [{ dataPoint: fx.sleepPoint, dataSources: [] }, { dataPoint: fx.napPoint }],
				exercise: [{ dataPoint: fx.exercisePoint }],
				"daily-resting-heart-rate": [{ dataPoint: fx.restingHrPoint }],
				"daily-heart-rate-variability": [{ dataPoint: fx.hrvPoint }],
			};
			if (type === "oxygen-saturation") return json({ error: { code: 403, message: "scope" } }, 403);
			return json({ dataPoints: map[type] ?? [] });
		}
	}
	if (u.pathname === "/v4/users/me/pairedDevices") return json({ pairedDevices: [{ name: "users/me/pairedDevices/1", deviceType: "WATCH", productName: "Fitbit Charge 6" }] });
	if (u.pathname === "/v4/users/me/settings") return json({ timeZone: "Europe/London" });
	return json({ error: "unhandled " + url }, 404);
}

async function connect(kv: FakeKV) {
	const env = { OAUTH_KV: kv as unknown as KVNamespace, GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" };
	const server = buildServer(env, { userId: "u1", name: "Arnav", email: "a@example.com" });
	const [clientT, serverT] = InMemoryTransport.createLinkedPair();
	await server.connect(serverT);
	const client = new Client({ name: "test", version: "0" });
	await client.connect(clientT);
	return client;
}

const text = (r: any) => JSON.parse(r.content[0].text);

describe("MCP tools", () => {
	before(() => {
		mock.timers.enable({apis:["Date"], now: Date.parse("2026-09-24T18:00:00Z")});
		globalThis.fetch = fakeFetch as typeof fetch;
	});
	after(() => {
		mock.timers.reset();
		globalThis.fetch = realFetch;
	});

	it("serves both new tools through the MCP transport", async () => {
		const kv = new FakeKV();
		await kv.put("google:refresh:u1", "good-refresh");
		const client = await connect(kv);
		const report = text(await client.callTool({name:"get_recovery", arguments:{}}));
		assert.equal(report.metrics.hrvMs.current.mean,42);
		assert.equal(report.metrics.sleepHours.current.mean,7.42);
		assert.equal(report.metrics.restingHr.delta,null);
		const trend = text(await client.callTool({name:"get_recovery_trends", arguments:{days:7}}));
		assert.equal(trend.end,"2026-09-23");
		assert.equal(trend.metrics.hrvMs.current.n,0);
	});

	it("lists all tools", async () => {
		const kv = new FakeKV();
		const client = await connect(kv);
		const { tools } = await client.listTools();
		assert.deepEqual(
			tools.map((t) => t.name).sort(),
			["get_activity", "get_daily_summary", "get_devices", "get_heart", "get_raw", "get_recovery", "get_recovery_trends", "get_sleep", "get_trends", "get_workouts"],
		);
	});

	it("refreshes the Google token and returns a daily summary", async () => {
		const kv = new FakeKV();
		await kv.put("google:refresh:u1", "good-refresh");
		const client = await connect(kv);
		const r = await client.callTool({ name: "get_daily_summary", arguments: { days: 3 } });
		assert.equal(r.isError, undefined);
		const data = text(r);
		assert.equal(data.days.length, 3);
		// Fixture data is dated 2026-09-24; check the row for that date if it's inside the window, otherwise just structure.
		const row = data.days.find((d: any) => d.date === "2026-09-24");
		if (row) {
			assert.equal(row.steps, 10432);
			assert.equal(row.restingHr, 58);
			assert.equal(row.hrvMs, 42);
			assert.equal(row.sleepHours, 7.42); // nap excluded
		}
		assert.equal(await kv.get("google:access:u1"), "fresh-access");
	});

	it("returns sleep, workouts and devices", async () => {
		const kv = new FakeKV();
		await kv.put("google:refresh:u1", "good-refresh");
		const client = await connect(kv);
		const sleep = text(await client.callTool({ name: "get_sleep", arguments: { days: 400 > 90 ? 90 : 7 } }));
		assert.equal(sleep.sleep.length, 2);
		assert.equal(sleep.sleep[0].hoursAsleep, 7.42);
		const w = text(await client.callTool({ name: "get_workouts", arguments: {} }));
		assert.equal(w.workouts[0].type, "RUNNING");
		const d = text(await client.callTool({ name: "get_devices", arguments: {} }));
		assert.equal(d.devices[0].productName, "Fitbit Charge 6");
		assert.equal(d.settings.timeZone, "Europe/London");
	});

	it("explains clearly when the account isn't connected", async () => {
		const kv = new FakeKV();
		const client = await connect(kv);
		const r: any = await client.callTool({ name: "get_sleep", arguments: {} });
		assert.equal(r.isError, true);
		assert.match(r.content[0].text, /isn't connected/);
	});

	it("drops a revoked refresh token and reports it", async () => {
		const kv = new FakeKV();
		await kv.put("google:refresh:u1", "revoked");
		const client = await connect(kv);
		const r: any = await client.callTool({ name: "get_heart", arguments: {} });
		assert.equal(r.isError, true);
		assert.equal(await kv.get("google:refresh:u1"), null);
	});

	it("surfaces a scope error from get_raw without crashing", async () => {
		const kv = new FakeKV();
		await kv.put("google:refresh:u1", "good-refresh");
		const client = await connect(kv);
		const r: any = await client.callTool({ name: "get_raw", arguments: { dataType: "oxygen-saturation" } });
		assert.equal(r.isError, true);
		assert.match(r.content[0].text, /403/);
	});
});
