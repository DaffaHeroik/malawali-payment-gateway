#!/usr/bin/env bash
# Backup auto ke GitHub repo privat DaffaHeroik/malawali-backup.
# Dipanggil systemd timer tiap 6 jam. Commit semua perubahan (termasuk
# file .bak, audit, apapun) lalu push — jadi repo kerja tetep rapi,
# semua jejak tersimpan di repo privat.
set -uo pipefail
REPO=/root/malawali-payment
LOG=/root/malawali-payment/.github-backup.log
cd "$REPO" || exit 1
say() { echo "[$(date -Is)] $*" >> "$LOG"; }

# commit semua (modifikasi + untracked, kecuali file log/backup ini sendiri)
git add -A
if ! git diff --cached --quiet 2>/dev/null; then
  git commit -q -m "auto-backup $(date '+%F %R')" >>"$LOG" 2>&1 && say "committed $(git rev-parse --short HEAD)"
fi
# push ke remote backup (privat)
git push -q backup main >>"$LOG" 2>&1 \
  && say "push backup main OK" \
  || say "PUSH GAGAL: $(git push backup main 2>&1 | tail -1)"
# jaga-jaga: log jangan numpuk
tail -100 "$LOG" > "$LOG.tmp" 2>/dev/null && mv "$LOG.tmp" "$LOG"
exit 0
