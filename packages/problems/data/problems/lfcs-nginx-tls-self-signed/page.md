# Problem Statement

An internal portal web page is ready at `/var/www/portal/index.html`, and security policy requires serving it exclusively over HTTPS with a self-signed TLS certificate while redirecting plain HTTP traffic to HTTPS.

Your job is to generate a self-signed TLS certificate and private key for `portal.local`, configure Nginx with both an HTTPS server (`127.0.0.1:8443`) and an HTTP `301` redirect server (`127.0.0.1:8080`), start Nginx, and verify live TLS and redirect responses. Make all changes inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Generate a self-signed TLS certificate and private key**:
   - Certificate path: `/etc/ssl/certs/portal.crt`
   - Private key path: `/etc/ssl/private/portal.key` with strict permissions `0600`
   - Key algorithm: RSA (2048+ bits) or ECDSA (e.g. `prime256v1`), unencrypted (`-nodes`) so Nginx starts non-interactively
   - Subject Common Name: `CN=portal.local`
2. **Configure Nginx**:
   - **HTTP server** on `127.0.0.1:8080`: return `301` redirecting to `https://portal.local:8443$request_uri`.
   - **HTTPS server** on `127.0.0.1:8443 ssl`: use `/etc/ssl/certs/portal.crt` and `/etc/ssl/private/portal.key`, set `root /var/www/portal`, and serve `/var/www/portal/index.html` at `/`.
3. **Validate and start Nginx**:
   - Ensure `nginx -t` exits `0`.
   - Start `nginx` so both `127.0.0.1:8080` and `127.0.0.1:8443` are listening.
4. **Verify HTTP redirect and HTTPS content**:
   - Confirm `curl -sI http://127.0.0.1:8080/dashboard` returns `301` with `Location: https://portal.local:8443/dashboard`.
   - Confirm `curl -kfsS https://127.0.0.1:8443/` returns `/var/www/portal/index.html`.

# Verification Checklist

Before evaluating, verify your setup interactively:

- `openssl x509 -noout -subject -dates -in /etc/ssl/certs/portal.crt`
- `stat -c '%a %n' /etc/ssl/private/portal.key`
- `nginx -t && ss -tlnp | grep -E '8080|8443'`
- `curl -sI http://127.0.0.1:8080/dashboard`
- `curl -kfsS https://127.0.0.1:8443/`
