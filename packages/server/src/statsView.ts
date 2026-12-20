// The private /stats dashboard and the per-player page, drawn on the server in the game's look:
// table-blue background, white cards with an ink frame and hard shadow, Jost caps labels.
// Charts are inline SVG; a small script adds tap/hover tooltips and sortable table headers.

import { campaignPanel, campaignScript, campaignStyles } from './campaignView';
import { addDays, playerName, type DayStat, type GroupStat, type PlayerDetail, type PlayerRow, type Summary } from './stats';

const INK = '#1A1A1A';
const GREY = '#6B7075';
/** Series colors, from the game's property colors (checked for color-blind separation). */
const C = { cpu: '#E8892B', online: '#1E4C9A', visited: '#1E4C9A', started: '#C2187A', finished: '#1F9A4C' };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (day: string) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}`;
const pctOf = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');
const fmt = (v: number | null, digits = 0) => (v === null ? '–' : v.toFixed(digits));

function seen(day: string, today: string): string {
  if (day === today) return 'Today';
  if (day === addDays(today, -1)) return 'Yesterday';
  return short(day);
}

// ---------- charts ----------

const W = 330, H = 150, L = 24, R = 6, T = 8, B = 18;
const PW = W - L - R, PHT = H - T - B;

function niceMax(v: number): number {
  for (const m of [4, 10, 20, 30, 40, 50, 60, 80, 100, 150, 200, 300, 400, 500]) if (m >= v) return m;
  const step = 10 ** Math.floor(Math.log10(v));
  return Math.ceil(v / step) * step;
}

function axes(days: string[], max: number): string {
  const slot = PW / days.length;
  let out = '';
  for (const t of [0, max / 2, max]) {
    const y = T + PHT - (t / max) * PHT;
    out += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" class="${t === 0 ? 'base' : 'grid'}"/><text x="${L - 5}" y="${y + 3.5}" text-anchor="end" class="ax">${t}</text>`;
  }
  days.forEach((d, i) => {
    if ((days.length - 1 - i) % 7) return;
    const last = i === days.length - 1;
    out += `<text x="${last ? W - R : L + i * slot + slot / 2}" y="${H - 4}" text-anchor="${last ? 'end' : 'middle'}" class="ax">${short(d)}</text>`;
  });
  return out;
}

interface Series {
  name: string;
  color: string;
  values: number[];
}

/** data-chart: what the tooltip script needs. */
function plot(kind: 'bars' | 'lines', days: string[], series: Series[], max: number, body: string): string {
  const data = { kind, W, L, R, days, series: series.map((s) => ({ name: s.name, color: s.color, values: s.values })) };
  const slot = PW / days.length;
  const hl =
    kind === 'bars'
      ? `<rect class="hl" x="0" y="${T}" width="${slot}" height="${PHT}"/>`
      : `<line class="hl" x1="0" x2="0" y1="${T}" y2="${T + PHT}"/>` + series.map((s) => `<circle class="hd" r="4" fill="${s.color}" data-max="${max}"/>`).join('');
  return `<div class="plot" data-chart="${esc(JSON.stringify(data))}"><div class="tip"></div><svg viewBox="0 0 ${W} ${H}" role="img">${axes(days, max)}${hl}${body}</svg></div>`;
}

function stackedBars(days: string[], series: Series[]): string {
  const max = niceMax(Math.max(0, ...days.map((_, i) => series.reduce((t, s) => t + s.values[i]!, 0))));
  const slot = PW / days.length;
  const bw = Math.min(24, Math.max(3, slot - 3));
  let body = '';
  days.forEach((_, i) => {
    const x = L + i * slot + (slot - bw) / 2;
    let base = T + PHT;
    const parts = series.map((s) => s.values[i]!).map((v, k) => ({ v, color: series[k]!.color })).filter((p) => p.v > 0);
    parts.forEach((p, k) => {
      const h = (p.v / max) * PHT;
      const top = base - h;
      const isTop = k === parts.length - 1;
      const gap = k > 0 ? 2 : 0; // 2px surface gap between stacked parts
      if (isTop) {
        const r = Math.min(2, h - gap, bw / 2);
        const y0 = base - gap;
        body += `<path fill="${p.color}" d="M${x},${y0} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${y0} Z"/>`;
      } else {
        body += `<rect fill="${p.color}" x="${x}" y="${top}" width="${bw}" height="${Math.max(0, h - gap)}"/>`;
      }
      base = top;
    });
  });
  return plot('bars', days, series, max, body);
}

