import type { DailyRow } from "./health";

const signals = ["sleepHours", "hrvMs", "restingHr", "skinDeltaC"] as const;
const all = [...signals, "steps", "azmTotal"] as const;
type Metric = typeof all[number];
const round = (v: number) => Math.round(v * 100) / 100;
const shift = (date: string, days: number) =>
  new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);

export function easternDate(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", {timeZone: "America/New_York"}).format(now);
}

function stats(rows: DailyRow[], key: Metric) {
  const values = rows.map(r => r[key]).filter((x): x is number =>
    x != null && Number.isFinite(x) && (key === "skinDeltaC" || x > 0 ||
      (x === 0 && (key === "steps" || key === "azmTotal"))));
  return { n: values.length, mean: values.length ?
    round(values.reduce((a,b) => a+b,0) / values.length) : null };
}

function compare(current: DailyRow[], previous: DailyRow[], key: Metric, minimum: number) {
  const a = stats(current,key), b = stats(previous,key);
  const ok = a.n >= minimum && b.n >= minimum && a.mean != null && b.mean != null;
  const delta = ok ? round(a.mean! - b.mean!) : null;
  return { current:a, previous:b, delta,
    percent: delta != null && b.mean && key !== "skinDeltaC" ? round(100*delta/b.mean) : null };
}

export function recovery(rows: DailyRow[], date=easternDate()) {
  const today = rows.filter(r => r.date === date);
  const prior = rows.filter(r => r.date >= shift(date,-30) && r.date < date);
  const yesterday = prior.find(r => r.date === shift(date,-1));
  return {
    date, latestSleepDate: rows.filter(r => r.date <= date && r.sleepHours).map(r=>r.date).sort().pop() ?? null,
    missing: signals.filter(k => !stats(today,k).n),
    baseline: "Prior 30 calendar days. Deltas require 7 recorded days per metric. No imputation.",
    metrics: Object.fromEntries(signals.map(k => {
      const c = compare(today, prior, k, 1);
      if (c.previous.n < 7) c.delta = c.percent = null;
      return [k,c];
    })),
    previousActivity: { date: shift(date,-1), steps: yesterday?.steps ?? null,
      activeZoneMinutes: yesterday?.azmTotal ?? null },
    note: "No Fitbit readiness score. If sleep is missing, flag possible sync delay. Skin delta is relative to Google's baseline."
  };
}

export function trends(rows: DailyRow[], days: number, today=easternDate()) {
  if (!Number.isInteger(days) || days < 3 || days > 30) throw new Error("Use 3–30 days");
  const start = shift(today,-days), previousStart = shift(start,-days);
  const recent = rows.filter(r => r.date >= start && r.date < today);
  const prior = rows.filter(r => r.date >= previousStart && r.date < start);
  const minimum = Math.ceil(days * 0.7);
  return {start, end:shift(today,-1), previousStart, previousEnd:shift(start,-1),
    minimumDaysPerPeriod: minimum, metrics:Object.fromEntries(all.map(k =>
      [k, compare(recent,prior,k,minimum)])),
    note:"Daily means over observed days. Insufficient coverage suppresses change. Associations do not establish cause."};
}
