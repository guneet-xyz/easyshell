# Problem Statement

Serve **`/var/www/portal/index.html`** over HTTPS on **`127.0.0.1:8443`** using a self-signed certificate for **`portal.local`**, and permanently redirect plain HTTP traffic on **`127.0.0.1:8080`** to HTTPS.

# Requirements

- Generate a non-expired, unencrypted self-signed X.509 certificate and matching private key (RSA 2048+ or ECDSA):
  - Certificate: **`/etc/ssl/certs/portal.crt`** with subject **`CN=portal.local`**
  - Private key: **`/etc/ssl/private/portal.key`** with mode **`0600`**
- Configure and start **`nginx`** (with valid config) listening on both **`127.0.0.1:8080`** and **`127.0.0.1:8443`**:
  - **HTTP (`127.0.0.1:8080`)**: return HTTP **`301`** redirecting to **`https://portal.local:8443`** while preserving the full request path and query string (`$request_uri`).
  - **HTTPS (`127.0.0.1:8443`)**: use `/etc/ssl/certs/portal.crt` and `/etc/ssl/private/portal.key`, set document root **`/var/www/portal`**, and serve **`/var/www/portal/index.html`** at `/` with HTTP **`200`**.
