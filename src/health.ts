/**
 * Minimal Google Health API v4 client + normalizers that turn Google's
 * verbose data points into small, Claude-friendly summaries.
 *
 * API reference: https://developers.google.com/health/reference/rest
 */

export const HEALTH_BASE = "https://health.googleapis.com/v4";

export class HealthApiError extends Error {
	constructor(
		public status: number,
		public body: string,
		public url: string,
	) {
		super(`Google Health API ${status} for ${url}: ${body.slice(0, 500)}`);
		this.name = "HealthApiError";
	}
}

// ---------- Raw API types (loosely typed; Google's JSON is large) ----------

export type CivilDate = { year: number; month: number; day: number };
export type RawDataPoint = Record<string, any>;
export type RawRollupPoint = Record<string, any>;

// ---------- Client ----------

export class HealthClient {
	constructor(private accessToken: string) {}

	private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
		const url = path.startsWith("http") ? path : `${HEALTH_BASE}${path}`;
		const resp = await fetch(url, {
			...init,
			headers: {
				Authorization: `Bearer ${this.accessToken}`,
				"Content-Type": "application/json",
				...(init.headers ?? {}),
			},
		});
		if (!resp.ok) throw new HealthApiError(resp.status, await resp.text(), url);
		return (await resp.json()) as T;
	}

	/** Profile: display name, etc. */
	profile() {
		return this.request<Record<string, any>>("/users/me/profile");
	}

	/** Settings: units and time zone. */
	settings() {
		return this.request<Record<string, any>>("/users/me/settings");
	}

	/** Paired devices (which Fitbit / Pixel Watch is syncing). */
	pairedDevices() {
		return this.request<{ pairedDevices?: Record<string, any>[] }>("/users/me/pairedDevices");
	}

	/**
	 * Reconciled (de-duplicated) data points for a data type in a time window.
	 * Follows pagination up to `maxPages`.
	 */
	async reconcile(
		dataType: string,
		opts: { start: Date; end: Date; pageSize?: number; maxPages?: number },
	): Promise<RawDataPoint[]> {
		const field = filterFieldFor(dataType);
		const format = (d: Date) => field.endsWith(".date") ? d.toISOString().slice(0, 10) : d.toISOString();
		const filter = `${field} >= "${format(opts.start)}" AND ${field} < "${format(opts.end)}"`;
		const out: RawDataPoint[] = [];
		let pageToken: string | undefined;
		const maxPages = opts.maxPages ?? 5;
		for (let i = 0; i < maxPages; i++) {
			const params = new URLSearchParams({ filter });
			if (opts.pageSize) params.set("pageSize", String(opts.pageSize));
			if (pageToken) params.set("pageToken", pageToken);
			const data = await this.request<{ dataPoints?: RawDataPoint[]; nextPageToken?: string }>(
				`/users/me/dataTypes/${dataType}/dataPoints:reconcile?${params}`,
			);
			// reconcile wraps each point as { dataPoint, dataSources }; list returns points directly.
			for (const p of data.dataPoints ?? []) out.push(p.dataPoint ?? p);
			pageToken = data.nextPageToken;
			if (!pageToken) break;
		}
		return out;
	}

	/** Daily rollups (one row per day) for a data type between two civil dates. End is exclusive. */
	async dailyRollup(dataType: string, start: CivilDate, end: CivilDate): Promise<RawRollupPoint[]> {
		const data = await this.request<{ rollupDataPoints?: RawRollupPoint[]; dailyRollupDataPoints?: RawRollupPoint[] }>(
			`/users/me/dataTypes/${dataType}/dataPoints:dailyRollUp`,
			{
				method: "POST",
				body: JSON.stringify({
					range: { start: { date: start }, end: { date: end } },
					windowSizeDays: 1,

				}),
			},
		);
		return data.rollupDataPoints ?? data.dailyRollupDataPoints ?? [];
	}
}

/**
 * AIP-160 filter field for a data type. Google's examples use the proto field
 * path, e.g. `steps.interval.start_time`. Session/interval types filter on
 * interval start; sample types on sample physical time.
 */
