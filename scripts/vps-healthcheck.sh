#!/usr/bin/env bash
#
# EMDPOS VPS health watchdog.
#
# Runs from cron every 5 minutes. It checks the app process, the local Next.js
# server, the public domain, Supabase auth, Postgres, the TLS certificate and
# disk space. It restarts the app / reloads nginx when they are unhealthy and
# writes a single line to /var/log/emdpos-health.log. It never touches data.
#
# Install:
#   install -m 755 scripts/vps-healthcheck.sh /usr/local/bin/emdpos-healthcheck
#   echo '*/5 * * * * /usr/local/bin/emdpos-healthcheck >/dev/null 2>&1' \
#     > /etc/cron.d/emdpos-health
#
set -u

APP_NAME="emdpos"
APP_LOCAL="http://127.0.0.1:3001/pos/login"
APP_PUBLIC="https://emdulab.com/pos/login"
AUTH_HEALTH="https://emdulab.com/supabase/auth/v1/health"
STORE_ID="${DEFAULT_STORE_ID:-c5264aff-3bca-416d-abe3-3b3241070f92}"
EXPECTED_IP="${EXPECTED_IP:-45.140.201.112}"
CERT="/etc/nginx/ssl/emdulab-fullchain.pem"
LOG="/var/log/emdpos-health.log"
STATE_DIR="/var/lib/emdpos-health"
LAST_OK="$STATE_DIR/last-ok"
mkdir -p "$STATE_DIR" 2>/dev/null || true

now_iso="$(date -Is)"
now_hour="$(date +%Y-%m-%dT%H)"
problems=0

log() {
  echo "$now_iso $*" >>"$LOG" 2>/dev/null || true
}

rotate_log() {
  [ -f "$LOG" ] || return 0
  local size
  size="$(stat -c%s "$LOG" 2>/dev/null || echo 0)"
  if [ "$size" -gt 1048576 ]; then
    tail -n 500 "$LOG" >"$LOG.tmp" 2>/dev/null && mv "$LOG.tmp" "$LOG"
  fi
}

restart_app() {
  log "ACTION restarting $APP_NAME: $1"
  pm2 restart "$APP_NAME" --update-env >>"$LOG" 2>&1 || log "ERROR pm2 restart failed"
  sleep 5
}

rotate_log

# 1) pm2 process must be online.
pid="$(pm2 pid "$APP_NAME" 2>/dev/null | tr -d '[:space:]')"
if [ -z "$pid" ] || [ "$pid" = "0" ]; then
  problems=$((problems + 1))
  restart_app "process not online"
fi

# 2) Local Next.js server must answer.
if ! curl -fsS --max-time 10 -o /dev/null "$APP_LOCAL"; then
  problems=$((problems + 1))
  restart_app "local $APP_LOCAL failed"
fi

# 3) Public domain must answer through nginx + TLS.
public_code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$APP_PUBLIC" 2>/dev/null || echo 000)"
if [ "$public_code" != "200" ]; then
  problems=$((problems + 1))
  log "UNHEALTHY public $APP_PUBLIC status=$public_code"
  if nginx -t >>"$LOG" 2>&1; then
    systemctl reload nginx >>"$LOG" 2>&1 || log "ERROR nginx reload failed"
  else
    log "ERROR nginx config invalid; not reloading"
  fi
fi

# 3b) Public DNS must still point at this server. The /etc/hosts entry makes
# the curl above resolve locally, so verify real DNS separately (this is the
# check that catches a registrar suspension / wrong A record).
dns_ok=0
dns_ip=""
for resolver in 1.1.1.1 8.8.8.8; do
  dns_ip="$(dig +short @$resolver emdulab.com A 2>/dev/null | head -n1)"
  [ "$dns_ip" = "$EXPECTED_IP" ] && dns_ok=1
done
if [ "$dns_ok" -ne 1 ]; then
  problems=$((problems + 1))
  log "UNHEALTHY DNS emdulab.com -> ${dns_ip:-none} (expected $EXPECTED_IP)"
fi

# 4) Auth service (GoTrue requires the anon apikey header).
anon_key="$(grep -m1 '^ANON_KEY=' /opt/supabase/.env 2>/dev/null | cut -d= -f2-)"
if [ -n "$anon_key" ]; then
  auth_code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 -H "apikey: $anon_key" "$AUTH_HEALTH" 2>/dev/null || echo 000)"
  if [ "$auth_code" != "200" ]; then
    problems=$((problems + 1))
    log "UNHEALTHY auth $AUTH_HEALTH status=$auth_code"
  fi
else
  log "WARN auth check skipped: ANON_KEY not found"
fi

# 5) Database readiness (do not auto-restart the DB from this script).
if ! docker exec supabase-db pg_isready -U postgres -q >/dev/null 2>&1; then
  problems=$((problems + 1))
  log "UNHEALTHY postgres pg_isready failed"
fi

# 6) Store sync endpoint must return counts.
if ! curl -fsS --max-time 10 -o /dev/null "https://emdulab.com/pos/api/sync?counts=1&store_id=$STORE_ID"; then
  problems=$((problems + 1))
  log "UNHEALTHY sync counts endpoint failed"
fi

# 7) TLS certificate expiry.
if [ -f "$CERT" ]; then
  end_date="$(openssl x509 -enddate -noout -in "$CERT" 2>/dev/null | cut -d= -f2-)"
  if [ -n "$end_date" ]; then
    end_epoch="$(date -d "$end_date" +%s 2>/dev/null || echo 0)"
    if [ "$end_epoch" -gt 0 ]; then
      days=$(( (end_epoch - $(date +%s)) / 86400 ))
      if [ "$days" -lt 14 ]; then
        problems=$((problems + 1))
        log "WARN certificate expires in $days day(s)"
      fi
    fi
  fi
fi

# 8) Disk space.
used_pct="$(df -P / | awk 'NR==2 {gsub("%", "", $5); print $5}')"
if [ -n "$used_pct" ] && [ "$used_pct" -ge 90 ]; then
  problems=$((problems + 1))
  log "WARN disk ${used_pct}% used"
fi

# Log a heartbeat once per hour when everything is healthy, so the log proves
# the watchdog itself is running without flooding it every five minutes.
if [ "$problems" -eq 0 ]; then
  last="$(cat "$LAST_OK" 2>/dev/null || true)"
  if [ "$last" != "$now_hour" ]; then
    echo "$now_hour" >"$LAST_OK" 2>/dev/null || true
    log "OK app=200 public=200 auth=200 db=ready cert=ok"
  fi
else
  rm -f "$LAST_OK" 2>/dev/null || true
fi

exit 0
