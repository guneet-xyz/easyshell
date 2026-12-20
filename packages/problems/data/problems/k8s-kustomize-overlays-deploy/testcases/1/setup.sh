#!/usr/bin/env bash
set -euo pipefail

mkdir -p /opt/kustomize/base /opt/kustomize/overlays/prod /opt/lab /usr/local/sbin /etc/systemd/system/multi-user.target.wants

cat <<'EOF' > /opt/kustomize/base/kustomization.yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources:
  - deployment.yaml
  - service.yaml
EOF

cat <<'EOF' > /opt/kustomize/base/deployment.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 1
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
        - name: web
          image: nginx:1.27-alpine
          imagePullPolicy: Never
          ports:
            - containerPort: 80
          envFrom:
            - configMapRef:
                name: app-config
          readinessProbe:
            httpGet:
              path: /
              port: 80
            initialDelaySeconds: 1
            periodSeconds: 2
EOF

cat <<'EOF' > /opt/kustomize/base/service.yaml
apiVersion: v1
kind: Service
metadata:
  name: web-svc
spec:
  selector:
    app: web
  ports:
    - name: http
      port: 80
      targetPort: 80
EOF

cat <<'EOF' > /opt/kustomize/overlays/prod/kustomization.yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: kustomize-prod
resources:
  - ../../base
patches:
  - path: patch-deployment.yaml
EOF

cat <<'EOF' > /opt/kustomize/overlays/prod/patch-deployment.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 1
  template:
    spec:
      containers:
        - name: web
          image: nginx:1.27-alpine
          imagePullPolicy: PullRemote
EOF

chmod -R a+rX /opt/kustomize

cat <<'EOF' > /opt/lab/init.yaml
apiVersion: v1
kind: Namespace
metadata:
  name: kustomize-prod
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
Description=EasyShell K8s Lab Init (Kustomize Overlays Deploy)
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
