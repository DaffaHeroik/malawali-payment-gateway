# AUDIT KEAMANAN (Vulnerability) — Malawali Payment — 2026-11-25

**Diperintah Richard 05:14 WITA 2026-11-25:** "jangan sampai ada yang bocor atau leaked, bahaya".
**Metode:** baca kode (api/legacy.js, api/detect.js, api/legacy/store.js), uji live tanpa auth / auth salah / IDOR, uji HMAC webhook, uji baca publik Firebase RTDB, cek secret di repo/log/bundle, npm audit. Semua tes pakai akun/API key TES sendiri. TIDAK ada nilai secret/token/password/API key yang ditulis di laporan ini (hanya jenis + lokasi).

---

## 1. RINGKASAN EKSEKUTIF

**Status: ADA 2 TEMUAN KRITIS — KEDUANYA SUDAH DIPERBAIKI + TERVERIFIKASI.**

1. **Firebase `/apikeys` BISA DIBACA PUBLIK** (465 API key, termasuk HKAPI- merchant aktif) — SUDAH DITUTUP (rules deny-all). Tapi key yang sudah terlanjur bocor HARUS diputuskan rotasinya oleh Richard (lihat §6).
2. **Password merchant disimpan PLAINTEXT di Firebase** (register + password-reset) — SUDAH DIPERBAIKI (PBKDF2-SHA512 + migrasi otomatis saat login).

Setelah perbaikan, alur normal TETAP JALAN (smoke test lolos: register → create → simulasi bayar → PAYMENT_PAID + saldo). Webhook HMAC + anti double-spend terbukti benar. IDOR antar merchant terblokir.

**Pernyataan: AMAN UNTUK OPEN — DENGAN CATATAN rotasi API key diputuskan Richard (lihat §6).** Lubang bocornya sudah ditutup; yang tersisa adalah risiko key yang SUDAH terlanjur tersebar sebelum penutupan.

---

## 2. TEMUAN KRITIS (sudah diperbaiki)

### K1 — Firebase `/apikeys` bisa dibaca publik (tanpa auth)
- **Bukti:** `GET https://heropayment-1328-default-rtdb.asia-southeast1.firebasedatabase.app/apikeys.json` → HTTP 200, 7913 byte, **465 API key** (termasuk key merchant aktif ber-prefix HKAPI-). Path lain terkunci: `/payments`, `/users`, `/webhooks`, `/payments/__claims__`, `/payments/__amount_reservations__`, `/payments/__pending_by_apikey__` semua HTTP 401. Tulis publik juga ditolak (PUT → 401).
- **Akar:** rules RTDB: `{"rules":{".read":false,".write":false,"apikeys":{".read":true,".write":false}}}` — node `apikeys` sengaja/keliru dibuka baca publik.
- **Dampak:** API key adalah SATU-SATUNYA kredensial API. Siapa pun bisa mengunduh semua key merchant lalu menyamar jadi merchant mana pun (create/check/delete payment, baca mutasi, ubah webhook, baca saldo).
- **Perbaikan:** rules diubah ke deny-all publik `{"rules":{".read":false,".write":false}}` via Admin SDK (service account). Backend pakai Admin SDK (bypass rules) jadi TIDAK terganggu.
- **Verifikasi:** `/apikeys.json` publik sekarang HTTP 401 "Permission denied". Backend tetap jalan (payment/check merespons normal). Rules didokumentasikan di repo `database.rules.json` (commit 7b10151).
- **SISA RISIKO:** key yang SUDAH terunduh sebelum penutupan tetap valid. Lihat §6 (rotasi — keputusan Richard).

### K2 — Password merchant disimpan PLAINTEXT di Firebase
- **Bukti (kode, sebelum fix):**
  - `api/legacy.js` `/auth/register/start`: `saveUser(newKey, { name, email, pw: password, ... })`.
  - `api/legacy.js` `/auth/password-reset/start`: `patchUser(apikey, { pw: password, password: password, ... })`.
  - Login menerima plaintext: `['pw','password','pass'].some(f => user[f] === password)`.
