# Problem Statement

You have been paged for **INC-1042**: the checkout reverse proxy running in Nginx on `127.0.0.1:8080` is returning **`502 Bad Gateway`** for every customer request.

An isolated upstream backend container is already running on the internal service network at `backend:8080`. Diagnose why Nginx is failing to reach the upstream by inspecting the error logs and site configuration, fix the upstream definition, reload Nginx, and verify that live proxied traffic reaches `backend:8080` cleanly.

Make all changes inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Diagnose the `502 Bad Gateway` failure**:
   - Inspect `/var/log/nginx/error.log` and `/etc/nginx/sites-available/checkout` (and `/srv/runbooks/checkout-incident.md` if needed).
2. **Repair the upstream configuration**:
   - Update `/etc/nginx/sites-available/checkout` so Nginx proxies to the live upstream at `backend:8080`.
3. **Validate and reload Nginx**:
   - Confirm `nginx -t` succeeds and reload Nginx (`nginx -s reload`) without dropping port `127.0.0.1:8080`.
4. **Verify end-to-end traffic**:
   - Confirm `GET http://127.0.0.1:8080/healthz` and `GET http://127.0.0.1:8080/api/orders` both return HTTP `200` with JSON from `checkout-backend`.

# Verification Checklist

- `tail -n 20 /var/log/nginx/error.log`
- `nginx -t`
- `curl -fsS http://127.0.0.1:8080/healthz`
- `curl -fsS http://127.0.0.1:8080/api/orders`
