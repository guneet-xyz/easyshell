# Problem Statement

An Nginx site deployed at **`/etc/nginx/sites-available/app.conf`** is broken and **`http://127.0.0.1:8080/health`** is unreachable. Repair the site configuration, enable it, and bring Nginx online.

# Requirements

- Fix all syntax errors in **`/etc/nginx/sites-available/app.conf`** so Nginx configuration validation passes.
- Configure the virtual host to listen on TCP port **`8080`** with document root **`/var/www/app`** (serving `/var/www/app/health`).
- Enable the site by creating symlink **`/etc/nginx/sites-enabled/app.conf`** pointing to **`/etc/nginx/sites-available/app.conf`**.
- Start **`nginx`** listening on TCP port **`8080`** so **`GET http://127.0.0.1:8080/health`** returns HTTP **`200`** with exact body **`ok`**.
