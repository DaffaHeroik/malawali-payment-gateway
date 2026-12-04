#!/usr/bin/env bash
# Deploy malawali-payment-gateway ke pm2 dengan secrets dari /root/hero-secrets.
# Pakai script ini (bukan `pm2 start ecosystem.legacy.js` — pm2 7 ga parse
# env block JS ecosystem, jadi dia execute file-nya sebagai script).
set -euo pipefail
export MALAWALI_GW_PORT=3100
export NODE_ENV=production
export LEGACY_STORE_MODE=firebase
export FIREBASE_SERVICE_ACCOUNT_JSON="$(cat /root/hero-secrets/malawali-firebase-sa.json)"
export LEGACY_WEBHOOK_SECRET="$(cat /root/hero-secrets/malawali-legacy-webhook-secret.txt)"
export RESEND_API_KEY="$(cat /root/hero-secrets/resend-api-key.txt)"
export LEGACY_LISTENER_TOKEN="$(cat /root/hero-secrets/malawali-listener-token.txt)"
export MALAWALI_TG_BOT_TOKEN="$(cat /root/hero-secrets/malawali-tg-bot-token.txt)"
cd /root/malawali-payment
pm2 delete malawali-payment-gateway 2>/dev/null || true
pm2 start vercel/pm2-legacy.js --name malawali-payment-gateway
sleep 2
pm2 save