- **Dampak:** siapa pun yang bisa baca Firebase (mis. lewat K1 di atas, atau akses internal) langsung dapat semua password merchant. Password tidak bisa dicabut tanpa ganti.
- **Perbaikan (commit c93b7c2):**
  - Fungsi baru `hashPassword()`: PBKDF2-SHA512, 120.000 iterasi, 64 byte, format `saltHex:hashHex` — sama persis dengan `verifyLegacyHash()` yang sudah ada, jadi kompatibel.
  - Register + password-reset sekarang simpan `password_hash` saja (plaintext `pw`/`password`/`pass` TIDAK lagi ditulis; saat reset, field plaintext lama dihapus via `null`).
  - Migrasi oportunistik di login: user lama yang masih punya plaintext, setelah login berhasil otomatis di-hash + plaintext dihapus.
- **Verifikasi:**
  - Register akun tes → record Firebase hanya berisi `password_hash` (format `saltHex(32):hashHex(128)`, 161 karakter), field `pw`/`password`/`pass` TIDAK ADA. Login password benar → AUTH_OK; salah → INVALID_PASSWORD.
  - Password-reset → record tetap hash, login password baru OK, password lama ditolak.
  - User lama (dibuat manual dengan `pw` plaintext) → login OK → record berubah jadi `password_hash`, `pw` hilang → login ulang tetap OK (via hash).

---

## 3. TEMUAN TINGGI (sudah diperbaiki)

### T1 — `/user/webhooks/save`, `/user/webhooks`, `/withdraw/history` tidak memverifikasi API key
- **Bukti:** ketiganya hanya cek `apikey` terisi, TIDAK memanggil `store.verifyApiKey()`. Tes live dengan apikey palsu `HKAPI-FAKE123` → `WEBHOOKS_SAVED` / `WEBHOOKS_OK` / `WITHDRAW_HISTORY` (seharusnya ditolak).
- **Dampak:** penyerang bisa menulis/membaca webhook & riwayat withdraw untuk string apikey apa pun. Risiko nyata terbatas (apikey tetap dibutuhkan; key acak tak bisa ditebak), tapi inkonsisten dengan endpoint lain.
- **Perbaikan (commit c93b7c2):** `verifyApiKey()` ditambahkan ke ketiganya.
- **Verifikasi:** apikey palsu → `INVALID_APIKEY` di ketiganya; apikey valid → tetap `WEBHOOKS_SAVED`.

### T2 — `/webhook/:provider` fail-open kalau secret belum di-set
- **Bukti (kode, sebelum fix):** cek HMAC hanya jalan `if (WEBHOOK_SECRET)`. Kalau secret kosong, webhook menerima payload apa pun tanpa auth. Endpoint `/cron/*` sudah fail-closed (503 kalau secret kosong); webhook tidak.
- **Perbaikan (commit c93b7c2):** kembalikan 503 `not_configured` kalau `WEBHOOK_SECRET` kosong (konsisten dengan `/cron`).
- **Verifikasi:** webhook tanpa signature → 401 (secret terpasang, jadi jalur ini tidak berubah); perilaku fail-closed sudah di kode.

---

## 4. TEMUAN SEDANG (belum diperbaiki — bukan blocker open, tapi dicatat)

### S1 — Verifikasi OTP adalah no-op (tidak benar-benar memverifikasi)
- **Bukti:** `/auth/register/verify-otp` mencari user by email yang belum verified lalu langsung `verified: true` TANPA memeriksa nilai OTP. `/auth/password-reset/verify-otp` selalu mengembalikan sukses tanpa memeriksa apa pun. Komentar kode: "jika tidak ada OTP di-verify, tetapkan valid (owner control)".
- **Dampak saat ini RENDAH:** flag `verified` TIDAK pernah dicek di endpoint mana pun (create/check/delete tidak memeriksa `verified`), jadi bypass OTP tidak membuka akses tambahan. Tapi ini kontrol keamanan yang menyesatkan — terlihat ada verifikasi, padahal tidak ada.
- **Rekomendasi:** terapkan OTP sungguhan (kirim + cocokkan), ATAU hapus langkah verify-otp dari alur dan dokumentasikan bahwa verifikasi dilakukan manual oleh owner. Jangan biarkan endpoint yang pura-pura memverifikasi.