function lineChart(days: string[], series: Series[], area = false): string {
  const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values)));
  const slot = PW / days.length;
  let body = '';
  for (const s of series) {
    const pts = s.values.map((v, i) => [L + i * slot + slot / 2, T + PHT - (v / max) * PHT] as const);
    const d = 'M' + pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' L');
    if (area) body += `<path d="${d} L${pts.at(-1)![0].toFixed(1)},${T + PHT} L${pts[0]![0].toFixed(1)},${T + PHT} Z" fill="${s.color}" opacity=".12"/>`;
    body += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    const [x, y] = pts.at(-1)!;
    body += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5" fill="${s.color}" stroke="#fff" stroke-width="2"/>`;
  }
  return plot('lines', days, series, max, body);
}

const legend = (items: [string, string][]) =>
  `<div class="legend">${items.map(([n, c]) => `<span><i style="background:${c}"></i>${esc(n)}</span>`).join('')}</div>`;

// ---------- page ----------

const STYLE = `
@font-face{font-family:Jost;font-weight:500;src:url(/fonts/jost-500.woff2) format('woff2')}
@font-face{font-family:Jost;font-weight:600;src:url(/fonts/jost-600.woff2) format('woff2')}
@font-face{font-family:Jost;font-weight:700;src:url(/fonts/jost-700.woff2) format('woff2')}
@font-face{font-family:Jost;font-weight:800;src:url(/fonts/jost-800.woff2) format('woff2')}
*{box-sizing:border-box}body{margin:0;background:#E4ECEF;font-family:Jost,system-ui,sans-serif;color:${INK};-webkit-font-smoothing:antialiased}
a{color:inherit}
.page{max-width:1080px;margin:0 auto;padding:22px 18px 40px}
header{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;margin-bottom:6px}
.logo{display:flex;gap:5px}.lc{width:34px;height:44px;background:#fff;border:1.5px solid ${INK};border-radius:5px;display:flex;flex-direction:column;align-items:center;font-weight:800;font-size:20px;overflow:hidden;box-shadow:2px 2px 0 ${INK}}
.lc i{display:block;width:100%;height:9px;border-bottom:1.5px solid ${INK};margin-bottom:3px}
.range{font-weight:700;font-size:11px;letter-spacing:.14em;color:${GREY};text-align:right;line-height:1.4}
.sec{font-weight:700;font-size:13px;letter-spacing:.16em;color:${GREY};margin:26px 2px 10px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(330px,100%),1fr));gap:18px 20px}
.card{background:#fff;border:1.5px solid ${INK};border-radius:6px;box-shadow:4px 4px 0 ${INK};padding:14px 14px 10px}
.card h3{margin:0;font-weight:800;font-size:15px;letter-spacing:.08em}
.head{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:8px}
.big{font-weight:800;font-size:22px;font-variant-numeric:tabular-nums}.big small{font-weight:600;font-size:12px;color:${GREY};letter-spacing:.04em;margin-left:4px}
.plot{position:relative;touch-action:manipulation}svg{display:block;width:100%;height:auto;overflow:visible}
.ax{font:500 9.5px Jost,system-ui,sans-serif;fill:${GREY}}.grid line,line.grid{stroke:#E6EAEE;stroke-width:1}line.base{stroke:#9AA3AA;stroke-width:1}
.hl{fill:#EEF2F5;visibility:hidden}line.hl{stroke:#9AA3AA;stroke-width:1;stroke-dasharray:3 3}.hd{visibility:hidden;stroke:#fff;stroke-width:2}.on .hl,.on .hd{visibility:visible}
.tip{position:absolute;top:-4px;display:none;background:#fff;border:1.5px solid ${INK};border-radius:6px;box-shadow:3px 3px 0 ${INK};padding:7px 9px;font-size:11px;font-weight:700;letter-spacing:.08em;min-width:122px;z-index:2;pointer-events:none}
.on .tip{display:block}.tip b{display:block;font-size:12px;letter-spacing:.02em;margin-bottom:4px}.tip div{display:flex;align-items:center;gap:6px;margin-top:2px}
.tip i,.legend i{width:11px;height:11px;border:1.5px solid ${INK};border-radius:3px;flex:none}.tip span{margin-left:auto;padding-left:10px;font-size:13px;letter-spacing:0;font-variant-numeric:tabular-nums}
.legend{display:flex;flex-wrap:wrap;gap:6px 14px;margin:8px 0 2px;font-weight:700;font-size:11px;letter-spacing:.1em}.legend span{display:flex;align-items:center;gap:6px}
.frow{margin:10px 0 0}.flab{display:flex;flex-wrap:wrap;gap:3px;justify-content:space-between;font-size:11px;font-weight:700;letter-spacing:.12em;margin-bottom:4px}.flab em{font-style:normal;font-weight:800;letter-spacing:.02em;font-size:13px}
.ftrack{min-height:30px;background:#F1F4F6;border-radius:5px}.fbar{height:30px;border:1.5px solid ${INK};border-radius:5px;display:flex;align-items:center;justify-content:flex-end;padding:0 9px;min-width:48px}
.fbar span{color:#fff;font-weight:800;font-size:15px;font-variant-numeric:tabular-nums}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th{font-weight:700;font-size:10px;letter-spacing:.14em;color:${GREY};text-align:right;padding:0 6px 8px;white-space:nowrap;cursor:pointer;user-select:none;-webkit-user-select:none}
th:first-child{text-align:left;padding-left:0}th.sorted{color:${INK}}
td{text-align:right;padding:9px 6px;border-top:1.5px solid #E6EAEE;font-weight:600;font-size:14px;white-space:nowrap}td:first-child{text-align:left;padding-left:0;white-space:normal}td:last-child,th:last-child{padding-right:0}
tr.pin td{border-top:none;background:#F4F6F1;font-weight:800}tr.pin td:first-child{border-radius:6px 0 0 6px;padding-left:8px}tr.pin td:last-child{border-radius:0 6px 6px 0;padding-right:8px}
tr.gap td{border-top:1.5px solid ${INK}}
.gname{display:flex;align-items:center;gap:7px;font-weight:700}.gname i{width:11px;height:11px;border:1.5px solid ${INK};border-radius:3px}
.who b{display:block;font-weight:700;font-size:14px}.who b.anon{font-weight:600;color:#3d4246}.who small{display:block;font-weight:500;font-size:11px;color:${GREY}}a.who{display:block;text-decoration:none;overflow-wrap:anywhere}.who .member{color:#1E4C9A;font-weight:700}
.who:hover b{text-decoration:underline}.note{color:#4d5862;font-size:13px;margin:0 2px 10px}
.kv b,h1{overflow-wrap:anywhere}.kv div{min-width:0}.device-list small{display:block;color:#636e76;font-weight:500}
@media(max-width:380px){.page{padding-inline:10px}.players th{letter-spacing:0}.players td,.players th{padding-inline:2px}.players .who b{font-size:12px}}
.split .o{color:#B5600E}.split .b{color:${C.online}}
.empty{color:${GREY};font-weight:500;text-align:left}
.back{font-weight:700;font-size:12px;letter-spacing:.12em;color:${GREY};text-decoration:none}
h1{font-size:26px;font-weight:800;margin:10px 0 0}
.kv{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:0 22px}.kv div{display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-top:1.5px solid #E6EAEE;font-size:14px}.kv span{color:${GREY}}.kv b{text-align:right}
.days{font-size:13px;color:${GREY};line-height:1.6}
@media (max-width:500px){.hide-s{display:none}th{font-size:9px;letter-spacing:.1em;padding:0 4px 8px}td{font-size:13px;padding:9px 4px}.who small{font-size:10.5px}}
`;

