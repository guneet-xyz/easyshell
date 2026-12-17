#!/usr/bin/env bash
set -euo pipefail

mkdir -p /opt/charts/web-app/templates /usr/local/sbin /etc/systemd/system/multi-user.target.wants

cat <<'EOF' > /opt/charts/web-app/Chart.yaml
apiVersion: v2
name: web-app
description: Offline EasyShell CKAD Web App Helm Chart
type: application
version: 0.1.0
appVersion: "1.27-alpine"
EOF

cat <<'EOF' > /opt/charts/web-app/values.yaml
replicaCount: 1
bannerText: "v1-default"

image:
  repository: nginx
  tag: "1.27-alpine"
  pullPolicy: Never

service:
  type: ClusterIP
  port: 80
EOF

cat <<'EOF' > /opt/charts/web-app/templates/configmap.yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: {{ .Release.Name }}-html
  labels:
    app.kubernetes.io/name: {{ .Chart.Name }}
    app.kubernetes.io/instance: {{ .Release.Name }}
data:
  index.html: |
    <h1>{{ .Values.bannerText }}</h1>
EOF

cat <<'EOF' > /opt/charts/web-app/templates/deployment.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ .Release.Name }}-{{ .Chart.Name }}
  labels:
    app.kubernetes.io/name: {{ .Chart.Name }}
    app.kubernetes.io/instance: {{ .Release.Name }}
spec:
  replicas: {{ .Values.replicaCount }}
  selector:
    matchLabels:
      app.kubernetes.io/name: {{ .Chart.Name }}
      app.kubernetes.io/instance: {{ .Release.Name }}
  template:
    metadata:
      labels:
        app.kubernetes.io/name: {{ .Chart.Name }}
        app.kubernetes.io/instance: {{ .Release.Name }}
      annotations:
        checksum/config: {{ include (print $.Template.BasePath "/configmap.yaml") . | sha256sum }}
    spec:
      volumes:
        - name: html
          configMap:
            name: {{ .Release.Name }}-html
      containers:
        - name: web
          image: "{{ .Values.image.repository }}:{{ .Values.image.tag }}"
          imagePullPolicy: {{ .Values.image.pullPolicy }}
          ports:
            - name: http
              containerPort: 80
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

cat <<'EOF' > /opt/charts/web-app/templates/service.yaml
apiVersion: v1
kind: Service
metadata:
  name: {{ .Release.Name }}-{{ .Chart.Name }}
  labels:
    app.kubernetes.io/name: {{ .Chart.Name }}
    app.kubernetes.io/instance: {{ .Release.Name }}
spec:
  type: {{ .Values.service.type }}
  selector:
    app.kubernetes.io/name: {{ .Chart.Name }}
    app.kubernetes.io/instance: {{ .Release.Name }}
  ports:
    - name: http
      port: {{ .Values.service.port }}
      targetPort: 80
EOF

chmod -R a+rX /opt/charts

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
touch /run/easyshell-lab-init.done
EOF
chmod 0700 /usr/local/sbin/easyshell-lab-init.sh

cat <<'EOF' > /etc/systemd/system/easyshell-lab-init.service
[Unit]
Description=EasyShell CKAD Lab Readiness Wait (Helm)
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
