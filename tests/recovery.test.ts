import {it} from "node:test";
import assert from "node:assert/strict";
import {recovery,trends,easternDate} from "../src/recovery";
import {filterFieldFor,normalizeDailySample,normalizeSleep} from "../src/health";

const date={year:2026,month:10,day:4};
it("uses current daily v4 fields and UTC end filter for sleep",()=>{
  assert.equal(filterFieldFor("sleep"),"sleep.interval.end_time");
  assert.equal(filterFieldFor("daily-heart-rate-variability"),"daily_heart_rate_variability.date");
  assert.equal(normalizeDailySample("daily-heart-rate-variability",{dailyHeartRateVariability:{date,averageHeartRateVariabilityMilliseconds:48}})?.value,48);
  assert.equal(normalizeDailySample("daily-sleep-temperature-derivations",{dailySleepTemperatureDerivations:{date,nightlyTemperatureCelsius:34.12,baselineTemperatureCelsius:33.95}})?.value,0.17);
  assert.equal(normalizeSleep({sleep:{interval:{startTime:"2026-10-04T01:00:00Z",endTime:"2026-10-04T08:00:00Z"},summary:{stagesSummary:[{type:"REM",minutes:"72"}]}}})?.stages?.rem,72);
});
it("respects Eastern date boundaries",()=>assert.equal(easternDate(new Date("2026-12-27T02:00Z")),"2026-12-26"));
const rows = Array.from({length:15},(_,i)=>({date:"2026-12-"+String(i+1).padStart(2,"0"),hrvMs:i<7?40:i<14?60:100,steps:0,skinDeltaC:0}));
it("uses prior days only and retains real zero activity",()=>{
  const r=recovery(rows,"2026-12-15");
  assert.equal(r.metrics.hrvMs.previous.mean,50);
  assert.equal(r.metrics.hrvMs.percent,100);
  assert.equal(r.previousActivity.steps,0);
  assert.equal(r.metrics.skinDeltaC.percent,null);
  assert.ok(r.missing.includes("sleepHours"));
});
it("excludes today's outlier and suppresses sparse comparisons",()=>{
  const t=trends(rows,7,"2026-12-15");
  assert.equal(t.metrics.hrvMs.percent,50);
  assert.equal(t.metrics.steps.percent,null);
  assert.equal(trends(rows.slice(4),7,"2026-12-15").metrics.hrvMs.delta,null);
  assert.throws(()=>trends([],31));
});