// Tooltips on the charts (tap or hover a day) and sortable tables (tap a header; again to reverse).
const SCRIPT = `
(() => {
  const fmtDay = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  document.querySelectorAll('.plot').forEach((el) => {
    const c = JSON.parse(el.dataset.chart), svg = el.querySelector('svg'), tip = el.querySelector('.tip');
    const n = c.days.length, slot = (c.W - c.L - c.R) / n, vb = svg.viewBox.baseVal;
    const show = (e) => {
      const r = svg.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * vb.width;
      const i = Math.max(0, Math.min(n - 1, Math.floor((x - c.L) / slot)));
      const cx = c.L + i * slot + slot / 2;
      const hl = svg.querySelector('.hl');
      if (c.kind === 'bars') hl.setAttribute('x', c.L + i * slot);
      else {
        hl.setAttribute('x1', cx); hl.setAttribute('x2', cx);
        svg.querySelectorAll('.hd').forEach((d, k) => {
          const max = +d.dataset.max, top = 8, h = vb.height - 8 - 18;
          d.setAttribute('cx', cx); d.setAttribute('cy', top + h - (c.series[k].values[i] / max) * h);
        });
      }
      tip.innerHTML = '<b>' + fmtDay(c.days[i]) + '</b>' + c.series.map((s) =>
        '<div><i style="background:' + s.color + '"></i>' + s.name.toUpperCase() + '<span>' + s.values[i] + '</span></div>').join('');
      const left = (cx / vb.width) * r.width;
      if (left > r.width / 2) { tip.style.left = ''; tip.style.right = (r.width - left + 10) + 'px'; }
      else { tip.style.right = ''; tip.style.left = (left + 10) + 'px'; }
      el.classList.add('on');
    };
    el.addEventListener('pointermove', show);
    el.addEventListener('pointerdown', show);
    el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') el.classList.remove('on'); });
  });
  document.addEventListener('pointerdown', (e) => {
    document.querySelectorAll('.plot.on').forEach((p) => { if (!p.contains(e.target)) p.classList.remove('on'); });
  });
  document.querySelectorAll('table.sortable').forEach((t) => {
    const ths = [...t.querySelectorAll('th')];
    ths.forEach((th, col) => th.addEventListener('click', () => {
      const asc = th.classList.contains('sorted') ? th.dataset.dir !== 'asc' : th.dataset.type === 'text';
      ths.forEach((h) => { h.classList.remove('sorted'); h.textContent = h.dataset.label; delete h.dataset.dir; });
      th.classList.add('sorted'); th.dataset.dir = asc ? 'asc' : 'desc'; th.textContent = th.dataset.label + (asc ? ' ▴' : ' ▾');
      const body = t.tBodies[0], rows = [...body.rows], pinned = rows.filter((r) => r.classList.contains('pin'));
      const rest = rows.filter((r) => !r.classList.contains('pin'));
      const v = (r) => r.cells[col].dataset.v ?? '';
      rest.sort((a, b) => {
        const x = v(a), y = v(b);
        const d = th.dataset.type === 'text' ? x.localeCompare(y) : (+x) - (+y);
        return asc ? d : -d;
      });
      rest.forEach((r) => r.classList.remove('gap'));
      [...pinned, ...rest].forEach((r) => body.appendChild(r));
    }));
  });
})();
`;

