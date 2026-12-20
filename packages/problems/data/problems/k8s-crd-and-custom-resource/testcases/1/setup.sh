#!/usr/bin/env bash
set -euo pipefail

mkdir -p /opt/lab /usr/local/sbin /etc/systemd/system/multi-user.target.wants

cat <<'EOF' > /opt/lab/init.yaml
apiVersion: v1
kind: Namespace
metadata:
  name: platform
---
apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
  name: backups.platform.easyshell.dev
spec:
  group: platform.easyshell.dev
  scope: Namespaced
  names:
    plural: backups
    singular: backup
    kind: Backup
    shortNames:
      - bkp
  versions:
    - name: v1
      served: true
      storage: true
      schema:
        openAPIV3Schema:
          type: object
          required:
            - spec
          properties:
            spec:
              type: object
              required:
                - target
                - retentionDays
                - schedule
              properties:
                target:
                  type: string
                  minLength: 1
                retentionDays:
                  type: integer
                  minimum: 1
                schedule:
                  type: string
                  minLength: 1
      additionalPrinterColumns:
        - name: Target
          type: string
          jsonPath: .spec.target
        - name: Retention
          type: integer
          jsonPath: .spec.retentionDays
        - name: Schedule
          type: string
          jsonPath: .spec.schedule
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
kubectl wait --for=condition=Established crd/backups.platform.easyshell.dev --timeout=30s
touch /run/easyshell-lab-init.done
EOF
chmod 0700 /usr/local/sbin/easyshell-lab-init.sh

cat <<'EOF' > /etc/systemd/system/easyshell-lab-init.service
[Unit]
Description=EasyShell K8s Lab Init (CRD and Custom Resource)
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