### S2 — Password-reset tanpa verifikasi identitas
- **Bukti:** `/auth/password-reset/start` hanya butuh `apikey` + `email` + password baru. Tidak ada OTP, tidak ada password lama. Siapa pun yang tahu apikey + email merchant bisa mengganti password merchant itu.
- **Dampak:** sedang — apikey sendiri sudah kredensial kuat; kalau apikey bocor, penyerang sudah bisa berbuat banyak. Tapi reset password memberi akses dashboard SPA (yang tidak bisa diakses hanya dengan apikey).
- **Rekomendasi:** tambahkan verifikasi OTP (setelah S1 diperbaiki) atau minta password lama sebelum reset.

### S3 — Tidak ada rate limit umum (brute-force / spam)
- **Bukti:** `express-rate-limit` ADA di dependencies tapi TIDAK dipakai di rute mana pun. `CREATE_COOLDOWN_MS` (20 detik) didefinisikan tapi TIDAK PERNAH dipakai (dead code). Satu-satunya throttle: `MAX_PENDING_PER_5MIN = 5` (maks 5 pending / 5 menit / apikey → 429), dan itu hanya membatasi create payment.
- **Dampak:** registrasi dan login bisa di-spam/brute-force tanpa batas (registrasi membuat API key baru tanpa batas; login bisa dicoba berulang).
- **Rekomendasi:** pasang `express-rate-limit` (sudah terinstall) di `/auth/*` (mis. 10–20 request/menit/IP) + di `/payment/create` per-IP. Bukan blocker open, tapi sebaiknya dipasang segera setelah open.

### S4 — API key dikirim sebagai query param URL (desain SDK GET)
- **Bukti:** SDK npmjs memakai GET dengan `apikey` di query string untuk semua method. Backend TIDAK me-log URL request (tidak ada morgan/access-log; tidak ada `console.log(req.url)`), dan tidak ada access log nginx lokal — jadi key tidak bocor lewat log backend. Tapi key tetap muncul di URL (riwayat browser, header Referer, log proxy/CDN).
- **Dampak:** rendah-sedang. API juga menerima POST (body), tapi SDK memakai GET.
- **Rekomendasi:** di versi SDK berikutnya, kirim apikey via header (`x-api-key`) / body POST. Tidak perlu ubah sekarang (akan memutus kontrak SDK).

---

## 5. TEMUAN RENDAH + YANG SUDAH BAIK (terverifikasi)

### Rendah
- **R1 — CORS `Access-Control-Allow-Origin: *`.** Respons API mengizinkan origin apa pun. Risiko rendah (API key tetap wajib; SDK dipakai server-side). SPA same-origin jadi tidak butuh CORS longgar. Pertimbangkan batasi ke domain sendiri bila ada waktu.
- **R2 — Security header minim.** `helmet` terinstall tapi tidak dipakai; respons tidak punya CSP/HSTS/X-Frame-Options/X-Content-Type-Options. Cloudflare menyuplai sebagian. Pasang `helmet` (sudah ada di dependencies) untuk defense-in-depth.
- **R3 — npm audit: 24 vuln (1 low, 11 moderate, 12 high).** Mayoritas di dependency yang TIDAK dipakai kode live: `mongoose`, `nodemailer`, `zod`, `@vercel/*`, `follow-redirects`, `undici`, `@fastify/busboy`, `path-to-regexp`. Yang relevan dengan jalur live: `body-parser` (DoS via trailing bytes) — sudah dimitigasi limit body `1mb` di `express.json()`. Rekomendasi: jalankan `npm audit fix` untuk paket yang dipakai jalur live; pertimbangkan memangkas dependency yang tidak dipakai (mongoose/nodemailer di app non-live).
- **R4 — `src/mock/dataset.js` berisi `webhookSecret: 'whsec_...'` (mock).** Diverifikasi BUKAN secret asli (hash SHA-256 nilai mock ≠ hash file secret). Nilai mock/fiktif. Tidak perlu tindakan, tapi sebaiknya diganti placeholder yang jelas palsu (`whsec_TEST_ONLY_...`) agar tidak membingungkan audit berikutnya.

