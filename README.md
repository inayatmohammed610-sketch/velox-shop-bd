# ফ্রি অটো লাইক (GitHub Actions) — Blaze লাগে না

## ধাপ
1. github.com এ একাউন্ট খুলুন → **New repository** → নাম `ff-autolike` → **Public** → Create।
   (Public রাখুন, নইলে ফ্রি মিনিট কম পড়ে। আপনার API লিংক Secret-এ থাকবে, কেউ দেখবে না।)
2. **Add file → Upload files**: এই ফোল্ডারের `run.js`, `index.js`, `codec.js`, `package.json` দিন → Commit।
3. **Add file → Create new file** → নামের ঘরে লিখুন: `.github/workflows/autolike.yml`
   নিচের লেখাটা পেস্ট করে Commit করুন:

```
name: autolike
on:
  schedule:
    - cron: '*/10 * * * *'
  workflow_dispatch: {}
concurrency: autolike
jobs:
  run:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20 }
      - run: node run.js
        env:
          LIKE_API_URL: ${{ secrets.LIKE_API_URL }}
          APP_TZ: Asia/Dhaka
```
4. **Settings → Secrets and variables → Actions → New repository secret**
   নাম: `LIKE_API_URL`, মান: আপনার লাইক API লিংক (UID-র জায়গায় `{uid}`)।
5. **Actions** ট্যাব → autolike → **Run workflow** চাপুন (টেস্ট)। সবুজ টিক এলে ঠিক আছে।
6. অ্যাডমিন → Firebase সিঙ্ক ট্যাবে মোড **"সার্ভার ফাংশন"** করে সেভ করুন।
   (এখানে "সার্ভার" বলতে GitHub-এর এই রানারই বোঝায়।)

## জেনে রাখুন
- আপনার Netlify সাইট আর Firebase একই থাকবে, এতে কিছু বদলায় না। GitHub শুধু আলাদা একটা রানার।
- API ব্যর্থ হলে পরপর ৩ বার (প্রায় ১০ মিনিট পরপর) চেষ্টা করে, তারপর Failed লেখে। একই দিনে দুবার লাইক পাঠায় না।
- প্রতি ~১০ মিনিটে চলে; GitHub মাঝে মাঝে ১০–২০ মিনিট দেরি করতে পারে। নির্ধারিত সময়ের কিছু পরে লাইক যেতে পারে।
- ৬০ দিন রিপোজিটরিতে কোনো কাজ না থাকলে GitHub সময়সূচি বন্ধ করে দেয়; Actions ট্যাবে এসে আবার Enable করুন।
- API সাড়া না দিলে "Failed" লেখা হয়, কারণসহ।
