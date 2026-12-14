/* FF ORDER HUB — অটো লাইক সার্ভার-রানার (Firebase Cloud Function, প্রতি ৫ মিনিটে চলে)
   - অ্যাডমিন প্যানেল → "☁ Firebase ও অটো লাইক" → মোড = "সার্ভার ফাংশন" থাকলে তবেই কাজ করে।
   - প্রতিটি অ্যাক্টিভ প্ল্যানের নির্ধারিত সময় হলে LIKE_API_URL-এ {uid} বসিয়ে কল করে, ফলাফল (sent/failed) লগে লেখে।
   - ইউজার অ্যাপে "Auto Like Delivered ✅ / Failed ❌" অ্যালার্ট সেই লগ থেকেই আসে। */
const FBC = require('./codec');
const TZ = process.env.APP_TZ || 'Asia/Dhaka';
const ROOT = process.env.DB_ROOT || 'ffhub_v1';
const MAX_TRIES = +process.env.MAX_TRIES || 3; // ব্যর্থ হলে পরপর এতবার চেষ্টা (প্রতি রানে একবার), তারপর Failed

const addDays = (k, n) => { const [y, m, d] = k.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d) + n * 864e5).toISOString().slice(0, 10); };
function nowIn(tz, date) {
  const s = (date || new Date()).toLocaleString('sv-SE', { timeZone: tz }); // 2026-12-14 04:05:09
  return { td: s.slice(0, 10), hm: s.slice(11, 16) };
}
// লাইক API কল: HTTP 2xx হলে সফল; বডিতে স্পষ্ট ব্যর্থতার ইঙ্গিত থাকলে ব্যর্থ
async function callLikeApi(tpl, uid, fetchFn) {
  const url = tpl.replace(/\{\*\*\}|\{uid\}/g, encodeURIComponent(uid));
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 25000);
  try {
    const r = await fetchFn(url, { signal: ctl.signal, headers: { 'User-Agent': 'ff-order-hub/1.0' } });
    const txt = (await r.text()).slice(0, 400);
    if (!r.ok) return { ok: false, why: 'HTTP ' + r.status + (txt ? ' — ' + txt.slice(0, 120) : '') };
    let j = null; try { j = JSON.parse(txt); } catch (e) { }
    if (j && (j.success === false || j.status === false || /^(error|fail|failed)$/i.test(String(j.status || '')))) return { ok: false, why: String(j.message || j.error || j.msg || 'API ব্যর্থ').slice(0, 140) };
    if (!j && /not found|invalid|error|fail/i.test(txt)) return { ok: false, why: txt.slice(0, 140) };
    return { ok: true, why: '' };
  } catch (e) { return { ok: false, why: e.name === 'AbortError' ? 'Timeout' : String(e.message || e).slice(0, 140) }; }
  finally { clearTimeout(tm); }
}
/** ref: { get(): Promise<any>, update(map): Promise } — রুট (ffhub_v1) নোডের ওপর */
async function runOnce({ ref, fetchFn, apiTpl, now }) {
  const raw = await ref.get();
  if (!raw) return { skipped: 'empty' };
  const R = {}; FBC.ingest(raw, '', R);
  const db = FBC.toDb(R) || {};
  const ex = db.extra || {};
  if (ex.fbAuto !== 'server') return { skipped: 'mode' };
  const g = ex.alkAuto || { on: true, time: '04:00' };
  if (g.on === false) return { skipped: 'off' };
  const { td, hm } = nowIn(TZ, now);
  const upd = {}; let ok = 0, fail = 0; const notes = [];
  if (!apiTpl) { upd['extra/fbRun'] = { t: Date.now(), ok: 0, fail: 0, msg: 'LIKE_API_URL সেট করা নেই (functions/.env)' }; await writeRun(ref, upd); return { error: 'no api' }; }
  for (const p of (db.autoLikes || [])) {
    if (!p || p.auto === false || p.status === 'paused' || p.status === 'cancelled' || !p.id || !p.uid) continue;
    const base = 'autoLikes/' + FBC.enc(p.id);
    const log = Array.isArray(p.log) ? p.log.slice() : [];
    const t = p.runAt || g.time || '04:00', n = Math.max(1, +p.days || 1), start = p.start || td;
    let autoFrom = p.autoFrom;
    if (!autoFrom) { autoFrom = start > td ? start : td; upd[base + '/autoFrom'] = autoFrom; }
    let changed = false;
    for (let i = 0; i < n; i++) {
      const d = addDays(start, i);
      if (d > td) break;
      if (d === td && hm < t) break;
      if (d < autoFrom || log.some(x => x.d === d)) continue;
      if (d < td) { log.push({ d, t, s: 'failed', n: 0, why: 'সার্ভার তখন রান করেনি (মিসড)', auto: 1 }); fail++; changed = true; continue; }
      const tries = p.tryD === d ? (+p.tryN || 0) : 0;
      const r = await callLikeApi(apiTpl, p.uid, fetchFn);
      if (r.ok) { log.push({ d, t, s: 'sent', n: +p.daily || 0, why: '', auto: 1 }); ok++; changed = true; if (tries) upd[base + '/tryN'] = 0; }
      else if (tries + 1 < MAX_TRIES) { upd[base + '/tryD'] = d; upd[base + '/tryN'] = tries + 1; notes.push(`${p.nick || p.uid}: আবার চেষ্টা হবে (${tries + 1}/${MAX_TRIES}) — ${r.why}`); }
      else { log.push({ d, t, s: 'failed', n: 0, why: r.why + ` (${MAX_TRIES} বার চেষ্টা)`, auto: 1 }); fail++; changed = true; notes.push(`${p.nick || p.uid}: ${r.why}`); }
    }
    if (changed) { const f = {}; FBC.flat(log, base + '/log', f); Object.assign(upd, f); }
  }
  if (ok || fail) { upd['extra/fbRun'] = { t: Date.now(), ok, fail, msg: notes.slice(0, 3).join(' | ') }; }
  else upd['extra/fbRun/t'] = Date.now();
  await writeRun(ref, upd);
  return { ok, fail, notes };
}
async function writeRun(ref, upd) {
  const out = {};
  Object.keys(upd).forEach(k => { const v = upd[k]; if (v && typeof v === 'object' && !Array.isArray(v)) { const f = {}; FBC.flat(v, k, f); Object.assign(out, f); } else out[k] = v; });
  if (Object.keys(out).length) await ref.update(out);
}
module.exports = { runOnce, callLikeApi, nowIn };

// ---- Firebase এন্ট্রি (ডিপ্লয়ের সময় লোড হয়; টেস্টে দরকার নেই) ----
if (process.env.FUNCTIONS_EMULATOR || process.env.K_SERVICE || process.env.GCLOUD_PROJECT || process.env.FIREBASE_CONFIG) {
  const { onSchedule } = require('firebase-functions/v2/scheduler');
  const admin = require('firebase-admin');
  admin.initializeApp({ databaseURL: process.env.DB_URL || 'https://velox-shop-bd-default-rtdb.firebaseio.com' });
  exports.autoLikeRunner = onSchedule({ schedule: 'every 5 minutes', timeZone: TZ, timeoutSeconds: 300, memory: '512MiB' }, async () => {
    const r = admin.database().ref(ROOT);
    const res = await runOnce({ ref: { get: async () => (await r.get()).val(), update: m => r.update(m) }, fetchFn: fetch, apiTpl: process.env.LIKE_API_URL || '' });
    console.log('autoLikeRunner', JSON.stringify(res));
  });
}
