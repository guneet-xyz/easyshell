#!/usr/bin/env bash
set -euo pipefail

mkdir -p /opt/lab /usr/local/sbin /etc/systemd/system/multi-user.target.wants

cat <<'EOF' > /opt/lab/init.yaml
apiVersion: v1
kind: Namespace
metadata:
  name: release
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: storefront-html
  namespace: release
data:
  index.html: |
    <h1>Storefront v1 Live</h1>
---
apiVersion: v1
kind: Service
metadata:
  name: storefront-svc
  namespace: release
spec:
  selector:
    app: storefront
  ports:
    - name: http
      port: 80
      targetPort: 80
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: storefront
  namespace: release
  annotations:
    kubernetes.io/change-cause: "Initial healthy v1 nginx:1.27-alpine release"
spec:
  replicas: 3
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1
      maxUnavailable: 0
  selector:
    matchLabels:
      app: storefront
  template:
    metadata:
      labels:
        app: storefront
    spec:
      volumes:
        - name: html
          configMap:
            name: storefront-html
      containers:
        - name: web
          image: nginx:1.27-alpine
          imagePullPolicy: Never
          ports:
            - containerPort: 80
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

cat <<'EOF' > /opt/lab/rev2-broken.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: storefront
  namespace: release
  annotations:
    kubernetes.io/change-cause: "Broken v2 rollout with bad container image and startup command"
spec:
  replicas: 3
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1
      maxUnavailable: 0
  selector:
    matchLabels:
      app: storefront
  template:
    metadata:
      labels:
        app: storefront
    spec:
      volumes:
        - name: html
          configMap:
            name: storefront-html
      containers:
        - name: web
          image: busybox:1.36
          imagePullPolicy: Never
          command:
            - sh
            - -c
            - 'echo "FATAL: storefront v2 config mismatch" >&2; exit 1'
          ports:
            - containerPort: 80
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

chmod 0644 /opt/lab/init.yaml /opt/lab/rev2-broken.yaml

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
j=0
while [ "$j" -lt 40 ]; do
  if kubectl get serviceaccount default -n release >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
  j=$((j + 1))
done
kubectl rollout status deployment/storefront -n release --timeout=30s
kubectl apply -f /opt/lab/rev2-broken.yaml
touch /run/easyshell-lab-init.done
EOF
chmod 0700 /usr/local/sbin/easyshell-lab-init.sh

cat <<'EOF' > /etc/systemd/system/easyshell-lab-init.service
[Unit]
Description=EasyShell CKAD Lab Init (Deployment Rollout/Rollback)
After=k3s.service
Wants=k3s.service
Before=easyshell-vm-agent.service

[Service]
Type=oneshot
RemainAfterExit=yes
TimeoutStartSec=42
ExecStart=/usr/local/sbin/easyshell-lab-init.sh

[Install]
WantedBy=multi-user.target
EOF
chmod 0644 /etc/systemd/system/easyshell-lab-init.service
ln -sf /etc/systemd/system/easyshell-lab-init.service /etc/systemd/system/multi-user.target.wants/easyshell-lab-init.service
