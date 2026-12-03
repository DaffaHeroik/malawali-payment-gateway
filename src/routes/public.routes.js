'use strict';

const express = require('express');

const data = require('../data');
const config = require('../config');
const asyncHandler = require('../lib/asyncHandler');
const qr = require('../lib/qr');

const router = express.Router();

/* ── Landing ── */
router.get('/', asyncHandler(async (req, res) => {
  res.render('pages/landing', {
    layout: 'layouts/public',
    pageTitle: null,
    metaDescription: `${res.locals.brand.name} — QRIS statis jadi sistem pembayaran otomatis. Buat order, deteksi pembayaran, dan kirim webhook.`,
    stats: await data.getPublicStats(),
    plans: await data.getPlans(),
  });
}));

/* ── Kebijakan & Privasi ── */
router.get('/privasi', (req, res) => {
  res.render('pages/privasi', {
    layout: config.isProd ? 'layouts/public' : 'layouts/shell',
    pageTitle: 'Ketentuan Layanan & Kebijakan Privasi',
    pageEyebrow: 'Bantuan',
  });
});

/* ── Halaman checkout publik ── */
router.get(
  '/pay/:id',
  asyncHandler(async (req, res) => {
    const forcedState = typeof req.query.state === 'string' ? req.query.state : null;
    const order = await data.getPayPreview(req.params.id, forcedState);

    if (!order) {
      return res.status(404).render('pages/errors/404', {
        layout: 'layouts/public',
        pageTitle: 'Order tidak ditemukan',
      });
    }

    // payload QR: EMVCo dinamis (statis → tag 01=12 + tag 54 nominal) via qris.service.
    // Kalau qris-nya kosong / bukan statis (bukan EMVCo), tampil apa adanya — ga ngarang.
    const qrisSvc = require('../services/qris.service');
    let payload = String(order.qris || '').trim();
    if (payload) {
      try {
        payload = qrisSvc.staticToDynamic(payload, order.payAmount);
      } catch (_) {
        // bukan QRIS statis valid → pakai apa adanya (bisa dinamis dari merchant)
      }
    } else {
      payload = ''; // belum ada QRIS → jangan render QR ngarang "QRIS"
    }
    const qrDataUrl = await qr.toDataUrl(payload, { size: 260 });

    return res.render('pages/pay', {
      layout: 'layouts/checkout',
      pageTitle: `Pembayaran ${order.id}`,
      metaDescription: 'Selesaikan pembayaran QRIS.',
      order,
      qrDataUrl,
      now: new Date().toISOString(),
    });
  })
);

/* ── Keluar ── */
router.get('/logout', (req, res) => {
  req.session?.destroy?.(() => {
    res.clearCookie(config.session.name);
    res.redirect('/login');
  });
});

module.exports = router;
