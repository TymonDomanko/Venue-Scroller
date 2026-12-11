// Carriageworks "What's On" reader for the shared data worker (used by /cw/events).
// carriageworks.com.au is WordPress. Its listing comes from admin-ajax (an HTML fragment), and session times
// sit in each event page's HTML. Neither allows browser (CORS) reads, so the worker fetches, parses and caches them.
// Pure functions (parseListing, parseDateText, parseSessions, parseTimes) are exported for testing.

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const DAYS = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const pad = n => String(n).padStart(2, '0');
const iso = (y, m, d) => y + '-' + pad(m) + '-' + pad(d);
const text = s => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCharCode(parseInt(n, 16))).replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&rsquo;/g, '’').replace(/&ndash;/g, '–').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
const mon = s => MONTHS[String(s || '').slice(0, 3).toLowerCase()] || 0;

// "9-12 Dec 2026", "5 Dec 2026 - 9 Jan 2027", "22 Dec 2026", "5 Dec - 9 Jan 2027", "Every Saturday"
export function parseDateText(s) {
  s = text(s).replace(/[–—]/g, '-');
  let m = /^every\s+(sun|mon|tue|wed|thu|fri|sat)/i.exec(s);
  if (m) return { weekly: DAYS[m[1].toLowerCase()] };
  m = /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})\s*-\s*(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/.exec(s);
  if (m) return { start: iso(+m[3], mon(m[2]), +m[1]), end: iso(+m[6], mon(m[5]), +m[4]) };
  m = /^(\d{1,2})\s+([A-Za-z]+)\s*-\s*(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/.exec(s);
  if (m) { const em = mon(m[4]), sm = mon(m[2]); return { start: iso(+m[5] - (sm > em ? 1 : 0), sm, +m[1]), end: iso(+m[5], em, +m[3]) }; }
  m = /^(\d{1,2})\s*-\s*(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/.exec(s);
  if (m) return { start: iso(+m[4], mon(m[3]), +m[1]), end: iso(+m[4], mon(m[3]), +m[2]) };
  m = /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/.exec(s);
  if (m) return { start: iso(+m[3], mon(m[2]), +m[1]), end: iso(+m[3], mon(m[2]), +m[1]) };
  return {};
}

// "7:30pm", "10am-5pm", "5-8pm", "1:30pm, 7:30pm"  ->  [{start:'19:30', end:'20:30'?}]
export function parseTimes(s) {
  s = text(s).replace(/[–—]/g, '-').toLowerCase();
  const out = [];
  const t = (h, mi, ap) => { h = +h; if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0; return pad(h) + ':' + pad(mi || 0); };
  const re = /(\d{1,2})(?::(\d\d))?\s*(am|pm)?\s*(?:-\s*(\d{1,2})(?::(\d\d))?\s*(am|pm))?/g;
  let m;
  while ((m = re.exec(s))) {
    if (!m[3] && !m[6]) continue;               // a bare number is not a time
    const endAp = m[6], startAp = m[3] || endAp;
    const o = { start: t(m[1], m[2], startAp) };
    if (m[4]) { o.end = t(m[4], m[5], endAp); if (o.end <= o.start && !m[3] && endAp === 'pm') o.start = t(m[1], m[2], 'am'); }
    out.push(o);
  }
  return out;
}

// listing fragment -> events
export function parseListing(html) {
  const out = [];
  const parts = String(html || '').split(/<div[^>]*class="[^"]*\bevent__item\b/).slice(1);
  for (const p of parts) {
    const url = (/<a[^>]*href="([^"]+)"/.exec(p) || [])[1];
    const h3 = (/<h3[^>]*class="[^"]*listing__title[^"]*"[^>]*>([\s\S]*?)<\/h3>/.exec(p) || [])[1];
    if (!url || !h3) continue;
    const sub = (/<span[^>]*listing__subtile[^>]*>([\s\S]*?)<\/span>/.exec(h3) || [])[1];
    const title = text(h3.replace(/<span[^>]*listing__subtile[^>]*>[\s\S]*?<\/span>/, ''));
    const dateText = text((/<h4[^>]*class="[^"]*listing__date[^"]*"[^>]*>([\s\S]*?)<\/h4>/.exec(p) || [])[1]);
    out.push(Object.assign({ id: (/id="event-(\d+)"/.exec(p) || [])[1] || url, title, subtitle: text(sub), url, dateText }, parseDateText(dateText)));
  }
  return out;
}

// event page -> sessions [{date:'YYYY-MM-DD', label, times:[{start,end?}]}], plus the room line
export function parseSessions(html, ev) {
  const sessions = [];
  const re = /<div[^>]*class="[^"]*accordion__item--description-list[^"]*"[^>]*>([\s\S]*?)<\/div>/g;
  let m;
  while ((m = re.exec(String(html || '')))) {
    const row = m[1], b = /<b[^>]*>([\s\S]*?)<\/b>/.exec(row);
    if (!b) continue;
    const d = /(\d{1,2})\s+([A-Za-z]{3,})/.exec(text(b[1]));
    if (!d) continue;
    const month = mon(d[2]); if (!month) continue;
    const startY = +(ev.start || '').slice(0, 4) || new Date().getUTCFullYear(), startM = +(ev.start || '').slice(5, 7) || 1;
    const year = month < startM && !ev.weekly ? startY + 1 : startY;
    const span = /<span[^>]*>([\s\S]*?)<\/span>/.exec(row);
    const label = text(row.replace(b[0], '').replace(/<span[^>]*>[\s\S]*?<\/span>/, ''));
    sessions.push({ date: iso(year, month, +d[1]), label, times: parseTimes(span ? span[1] : '') });
  }
  const room = /Event Information[\s\S]{0,600}?\b((?:Bay|Bays|Public Space|Cafe|Theatre|Studio|Hall|Gallery)[^<\n]{0,40})/i.exec(String(html || ''));
  return { sessions, room: room ? text(room[1]) : '' };
}

