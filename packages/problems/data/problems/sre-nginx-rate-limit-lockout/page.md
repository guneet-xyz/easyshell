# Problem Statement

You have been paged for **INC-1156**: after a DDoS hardening change, normal frontend page loads against `http://127.0.0.1:8080/api/items` (which fire 5 quick consecutive API calls) are getting locked out with **`503 Service Temporarily Unavailable`**.

Diagnose the `limiting requests` entries in `/var/log/nginx/error.log`, tune the Nginx rate-limiting policy so normal 5-request bursts succeed without delay **while keeping rate limiting enabled**, reload Nginx, and verify live burst traffic against the isolated `api:8080` upstream.

Make all changes inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Diagnose the `503` lockouts**:
   - Inspect `/var/log/nginx/error.log`, `/etc/nginx/conf.d/ratelimit.conf`, and `/etc/nginx/sites-available/catalog`.
2. **Tune the rate-limiting zone (keep it enabled!)**:
   - Update `/etc/nginx/conf.d/ratelimit.conf` so `zone=api_limit:10m` uses a healthy sustained rate between **`5r/s` and `20r/s`** (recommended: `rate=10r/s`).
3. **Allow smooth bursts with `nodelay`**:
   - Update `limit_req` in `/etc/nginx/sites-available/catalog` to keep `zone=api_limit` active with a `burst` between **`5` and `25`** (recommended: `burst=10`) and **`nodelay`**.
   - Do **not** remove `limit_req` or disable rate limiting.
4. **Validate, reload, and verify**:
   - Run `nginx -t` and `nginx -s reload`.
   - Confirm 5 consecutive rapid requests to `http://127.0.0.1:8080/api/items` all return HTTP `200`.

# Verification Checklist

- `tail -n 20 /var/log/nginx/error.log`
- `nginx -t`
- `for i in 1 2 3 4 5; do curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:8080/api/items; done`
