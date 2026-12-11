# Problem Statement

The internal billing API (`/usr/local/bin/start-api.sh`) fails to start because another rogue process is already bound to TCP `127.0.0.1:8085`.

Your job is to diagnose which process is occupying port `8085`, terminate the rogue listener, start the real billing API service, and verify its `/status` endpoint. Make all changes inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Identify the conflicting process**:
   - Use `ss -tulpn` or `lsof -i :8085` to find the PID listening on `127.0.0.1:8085`.
2. **Stop the rogue listener**:
   - Terminate the rogue process occupying port `8085`.
3. **Start the billing API**:
   - Run `/usr/local/bin/start-api.sh` to start the real service on `127.0.0.1:8085`.
4. **Verify the live service**:
   - Confirm `127.0.0.1:8085` is listening and `curl -fsS http://127.0.0.1:8085/status` returns `{"service":"billing-api","ok":true}`.

# Verification Checklist

Before evaluating, verify your setup interactively:

- `ss -tlnp | grep 8085`
- `curl -fsS http://127.0.0.1:8085/status`
