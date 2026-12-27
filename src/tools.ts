import { recovery, trends } from "./recovery";
/**
 * The MCP tools Claude sees. Each returns compact JSON text.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { buildTrend, getDailyRows, getSleep, getWorkouts } from "./data";
import { HealthApiError, HealthClient } from "./health";
import { getAccessToken, NotConnectedError, type TokenEnv } from "./tokens";
import type { Props } from "./utils";

const json = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data, null, 1) }] });

const errorResult = (err: unknown) => {
	const message =
		err instanceof NotConnectedError
			? err.message
			: err instanceof HealthApiError
				? `Google Health API error ${err.status}. ${hint(err)}`
				: err instanceof Error
					? err.message
					: String(err);
	return { isError: true, content: [{ type: "text" as const, text: message }] };
};

function hint(err: HealthApiError): string {
	if (err.status === 401) return "The Google login expired. Remove and re-add the connector in Claude to sign in again.";
	if (err.status === 403)
		return "Google refused access. Make sure the Google Health API is enabled in your Cloud project and this account is a test user.";
	if (err.status === 429) return "Rate limited by Google. Try again in a minute.";
	return "Try again later.";
}

const daysParam = (max: number, def: number) =>
	z.number().int().min(1).max(max).default(def).describe(`How many days back to look (1-${max}).`);

export function buildServer(env: TokenEnv, props: Props): McpServer {
	const server = new McpServer({ name: "fitbit-mcp", version: "0.1.0" });

	const client = async () => new HealthClient(await getAccessToken(env, props.userId));

	server.registerTool("get_recovery", {
		description: "Morning briefing in New York. Today's sleep, HRV, resting pulse and skin temperature vs prior 30 days plus yesterday's activity. Report missing fields. No clinical or Fitbit readiness score.",
		inputSchema: {}, annotations: {readOnlyHint:true},
	}, async () => {
		try { return json(recovery(await getDailyRows(await client(), 32))); }
		catch (err) { return errorResult(err); }
	});

	server.registerTool("get_recovery_trends", {
		description: "Compare two adjacent completed periods of recovery and activity, excluding today. Return means, sample counts and changes.",
		inputSchema: {days:z.number().int().min(3).max(30).default(7)}, annotations: {readOnlyHint:true},
	}, async ({days}) => {
		try { return json(trends(await getDailyRows(await client(), 2*days+2), days)); }
		catch (err) { return errorResult(err); }
	});

	server.registerTool(
		"get_daily_summary",
		{
			title: "Daily summary",
			description:
				"Steps, distance, floors, active calories, heart rate (avg/min/max), resting heart rate, HRV, active zone minutes, weight and sleep hours, one row per day. Start here for 'how am I doing' questions.",
			inputSchema: { days: daysParam(90, 7) },
		},
		async ({ days }) => {
			try {
				const rows = await getDailyRows(await client(), days);
				return json({ user: props.name, timezone: "UTC dates", days: rows });
			} catch (err) {
				return errorResult(err);
			}
		},
	);

	server.registerTool(
		"get_sleep",
		{
			title: "Sleep",
			description:
				"Sleep sessions with time asleep, time awake, sleep stages (light/deep/REM in minutes) and efficiency. Dated by the morning you woke up.",
			inputSchema: { days: daysParam(90, 7) },
		},
		async ({ days }) => {
			try {
				return json({ sleep: await getSleep(await client(), days) });
			} catch (err) {
				return errorResult(err);
			}
		},
	);

	server.registerTool(
		"get_heart",
		{
			title: "Heart rate & HRV",
			description: "Daily resting heart rate, heart rate variability (HRV, ms), and average/min/max heart rate.",
			inputSchema: { days: daysParam(90, 14) },
		},
		async ({ days }) => {
			try {
				const rows = await getDailyRows(await client(), days);
				return json({
					heart: rows.map(({ date, restingHr, hrvMs, hrAvg, hrMin, hrMax }) => ({ date, restingHr, hrvMs, hrAvg, hrMin, hrMax })),
				});
			} catch (err) {
				return errorResult(err);
			}
		},
	);

	server.registerTool(
		"get_activity",
		{
			title: "Activity",
			description: "Daily steps, distance (km), floors, active calories and Active Zone Minutes.",
			inputSchema: { days: daysParam(90, 7) },
		},
		async ({ days }) => {
			try {
				const rows = await getDailyRows(await client(), days);
				return json({
					activity: rows.map(({ date, steps, distanceKm, floors, activeKcal, azmFatBurn, azmCardio, azmPeak, azmTotal }) => ({
						date,
						steps,
						distanceKm,
						floors,
						activeKcal,
						azmFatBurn,
						azmCardio,
						azmPeak,
						azmTotal,
					})),
				});
			} catch (err) {
				return errorResult(err);
			}
		},
	);

	server.registerTool(
		"get_workouts",
		{
			title: "Workouts",
			description: "Logged exercise sessions: type, duration, distance, calories, average and max heart rate.",
			inputSchema: { days: daysParam(90, 14) },
		},
		async ({ days }) => {
			try {
				return json({ workouts: await getWorkouts(await client(), days) });
			} catch (err) {
				return errorResult(err);
			}
		},
	);

	server.registerTool(
		"get_trends",
		{
			title: "Trends",
			description:
				"Compare the last N days with the N days before: average steps, sleep, resting HR, HRV, active calories, zone minutes and weight, with percent change. Good for 'am I improving?' questions.",
			inputSchema: { days: daysParam(45, 14) },
		},
		async ({ days }) => {
			try {
				const rows = await getDailyRows(await client(), days * 2);
				return json(buildTrend(rows, days));
			} catch (err) {
				return errorResult(err);
			}
		},
	);

	server.registerTool(
		"get_devices",
		{
			title: "Devices & profile",
			description: "Which Fitbit / Pixel Watch devices are paired, plus profile and unit settings. Useful to confirm the connection works.",
			inputSchema: {},
		},
		async () => {
			try {
				const c = await client();
				const [devices, settings] = await Promise.all([c.pairedDevices(), c.settings().catch(() => null)]);
				return json({ account: props.email, devices: devices.pairedDevices ?? [], settings });
			} catch (err) {
				return errorResult(err);
			}
		},
	);

	server.registerTool(
		"get_raw",
		{
			title: "Raw data (debug)",
			description:
				"Advanced: fetch raw Google Health API data points for any data type (e.g. 'steps', 'heart-rate', 'sleep', 'oxygen-saturation'). Use when a summary tool is missing something.",
			inputSchema: {
				dataType: z.string().regex(/^[a-z][a-z0-9-]{0,75}$/).describe("Kebab-case data type, e.g. 'oxygen-saturation'"),
				days: daysParam(30, 1),
				limit: z.number().int().min(1).max(500).default(50),
			},
		},
		async ({ dataType, days, limit }) => {
			try {
				const c = await client();
				const start = new Date();
				start.setUTCDate(start.getUTCDate() - days);
				const points = await c.reconcile(dataType, { start, end: new Date(), pageSize: Math.min(limit, 25), maxPages: 2 });
				return json({ dataType, count: points.length, points: points.slice(0, limit) });
			} catch (err) {
				return errorResult(err);
			}
		},
	);

	return server;
}
