# Problem Statement

**INC-1156**: After a DDoS hardening change, normal frontend page loads (5 consecutive calls to **`http://127.0.0.1:8080/api/items`**, upstream `api:8080`) fail with **`503 Service Temporarily Unavailable`**. Tune Nginx rate limiting so 5-request bursts succeed without disabling rate limiting.

# Requirements

- Update **`/etc/nginx/conf.d/ratelimit.conf`** so `limit_req_zone` for **`zone=api_limit:10m`** uses a sustained rate between **`5r/s`** and **`20r/s`** (e.g., `10r/s`).
- Update **`/etc/nginx/sites-available/catalog`** to keep **`limit_req`** on **`zone=api_limit`** enabled with **`burst`** between **`5`** and **`25`** (e.g., `10`) and **`nodelay`**.
- Keep Nginx configuration valid and reloaded on **`127.0.0.1:8080`** so 5 rapid consecutive `GET /api/items` requests all return HTTP **`200`** from **`catalog-api`**.