export function filterFieldFor(dataType: string): string {
	const proto = dataType.replace(/-/g, "_");
	if (proto.startsWith("daily_")) return proto + ".date";
	if (proto === "sleep") return "sleep.interval.end_time";
	const sampleTypes = new Set([
		"heart_rate",
		"heart_rate_variability",
		"oxygen_saturation",
		"respiratory_rate",
		"weight",
		"body_fat",
		"blood_glucose",
		"blood_pressure",
		"vo2_max",
		"daily_resting_heart_rate",
		"daily_heart_rate_variability",
		"daily_oxygen_saturation",
		"daily_respiratory_rate",
		"core_body_temperature",
	]);
	if (sampleTypes.has(proto)) return `${proto}.sample_time.physical_time`;
	return `${proto}.interval.start_time`;
}

// ---------- Date helpers ----------

export function toCivil(d: Date): CivilDate {
	return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

export function civilToString(c: CivilDate | undefined): string {
	if (!c) return "";
	return `${c.year}-${String(c.month).padStart(2, "0")}-${String(c.day).padStart(2, "0")}`;
}

/** Start of the UTC day `daysAgo` days before today. */
export function daysAgoUtc(daysAgo: number): Date {
	const d = new Date();
	d.setUTCHours(0, 0, 0, 0);
	d.setUTCDate(d.getUTCDate() - daysAgo);
	return d;
}

/** Google returns durations as strings like "28800s". */
export function parseDurationSeconds(v: unknown): number {
	if (v == null) return 0;
	if (typeof v === "number") return v;
	const m = /^(-?\d+(?:\.\d+)?)s$/.exec(String(v));
	return m ? Number(m[1]) : Number(v) || 0;
}

function num(v: unknown): number | undefined {
	if (v == null || v === "") return undefined;
	const n = Number(v);
	return Number.isFinite(n) ? n : undefined;
}

function round(n: number | undefined, dp = 1): number | undefined {
	if (n == null) return undefined;
	const f = 10 ** dp;
	return Math.round(n * f) / f;
}

/** Pick a field whether Google sent it camelCase or snake_case. */
function pick(obj: Record<string, any> | undefined, ...keys: string[]): any {
	if (!obj) return undefined;
	for (const k of keys) {
		if (obj[k] != null) return obj[k];
		const snake = k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
		if (obj[snake] != null) return obj[snake];
	}
	return undefined;
}

// ---------- Normalizers ----------

export interface SleepSummary {
	date: string; // the morning you woke up (UTC date of interval end)
	start: string;
	end: string;
	type?: string;
	hoursAsleep?: number;
	minutesAsleep?: number;
	minutesAwake?: number;
	stages?: { light?: number; deep?: number; rem?: number; awake?: number }; // minutes
	efficiencyPct?: number;
}

export function normalizeSleep(dp: RawDataPoint): SleepSummary | null {
	const s = dp.sleep ?? dp;
	const interval = pick(s, "interval", "sessionTimeInterval") ?? {};
	const start: string | undefined = pick(interval, "startTime");
	const end: string | undefined = pick(interval, "endTime");
	if (!start || !end) return null;

	const summary = pick(s, "sleepSummary", "summary") ?? {};
	const stages: SleepSummary["stages"] = {};
	const stageSummaries: any[] = pick(summary, "stagesSummary", "stageSummaries", "stageSummary") ?? [];
	for (const st of stageSummaries) {
		const type = String(pick(st, "stage", "type") ?? "").toUpperCase();
		const mins = num(st.minutes) ?? parseDurationSeconds(pick(st, "duration")) / 60;
		if (type === "LIGHT") stages.light = round((stages.light ?? 0) + mins, 0);
		else if (type === "DEEP") stages.deep = round((stages.deep ?? 0) + mins, 0);
		else if (type === "REM") stages.rem = round((stages.rem ?? 0) + mins, 0);
		else if (type === "AWAKE") stages.awake = round((stages.awake ?? 0) + mins, 0);
	}
	// Fall back to raw stage records if there is no summary.
	if (stageSummaries.length === 0) {
		const raw: any[] = pick(s, "sleepStages", "stages") ?? [];
		for (const st of raw) {
			const type = String(pick(st, "type", "stage") ?? "").toUpperCase();
			const a = pick(st, "startTime");
			const b = pick(st, "endTime");
			if (!a || !b) continue;
			const mins = (new Date(b).getTime() - new Date(a).getTime()) / 60000;
			if (type === "LIGHT") stages.light = round((stages.light ?? 0) + mins, 0);
			else if (type === "DEEP") stages.deep = round((stages.deep ?? 0) + mins, 0);
			else if (type === "REM") stages.rem = round((stages.rem ?? 0) + mins, 0);
			else if (type === "AWAKE") stages.awake = round((stages.awake ?? 0) + mins, 0);
		}
	}

	let minutesAsleep = num(pick(summary, "minutesAsleep"));
	const totalDur = pick(summary, "totalSleepDuration", "totalDuration");
	if (minutesAsleep == null && totalDur != null) minutesAsleep = parseDurationSeconds(totalDur) / 60;
	if (minutesAsleep == null) {
		const sum = (stages.light ?? 0) + (stages.deep ?? 0) + (stages.rem ?? 0);
		if (sum > 0) minutesAsleep = sum;
	}
	let minutesAwake = num(pick(summary, "minutesAwake"));
	if (minutesAwake == null && stages.awake != null) minutesAwake = stages.awake;

	const inBed = (new Date(end).getTime() - new Date(start).getTime()) / 60000;
	const efficiency = minutesAsleep != null && inBed > 0 ? round((minutesAsleep / inBed) * 100, 0) : undefined;

	return {
		date: interval.civilEndTime?.date ? civilToString(interval.civilEndTime.date) : end.slice(0, 10),
		start,
		end,
		type: s.metadata?.mainSleep === false ? "SECONDARY" : pick(s, "sleepType", "type"),
		minutesAsleep: round(minutesAsleep, 0),
		hoursAsleep: minutesAsleep != null ? round(minutesAsleep / 60, 2) : undefined,
		minutesAwake: round(minutesAwake, 0),
		stages: Object.keys(stages).length ? stages : undefined,
		efficiencyPct: efficiency,
	};
}

export interface WorkoutSummary {
	date: string;
	start: string;
	end: string;
	type: string;
	name?: string;
	durationMin?: number;
	activeMin?: number;
	distanceKm?: number;
	kcal?: number;
	avgHr?: number;
	maxHr?: number;
}

export function normalizeExercise(dp: RawDataPoint): WorkoutSummary | null {
	const e = dp.exercise ?? dp;
	const interval = pick(e, "sessionTimeInterval", "interval") ?? {};
	const start: string | undefined = pick(interval, "startTime");
	const end: string | undefined = pick(interval, "endTime");
	if (!start || !end) return null;
	const meta = pick(e, "exerciseMetadata", "metricsSummary") ?? {};
	const activeSec = parseDurationSeconds(pick(e, "activeDuration") ?? pick(meta, "activeDuration"));
	const distanceM = num(pick(meta, "distanceMeters", "distance"));
	return {
		date: start.slice(0, 10),
		start,
		end,
		type: String(pick(e, "exerciseType") ?? "UNKNOWN"),
		name: pick(e, "displayName") ?? pick(meta, "displayName"),
		durationMin: round((new Date(end).getTime() - new Date(start).getTime()) / 60000, 0),
		activeMin: activeSec ? round(activeSec / 60, 0) : undefined,
		distanceKm: distanceM != null ? round(distanceM / 1000, 2) : undefined,
		kcal: round(num(pick(meta, "activeEnergyBurnKcal", "calories", "kcal")), 0),
		avgHr: num(pick(meta, "avgHeartRateBpm", "averageHeartRateBpm")),
		maxHr: num(pick(meta, "maxHeartRateBpm")),
	};
}

export interface DailyRow {
	date: string;
	steps?: number;
	distanceKm?: number;
	floors?: number;
	activeKcal?: number;
	totalKcal?: number;
	hrAvg?: number;
	hrMin?: number;
	hrMax?: number;
	restingHr?: number;
	hrvMs?: number;
	azmFatBurn?: number;
	azmCardio?: number;
	azmPeak?: number;
	azmTotal?: number;
	weightKg?: number;
	sleepHours?: number;
	skinDeltaC?: number;
}

/** Date string from a rollup row, tolerant of the documented shapes. */
export function rollupDate(row: RawRollupPoint): string {
	const civil = pick(row, "civilStartTime");
	const d: unknown = pick(civil, "date") ?? pick(row, "date") ?? civil;
	if (d && typeof d === "object" && "year" in d) return civilToString(d as CivilDate);
	if (typeof d === "string") return d.slice(0, 10);
	return "";
}

/** Merge one rollup row for `dataType` into the DailyRow for its date. */
export function applyRollup(target: DailyRow, dataType: string, row: RawRollupPoint): void {
	const v = row.data ?? row;
	switch (dataType) {
		case "steps": {
			const s = pick(v, "steps") ?? v;
			target.steps = num(pick(s, "stepsSum", "count", "sum"));
			break;
		}
		case "distance": {
			const s = pick(v, "distance") ?? v;
			const m = num(pick(s, "metersSum", "meters", "sum"));
			target.distanceKm = m != null ? round(m / 1000, 2) : undefined;
			break;
		}
		case "floors": {
			const s = pick(v, "floors") ?? v;
			target.floors = round(num(pick(s, "floorsSum", "sum")), 0);
			break;
		}
		case "active-energy-burned": {
			const s = pick(v, "activeEnergyBurned") ?? v;
			const kcal = num(pick(s, "kcalSum", "kilocalories"));
			const kj = num(pick(s, "kilojoules"));
			target.activeKcal = round(kcal ?? (kj != null ? kj / 4.184 : undefined), 0);
			break;
		}
		case "total-calories": {
			const s = pick(v, "totalCalories") ?? v;
			target.totalKcal = round(num(pick(s, "kcalSum", "kilocalories")), 0);
			break;
		}
		case "heart-rate": {
			const s = pick(v, "heartRate") ?? v;
			target.hrAvg = round(num(pick(s, "bpmAvg", "averageBpm")), 0);
			target.hrMin = num(pick(s, "bpmMin", "minBpm"));
			target.hrMax = num(pick(s, "bpmMax", "maxBpm"));
			break;
		}
		case "active-zone-minutes": {
			const s = pick(v, "activeZoneMinutes") ?? v;
			target.azmFatBurn = num(pick(s, "sumInFatBurnHeartZone"));
			target.azmCardio = num(pick(s, "sumInCardioHeartZone"));
			target.azmPeak = num(pick(s, "sumInPeakHeartZone"));
			const total = (target.azmFatBurn ?? 0) + (target.azmCardio ?? 0) + (target.azmPeak ?? 0);
			target.azmTotal = total || undefined;
			break;
		}
		case "weight": {
			const s = pick(v, "weight") ?? v;
			const w = pick(s, "weightAvg", "average") ?? s;
			const kg = num(pick(w, "kilograms", "value"));
			target.weightKg = round(kg, 1);
			break;
		}
	}
}

/** Daily sample types (resting HR, HRV) come back as data points, one per day. */
export function normalizeDailySample(dataType: string, dp: RawDataPoint): { date: string; value: number } | null {
	const key = dataType.replace(/-([a-z])/g, (_, c) => c.toUpperCase()); // daily-resting-heart-rate -> dailyRestingHeartRate
	const s = dp[key] ?? dp;
	const sampleTime = pick(s, "sampleTime") ?? {};
	const when: string | undefined = pick(sampleTime, "physicalTime") ?? pick(s, "date");
	let date = "";
	if (typeof when === "string") date = when.slice(0, 10);
	else if (when && typeof when === "object") date = civilToString(when as CivilDate);
	if (!date) return null;
	if (dataType === "daily-sleep-temperature-derivations") {
		const n = num(s.nightlyTemperatureCelsius), b = num(s.baselineTemperatureCelsius);
		return n == null || b == null ? null : { date, value: Math.round((n-b)*100)/100 };
	}
	const value = num(pick(s, "averageHeartRateVariabilityMilliseconds", "bpm", "beatsPerMinute", "millis", "rmssdMillis", "value"));
	if (value == null) return null;
	return { date, value };
}

// ---------- Aggregation helpers ----------

export function average(nums: (number | undefined)[]): number | undefined {
	const xs = nums.filter((n): n is number => typeof n === "number" && Number.isFinite(n));
	if (!xs.length) return undefined;
	return round(xs.reduce((a, b) => a + b, 0) / xs.length, 1);
}

export function pctChange(current?: number, previous?: number): number | undefined {
	if (current == null || previous == null || previous === 0) return undefined;
	return round(((current - previous) / previous) * 100, 0);
}
