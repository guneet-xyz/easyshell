#!/usr/bin/env bash
set -euo pipefail

mkdir -p /opt/lab /opt/manifests/legacy /opt/manifests/migrated /usr/local/sbin /etc/systemd/system/multi-user.target.wants

cat <<'EOF' > /opt/lab/init.yaml
apiVersion: v1
kind: Namespace
metadata:
  name: api-migrate
EOF
chmod 0644 /opt/lab/init.yaml

cat <<'EOF' > /opt/manifests/legacy/deployment.yaml
apiVersion: extensions/v1beta1
kind: Deployment
metadata:
  name: legacy-web
  namespace: api-migrate
spec:
  replicas: 2
  selector:
    matchLabels:
      app: legacy-web
  template:
    metadata:
      labels:
        app: legacy-web
    spec:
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
EOF

cat <<'EOF' > /opt/manifests/legacy/cronjob.yaml
apiVersion: batch/v1beta1
kind: CronJob
metadata:
  name: legacy-report
  namespace: api-migrate
spec:
  schedule: "*/5 * * * *"
  jobTemplate:
    spec:
      template:
        spec:
          restartPolicy: OnFailure
          containers:
            - name: reporter
              image: busybox:1.36
              imagePullPolicy: Never
              command:
                - sh
                - -c
                - date
EOF

cat <<'EOF' > /opt/manifests/legacy/pdb.yaml
apiVersion: policy/v1beta1
kind: PodDisruptionBudget
metadata:
  name: legacy-web-pdb
  namespace: api-migrate
spec:
  minAvailable: 1
  selector:
    matchLabels:
      app: legacy-web
EOF

chmod 0644 /opt/manifests/legacy/deployment.yaml /opt/manifests/legacy/cronjob.yaml /opt/manifests/legacy/pdb.yaml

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
Description=EasyShell K8s Lab Init (API Deprecation Migration)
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
