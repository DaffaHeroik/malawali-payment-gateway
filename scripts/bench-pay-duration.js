'use strict';
/* Benchmark: rata-rata durasi dari created_at → paid_at untuk semua payment
   berstatus paid. Baca dari RTDB via firebase-admin (SA key). */
const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');
const { getDatabase } = require('firebase-admin/database');

const sa = JSON.parse(
  fs.readFileSync('/root/hero-secrets/malawali-firebase-sa.json', 'utf8')
);
const DBURL = 'https://heropayment-1328-default-rtdb.asia-southeast1.firebasedatabase.app';
const db = getDatabase(
  admin.initializeApp({ credential: admin.cert(sa), databaseURL: DBURL })
);

(async () => {
  const snap = await db.ref('payments').once('value');
  const pays = snap.val() || {};
  const ids = Object.keys(pays);
  console.log(`total records di payments/: ${ids.length}`);

  const paid = ids
    .map((id) => pays[id])
    .filter((p) => p && p.status === 'paid' && p.created_at && p.paid_at);
  console.log(`paid dengan created_at+paid_at lengkap: ${paid.length}`);
  if (!paid.length) {
    console.log('tidak ada data');
    process.exit(0);
  }

  const durs = paid.map((p) => {
    const a = new Date(p.created_at).getTime();
    const b = new Date(p.paid_at).getTime();
    return (b - a) / 1000; // detik
  }).filter((d) => Number.isFinite(d) && d >= 0);

  const avg = durs.reduce((s, d) => s + d, 0) / durs.length;
  const sorted = [...durs].sort((a, b) => a - b);
  const pct = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  const now = Date.now();
  const last7 = durs.length ? paid.filter((p) => now - new Date(p.paid_at).getTime() <= 7 * 86400e3).length : 0;
  const last7durs = paid
    .filter((p) => now - new Date(p.paid_at).getTime() <= 7 * 86400e3)
    .map((p) => (new Date(p.paid_at) - new Date(p.created_at)) / 1000)
    .filter((d) => Number.isFinite(d) && d >= 0);
  const avg7 = last7durs.length ? last7durs.reduce((s, d) => s + d, 0) / last7durs.length : null;

  console.log('--- SEMUA paid ---');
  console.log(`rata-rata : ${avg.toFixed(1)} detik (${(avg / 60).toFixed(1)} menit)`);
  console.log(`median    : ${pct(0.5).toFixed(1)} detik`);
  console.log(`p90       : ${pct(0.9).toFixed(1)} detik`);
  console.log(`p95       : ${pct(0.95).toFixed(1)} detik`);
  console.log(`min/max   : ${sorted[0].toFixed(1)} / ${sorted[sorted.length - 1].toFixed(1)} detik`);
  const buckets = [
    [0, 60, '≤ 1 menit'],
    [60, 300, '1-5 menit'],
    [300, 900, '5-15 menit'],
    [900, 3600, '15-60 menit'],
    [3600, Infinity, '> 60 menit'],
  ];
  for (const [lo, hi, label] of buckets) {
    const n = durs.filter((d) => d >= lo && d < hi).length;
    console.log(
      `${label.padEnd(12)} ${String(n).padStart(5)} (${((n / durs.length) * 100).toFixed(1)}%)`
    );
  }
  console.log('--- 7 hari terakhir ---');
  console.log(
    `n=${last7}  rata-rata=${avg7 == null ? 'n/a' : avg7.toFixed(1) + ' detik'}`
  );
  // 5 contoh terbaru
  console.log('--- 5 paid terbaru ---');
  paid
    .sort((a, b) => new Date(b.paid_at) - new Date(a.paid_at))
    .slice(0, 5)
    .forEach((p) =>
      console.log(
        `${p.idtrx}  ${new Date(p.paid_at).toISOString()}  ` +
          `durasi ${(((new Date(p.paid_at) - new Date(p.created_at)) / 1000).toFixed(1).padStart(6))}s  ` +
          `amt=${p.amount}  src=${p.pay_provider || p.payment_method || '?'}`
      )
    );
  process.exit(0);
})().catch((e) => {
  console.error('GAGAL:', e.message);
  process.exit(1);
});