### Sudah baik (terverifikasi, tidak perlu tindakan)
- **Secret di repo:** `.gitignore` menutup `.env`, `.env.local`, `.vercel`, `node_modules`. TIDAK ADA file `.env`/secret yang pernah ter-commit (cek `git log --all` + `git ls-files`). Hanya `.env.example` yang ter-track (isinya placeholder). Tidak ada API key/token/password hardcoded di kode (satu-satunya temuan adalah mock di atas).
- **Secret di log/bundle:** log PM2 `malawali-gw` (200 baris terakhir) TIDAK mengandung `HKAPI-`, `password=`, atau nilai secret. Bundle SPA (`public/spa`) TIDAK mengandung API key / Firebase service account / private key. Tidak ada file `.log` di repo.
- **Webhook HMAC masuk:** tanpa signature → 401; signature salah → 401; signature benar → 200. Verifikasi memakai `crypto.timingSafeEqual` (tahan timing attack). HMAC dihitung atas `JSON.stringify(body)` dengan secret dari file (bukan dari repo).
- **Anti double-spend / replay:** pembayaran yang sudah match, bila di-replay dengan payload + signature yang sama → `already_claimed`, saldo TIDAK bertambah lagi (diuji: saldo 300, bukan 600). Klaim disimpan di `__claims__` (path itu sendiri terkunci publik, 401).
- **IDOR antar merchant:** apikey A cek/delete payment milik apikey B → `PAYMENT_NOT_FOUND`. `mutasi-user` difilter per-apikey. Semua endpoint payment memanggil `verifyApiKey()` + memeriksa kepemilikan.
- **Auth endpoint sensitif:** `/api/pending`, `/api/listener/push`, `/cron/detect`, `/cron/retention` → 401 tanpa token/secret. `/webhook/gopay` → 401 tanpa HMAC.
- **Data sensitif di respons:** `/auth/profile` TIDAK mengembalikan `pw`/`password`/`password_hash`. `/payment/check` hanya mengembalikan data payment milik sendiri.
- **Firebase path lain terkunci:** `/payments`, `/users`, `/webhooks`, `/__claims__`, `/__amount_reservations__`, `/__pending_by_apikey__` → 401 publik. Tulis publik → 401.
- **Body limit:** `express.json({ limit: '1mb' })` + urlencoded 1mb — membatasi DoS via body raksasa.

---

## 6. BUTUH KEPUTUSAN RICHARD — ROTASI API KEY (penting)

**Masalah:** `/apikeys` pernah bisa dibaca publik (K1). Total 465 key, termasuk key merchant aktif (HKAPI-). Lubangnya SUDAH ditutup (sekarang 401), TAPI siapa pun yang sempat mengunduh daftar itu sebelum penutupan MASIH memegang key-key tersebut. Key itu tetap valid sampai dicabut.

**Opsi:**
- **(a) Rotasi penuh sekarang (paling aman):** cabut semua 465 key, terbitkan key baru, beritahu semua merchant untuk ganti key. Merchant yang tidak ganti akan gagal (create/check 401) sampai mereka update. Paling aman, paling mengganggu.
- **(b) Rotasi hanya key merchant aktif:** identifikasi key HKAPI- yang benar-benar dipakai merchant aktif (dari data transaksi/saldo), cabut + terbitkan ulang hanya untuk mereka; key lama/test/tidak aktif dibiarkan/dicabut diam-diam. Lebih sedikit gangguan, tapi butuh pendataan dulu.
- **(c) Pantau dulu, rotasi kalau ada abuse:** biarkan key lama jalan, awasi pola aneh (create/check dari IP/asal tak biasa, saldo bergerak tanpa transaksi). Paling nyaman, paling berisiko — kalau penyerang sudah pegang key, mereka bisa beraksi kapan saja.

**Rekomendasi auditor:** (a) atau (b). Jangan (c) untuk key yang sudah terbukti pernah publik. Keputusan ada di Richard karena ini menyangkut merchant yang sedang berjalan.

**Catatan:** password merchant yang lama (plaintext) juga pernah bisa dibaca lewat Firebase bila penyerang mengaksesnya — tapi `/users` sendiri terkunci publik (401), jadi password hanya bocor bila penyerang punya akses lain (mis. service account / akses internal). Setelah fix K2 + migrasi login, password baru aman; password lama akan ter-hash otomatis saat pemiliknya login berikutnya.

