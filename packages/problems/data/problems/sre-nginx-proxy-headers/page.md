# Problem Statement

You are investigating **INC-1089**: after an Nginx reverse-proxy migration, the upstream `portal-api` service at `app:8080` is rejecting proxied traffic with **`403 Forbidden`**.

By default, Nginx rewrites the `Host` header to `$proxy_host` (`app:8080`) and strips/omits client forwarding headers. Inspect the error response from the proxy and `/etc/nginx/sites-available/portal`, configure all four required proxy headers cleanly, reload Nginx, and verify that live requests pass upstream validation.

Make all changes inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Diagnose the `403 Forbidden` rejection**:
   - Probe `curl -i -H "Host: portal.internal" http://127.0.0.1:8080/api/profile` and inspect the JSON error response and `/etc/nginx/sites-available/portal`.
2. **Forward all four reverse-proxy headers** inside `/etc/nginx/sites-available/portal`:
   - `proxy_set_header Host $host;`
   - `proxy_set_header X-Real-IP $remote_addr;`
   - `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` (must append to any incoming `X-Forwarded-For` header rather than overwriting it)
   - `proxy_set_header X-Forwarded-Proto $scheme;`
3. **Validate and reload Nginx**:
   - Run `nginx -t` and reload Nginx live with `nginx -s reload`.
4. **Verify live proxying**:
   - Confirm `curl -fsS -H "Host: portal.internal" http://127.0.0.1:8080/api/profile` returns HTTP `200` with `portal-api` JSON.

# Verification Checklist

- `curl -i -H "Host: portal.internal" http://127.0.0.1:8080/api/profile`
- `curl -fsS -H "Host: portal.internal" -H "X-Forwarded-For: 203.0.113.10" http://127.0.0.1:8080/api/profile | jq .`
- `nginx -t`