const LOGO = [...'STATS'].map((ch, i) => `<span class="lc"><i style="background:${['#7B3F2A', '#AEDBF0', '#C2187A', '#E8892B', '#1F9A4C'][i]}"></i>${ch}</span>`).join('');

function shell(title: string, body: string): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)}</title><style>${STYLE}${campaignStyles}</style></head><body><div class="page">${body}</div><script>${SCRIPT}${campaignScript}</script></body></html>`;
}

/** A sortable header: label, kind of value, and whether it starts sorted (and which way). */
function th(label: string, opts: { text?: boolean; sorted?: 'asc' | 'desc'; cls?: string } = {}): string {
  const shown = opts.sorted ? `${label} ${opts.sorted === 'asc' ? '▴' : '▾'}` : label;
  const cls = [opts.cls, opts.sorted && 'sorted'].filter(Boolean).join(' ');
  return `<th data-label="${esc(label)}" data-type="${opts.text ? 'text' : 'num'}"${opts.sorted ? ` data-dir="${opts.sorted}"` : ''}${cls ? ` class="${cls}"` : ''}>${esc(shown)}</th>`;
}

function funnel(f: Summary['funnel']): string {
  const rows: [string, number, string | null, string][] = [
    ['VISITED', f.visited, null, C.visited],
    ['STARTED A GAME', f.started, f.visited ? pctOf(f.started, f.visited) + ' of visitors' : null, C.started],
    ['FINISHED A GAME', f.finished, f.started ? pctOf(f.finished, f.started) + ' of starters' : null, C.finished],
  ];
  const top = Math.max(1, f.visited, f.started);
  return rows
    .map(
      ([name, n, pct, col]) =>
        `<div class="frow"><div class="flab"><span>${name}</span><em>${n ? pct ?? '' : '0'}</em></div>
        <div class="ftrack">${n ? `<div class="fbar" style="width:${((n / top) * 100).toFixed(1)}%;background:${col}"><span>${n}</span></div>` : ''}</div></div>`,
    )
    .join('');
}

function groupRow(g: GroupStat, i: number): string {
  const sw = g.kind === 'cpu' || g.kind === 'online' ? `<i style="background:${C[g.kind]}"></i>` : '';
  const rate = g.finished ? g.wins / g.finished : -1;
  const cls = g.kind === 'all' ? ' class="pin"' : i === 3 ? ' class="gap"' : '';
  return `<tr${cls}><td data-v="${i}"><span class="gname">${sw}${esc(g.label)}</span></td><td data-v="${g.games}">${g.games}</td><td data-v="${rate}">${pctOf(g.wins, g.finished)}</td><td data-v="${g.avgTurns ?? -1}">${fmt(g.avgTurns)}</td><td data-v="${g.avgMinutes ?? -1}">${fmt(g.avgMinutes)}</td></tr>`;
}

function playerRow(p: PlayerRow, today: string, key: string, source: string): string {
  const href = `/stats?key=${encodeURIComponent(key)}&player=${encodeURIComponent(p.account ? 'a:' + p.account : p.device)}${source ? `&source=${encodeURIComponent(source)}` : ''}`;
  const city = p.place?.split(',')[0];
  const display = p.account ? playerName(p) : p.name ?? p.label ?? 'Unknown';
  const title = `<b${p.account || p.name ? '' : ' class="anon"'}>${esc(display)}</b>`;
  const sub = p.account
    ? `Account · ${p.deviceCount} ${p.deviceCount === 1 ? 'browser' : 'browsers'}`
    : [p.name && p.label, city].filter(Boolean).join(' · ');
  const rate = p.finished ? p.wins / p.finished : -1;
  return `<tr><td data-v="${esc(display.toLowerCase())}"><a class="who" href="${esc(href)}">${title}<small${p.account ? ' class="member"' : ''}>${esc(sub)}</small>${p.campaignName ? `<small>${esc(p.campaignName)}</small>` : ''}</a></td>
