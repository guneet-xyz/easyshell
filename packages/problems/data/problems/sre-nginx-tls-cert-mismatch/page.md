# Problem Statement

**INC-1244**: Following a certificate renewal, Nginx failed to start and HTTPS for **`app.sre.internal`** on **`127.0.0.1:8443`** is down. Audit the certificates under **`/etc/ssl/sre/`**, configure Nginx with the valid matching pair, harden key permissions, and restore HTTPS.

# Requirements

- Identify the valid, non-expired, matching certificate and key pair in **`/etc/ssl/sre/`** whose CN and SAN cover **`app.sre.internal`** (**`/etc/ssl/sre/prod-app.crt`** and **`/etc/ssl/sre/prod-app.key`**).
- Set **`/etc/ssl/sre/prod-app.key`** ownership to **`root:root`** and mode to **`0600`**.
- Configure **`/etc/nginx/sites-available/secure-app`** to use `/etc/ssl/sre/prod-app.crt` and `/etc/ssl/sre/prod-app.key`, ensure valid config, and start **`nginx`** listening on **`127.0.0.1:8443`**.
- **`https://app.sre.internal:8443/`** (on `127.0.0.1:8443`) must serve `/etc/ssl/sre/prod-app.crt` and return HTTP **`200`** with **`/var/www/secure-app/index.html`**.
