# Problem Statement

The internal billing API (**`/usr/local/bin/start-api.sh`**) fails to start because a rogue listener is bound to TCP **`127.0.0.1:8085`**. Clear the port conflict and bring the billing API online.

# Requirements

- Identify and terminate the rogue process currently listening on **`127.0.0.1:8085`**.
- Start the billing API using **`/usr/local/bin/start-api.sh`** so it runs and listens on **`127.0.0.1:8085`**.
- **`GET http://127.0.0.1:8085/status`** must return HTTP **`200`** with exact body **`{"service":"billing-api","ok":true}`**.
