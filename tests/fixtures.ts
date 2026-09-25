/**
 * Sample Google Health API responses, shaped per the v4 REST docs.
 * If the real API differs, update these to match a `get_raw` dump and fix the normalizers.
 */

export const sleepPoint = {
	name: "users/me/dataTypes/sleep/dataPoints/abc",
	sleep: {
		interval: { startTime: "2026-09-23T22:40:00Z", endTime: "2026-09-24T06:55:00Z" },
		sleepType: "SLEEP",
		sleepSummary: {
			totalSleepDuration: "26700s", // 7h25m
			stageSummaries: [
				{ stage: "LIGHT", duration: "15000s" },
				{ stage: "DEEP", duration: "5400s" },
				{ stage: "REM", duration: "6300s" },
				{ stage: "AWAKE", duration: "3000s" },
			],
		},
	},
};

export const napPoint = {
	sleep: {
		interval: { startTime: "2026-09-24T14:00:00Z", endTime: "2026-09-24T14:40:00Z" },
		sleepType: "NAPPING",
		sleepSummary: { totalSleepDuration: "2100s" },
	},
};

export const exercisePoint = {
	exercise: {
		sessionTimeInterval: { startTime: "2026-09-24T07:10:00Z", endTime: "2026-09-24T07:52:00Z" },
		exerciseType: "RUNNING",
		exerciseMetadata: { activeEnergyBurnKcal: 412.4, avgHeartRateBpm: 151, maxHeartRateBpm: 176, distanceMeters: 6820 },
	},
};

export const restingHrPoint = {
	dailyRestingHeartRate: { sampleTime: { physicalTime: "2026-09-24T00:00:00Z" }, bpm: 58 },
};

export const hrvPoint = {
	dailyHeartRateVariability: { sampleTime: { physicalTime: "2026-09-24T00:00:00Z" }, millis: 42 },
};

export const stepsRollup = {
	civilStartTime: { date: { year: 2026, month: 9, day: 24 } },
	civilEndTime: { date: { year: 2026, month: 9, day: 25 } },
	steps: { stepsSum: "10432" },
};

export const heartRateRollup = {
	civilStartTime: { date: { year: 2026, month: 9, day: 24 } },
	heartRate: { bpmMin: "49", bpmMax: "171", bpmAvg: 72.4 },
};

export const azmRollup = {
	civilStartTime: { date: { year: 2026, month: 9, day: 24 } },
	activeZoneMinutes: { sumInFatBurnHeartZone: "22", sumInCardioHeartZone: "14", sumInPeakHeartZone: "3" },
};

export const distanceRollup = {
	civilStartTime: { date: { year: 2026, month: 9, day: 24 } },
	distance: { metersSum: 7840.5 },
};

export const activeEnergyRollup = {
	civilStartTime: { date: { year: 2026, month: 9, day: 24 } },
	activeEnergyBurned: { kcalSum: 612.2 },
};
