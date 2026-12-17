import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-podman-build-containerfile"

const config: ProblemConfig = {
  id: 168,
  slug: SLUG,
  title: "Build and Run a Non-Root OCI Image Offline with Podman Containerfile",
  description:
    "An offline alpine:3.21 base image is pre-cached in local Podman storage and a lightweight HTTP health script lives at /root/app/server.sh. Author /root/app/Containerfile starting FROM alpine:3.21, copying server.sh (0755), exposing 8089, and setting USER 1000, build localhost/custom-api:1.0 offline with podman build --pull=never, and run it as container custom-api on 127.0.0.1:8089.",
  difficulty: "medium",
  runtime: "linux-systemd",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 512,
    cpus: 1,
    network_mode: "none",
    timeout_ms: 90_000,
  },
  tags: ["lfcs", "operations", "security", "services"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
cat <<'EOF' > /root/app/Containerfile
FROM alpine:3.21
WORKDIR /app
COPY --chmod=0755 server.sh /app/server.sh
EXPOSE 8089
USER 1000
CMD ["/app/server.sh"]
EOF
podman build --pull=never -t localhost/custom-api:1.0 /root/app
podman run -d --name custom-api --pull=never -p 127.0.0.1:8089:8089 localhost/custom-api:1.0
for _ in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS --max-time 2 http://127.0.0.1:8089/health >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
done`,
    },
    {
      // Trap: built localhost/custom-api:1.0 and ran custom-api serving /health, but forgot USER 1000 so it runs as root (UID 0)
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /root/app/Containerfile
FROM alpine:3.21
WORKDIR /app
COPY --chmod=0755 server.sh /app/server.sh
EXPOSE 8089
CMD ["/app/server.sh"]
EOF
podman build --pull=never -t localhost/custom-api:1.0 /root/app
podman run -d --name custom-api --pull=never -p 127.0.0.1:8089:8089 localhost/custom-api:1.0`,
    },
  ],
}

export default config
