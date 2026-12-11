// Carriageworks back-of-house crew reader for the shared data worker (used by /cw/crew).
// Reads today's published shifts from Deputy (read-only), and returns them grouped for the screen.
// The Deputy token stays in the worker. Staff names leave here already shortened to a first name plus
// just enough last-name letters to tell two people apart on the day.
// Pure functions (dayRange, shortNames, buildCrew) are exported for testing.

const TZ = 'Australia/Sydney';

function parts(ms, tz) {
  const o = {};
  new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(ms)).forEach(x => { o[x.type] = +x.value; });
  return o;
}
const pad = n => String(n).padStart(2, '0');

// Unix seconds for the start and end of the venue's local day containing `now` (ms), plus its date and a clock helper.
export function dayRange(now = Date.now(), tz = TZ) {
  const p = parts(now, tz), date = p.year + '-' + pad(p.month) + '-' + pad(p.day);
  const wall = (dayOffset) => {            // epoch ms of local midnight, `dayOffset` days on
    const guess = Date.UTC(p.year, p.month - 1, p.day + dayOffset, 0, 0);
    const q = parts(guess, tz), seen = Date.UTC(q.year, q.month - 1, q.day, q.hour, q.minute);
    return guess - (seen - guess);
  };
  return { date, start: Math.round(wall(0) / 1000), end: Math.round(wall(1) / 1000) };
}

const clean = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const key = s => clean(s).toLowerCase();

// People rostered today (by employee id) -> short display names, unique among them.
// "Sam", or "Sam T" / "Sam Ta" when two Sams are on; identical full names get the employee number tacked on.
export function shortNames(people) {
  const byFirst = {};
  for (const p of people) (byFirst[key(p.first)] = byFirst[key(p.first)] || []).push(p);
  const out = {};
  for (const group of Object.values(byFirst)) {
    if (group.length === 1) { out[group[0].id] = clean(group[0].first); continue; }
    for (const p of group) {
      const last = clean(p.last), others = group.filter(o => o !== p);
      let n = 1;
      while (n < last.length && others.some(o => key(o.last).slice(0, n) === key(last).slice(0, n))) n++;
      const clash = others.some(o => key(o.last).slice(0, n) === key(last).slice(0, n));
      out[p.id] = clean(p.first) + (last ? ' ' + last.slice(0, n) : '') + (clash ? ' (' + p.id + ')' : '');
    }
  }
  return out;
}

// "Customer - task - Location" -> { customer, task, location }. Missing parts come back blank.
export function splitName(s) {
  const p = clean(s).split(/\s+[-–—]\s+/);
  if (p.length >= 3) return { customer: p[0], task: p.slice(1, -1).join(' - '), location: p[p.length - 1] };
  if (p.length === 2) return { customer: p[0], task: p[1], location: '' };
  return { customer: clean(s), task: '', location: '' };
}

// rosters: Deputy Roster rows; employees/units/companies: arrays of Deputy rows.
export function buildCrew({ rosters, employees, units, companies, day, tz = TZ, includeDrafts = false }) {
  const emp = new Map(employees.map(e => [e.Id, e])), unit = new Map(units.map(u => [u.Id, u])), co = new Map(companies.map(c => [c.Id, c]));
  const shifts = rosters.filter(r => r.Employee && !r.Open && (includeDrafts || r.Published) && r.StartTime < day.end && r.EndTime > day.start && emp.get(r.Employee));
  const people = [...new Set(shifts.map(r => r.Employee))].map(id => { const e = emp.get(id); return { id, first: e.FirstName || e.DisplayName || '?', last: e.LastName || '' }; });
  const names = shortNames(people);
  const hm = t => { const q = parts(t * 1000, tz); return pad(q.hour) + ':' + pad(q.minute); };
  const rows = shifts.map(r => {
    const u = unit.get(r.OperationalUnit) || {}, c = co.get(u.Company) || {};
    const area = clean(u.OperationalUnitName), comment = clean(r.Comment);
    return {
      name: names[r.Employee], start: hm(r.StartTime), end: hm(r.EndTime), startAt: r.StartTime, endAt: r.EndTime,
      area, site: clean(c.CompanyName), comment, ...splitName(area)
    };
  }).sort((a, b) => a.startAt - b.startAt || a.name.localeCompare(b.name));
  return { date: day.date, updated: new Date().toISOString(), shifts: rows.map(({ startAt, endAt, ...x }) => x) };
}

async function deputy(fetchFn, env, path, body) {
  const base = 'https://' + String(env.DEPUTY_HOST).replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const all = [];
  for (let start = 0; start < 5000; start += 500) {   // Deputy returns at most 500 rows a call
    const r = await fetchFn(base + '/api/v1/resource/' + path + '/QUERY', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + env.DEPUTY_TOKEN, 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'VenueScroller-data-worker' },
      body: JSON.stringify({ ...body, start, max: 500 })
    });
    if (r.status === 401 || r.status === 403) throw new Error('Deputy refused the token (HTTP ' + r.status + ')');
    if (!r.ok) throw new Error('Deputy ' + path + ' HTTP ' + r.status);
    const rows = await r.json();
    if (!Array.isArray(rows)) throw new Error('Deputy ' + path + ': unexpected reply');
    all.push(...rows);
    if (rows.length < 500) break;
  }
  return all;
}

export async function loadCrew(fetchFn, env, now = Date.now()) {
  if (!env.DEPUTY_TOKEN || !env.DEPUTY_HOST) { const e = new Error('The data worker has no Deputy token or host set.'); e.status = 503; throw e; }
  const day = dayRange(now, env.VENUE_TZ || TZ);
  // shifts that overlap today: start before the day ends, end after it starts
  const rosters = await deputy(fetchFn, env, 'Roster', { search: { s1: { field: 'StartTime', data: day.end, type: 'lt' }, s2: { field: 'EndTime', data: day.start, type: 'gt' } } });
  const [employees, units, companies] = await Promise.all([
    deputy(fetchFn, env, 'Employee', {}), deputy(fetchFn, env, 'OperationalUnit', {}), deputy(fetchFn, env, 'Company', {})
  ]);
  return buildCrew({ rosters, employees, units, companies, day, tz: env.VENUE_TZ || TZ, includeDrafts: env.DEPUTY_INCLUDE_UNPUBLISHED === '1' });
}