---

## 7. PERBAIKAN YANG DIPASANG (commit)

| Commit | Isi |
|---|---|
| `c93b7c2` | Hash password PBKDF2 (register/reset/migrasi login); verifyApiKey di webhooks/withdraw; webhook fail-closed kalau secret kosong |
| `7b10151` | `database.rules.json` (deny-all publik) didokumentasikan di repo |
| (langsung di Firebase) | Rules RTDB diubah ke `{"rules":{".read":false,".write":false}}` — menutup `/apikeys` publik |

Semua perbaikan sudah diterapkan di mirror VPS + `malawali-gw` direstart + diverifikasi ulang (lihat bukti tes di tiap temuan). Alur normal tetap jalan — smoke test akhir LOLOS (register → create 201 → simulasi bayar matched → PAYMENT_PAID, saldo benar).

---

## 8. STATUS AKHIR

- **Kebocoran `/apikeys`:** DITUTUP (401). Sisa: keputusan rotasi (§6).
- **Password plaintext:** DIPERBAIKI (hash + migrasi). Tidak ada lagi password baru yang tersimpan plaintext.
- **Webhook HMAC + anti double-spend:** BENAR (teruji).
- **IDOR + auth endpoint:** BENAR (teruji).
- **Secret di repo/log/bundle:** BERSIH (terverifikasi).
- **Sisa sedang/rendah (S1–S4, R1–R4):** dicatat, bukan blocker open.

**Pernyataan: AMAN UNTUK OPEN, dengan syarat Richard memutuskan rotasi API key (§6).** Kalau rotasi diputuskan, lakukan sebelum/sesudah open sesuai opsinya — tapi jangan ditunda terlalu lama.

---


---

## 6. PERBAIKAN S1–S3 (2026-11-25, commit 230eb6b + 0efc7f0)

Richard: "Gas ketiganya sekalian" (15:08 WITA). Semua di api/legacy.js saja.

### S3 — Rate limit (commit 230eb6b, diperbaiki kunci 0efc7f0)
- express-rate-limit 7.5.1 (sudah terinstall) dipasang: auth sensitif
  (login, register/start, register/verify-otp, legacy/verify/start,
  password-reset/start, password-reset/verify-otp) 20 req/menit/IP;
  /payment/create 30 req/menit/IP. /auth/profile tidak di-limit.
  Respons 429 format legacy: status false, code TOO_MANY_REQUESTS.
  CREATE_COOLDOWN_MS (dead code) dihapus.
- Webhook masuk + poller (/webhook/:provider, /api/listener/push,
  /api/pending di router detect) TIDAK ikut ter-limit — terverifikasi
  /api/pending tetap 200 saat auth ter-limit; poller tetap active.
- TEMUAN SAAT TES (commit 0efc7f0): kunci awal req.ip jatuh ke IP edge
  Cloudflare (trust proxy=1 tapi rantai 2 hop: edge → cloudflared), jadi
  semua klien satu edge berbagi satu budget + penyerang dapat budget per
  edge — terbukti pola 429/200 selang-seling via URL publik, sementara
  localhost bersih. Perbaikan: keyGenerator pakai CF-Connecting-IP
  (di-set edge Cloudflare, tidak bisa di-spoof lewat tunnel), fallback
  req.ip. Setelah perbaikan, tes dari VPS (1 IP publik) bersih:
  20x200 (remaining 19→0) lalu 429 semua; window reset 60 dtk terverifikasi
  (login kembali 200). Catatan: klien yang egress-nya multi-IP (mis. VM
  Hero) terlihat memakai lebih dari 1 budget — itu sifat egress klien,
  bukan bug.

### S2 — Reset password wajib password lama (commit 230eb6b)
- /auth/password-reset/start kini wajib old_password (+ terima
  oldPassword) dan email harus cocok dengan akun (EMAIL_MISMATCH).
  Tanpa password lama → INVALID_REQUEST; salah → INVALID_OLD_PASSWORD.
  Logika cek sama dengan login (plaintext lama ATAU PBKDF2/scrypt).
