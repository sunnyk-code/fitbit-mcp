/**
 * Higher-level data access shared by the MCP tools and the dashboard.
 * Everything here returns small, plain objects.
 */
import {
	HealthClient,
	HealthApiError,
	applyRollup,
	average,
	daysAgoUtc,
	normalizeDailySample,
	normalizeExercise,
	normalizeSleep,
	pctChange,
	rollupDate,
	toCivil,
	type DailyRow,
	type SleepSummary,
	type WorkoutSummary,
} from "./health";

/** Rollup data types we pull for the daily table. */
const ROLLUP_TYPES = ["steps", "distance", "floors", "active-energy-burned", "heart-rate", "active-zone-minutes", "weight"];

/** Google caps heart-rate / calories rollups at 14 days per request. */
const ROLLUP_MAX_DAYS: Record<string, number> = { "heart-rate": 14, "active-energy-burned": 14, "total-calories": 14 };

async function settle<T>(p: Promise<T>): Promise<T | null> {
	try {
		return await p;
	} catch (err) {
		// Missing scope / no data for a type shouldn't sink the whole request.
		if (err instanceof HealthApiError && (err.status === 403 || err.status === 404 || err.status === 400)) {
			console.warn("Unavailable metric", err.status);
			return null;
		}
		throw err;
	}
}

/** One DailyRow per UTC day for the last `days` days (oldest first). */
export async function getDailyRows(client: HealthClient, days: number): Promise<DailyRow[]> {
	const start = daysAgoUtc(days - 1);
	const end = daysAgoUtc(-1); // tomorrow 00:00 UTC, exclusive
	const rows = new Map<string, DailyRow>();
	for (let i = 0; i < days; i++) {
		const d = new Date(start);
		d.setUTCDate(d.getUTCDate() + i);
		const key = d.toISOString().slice(0, 10);
		rows.set(key, { date: key });
	}

	const jobs: Promise<void>[] = [];

	for (const type of ROLLUP_TYPES) {
		const maxDays = ROLLUP_MAX_DAYS[type] ?? 90;
		// Chunk requests to respect Google's per-request range limits.
		for (let offset = 0; offset < days; offset += maxDays) {
			const chunkStart = new Date(start);
			chunkStart.setUTCDate(chunkStart.getUTCDate() + offset);
			const chunkEnd = new Date(chunkStart);
			chunkEnd.setUTCDate(chunkEnd.getUTCDate() + Math.min(maxDays, days - offset));
			jobs.push(
				settle(client.dailyRollup(type, toCivil(chunkStart), toCivil(chunkEnd))).then((points) => {
					for (const p of points ?? []) {
						const row = rows.get(rollupDate(p));
						if (row) applyRollup(row, type, p);
					}
				}),
			);
		}
	}

	// Daily samples: resting HR and HRV.
	for (const [type, field] of [
		["daily-resting-heart-rate", "restingHr"],
		["daily-heart-rate-variability", "hrvMs"],
		["daily-sleep-temperature-derivations", "skinDeltaC"],
	] as const) {
		jobs.push(
			settle(client.reconcile(type, { start, end, pageSize: 1000 })).then((points) => {
				for (const p of points ?? []) {
					const s = normalizeDailySample(type, p);
					const row = s && rows.get(s.date);
					if (row) (row as any)[field] = s.value;
				}
			}),
		);
	}

	// Sleep: attach hours to the day you woke up.
	jobs.push(
		settle(getSleep(client, days)).then((sleeps) => {
			for (const s of sleeps ?? []) {
				const row = rows.get(s.date);
				if (row && s.hoursAsleep != null && s.type !== "SECONDARY" && (s.type ?? "SLEEP") !== "NAPPING") {
					row.sleepHours = Math.max(row.sleepHours ?? 0, s.hoursAsleep);
				}
			}
		}),
	);

	await Promise.all(jobs);
	return [...rows.values()];
}

export async function getSleep(client: HealthClient, days: number): Promise<SleepSummary[]> {
	// Sleep sessions are keyed by start; look back one extra day so last night is included.
	const start = daysAgoUtc(days);
	const end = daysAgoUtc(-1);
	const points = await client.reconcile("sleep", { start, end, pageSize: 25, maxPages: 8 });
	return points
		.map(normalizeSleep)
		.filter((s): s is SleepSummary => !!s)
		.filter((s) => s.end >= start.toISOString())
		.sort((a, b) => a.start.localeCompare(b.start));
}

export async function getWorkouts(client: HealthClient, days: number): Promise<WorkoutSummary[]> {
	const start = daysAgoUtc(days - 1);
	const end = daysAgoUtc(-1);
	const points = await client.reconcile("exercise", { start, end, pageSize: 25, maxPages: 8 });
	return points
		.map(normalizeExercise)
		.filter((w): w is WorkoutSummary => !!w)
		.sort((a, b) => a.start.localeCompare(b.start));
}

export interface TrendReport {
	days: number;
	current: Partial<DailyRow> & { label: string };
	previous: Partial<DailyRow> & { label: string };
	changePct: Partial<Record<keyof DailyRow, number>>;
	rows: DailyRow[];
}

/** Compare the last `days` days with the `days` before that. */
export function buildTrend(rows: DailyRow[], days: number): TrendReport {
	const recent = rows.slice(-days);
	const prior = rows.slice(-2 * days, -days);
	const summarize = (xs: DailyRow[], label: string) => ({
		label,
		steps: average(xs.map((r) => r.steps)),
		distanceKm: average(xs.map((r) => r.distanceKm)),
		activeKcal: average(xs.map((r) => r.activeKcal)),
		restingHr: average(xs.map((r) => r.restingHr)),
		hrvMs: average(xs.map((r) => r.hrvMs)),
		sleepHours: average(xs.map((r) => r.sleepHours)),
		azmTotal: average(xs.map((r) => r.azmTotal)),
		weightKg: average(xs.map((r) => r.weightKg)),
	});
	const current = summarize(recent, `last ${days} days`);
	const previous = summarize(prior, `${days} days before that`);
	const changePct: TrendReport["changePct"] = {};
	for (const k of ["steps", "distanceKm", "activeKcal", "restingHr", "hrvMs", "sleepHours", "azmTotal", "weightKg"] as const) {
		const c = pctChange(current[k], previous[k]);
		if (c != null) changePct[k] = c;
	}
	return { days, current, previous, changePct, rows: recent };
}
