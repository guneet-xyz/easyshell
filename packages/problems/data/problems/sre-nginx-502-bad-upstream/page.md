# Problem Statement

**INC-1042**: The Nginx checkout reverse proxy on **`127.0.0.1:8080`** is returning **`502 Bad Gateway`** for all requests while the isolated upstream container runs at **`backend:8080`**. Diagnose the proxy failure, fix the upstream configuration, and restore live traffic.

# Requirements

- Repair **`/etc/nginx/sites-available/checkout`** so Nginx proxies cleanly to the live upstream at **`backend:8080`**.
- Ensure Nginx configuration is valid and reloaded while listening on **`127.0.0.1:8080`**.
- Both **`GET http://127.0.0.1:8080/healthz`** and **`GET http://127.0.0.1:8080/api/orders`** must return HTTP **`200`** with live JSON responses from **`checkout-backend`**.

# Notes

- Error logs are at `/var/log/nginx/error.log` and the incident runbook is at `/srv/runbooks/checkout-incident.md`.
