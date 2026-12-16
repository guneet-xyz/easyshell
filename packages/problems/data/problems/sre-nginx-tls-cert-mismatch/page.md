# Problem Statement

You have been paged for **INC-1244**: following a certificate renewal change, Nginx failed to start and the HTTPS endpoint for `app.sre.internal` on `127.0.0.1:8443` is completely down.

Multiple certificate and key files exist under `/etc/ssl/sre/`. Use `openssl` to diagnose why Nginx failed, identify the valid, matching certificate/key pair whose Subject CN and Subject Alternative Name (SAN) cover `app.sre.internal`, harden the private key permissions to `0600`, update `/etc/nginx/sites-available/secure-app`, start Nginx, and verify HTTPS `200 OK` and the served certificate.

Make all changes inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Diagnose the TLS startup failure**:
   - Run `nginx -t` (or inspect `/var/log/nginx/error.log`) to confirm the certificate/key mismatch.
2. **Audit `/etc/ssl/sre/` with `openssl`**:
   - Inspect each `.crt` and `.key` pair (`openssl x509 -noout -subject -ext subjectAltName -dates` and compare public keys via `openssl x509 -noout -pubkey` vs `openssl pkey -pubout`).
   - Identify the valid, matching production pair for `app.sre.internal` (`/etc/ssl/sre/prod-app.crt` and `/etc/ssl/sre/prod-app.key`).
3. **Harden private key permissions**:
   - Ensure `/etc/ssl/sre/prod-app.key` is owned by `root:root` with mode **`0600`**.
4. **Fix Nginx config, start Nginx, and verify**:
   - Point `ssl_certificate` and `ssl_certificate_key` in `/etc/nginx/sites-available/secure-app` to `/etc/ssl/sre/prod-app.crt` and `/etc/ssl/sre/prod-app.key`.
   - Validate with `nginx -t`, start `nginx`, and verify both the served certificate SAN and HTTP `200` content on `https://app.sre.internal:8443/`.

# Verification Checklist

- `nginx -t`
- `stat -c '%U:%G %a %n' /etc/ssl/sre/prod-app.key`
- `openssl s_client -connect 127.0.0.1:8443 -servername app.sre.internal </dev/null 2>/dev/null | openssl x509 -noout -subject -ext subjectAltName`
- `curl -kfsS --resolve app.sre.internal:8443:127.0.0.1 https://app.sre.internal:8443/`