<td class="hide-s" data-v="${p.activeDays ?? 0}">${p.activeDays ?? 0}</td><td data-v="${p.games}">${p.games}</td><td class="split hide-s" data-v="${p.online}"><span class="o">${p.cpu}</span> / <span class="b">${p.online}</span></td>
<td data-v="${rate}">${pctOf(p.wins, p.finished)}</td><td data-v="${p.lastDay}">${seen(p.lastDay, today)}</td></tr>`;
}

export function statsPage(s: Summary, key = ''): string {
  const panel = campaignPanel(s, esc);
  const days = s.days.map((d) => d.day);
  const val = (k: keyof DayStat) => s.days.map((d) => d[k] as number);
  const games = s.days.reduce((t, d) => t + d.cpuGames + d.onlineGames, 0);
  const today = s.days.at(-1);
  return shell(
    'Wheel & Deal stats',
    `<header><div class="logo">${LOGO}</div><div class="range">LAST ${days.length} DAYS<br>${short(days[0]!).toUpperCase()} – ${short(days.at(-1)!).toUpperCase()} · ET</div></header>
${panel.html}
<div class="sec scope">ACTIVITY<span>${panel.selected} · ${s.funnel.visited} ${s.funnel.visited === 1 ? 'visitor' : 'visitors'}</span></div>
<div class="grid">
<div class="card"><div class="head"><h3>GAMES</h3><div class="big">${games}<small>IN ${days.length} DAYS</small></div></div>
${stackedBars(days, [{ name: 'vs CPU', color: C.cpu, values: val('cpuGames') }, { name: 'Online', color: C.online, values: val('onlineGames') }])}
${legend([['VS CPU', C.cpu], ['ONLINE', C.online]])}</div>
<div class="card"><div class="head"><h3>VISITORS</h3><div class="big">${today?.visitors ?? 0}<small>TODAY</small></div></div>
${lineChart(days, [{ name: 'Visitors', color: C.visited, values: val('visitors') }], true)}
${legend([['DAILY VISITORS', C.visited]])}</div>
</div>
<div class="sec">FUNNEL</div>
<div class="grid">
<div class="card"><div class="head"><h3>VISIT → START → FINISH</h3></div>${funnel(s.funnel)}</div>
<div class="card"><div class="head"><h3>EACH DAY</h3></div>
${lineChart(days, [{ name: 'Visited', color: C.visited, values: val('visitors') }, { name: 'Started', color: C.started, values: val('started') }, { name: 'Finished', color: C.finished, values: val('finished') }])}
${legend([['VISITED', C.visited], ['STARTED', C.started], ['FINISHED', C.finished]])}</div>
</div>
<div class="sec">GAME STATS</div>
<div class="card" style="padding:14px 14px 6px"><table class="sortable"><thead><tr>${th('', { text: true })}${th('GAMES')}${th('WIN RATE')}${th('AVG TURNS')}${th('AVG MIN')}</tr></thead>
<tbody>${s.groups.map(groupRow).join('')}</tbody></table></div>
<div class="sec">PLAYERS</div>
<p class="note">Signed-in activity counts once per account across browsers. Guest activity counts separately per browser.</p>
<div class="card players" style="padding:14px 14px 6px"><table class="sortable"><thead><tr>${th('PLAYER', { text: true })}${th('DAYS', { cls: 'hide-s' })}${th('GAMES')}${th('CPU / ONLINE', { cls: 'hide-s' })}${th('WIN RATE')}${th('LAST SEEN', { sorted: 'desc' })}</tr></thead>
<tbody>${s.players.map((p) => playerRow(p, s.today, key, s.source)).join('') || '<tr><td colspan="6" class="empty">Nobody has played yet.</td></tr>'}</tbody></table></div>`,
  );
}

const ET_TIME = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export function playerPage(p: PlayerDetail, key: string, source = ''): string {
  const { finished, wins, games, activeDays } = p.totals;
  const devices = p.account ? `<div class="sec">BROWSERS</div>
