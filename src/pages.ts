/**
 * Static HTML pages: home, privacy policy, dashboard.
 * Everything is inline (no external assets) so the Worker is self-contained.
 */

const baseCss = `
:root{color-scheme:light;--bg:#fcfcfb;--card:#ffffff;--ink:#0b0b0b;--ink2:#52514e;--muted:#8a8985;--line:#e6e5e0;--accent:#2a78d6;--accent-ink:#ffffff;--good:#008300;--bad:#e34948}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){color-scheme:dark;--bg:#1a1a19;--card:#242422;--ink:#ffffff;--ink2:#c3c2b7;--muted:#8f8e88;--line:#34342f;--accent:#3987e5;--good:#3fbf3f;--bad:#e66767}}
:root[data-theme="dark"]{color-scheme:dark;--bg:#1a1a19;--card:#242422;--ink:#ffffff;--ink2:#c3c2b7;--muted:#8f8e88;--line:#34342f;--accent:#3987e5;--good:#3fbf3f;--bad:#e66767}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
.wrap{max-width:960px;margin:0 auto;padding:32px 16px}
h1{font-size:28px;margin:0 0 8px}h2{font-size:18px;margin:32px 0 8px}
p{color:var(--ink2)}a{color:var(--accent)}
code{background:var(--card);border:1px solid var(--line);padding:2px 6px;border-radius:4px;font-size:14px}
.btn{display:inline-block;background:var(--accent);color:var(--accent-ink);padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:600;border:0;cursor:pointer;font-size:15px}
.btn.secondary{background:transparent;color:var(--ink2);border:1px solid var(--line)}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px}
ol li{margin:6px 0}
footer{margin-top:48px;color:var(--muted);font-size:14px}
`;

const shell = (title: string, body: string, extraHead = "") => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><style>${baseCss}</style>${extraHead}</head><body>${body}</body></html>`;

export function homeHtml(origin: string): string {
	return shell(
		"Fitbit MCP",
		`<div class="wrap">
<h1>Fitbit MCP</h1>
<p>Connect your Fitbit or Pixel Watch data to Claude. Free, open source, read-only.</p>
<div class="card">
<h2 style="margin-top:0">Add to Claude</h2>
<ol>
<li>In Claude, open <strong>Settings → Connectors → Add custom connector</strong>.</li>
<li>Paste this URL: <code>${origin}/mcp</code></li>
<li>Click <strong>Connect</strong>, then sign in with the Google account linked to your Fitbit.</li>
</ol>
<p>Then ask Claude things like <em>"How did I sleep this week?"</em> or <em>"Is my resting heart rate trending down?"</em></p>
</div>
<h2>Dashboard</h2>
<p>A simple 30-day view of your sleep, steps, resting heart rate and HRV. <a class="btn" href="/dashboard">Open dashboard</a></p>
<footer><a href="/privacy">Privacy</a> · <a href="https://github.com/ArnavSankhe/fitbit-mcp">Source on GitHub</a></footer>
</div>`,
	);
}

export function privacyHtml(origin: string): string {
	return shell(
		"Privacy · Fitbit MCP",
		`<div class="wrap">