- KONSEKUENSI: alur "Lupa Password" SPA (tidak punya field password lama)
  tidak lagi bisa reset mandiri — kasus benar-benar lupa password harus
  reset manual oleh owner. SPA perlu field password lama / halaman
  "Ganti Password" (source SPA tidak ada di repo ini).

### S1 — OTP palsu dihapus (commit 230eb6b, opsi b — tanpa OTP sungguhan)
- Dipilih opsi (b): TIDAK ADA infrastruktur pengiriman OTP di sistem ini
  (register/start tidak pernah membuat/mengirim OTP; otp_sent:true dulu
  fiktif; nodemailer tidak dipakai jalur live). OTP sungguhan butuh kanal
  kirim + keputusan Richard — tidak dibangun di sini.
- /auth/register/start: user dibuat verified:true saat register
  (verifikasi manual owner; flag informasional, tidak dicek endpoint mana
  pun). Respons jujur: delivery 'none', otp_sent false.
- /auth/register/verify-otp: dipertahankan untuk kompatibilitas SPA
  (SPA membangun session dari result.apikey), tapi tidak lagi
  memverifikasi apa pun — hanya kembalikan session akun yang SUDAH
  terverifikasi; akun belum terverifikasi → NOT_VERIFIED; email tidak
  ada → EMAIL_NOT_FOUND. Nilai otp diabaikan (didokumentasikan).
- /auth/password-reset/verify-otp: tidak lagi selalu sukses — kini
  mengecek NYATA: apikey valid + email cocok + ada reset yang sudah
  terjadi (pwd_reset_at); tanpa reset dulu → NO_RESET_IN_PROGRESS.
- /auth/legacy/verify/start: pesan jujur (delivery 'none').
- Sisa teater: layar OTP di SPA masih muncul (user ketik apa saja) —
  menghapusnya butuh rebuild SPA (source tidak ada di repo ini).

### Verifikasi (tes 2026-11-25 ~15:14–15:30 WITA, akun tes s1s2s3-a/b)
- Fungsional 14/14 PASS: register → verified langsung; verify-otp OTP
  ngasal → session; email tidak ada → EMAIL_NOT_FOUND; reset/verify-otp
  tanpa reset → NO_RESET_IN_PROGRESS; reset tanpa/salah password lama →
  ditolak; reset benar → sukses; login password baru OK, lama ditolak.
- Alur penuh: register → create 201 (MPAY-B52BF182, Rp 750) → simulasi
  webhook HMAC format poller → matched:true → PAYMENT_PAID, saldo 750.
- S4 TIDAK disentuh (desain SDK npmjs). API key TIDAK dirotasi (keputusan
  Richard 05:52 WITA).

## 7. OTP SUNGGUHAN VIA RESEND (2026-11-25, commit 3952d51) — S1 ditutup penuh

Richard: "Otp itu bukannya pake resend ya?" → "Ya pasang, loginin di webnya pake akun google gw di vps" (15:43 WITA).
Ternyata TIDAK ada Resend di kode (nodemailer terinstall tapi tidak dipakai; otp_sent:true dulu fiktif).
Login Resend berhasil di CloakBrowser VPS via Google daffaheroik2020@gmail.com
(akun David Gober/davidgober1328 di cloud browser DITOLAK Richard — bukan akunnya).
API key baru "malawali-payment-otp" (Sending access, restricted hanya kirim email)
dibuat + tersimpan di /root/hero-secrets/resend-api-key.txt (chmod 600, 36 karakter,
terverifikasi valid: POST /emails kosong → 422, bukan 401). Domain terverifikasi:
malawalipayment.web.id — pengirim noreply@malawalipayment.web.id.

### Implementasi (satu file: api/legacy.js)
- Kode OTP 6 digit (crypto.randomInt); yang disimpan HANYA hash SHA-256 +
  expiry 10 menit + hitung percobaan (maks 5) di record user Firebase.
  Kirim via POST https://api.resend.com/emails (fetch bawaan Node, tanpa
  dependensi baru). Kunci dibaca dari env RESEND_API_KEY (ditambah ke
  ecosystem.legacy.js) dengan fallback baca file secret saat runtime —
  tidak di-hardcode ke kode/repo.
