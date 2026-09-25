import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
	applyRollup,
	average,
	filterFieldFor,
	normalizeDailySample,
	normalizeExercise,
	normalizeSleep,
	parseDurationSeconds,
	pctChange,
	rollupDate,
	type DailyRow,
} from "../src/health";
import { buildTrend } from "../src/data";
import * as fx from "./fixtures";

describe("normalizeSleep", () => {
	it("summarises a night of sleep", () => {
		const s = normalizeSleep(fx.sleepPoint)!;
		assert.equal(s.date, "2026-09-24");
		assert.equal(s.minutesAsleep, 445);
		assert.equal(s.hoursAsleep, 7.42);
		assert.deepEqual(s.stages, { light: 250, deep: 90, rem: 105, awake: 50 });
		assert.equal(s.minutesAwake, 50);
		assert.equal(s.efficiencyPct, 90); // 445 / 495 in bed
	});
	it("handles naps with no stages", () => {
		const s = normalizeSleep(fx.napPoint)!;
		assert.equal(s.type, "NAPPING");
		assert.equal(s.minutesAsleep, 35);
		assert.equal(s.stages, undefined);
	});
	it("returns null without an interval", () => {
		assert.equal(normalizeSleep({ sleep: {} }), null);
	});
});

describe("normalizeExercise", () => {
	it("summarises a run", () => {
		const w = normalizeExercise(fx.exercisePoint)!;
		assert.equal(w.type, "RUNNING");
		assert.equal(w.durationMin, 42);
		assert.equal(w.distanceKm, 6.82);
		assert.equal(w.kcal, 412);
		assert.equal(w.avgHr, 151);
		assert.equal(w.maxHr, 176);
	});
});

describe("daily samples and rollups", () => {
	it("reads resting HR and HRV", () => {
		assert.deepEqual(normalizeDailySample("daily-resting-heart-rate", fx.restingHrPoint), { date: "2026-09-24", value: 58 });
		assert.deepEqual(normalizeDailySample("daily-heart-rate-variability", fx.hrvPoint), { date: "2026-09-24", value: 42 });
	});
	it("reads rollup dates in either documented shape", () => {
		assert.equal(rollupDate(fx.stepsRollup), "2026-09-24");
		assert.equal(rollupDate({ date: { year: 2026, month: 1, day: 5 } }), "2026-01-05");
	});
	it("applies rollups to a row, camelCase or snake_case", () => {
		const row: DailyRow = { date: "2026-09-24" };
		applyRollup(row, "steps", fx.stepsRollup);
		applyRollup(row, "heart-rate", fx.heartRateRollup);
		applyRollup(row, "active-zone-minutes", fx.azmRollup);
		applyRollup(row, "distance", fx.distanceRollup);
		applyRollup(row, "active-energy-burned", fx.activeEnergyRollup);
		applyRollup(row, "weight", { weight: { weight_avg: { kilograms: 74.36 } } });
		assert.equal(row.steps, 10432);
		assert.equal(row.hrAvg, 72);
		assert.equal(row.hrMin, 49);
		assert.equal(row.hrMax, 171);
		assert.equal(row.azmTotal, 39);
		assert.equal(row.distanceKm, 7.84);
		assert.equal(row.activeKcal, 612);
		assert.equal(row.weightKg, 74.4);
	});
});

describe("helpers", () => {
	it("parses durations", () => {
		assert.equal(parseDurationSeconds("28800s"), 28800);
		assert.equal(parseDurationSeconds("1.5s"), 1.5);
		assert.equal(parseDurationSeconds(undefined), 0);
	});
	it("builds filter fields", () => {
		assert.equal(filterFieldFor("steps"), "steps.interval.start_time");
		assert.equal(filterFieldFor("heart-rate"), "heart_rate.sample_time.physical_time");
		assert.equal(filterFieldFor("daily-resting-heart-rate"), "daily_resting_heart_rate.sample_time.physical_time");
	});
	it("averages and percent change", () => {
		assert.equal(average([1, undefined, 3]), 2);
		assert.equal(average([]), undefined);
		assert.equal(pctChange(110, 100), 10);
		assert.equal(pctChange(90, 100), -10);
		assert.equal(pctChange(5, 0), undefined);
	});
	it("builds a trend comparing two windows", () => {
		const rows: DailyRow[] = [];
		for (let i = 0; i < 14; i++) rows.push({ date: `2026-09-${String(i + 1).padStart(2, "0")}`, steps: i < 7 ? 8000 : 10000, restingHr: i < 7 ? 60 : 57 });
		const t = buildTrend(rows, 7);
		assert.equal(t.current.steps, 10000);
		assert.equal(t.previous.steps, 8000);
		assert.equal(t.changePct.steps, 25);
		assert.equal(t.changePct.restingHr, -5);
		assert.equal(t.rows.length, 7);
	});
});
