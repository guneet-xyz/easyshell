# Problem Statement

An internal upstream application is running on `127.0.0.1:9000` and serves `{"upstream":"app-v2"}` at `/api/info`. You need to front it with Nginx as a reverse proxy on `127.0.0.1:8080`.

Your job is to create and enable the Nginx reverse-proxy site, remove the default site, validate and start Nginx, and verify that proxied requests reach the upstream with proper `Host` and `X-Forwarded-For` headers. Make all changes inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Create `/etc/nginx/sites-available/app-proxy`**:
   - Listen on `127.0.0.1:8080`.
   - Proxy `location /api/` to `http://127.0.0.1:9000` (preserving the `/api/` path prefix so `/api/info` reaches the upstream at `/api/info`).
   - Forward the client `Host` header (`proxy_set_header Host $host;`) and `X-Forwarded-For` header (`proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`).
2. **Enable `app-proxy` and disable `default`**:
   - Symlink `/etc/nginx/sites-enabled/app-proxy` to `/etc/nginx/sites-available/app-proxy`.
   - Remove `/etc/nginx/sites-enabled/default`.
3. **Validate and start Nginx**:
   - Confirm `nginx -t` succeeds.
   - Start `nginx` so it listens on `127.0.0.1:8080`.
4. **Verify live proxying**:
   - Confirm `curl -fsS http://127.0.0.1:8080/api/info` returns `{"upstream":"app-v2"}`.

# Verification Checklist

Before evaluating, verify your setup interactively:

- `ls -l /etc/nginx/sites-enabled/`
- `nginx -t`
- `ss -tlnp | grep 8080`
- `curl -fsS -i http://127.0.0.1:8080/api/info`
