#!/usr/bin/env bash
set -euo pipefail

mkdir -p /opt/lab /usr/local/sbin /etc/systemd/system/multi-user.target.wants

cat <<'EOF' > /opt/lab/init.yaml
apiVersion: v1
kind: Namespace
metadata:
  name: troubleshoot
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: cpu-api-html
  namespace: troubleshoot
data:
  index.html: |
    {"status":"ok","service":"cpu-api"}
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: mem-worker
  namespace: troubleshoot
spec:
  replicas: 1
  selector:
    matchLabels:
      app: mem-worker
  template:
    metadata:
      labels:
        app: mem-worker
    spec:
      containers:
        - name: worker
          image: alpine:3.21
          imagePullPolicy: Never
          command:
            - sh
            - -c
            - |
              awk 'BEGIN { s = "0123456789abcdef"; for (i = 0; i < 16; i++) s = s s; for (j = 1; j <= 24; j++) a[j] = s "_" j; print "ok" > "/tmp/allocated"; close("/tmp/allocated"); while (1) system("sleep 300") }'
          resources:
            requests:
              cpu: 50m
              memory: 8Mi
            limits:
              cpu: 200m
              memory: 8Mi
          readinessProbe:
            exec:
              command:
                - test
                - -f
                - /tmp/allocated
            initialDelaySeconds: 1
            periodSeconds: 2
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: cpu-api
  namespace: troubleshoot
spec:
  replicas: 1
  selector:
    matchLabels:
      app: cpu-api
  template:
    metadata:
      labels:
        app: cpu-api
    spec:
      volumes:
        - name: html
          configMap:
            name: cpu-api-html
      containers:
        - name: api
          image: nginx:1.27-alpine
          imagePullPolicy: Never
          ports:
            - containerPort: 80
          resources:
            requests:
              cpu: "64"
              memory: 32Mi
            limits:
              cpu: "64"
              memory: 128Mi
          readinessProbe:
            httpGet:
              path: /
              port: 80
            initialDelaySeconds: 1
            periodSeconds: 2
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
Description=EasyShell K8s Lab Init (OOMKilled & Pending Triage)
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
