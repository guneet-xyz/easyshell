#!/usr/bin/env bash
set -euo pipefail

mkdir -p /opt/lab /usr/local/sbin /etc/systemd/system/multi-user.target.wants

cat <<'EOF' > /opt/lab/init.yaml
apiVersion: v1
kind: Namespace
metadata:
  name: triage
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: processor-cfg
  namespace: triage
data:
  LOG_FORMAT: "json"
  QUEUE_MODE: "disabled"
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: order-processor
  namespace: triage
spec:
  replicas: 1
  selector:
    matchLabels:
      app: order-processor
  template:
    metadata:
      labels:
        app: order-processor
    spec:
      containers:
        - name: proxy
          image: nginx:1.27-alpine
          imagePullPolicy: Never
          ports:
            - containerPort: 80
        - name: worker
          image: busybox:1.36
          imagePullPolicy: Never
          envFrom:
            - configMapRef:
                name: processor-cfg
          command:
            - sh
            - -c
            - |
              if [ "${QUEUE_MODE:-}" != "active" ]; then
                echo "ERROR: missing or invalid QUEUE_MODE in ConfigMap processor-cfg (expected 'active', got '${QUEUE_MODE:-unset}')" >&2
                sleep 2
                exit 1
              fi
              echo "WORKER_READY mode=active"
              while true; do sleep 30; done
EOF
chmod 0644 /opt/lab/init.yaml

cat <<'EOF' > /usr/local/sbin/easyshell-lab-init.sh
#!/bin/sh
set -eu
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

i=0
while [ "$i" -lt 80 ]; do
  if kubectl get node easyshell-vm -o jsonpath='{.status.conditions[?(@.type=="Ready")].status}' 2>/dev/null | grep -qx 'True'; then
    if kubectl get serviceaccount default -n default >/dev/null 2>&1; then
      break
    fi
  fi
  sleep 0.5
  i=$((i + 1))
done

kubectl apply -f /opt/lab/init.yaml
touch /run/easyshell-lab-init.done
EOF
chmod 0700 /usr/local/sbin/easyshell-lab-init.sh

cat <<'EOF' > /etc/systemd/system/easyshell-lab-init.service
[Unit]
Description=EasyShell CKAD Lab Init (Multi-Container Logs & Debug)
After=k3s.service
Wants=k3s.service
Before=easyshell-vm-agent.service

[Service]
Type=oneshot
RemainAfterExit=yes
TimeoutStartSec=40
ExecStart=/usr/local/sbin/easyshell-lab-init.sh

[Install]
WantedBy=multi-user.target
EOF
chmod 0644 /etc/systemd/system/easyshell-lab-init.service
ln -sf /etc/systemd/system/easyshell-lab-init.service /etc/systemd/system/multi-user.target.wants/easyshell-lab-init.service
