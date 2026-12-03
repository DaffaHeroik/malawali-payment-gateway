'use strict';

/**
 * Runner lokal (VPS) untuk gateway legacy Malawali Payment.
 *
 * Pakai persis app Vercel (vercel/entry.js: legacy API + detect + SPA)
 * tapi listen di port VPS — Vercel dipindah ke sini untuk hindari
 * limit usage. Data tetap Firebase RTDB (stateless).
 */

// VPS tidak punya IPv6 yang jalan (curl -6 gagal) — Node fetch (undici)
// mencoba IPv6 dulu lalu ETIMEDOUT. Paksa IPv4 dulu supaya webhook keluar jalan.
try { require('dns').setDefaultResultOrder('ipv4first'); } catch (_) {}
const app = require('./entry.js');

const PORT = Number(process.env.MALAWALI_GW_PORT || 3100);

const server = app.listen(PORT, () => {
  console.log(`[malawali-gw] listen http://localhost:${PORT} (legacy API + SPA + detect)`);
});

process.on('SIGINT', () => server.close(() => process.exit(0)));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
