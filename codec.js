/* FF ORDER HUB — Firebase codec (একই ফাইল ক্লায়েন্ট + Cloud Function দুই জায়গায় ব্যবহার হয়)
   অ্যাপের পুরো db অবজেক্টকে "পাথ → মান" ম্যাপে ভাঙে, যেন প্রতিটি পরিবর্তন শুধু নিজের পাথে লেখা হয়
   (দুজন একসাথে আলাদা অর্ডার/ইউজার লিখলে একে অপরেরটা মুছে যায় না)। */
const FBC = (() => {
  const SE_A = '\u0000[]', SE_O = '\u0000{}', SJ = '\u0000j:';
  const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
  // Firebase key-তে . $ # [ ] / নিষিদ্ধ; সংখ্যার কী Firebase অ্যারে বানিয়ে ফেলে, তাই ~ প্রিফিক্স
  const enc = k => { k = String(k); return /^\d+$/.test(k) ? '~' + k : k.replace(/[.$#\[\]\/%~\u0000-\u001f\u007f]/g, c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')); };
  const dec = k => k[0] === '~' ? k.slice(1) : k.replace(/%([0-9a-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
  const join = (p, k) => p ? p + '/' + k : k;

  function keysFor(arr, path) {
    if (!arr.every(isObj)) return null;
    let ks = arr.map(e => e.id);
    if (!ks.every(k => (typeof k === 'string' || typeof k === 'number') && String(k) !== '')) {
      if (/(^|\/)log$/.test(path) && arr.every(e => typeof e.d === 'string' && e.d)) ks = arr.map(e => e.d); else return null;
    }
    ks = ks.map(String);
    return new Set(ks).size === ks.length ? ks : null;
  }
  function flat(v, path, out, skip) {
    if (v === undefined || v === null) return;
    if (skip && skip(path)) return;
    const t = typeof v;
    if (t === 'string' || t === 'boolean') { out[path] = v; return; }
    if (t === 'number') { out[path] = Number.isFinite(v) ? v : 0; return; }
    if (Array.isArray(v)) {
      if (!v.length) { out[path] = SE_A; return; }
      const ks = keysFor(v, path);
      if (!ks) { out[path] = SJ + JSON.stringify(v); return; }
      out[join(path, '__ord')] = JSON.stringify(ks);
      v.forEach((e, i) => flat(e, join(path, enc(ks[i])), out, skip));
      return;
    }
    if (t === 'object') {
      const ks = Object.keys(v).filter(k => k !== '' && v[k] !== undefined && v[k] !== null);
      if (!ks.length) { out[path] = SE_O; return; }
      ks.forEach(k => flat(v[k], join(path, enc(k)), out, skip));
    }
  }
  // Firebase থেকে আসা JSON ট্রি → পাথ ম্যাপ
  function ingest(val, path, R, skip) {
    if (val === null || val === undefined) return;
    if (skip && skip(path)) return;
    if (typeof val === 'object') { Object.keys(val).forEach(k => ingest(val[k], join(path, k), R, skip)); return; }
    R[path] = val;
  }
  function build(R) {
    const root = { c: {} };
    Object.keys(R).forEach(p => { let n = root; p.split('/').forEach(s => { n = n.c[s] || (n.c[s] = { c: {} }); }); n.leaf = true; n.v = R[p]; });
    return root;
  }
  function inflate(n) {
    const ks = Object.keys(n.c);
    if (!ks.length) {
      const v = n.v;
      if (v === SE_A) return [];
      if (v === SE_O) return {};
      if (typeof v === 'string' && v.startsWith(SJ)) { try { return JSON.parse(v.slice(SJ.length)); } catch (e) { return null; } }
      return v;
    }
    if (n.c.__ord && n.c.__ord.leaf) {
      let ord = []; try { ord = JSON.parse(n.c.__ord.v); } catch (e) { }
      const seen = new Set(ord), out = [];
      const extra = ks.filter(k => k !== '__ord' && !seen.has(dec(k))).map(k => inflate(n.c[k]));
      extra.sort((a, b) => ((b && +b.t) || 0) - ((a && +a.t) || 0));
      out.push(...extra);
      ord.forEach(id => { const c = n.c[enc(id)]; if (c) out.push(inflate(c)); });
      return out;
    }
    const o = {};
    ks.forEach(k => { const v = inflate(n.c[k]); if (v !== undefined) o[dec(k)] = v; });
    return o;
  }
  const toDb = R => inflate(build(R));
  const toFlat = (db, skip) => { const o = {}; flat(db, '', o, skip); return o; };
  // ডিফ: আমার পাথ-ম্যাপ L বনাম সার্ভারের R → শুধু পরিবর্তিত পাথ (মুছলে null)
  function diff(L, R) {
    const U = {};
    for (const p in L) if (R[p] !== L[p]) U[p] = L[p];
    for (const p in R) if (!(p in L)) U[p] = null;
    // একই আপডেটে অ্যান্সেস্টর + ডিসেন্ডেন্ট থাকলে Firebase কনফ্লিক্ট দেয় — null গুলো ছাঁটি
    const anc = new Set();
    Object.keys(U).forEach(k => { if (U[k] === null) return; const s = k.split('/'); for (let i = 1; i < s.length; i++) anc.add(s.slice(0, i).join('/')); });
    Object.keys(U).forEach(k => {
      if (U[k] !== null) return;
      if (anc.has(k)) { delete U[k]; return; }
      const s = k.split('/'); for (let i = 1; i < s.length; i++) { const a = s.slice(0, i).join('/'); if (a in U && U[a] !== null) { delete U[k]; return; } }
    });
    return U;
  }
  // U (আপডেট ম্যাপ) কে R-এ প্রয়োগ
  function apply(R, U) {
    Object.keys(U).forEach(p => {
      const v = U[p];
      const pre = p + '/';
      if (v === null || (typeof v === 'string' && v.charCodeAt(0) === 0)) Object.keys(R).forEach(k => { if (k.startsWith(pre)) delete R[k]; });
      const s = p.split('/'); for (let i = 1; i < s.length; i++) delete R[s.slice(0, i).join('/')];
      if (v === null) delete R[p]; else R[p] = v;
    });
    return R;
  }
  // Firebase "put" ইভেন্ট: path-এর নিচের সব মুছে data বসাও
  function put(R, path, data, skip) {
    const pre = path ? path + '/' : '';
    Object.keys(R).forEach(k => { if (path === '' || k === path || k.startsWith(pre)) delete R[k]; });
    const s = path.split('/'); for (let i = 1; i < s.length; i++) delete R[s.slice(0, i).join('/')];
    ingest(data, path, R, skip);
  }
  return { SE_A, SE_O, SJ, enc, dec, join, flat, ingest, build, inflate, toDb, toFlat, diff, apply, put, isObj };
})();
if (typeof module !== 'undefined') module.exports = FBC;