<h1>Privacy policy</h1>
<p><strong>Service:</strong> Fitbit MCP at <code>${origin}</code>. It lets an AI assistant you choose (for example Claude) read your Fitbit / Pixel Watch data through the Google Health API, with your permission.</p>
<h2>What we access</h2>
<p>Read-only Google Health API scopes for activity &amp; fitness, sleep, and health metrics &amp; measurements, plus your basic Google profile (name, email) to identify your account. We never write to your Google Health data.</p>
<h2>What we store</h2>
<p>Only what is needed to keep the connection working: your Google user ID, name and email, an encrypted Google refresh token, and a short-lived cached access token. These live in Cloudflare Workers KV. We do <strong>not</strong> store your health data. Each request fetches it from Google and passes it to your AI assistant; nothing is retained afterwards.</p>
<h2>What we don't do</h2>
<p>We do not sell data, use it for advertising, share it with data brokers, or use it for any purpose other than answering your assistant's requests. Google Health API data is used only to provide the features you can see in this app, in line with the <a href="https://developers.google.com/health/policies/health-api-developer-user-data-policy">Google Health API Developer and User Data Policy</a>.</p>
<h2>Deleting your data</h2>
<p>Open the <a href="/dashboard">dashboard</a> and click <strong>Disconnect</strong>, or remove the connector in Claude and revoke access at <a href="https://myaccount.google.com/permissions">myaccount.google.com/permissions</a>. Either removes the stored tokens.</p>
<h2>Security</h2>
<p>All traffic is HTTPS. Tokens are encrypted at rest. The code is open source so you can verify this yourself.</p>
<footer><a href="/">Home</a></footer>
</div>`,
	);
}

export function dashboardHtml(): string {
	const css = `
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin:16px 0}
.tile{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px}
.tile .label{font-size:13px;color:var(--ink2)}
.tile .value{font-size:28px;font-weight:600;font-variant-numeric:tabular-nums;margin:2px 0}
.tile .delta{font-size:13px;color:var(--ink2)}
.tile .delta.up{color:var(--good)}.tile .delta.down{color:var(--bad)}
.charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px}
.chart{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px;position:relative}
.chart h3{margin:0 0 4px;font-size:15px}.chart .sub{font-size:13px;color:var(--ink2);margin:0 0 8px}
.chart svg{width:100%;height:auto;display:block;overflow:visible}
.bar{fill:var(--accent)}.bar:hover{opacity:.8}
.line{fill:none;stroke:var(--accent);stroke-width:2;stroke-linejoin:round}
.dot{fill:var(--accent);stroke:var(--card);stroke-width:2}
.grid-line{stroke:var(--line);stroke-width:1}
.axis{font-size:19px;fill:var(--muted)}
.tip{position:absolute;pointer-events:none;background:var(--ink);color:var(--bg);font-size:12px;padding:6px 8px;border-radius:6px;white-space:nowrap;display:none;z-index:2}
.top{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px}
.top .actions{display:flex;gap:8px;align-items:center}
select{background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:8px}
table{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}
th,td{text-align:right;padding:6px 8px;border-bottom:1px solid var(--line)}th:first-child,td:first-child{text-align:left}
details{margin-top:24px}summary{cursor:pointer;color:var(--ink2)}
.status{color:var(--ink2);margin:24px 0}
`;
	const js = `