- /auth/register/start: akun dibuat verified:false; kirim OTP; respons jujur
  (otp_sent:true + delivery:'email' HANYA kalau Resend benar-benar menerima;
  kalau gagal kirim → error EMAIL_SEND_FAILED / EMAIL_NOT_CONFIGURED, akun
  tetap belum terverifikasi, bisa kirim ulang).
- /auth/register/verify-otp: verifikasi NYATA (hash + expiry + percobaan).
  Kode salah → INVALID_OTP; kedaluwarsa → OTP_EXPIRED; 5x salah →
  OTP_TOO_MANY_ATTEMPTS (minta kode baru); benar → verified:true +
  verified_by 'otp-email'. Sudah verified → kembalikan session (idempotent).
- /auth/register/resend-otp (BARU): kirim ulang kode (kode lama langsung
  hangus). Ikut authLimiter. Akun sudah verified → ALREADY_VERIFIED.
- /auth/password-reset/start: tetap wajib password lama (S2, tidak
  dilonggarkan) + email cocok; password BARU disimpan sebagai pending hash
  dan BARU diterapkan setelah OTP benar. Password lama tetap berlaku sampai
  verifikasi berhasil.
- /auth/password-reset/verify-otp: cek OTP nyata → terapkan pending hash →
  pwd_reset_at. Tanpa reset berjalan → NO_RESET_IN_PROGRESS.
- Kirim-ulang OTP ikut rate limit /auth/* (20 req/mnt/IP) — terverifikasi
  burst 25x → 17x 429.
- OTP_TEST_MODE=1 (hanya tes lokal): respons start/resend menyertakan
  result.debug_otp supaya tes bisa verifikasi tanpa baca inbox. TIDAK
  PERNAH di-set di proses produksi (terverifikasi: respons live tidak
  mengandung debug_otp).

### Verifikasi (tes lokal instance port 3199/3200, memory store, 2026-11-25 ~16:00 WITA)
- Fungsional 40/40 PASS: register → otp_sent true + delivery email;
  kode salah → INVALID_OTP; kode benar → REGISTER_VERIFIED; idempotent;
  resend → kode lama hangus, kode baru jalan; 5x salah → terkunci →
  resend → jalan; reset: tanpa/salah password lama ditolak, password lama
  tetap berlaku sampai OTP benar, setelah verify password baru jalan +
  lama ditolak; tanpa reset → NO_RESET_IN_PROGRESS.
- Kedaluwarsa 4/4 PASS (instance OTP_EXPIRY_MS=5000): kode benar tapi
  lewat 5 dtk → OTP_EXPIRED; resend → kode baru jalan.
- Alur penuh: register → create 201 (MPAY-C1A1B42C, Rp 750, bayar 800) →
  simulasi webhook HMAC GoPay → matched:true → PAYMENT_PAID, saldo 800.
- Email: setiap register/resend mengembalikan Resend email id (POST 200).
  Kunci restricted send-only sehingga GET /emails/{id} 401 — status
  delivered/bounced HANYA bisa dicek di dashboard Resend (Logs), bukan API.
  Mailinator tidak bisa dipakai verifikasi (inbox web butuh JS/API token).
- Live smoke test (gateway produksi, 6/6 PASS): register → otp_sent true +
  delivery email; TIDAK ada debug_otp; verify-otp kode ngasal →
  INVALID_OTP (kode lama akan auto-verified); login + create 201 jalan.
  malawali-gw online, 0 unstable restart; poller tetap active.

### Sisa / keputusan
- S1 RESMI DITUTUP — OTP kini sungguhan. Sisa teater lama hilang: layar OTP
  SPA kini fungsional (kode salah benar-benar ditolak).
- Form "Lupa Password" SPA TETAP tidak bisa reset mandiri (tidak ada field
  password lama — S2; source SPA tidak ada di repo, perlu pekerjaan terpisah).
- Kuota gratis Resend: 100 email/hari, 3.000/bulan. Satu register = 1 email;
  resend di-limit 20/mnt/IP. Waspada kalau spam register massal — rate limit
  auth sudah membatasi (20/mnt/IP).
- Akun tes otp-test-*/otp-live-* (mailinator) ada di Firebase (bukan data asli).
