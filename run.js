// GitHub Actions থেকে চলে: Firebase RTDB (REST) পড়ে, সময় হওয়া অটো-লাইক প্ল্যানে লাইক API কল করে, ফলাফল লিখে।
const { runOnce } = require('./index.js');
const DB = (process.env.DB_URL || 'https://velox-shop-bd-default-rtdb.firebaseio.com').replace(/\/$/, '');
const ROOT = process.env.DB_ROOT || 'ffhub_v1';
const U = `${DB}/${ROOT}.json`;
const ref = {
  get: async () => { const r = await fetch(U); if (!r.ok) throw new Error('GET ' + r.status); return r.json(); },
  update: async m => { const r = await fetch(U, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(m) }); if (!r.ok) throw new Error('PATCH ' + r.status); }
};
runOnce({ ref, fetchFn: fetch, apiTpl: process.env.LIKE_API_URL || '' })
  .then(r => { console.log(JSON.stringify(r)); })
  .catch(e => { console.error(e); process.exit(1); });