const $=s=>document.querySelector(s);
const fmt=(n,d=0)=>n==null?'–':Number(n).toLocaleString(undefined,{maximumFractionDigits:d,minimumFractionDigits:d});
const state={days:30};
async function load(){
  $('#status').textContent='Loading your data from Google…';
  $('#content').hidden=true;
  const r=await fetch('/dashboard/data?days='+state.days);
  if(r.status===401){const j=await r.json().catch(()=>({}));$('#status').innerHTML=(j.message||'Please sign in.')+' <a class="btn" href="/dashboard/login">Sign in with Google</a>';return}
  if(!r.ok){const j=await r.json().catch(()=>({}));$('#status').textContent='Could not load data: '+(j.message||r.status);return}
  const d=await r.json();
  render(d);
  $('#status').textContent='';
  $('#content').hidden=false;
}
function tile(label,cur,prev,pct,unit,d,invert){
  const cls=pct==null?'':(invert?pct<0:pct>0)?'up':pct<0||pct>0?'down':'';
  const arrow=pct==null?'':pct>0?'▲':pct<0?'▼':'';
  return '<div class="tile"><div class="label">'+label+'</div><div class="value">'+fmt(cur,d)+'<span style="font-size:14px;color:var(--ink2)"> '+unit+'</span></div><div class="delta '+cls+'">'+(pct==null?'no earlier data':arrow+' '+Math.abs(pct)+'% vs previous '+state.days+' days ('+fmt(prev,d)+')')+'</div></div>';
}
function render(d){
  const t=d.trend,c=t.current,p=t.previous,ch=t.changePct;
  $('#tiles').innerHTML=[
    tile('Sleep (avg/night)',c.sleepHours,p.sleepHours,ch.sleepHours,'h',1,false),
    tile('Steps (avg/day)',c.steps,p.steps,ch.steps,'',0,false),
    tile('Resting heart rate',c.restingHr,p.restingHr,ch.restingHr,'bpm',0,true),
    tile('HRV (avg)',c.hrvMs,p.hrvMs,ch.hrvMs,'ms',0,false),
    tile('Active zone minutes',c.azmTotal,p.azmTotal,ch.azmTotal,'min/day',0,false),
    tile('Active calories',c.activeKcal,p.activeKcal,ch.activeKcal,'kcal/day',0,false),
  ].join('');
  const rows=t.rows;
  $('#charts').innerHTML='';
  chart('Sleep','hours per night',rows,'sleepHours','bar',1,'h');
  chart('Steps','per day',rows,'steps','bar',0,'');
  chart('Resting heart rate','bpm, daily',rows,'restingHr','line',0,' bpm');
  chart('HRV','ms, daily',rows,'hrvMs','line',0,' ms');
  chart('Active zone minutes','per day',rows,'azmTotal','bar',0,' min');
  chart('Active calories','kcal per day',rows,'activeKcal','bar',0,' kcal');
  $('#table').innerHTML='<tr><th>Date</th><th>Sleep h</th><th>Steps</th><th>RHR</th><th>HRV</th><th>AZM</th><th>Active kcal</th><th>Weight kg</th></tr>'+rows.map(r=>'<tr><td>'+r.date+'</td><td>'+fmt(r.sleepHours,1)+'</td><td>'+fmt(r.steps)+'</td><td>'+fmt(r.restingHr)+'</td><td>'+fmt(r.hrvMs)+'</td><td>'+fmt(r.azmTotal)+'</td><td>'+fmt(r.activeKcal)+'</td><td>'+fmt(r.weightKg,1)+'</td></tr>').join('');
  $('#workouts').innerHTML=d.workouts.length?d.workouts.slice().reverse().map(w=>'<tr><td>'+w.date+'</td><td style="text-align:left">'+(w.name||w.type)+'</td><td>'+fmt(w.durationMin)+' min</td><td>'+(w.distanceKm!=null?fmt(w.distanceKm,2)+' km':'–')+'</td><td>'+fmt(w.kcal)+'</td><td>'+fmt(w.avgHr)+'</td></tr>').join(''):'<tr><td colspan="6" style="text-align:left;color:var(--muted)">No workouts logged in this period.</td></tr>';
  $('#generated').textContent='Updated '+new Date(d.generatedAt).toLocaleString();
}
function chart(title,sub,rows,key,kind,dp,unit){
  const W=600,H=170,padL=52,padB=26,padT=8;
  const vals=rows.map(r=>r[key]);
  const nums=vals.filter(v=>v!=null);
  const wrap=document.createElement('div');wrap.className='chart';
  if(!nums.length){wrap.innerHTML='<h3>'+title+'</h3><p class="sub">'+sub+'</p><p class="sub">No data in this period.</p>';$('#charts').appendChild(wrap);return}
  let max=Math.max(...nums),min=kind==='line'?Math.min(...nums):0;
  if(kind==='line'){const r=(max-min)||1;max+=r*.15;min-=r*.15}else max*=1.1;
  const n=rows.length,x=i=>padL+(i+.5)*(W-padL)/n,y=v=>padT+(H-padT-padB)*(1-(v-min)/(max-min||1));
  let s='<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+title+'">';
  const ticks=3;for(let i=0;i<=ticks;i++){const v=min+(max-min)*i/ticks;s+='<line class="grid-line" x1="'+padL+'" x2="'+W+'" y1="'+y(v)+'" y2="'+y(v)+'"/><text class="axis" x="'+(padL-6)+'" y="'+(y(v)+4)+'" text-anchor="end">'+fmt(v,dp)+'</text>'}
  if(kind==='bar'){const bw=Math.max(2,(W-padL)/n-2);rows.forEach((r,i)=>{const v=r[key];if(v==null)return;const h=y(min)-y(v);s+='<rect class="bar" data-i="'+i+'" x="'+(x(i)-bw/2)+'" y="'+y(v)+'" width="'+bw+'" height="'+Math.max(0,h)+'" rx="2"/>'})}
  else{let dpath='',first=true;rows.forEach((r,i)=>{const v=r[key];if(v==null){first=true;return}dpath+=(first?'M':'L')+x(i)+' '+y(v)+' ';first=false});s+='<path class="line" d="'+dpath+'"/>';rows.forEach((r,i)=>{const v=r[key];if(v==null)return;s+='<circle class="dot" data-i="'+i+'" cx="'+x(i)+'" cy="'+y(v)+'" r="'+(n>45?2.5:4)+'"/>'})}
  const step=Math.ceil(n/6);rows.forEach((r,i)=>{if(i%step===0||i===n-1)s+='<text class="axis" x="'+x(i)+'" y="'+(H-6)+'" text-anchor="middle">'+r.date.slice(5)+'</text>'});
  s+='<rect x="'+padL+'" y="0" width="'+(W-padL)+'" height="'+H+'" fill="transparent" id="hit"/></svg><div class="tip"></div>';
  wrap.innerHTML='<h3>'+title+'</h3><p class="sub">'+sub+'</p>'+s;
  const tip=wrap.querySelector('.tip'),svg=wrap.querySelector('svg');
  svg.addEventListener('mousemove',e=>{const b=svg.getBoundingClientRect();const i=Math.min(n-1,Math.max(0,Math.floor((e.clientX-b.left-padL*b.width/W)/((b.width-padL*b.width/W)/n))));const r=rows[i];if(!r||r[key]==null){tip.style.display='none';return}tip.style.display='block';tip.textContent=r.date+': '+fmt(r[key],dp)+unit;tip.style.left=(e.clientX-wrap.getBoundingClientRect().left+12)+'px';tip.style.top=(e.clientY-wrap.getBoundingClientRect().top-28)+'px'});
  svg.addEventListener('mouseleave',()=>tip.style.display='none');
  $('#charts').appendChild(wrap);
}
$('#range').addEventListener('change',e=>{state.days=Number(e.target.value);load()});
load();
`;
	return shell(
		"Dashboard · Fitbit MCP",
		`<div class="wrap">
