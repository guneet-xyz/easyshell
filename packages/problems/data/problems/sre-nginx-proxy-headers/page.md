# Problem Statement

**INC-1089**: After an Nginx reverse-proxy migration on **`127.0.0.1:8080`**, upstream **`portal-api`** (`app:8080`) rejects proxied requests with **`403 Forbidden`** because required client forwarding headers are missing or rewritten. Fix **`/etc/nginx/sites-available/portal`** and reload Nginx.

# Requirements

- Configure **`/etc/nginx/sites-available/portal`** to forward all four reverse-proxy headers to upstream:
  - **`Host`**: original client host (`$host`)
  - **`X-Real-IP`**: client IP (`$remote_addr`)
  - **`X-Forwarded-For`**: preserve any incoming chain and append the client address (`$proxy_add_x_forwarded_for`)
  - **`X-Forwarded-Proto`**: incoming protocol scheme (`$scheme`)
- Keep Nginx configuration valid and reloaded on **`127.0.0.1:8080`**.
- **`GET http://127.0.0.1:8080/api/profile`** with header **`Host: portal.internal`** must return HTTP **`200`** from **`portal-api`**, echoing `Host`, `X-Real-IP`, `X-Forwarded-Proto`, and an appended `X-Forwarded-For` chain.