// "Approx. 60 minute runtime (no interval)", "Runtime: 1 hour 30 minutes", "approx 1hr 45min" -> minutes (0 if none)
export function parseRuntime(html) {
  // look line by line (one <p> per line on event pages); ignore interval figures and arrival-time lines
  const lines = String(html || '').split(/<\/p>|<br\s*\/?>|<\/li>|<\/div>/i).map(text).filter(Boolean);
  for (const line of lines) {
    if (!/run\s*-?\s*time|running\s*time|duration/i.test(line) || /before your|prior to|arrive/i.test(line)) continue;
    let l = line.replace(/\([^)]*\)/g, ' ').replace(/\b(?:inc(?:l|luding|ludes)?\.?|plus|followed by|with)\b[\s\S]*$/i, ' ');
    const h = /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/i.exec(l), m = /(\d+)\s*(?:minutes?|mins?|m)\b/i.exec(l);
    const total = Math.round((h ? +h[1] * 60 : 0) + (m ? +m[1] : 0));
    if (total >= 5 && total <= 600) return total;
  }
  return 0;
}

// exhibition hours page: <p><strong>Fri 11 Dec 2026</strong><br> 2:30pm–8:30pm, last entry 7:30pm</p>  (closed days say "Closed")
export function parseHoursPage(html) {
  const out = [], re = /<p[^>]*>\s*<strong[^>]*>([\s\S]*?)<\/strong>([\s\S]*?)<\/p>/g;
  let m;
  while ((m = re.exec(String(html || '')))) {
    const d = /(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})/.exec(text(m[1]));
    if (!d || !mon(d[2])) continue;
    const rest = text(m[2]), date = iso(+d[3], mon(d[2]), +d[1]);
    if (/closed/i.test(rest)) { out.push({ date, closed: true }); continue; }
    const le = /last\s+entry\s*:?\s*([0-9:apm\s]+)/i.exec(rest), main = rest.replace(/last\s+entry[\s\S]*/i, ''), t = parseTimes(main)[0];
    if (!t) continue;
    out.push(Object.assign({ date }, t, le ? { lastEntry: (parseTimes(le[1])[0] || {}).start } : {}));
  }
  return out;
}
// the event page's pointer to such a page: <a href=".../something-opening-hours/">
export function findHoursLink(html) {
  const m = /<a[^>]*href="([^"]*opening-hours[^"]*)"/i.exec(String(html || ''));
  return m ? m[1] : '';
}

const FORM_HEADERS = { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'User-Agent': 'VenueScroller-data-worker', Accept: '*/*', 'X-Requested-With': 'XMLHttpRequest' };
const sydneyToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney' }).format(new Date());
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

// Fetch the listing (up to 4 pages of 18), then the page of each event starting within `days` (default 14) for session times.
// opts.maxPages caps how many of those event pages are fetched (not listing pages).
export async function loadEvents(fetchFn = fetch, opts = {}) {
  const today = opts.today || sydneyToday(), horizon = addDays(today, opts.days || 14), maxPages = opts.maxPages || 15;
  let events = [];
  for (let off = 0; off < 72; off += 18) {
    const body = new URLSearchParams({ action: 'get_listings', date_from: today, date_to: '', post_type: 'post_event', post_categories: '[159,155]', offset: String(off), posts_per_page: '18', sort: 'asc', sort_by: 'date_from', searchString: '' }).toString();
    const r = await fetchFn('https://carriageworks.com.au/wp-admin/admin-ajax.php', { method: 'POST', headers: FORM_HEADERS, body });
    if (!r.ok) { if (off === 0) throw new Error('Carriageworks listing HTTP ' + r.status); break; }
    const page = parseListing(await r.text());
    events = events.concat(page);
    if (page.length < 18) break;
  }
  for (const e of events) if (e.weekly !== undefined) e.times = parseTimes(e.subtitle);
  // events with a finite run starting soon: fetch the page for session times. Long exhibitions are fetched too (up to 4),
  // because their page may just point to an "opening hours" page.
  const running = e => e.start && e.start <= horizon && e.end >= today;
  const finite = events.filter(e => running(e) && (Date.parse(e.end) - Date.parse(e.start)) / 864e5 <= 60).sort((a, b) => a.start < b.start ? -1 : 1).slice(0, maxPages);
  const long = events.filter(e => running(e) && (Date.parse(e.end) - Date.parse(e.start)) / 864e5 > 60).slice(0, 4);
  await Promise.all(finite.concat(long).map(async e => {
    try {
      const r = await fetchFn(e.url, { headers: { 'User-Agent': 'VenueScroller-data-worker', Accept: 'text/html' } });
      if (!r.ok) return;
      const html = await r.text(), x = parseSessions(html, e);
      if (x.room) e.room = x.room;
      const rt = parseRuntime(html); if (rt) e.runtime = rt;
      if (x.sessions.length) { e.sessions = x.sessions; return; }
      const link = findHoursLink(html);
      if (!link) return;
      const hr = await fetchFn(link, { headers: { 'User-Agent': 'VenueScroller-data-worker', Accept: 'text/html' } });
      if (hr.ok) e.hours = parseHoursPage(await hr.text()).filter(h => h.date >= today && h.date <= horizon);
    } catch (err) { /* keep the event without times */ }
  }));
  return { fetched: new Date().toISOString(), today, events };
}