<div class="top"><div><h1>Your last <span id="dayLabel">30</span> days</h1><p id="generated" style="margin:0"></p></div>
<div class="actions"><select id="range"><option value="7">7 days</option><option value="14">14 days</option><option value="30" selected>30 days</option><option value="60">60 days</option><option value="90">90 days</option></select>
<form method="post" action="/dashboard/disconnect" onsubmit="return confirm('Disconnect and delete stored tokens?')"><button class="btn secondary" type="submit">Disconnect</button></form></div></div>
<p class="status" id="status"></p>
<div id="content" hidden>
<div class="grid" id="tiles"></div>
<div class="charts" id="charts"></div>
<h2>Workouts</h2>
<div class="card" style="overflow:auto"><table><tr><th>Date</th><th style="text-align:left">Activity</th><th>Duration</th><th>Distance</th><th>kcal</th><th>Avg HR</th></tr><tbody id="workouts"></tbody></table></div>
<details><summary>Daily table</summary><div class="card" style="overflow:auto;margin-top:8px"><table id="table"></table></div></details>
</div>
<footer><a href="/">Home</a> · <a href="/privacy">Privacy</a> · <a href="/dashboard/logout">Sign out</a> · Dates are UTC.</footer>
</div>
<script>${js.replace(/<\/script/g, "<\\/script")}</script>`,
		`<style>${css}</style>`,
	);
}
