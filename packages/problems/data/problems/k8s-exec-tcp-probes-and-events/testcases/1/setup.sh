#!/usr/bin/env bash
set -euo pipefail

mkdir -p /opt/lab /usr/local/sbin /etc/systemd/system/multi-user.target.wants

cat <<'EOF' > /opt/lab/init.yaml
apiVersion: v1
kind: Namespace
metadata:
  name: probes-lab
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: tcp-worker-html
  namespace: probes-lab
data:
  index.html: |
    <h1>tcp-worker ok</h1>
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: tcp-worker
  namespace: probes-lab
spec:
  replicas: 1
  selector:
    matchLabels:
      app: tcp-worker
  template:
    metadata:
      labels:
        app: tcp-worker
    spec:
      volumes:
        - name: html
          configMap:
            name: tcp-worker-html
      containers:
        - name: worker
          image: nginx:1.27-alpine
          imagePullPolicy: Never
          ports:
            - containerPort: 80
          readinessProbe:
            tcpSocket:
              port: 8081
            initialDelaySeconds: 2
            periodSeconds: 3
            failureThreshold: 2
          livenessProbe:
            exec:
              command:
                - test
                - -f
                - /tmp/healthy
            initialDelaySeconds: 3
            periodSeconds: 3
            failureThreshold: 2
          volumeMounts:
            - name: html
              mountPath: /usr/share/nginx/html
              readOnly: true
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
Description=EasyShell K8s Lab Init (Exec & TCP Probes and Events)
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