<div class="card device-list"><table><thead><tr><th>BROWSER</th><th>GAMES</th><th>LAST SEEN</th></tr></thead>
<tbody>${p.devices.map(d => `<tr><td>${esc(d.label ?? 'Unknown')} #${esc(d.device.slice(0, 4))}
<small>${esc([d.place, d.campaignName ?? 'Unattributed'].filter(Boolean).join(' · '))}</small></td>
<td>${d.games}</td><td>${short(d.lastDay)}</td></tr>`).join('')}</tbody></table></div>` : '';
  const kv = (k: string, v: string) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`;
  const rows = p.games
    .map((g) => {
      const result = g.won === null ? 'Not finished' : g.won ? 'Won' : 'Lost';
      const mins = g.finishedAt === null ? '–' : fmt((g.finishedAt - g.startedAt) / 60_000);
      return `<tr><td data-v="${g.startedAt}">${esc(ET_TIME.format(g.startedAt))}</td><td data-v="${g.mode}">${g.mode === 'cpu' ? 'vs CPU' : 'Online'}</td><td data-v="${g.players}">${g.players}</td><td data-v="${g.won ?? -1}">${result}</td><td class="hide-s" data-v="${g.turns ?? -1}">${g.turns ?? '–'}</td><td data-v="${g.finishedAt === null ? -1 : g.finishedAt - g.startedAt}">${mins}</td></tr>`;
    })
    .join('');
  return shell(
    `${playerName(p)} · stats`,
    `<a class="back" href="/stats?key=${encodeURIComponent(key)}${source ? `&amp;source=${encodeURIComponent(source)}` : ''}">← BACK TO STATS</a>
<h1>${esc(p.account ? playerName(p) : p.name ?? p.label ?? 'Unknown')}</h1>
<div class="sec">${p.account ? 'ACCOUNT' : 'GUEST BROWSER'} · ALL TIME</div>
<div class="card"><div class="kv">${p.account ? kv('Browsers', String(p.devices.length)) : kv('Traffic source', p.campaignName ?? 'Unattributed') + kv('Device', p.label ?? '–') + kv('Location', p.place ?? '–')}${kv('First seen', short(p.firstDay))}${kv('Last seen', short(p.lastDay))}${kv('Days active', String(activeDays))}${kv('Games', String(games))}${kv('Win rate', pctOf(wins, finished))}</div></div>
${devices}
<div class="sec">${games > p.games.length ? 'LAST 100 GAMES' : 'GAMES'}</div>
<div class="card" style="padding:14px 14px 6px"><table class="sortable"><thead><tr>${th('STARTED (ET)', { sorted: 'desc' })}${th('MODE', { text: true })}${th('PLAYERS')}${th('RESULT')}${th('TURNS', { cls: 'hide-s' })}${th('MIN')}</tr></thead>
<tbody>${rows || '<tr><td colspan="6" class="empty">No games yet.</td></tr>'}</tbody></table></div>
<div class="sec">${activeDays > p.days.length ? 'LAST 60 ACTIVE DAYS' : 'DAYS ACTIVE'}</div>
<div class="days">${p.days.map(short).join(' · ') || 'None yet.'}</div>`,
  );
}
