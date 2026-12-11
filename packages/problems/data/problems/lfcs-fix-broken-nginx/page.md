# Problem Statement

An internal web application's Nginx site configuration was deployed to `/etc/nginx/sites-available/app.conf`, but the service is down and the health check endpoint at `http://127.0.0.1:8080/health` is unreachable.

Your job is to troubleshoot the broken configuration, enable the site, start Nginx, and verify that the health endpoint responds as expected. Make all fixes directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Inspect and repair `/etc/nginx/sites-available/app.conf`**:
   - Fix any Nginx configuration syntax errors.
   - Configure the virtual host to listen on TCP port `8080`.
   - Set the document `root` to `/var/www/app` (where `/var/www/app/health` is located).
2. **Enable the site**:
   - Create a symbolic link at `/etc/nginx/sites-enabled/app.conf` pointing to `/etc/nginx/sites-available/app.conf`.
3. **Validate and start Nginx**:
   - Verify the configuration passes `nginx -t`.
   - Start the `nginx` daemon so it is actively listening on port `8080`.
4. **Verify the health endpoint**:
   - Confirm that `http://127.0.0.1:8080/health` returns HTTP status `200` with body `ok`.

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `ls -l /etc/nginx/sites-enabled/app.conf`
- `nginx -t`
- `ss -tlnp | grep 8080`
- `curl -i http://127.0.0.1:8080/health`
