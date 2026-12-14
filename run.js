// GitHub Actions থেকে চলে: Firebase RTDB (REST) পড়ে, সময় হওয়া অটো-লাইক প্ল্যানে লাইক API কল করে, ফলাফল লিখে।
const { runOnce } = require('./index.js');
const DB = (process.env.DB_URL || 'https://velox-shop-bd-default-rtdb.firebaseio.com').replace(/\/$/, '');
const ROOT = process.env.DB_ROOT || 'ffhub_v1';
const U = `${DB}/${ROOT}.json`;
const ref = {
  get: async () => { const r = await fetch(U); if (!r.ok) throw new Error('Firebase GET ' + r.status + ' (রুলস চেক করুন)'); return r.json(); },
  update: async m => { const r = await fetch(U, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(m) }); if (!r.ok) throw new Error('Firebase PATCH ' + r.status); }
};
const WHY = {
  empty: '❌ Firebase-এ কোনো ডেটা নেই। অ্যাডমিন লগইন করে ডেটা আপলোড হতে দিন।',
  mode: '❌ অ্যাডমিন → Firebase সিঙ্ক → মোড "সার্ভার ফাংশন" সেভ করা নেই। ওটা সেভ করুন।',
  off: '⚠️ অ্যাডমিনে অটো-সেন্ড বন্ধ আছে।'
};
runOnce({ ref, fetchFn: fetch, apiTpl: process.env.LIKE_API_URL || '' }).then(r => {
  console.log('RESULT', JSON.stringify(r));
  if (r.skipped) { console.log(WHY[r.skipped] || r.skipped); if (r.skipped !== 'off') process.exit(1); return; }
  if (r.error) { console.log('❌ GitHub Secret LIKE_API_URL বসানো নেই বা ফাঁকা।'); process.exit(1); }
  if (!r.ok && !r.fail) console.log('ℹ️ এখন কোনো প্ল্যানের পাঠানোর সময় হয়নি (বা আজকের লাইক আগেই গেছে)।');
  else console.log(`✅ সফল ${r.ok}, ব্যর্থ ${r.fail}`);
}).catch(e => { console.error('❌', e.message || e); process.exit(1); });

