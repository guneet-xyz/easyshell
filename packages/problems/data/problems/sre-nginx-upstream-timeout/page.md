# Problem Statement

**INC-1114**: Analytics endpoint **`/api/reports/daily`** behind Nginx (**`127.0.0.1:8080`**) returns **`504 Gateway Timeout`** after ~1 second, while upstream **`reports:8080`** needs ~2.2 seconds (up to 8s p99) to assemble the report. Fix the proxy timeout policy and restore end-to-end responses.

# Requirements

- Update **`/etc/nginx/sites-available/reports`** so the effective **`proxy_read_timeout`** is at least **`10s`** (keeping connect and send timeouts healthy).
- Keep Nginx configuration valid and reloaded on **`127.0.0.1:8080`**.
- **`GET http://127.0.0.1:8080/api/reports/daily`** must complete with HTTP **`200`** and return the live **`daily-summary`** JSON from **`reports-engine`**.
