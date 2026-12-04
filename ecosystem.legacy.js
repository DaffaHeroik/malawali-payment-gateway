'use strict';

/* Runner VPS untuk gateway legacy Malawali Payment (Vercel → VPS, port 3100).
 * Data tetap Firebase RTDB. Secrets dari /root/hero-secrets (chmod 600). */
const fs = require('fs');
const readEnv = (f) => fs.readFileSync(f, 'utf8').trim();

module.exports = {
  apps: [
    {
      name: 'malawali-payment-gateway',
      script: 'vercel/pm2-legacy.js',
      cwd: '/root/malawali-payment',
      instances: 1,
      exec_mode: 'fork',
      max_restarts: 10,
      kill_timeout: 5000,
      env: {
        MALAWALI_GW_PORT: 3100,
        NODE_ENV: 'production',
        LEGACY_STORE_MODE: 'firebase',
        /* Isi JSON-nya langsung (bukan path file) — store.js JSON.parse env ini. */
        FIREBASE_SERVICE_ACCOUNT_JSON:
          process.env.FIREBASE_SERVICE_ACCOUNT_JSON ||
          readEnv('/root/hero-secrets/malawali-firebase-sa.json'),
        LEGACY_WEBHOOK_SECRET:
          process.env.LEGACY_WEBHOOK_SECRET ||
          readEnv('/root/hero-secrets/malawali-legacy-webhook-secret.txt'),
        RESEND_API_KEY:
          process.env.RESEND_API_KEY ||
          readEnv('/root/hero-secrets/resend-api-key.txt'),
        LEGACY_LISTENER_TOKEN:
          process.env.LEGACY_LISTENER_TOKEN ||
          readEnv('/root/hero-secrets/malawali-listener-token.txt'),
        /* Notif payment ke user via bot resmi @heroikzre_paymentgateawaybot */
        MALAWALI_TG_BOT_TOKEN:
          process.env.MALAWALI_TG_BOT_TOKEN ||
          readEnv('/root/hero-secrets/malawali-tg-bot-token.txt'),
      },
    },
  ],
};
