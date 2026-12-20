#!/usr/bin/env bash
set -euo pipefail

mkdir -p /opt/lab /usr/local/sbin /etc/systemd/system/multi-user.target.wants

cat <<'EOF' > /opt/lab/init.yaml
apiVersion: v1
kind: Namespace
metadata:
  name: frontend
  labels:
    tier: frontend
---
apiVersion: v1
kind: Namespace
metadata:
  name: app-tier
  labels:
    tier: app
---
apiVersion: v1
kind: Namespace
metadata:
  name: data-tier
  labels:
    tier: data
---
apiVersion: v1
kind: Namespace
metadata:
  name: untrusted
  labels:
    tier: untrusted
---
apiVersion: v1
kind: Pod
metadata:
  name: ui
  namespace: frontend
  labels:
    role: ui
spec:
  containers:
    - name: ui
      image: busybox:1.36
      imagePullPolicy: Never
      command: ["sleep", "3600"]
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: api-html
  namespace: app-tier
data:
  index.html: |
    APP_TIER_API_OK
---
apiVersion: v1
kind: Pod
metadata:
  name: api
  namespace: app-tier
  labels:
    app: api
spec:
  volumes:
    - name: html
      configMap:
        name: api-html
  containers:
    - name: api
      image: nginx:1.27-alpine
      imagePullPolicy: Never
      ports:
        - containerPort: 80
      volumeMounts:
        - name: html
          mountPath: /usr/share/nginx/html
          readOnly: true
---
apiVersion: v1
kind: Service
metadata:
  name: api-svc
  namespace: app-tier
spec:
  type: ClusterIP
  selector:
    app: api
  ports:
    - name: http
      port: 80
      targetPort: 80
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: db-html
  namespace: data-tier
data:
  index.html: |
    DATA_TIER_DB_OK
---
apiVersion: v1
kind: Pod
metadata:
  name: db
  namespace: data-tier
  labels:
    app: db
spec:
  volumes:
    - name: html
      configMap:
        name: db-html
  containers:
    - name: db
      image: nginx:1.27-alpine
      imagePullPolicy: Never
      ports:
        - containerPort: 80
      volumeMounts:
        - name: html
          mountPath: /usr/share/nginx/html
          readOnly: true
---
apiVersion: v1
kind: Service
metadata:
  name: db-svc
  namespace: data-tier
spec:
  type: ClusterIP
  selector:
    app: db
  ports:
    - name: http
      port: 80
      targetPort: 80
---
apiVersion: v1
kind: Pod
metadata:
  name: intruder
  namespace: untrusted
  labels:
    role: intruder
spec:
  containers:
    - name: intruder
      image: busybox:1.36
      imagePullPolicy: Never
      command:
        - sh
        - -c
        - mkdir -p /www && printf 'UNTRUSTED_OK\n' > /www/index.html && exec httpd -f -p 80 -h /www
      ports:
        - containerPort: 80
---
apiVersion: v1
kind: Service
metadata:
  name: intruder-svc
  namespace: untrusted
spec:
  type: ClusterIP
  selector:
    role: intruder
  ports:
    - name: http
      port: 80
      targetPort: 80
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
kubectl wait --for=condition=Ready pod/ui -n frontend --timeout=30s
kubectl wait --for=condition=Ready pod/api -n app-tier --timeout=30s
kubectl wait --for=condition=Ready pod/db -n data-tier --timeout=30s
kubectl wait --for=condition=Ready pod/intruder -n untrusted --timeout=30s
kubectl wait --for=condition=Available deployment/coredns -n kube-system --timeout=25s >/dev/null 2>&1 || true
touch /run/easyshell-lab-init.done
EOF
chmod 0700 /usr/local/sbin/easyshell-lab-init.sh

cat <<'EOF' > /etc/systemd/system/easyshell-lab-init.service
[Unit]
Description=EasyShell K8s Lab Init (Cross-Namespace NetworkPolicy Egress)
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
