# Problem Statement

You have been paged for **INC-1114**: the analytics dashboard's `/api/reports/daily` endpoint behind Nginx (`127.0.0.1:8080`) is failing with **`504 Gateway Timeout`** after roughly one second, even though `/healthz` responds normally.

The isolated upstream service `reports:8080` takes ~2.2 seconds to assemble the daily summary (with p99 latency up to 8s). Diagnose the `upstream timed out` entries in `/var/log/nginx/error.log`, adjust the proxy timeout directives in `/etc/nginx/sites-available/reports`, reload Nginx, and verify that `/api/reports/daily` returns `200 OK` end-to-end.

Make all changes inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Diagnose the `504 Gateway Timeout` failure**:
   - Check `/var/log/nginx/error.log` for `upstream timed out` and inspect `/etc/nginx/sites-available/reports`.
2. **Raise Nginx proxy timeouts cleanly**:
   - Update `/etc/nginx/sites-available/reports` so `proxy_read_timeout` is at least **`10s`** (recommended: `15s` or `30s`) and keep `proxy_connect_timeout` / `proxy_send_timeout` at healthy values (e.g., `5s` / `15s`).
3. **Validate and reload Nginx**:
   - Confirm `nginx -t` succeeds and reload Nginx with `nginx -s reload`.
4. **Verify live report generation**:
   - Confirm `curl -fsS http://127.0.0.1:8080/api/reports/daily` completes with HTTP `200` and returns the `daily-summary` JSON from `reports-engine`.

# Verification Checklist

- `tail -n 20 /var/log/nginx/error.log`
- `nginx -t`
- `curl -fsS -w "\nHTTP %{http_code} in %{time_total}s\n" http://127.0.0.1:8080/api/reports/daily`
