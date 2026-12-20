# Problem Statement

An upstream application listens on **`127.0.0.1:9000`** and serves `{"upstream":"app-v2"}` at `/api/info`. Configure and start Nginx as a reverse proxy on **`127.0.0.1:8080`** forwarding requests and client headers to it.

# Requirements

- Create **`/etc/nginx/sites-available/app-proxy`** listening on **`127.0.0.1:8080`** that:
  - Proxies **`location /api/`** to **`http://127.0.0.1:9000`** while preserving the `/api/` path prefix (so `/api/info` reaches upstream `/api/info`).
  - Forwards the client **`Host`** header (`$host`) and **`X-Forwarded-For`** header (`$proxy_add_x_forwarded_for`).
- Enable **`app-proxy`** via symlink **`/etc/nginx/sites-enabled/app-proxy`** → **`/etc/nginx/sites-available/app-proxy`**, and remove **`/etc/nginx/sites-enabled/default`**.
- Ensure Nginx configuration is valid and **`nginx`** is running and listening on **`127.0.0.1:8080`**.
- **`GET http://127.0.0.1:8080/api/info`** must return HTTP **`200`** with **`{"upstream":"app-v2"}`** and forward `Host` and `X-Forwarded-For` to upstream.
