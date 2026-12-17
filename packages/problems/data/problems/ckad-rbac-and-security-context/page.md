# Problem Statement

Securing Kubernetes workloads requires **least-privilege RBAC** (granting a dedicated `ServiceAccount` only the exact API verbs and resources it needs) paired with **hardened container `securityContext`** settings (non-root execution, read-only root filesystem, no privilege escalation, and dropping all Linux capabilities).

Create namespace **`audit`**, configure a least-privilege RBAC stack (`auditor-sa`, `pod-reader`, `auditor-binding`), and launch a hardened Pod named **`auditor-pod`**. Make all changes in the live cluster, then click **Evaluate Environment**.

# Requirements

1. **Namespace & ServiceAccount**:
   - Create namespace **`audit`**.
   - Create ServiceAccount **`auditor-sa`** in namespace **`audit`**.
2. **Least-Privilege RBAC (`pod-reader` + `auditor-binding`)**:
   - Create Role **`pod-reader`** in namespace **`audit`** granting **ONLY**:
     - `apiGroups: [""]`
     - `resources: ["pods", "configmaps"]`
     - `verbs: ["get", "list", "watch"]`
   - It **must NOT** grant access to `secrets`, `delete`, `create`, or wildcards (`*`).
   - Create RoleBinding **`auditor-binding`** in namespace **`audit`** binding Role **`pod-reader`** to ServiceAccount **`auditor-sa`**.
3. **Hardened Pod `auditor-pod`**:
   - Namespace: **`audit`**
   - `serviceAccountName: auditor-sa`
   - Container image: **`busybox:1.36`** with **`imagePullPolicy: Never`** and command `["sh", "-c", "sleep 3600"]`.
   - Security settings:
     - `runAsNonRoot: true`
     - `runAsUser: 1000`
     - `readOnlyRootFilesystem: true`
     - `allowPrivilegeEscalation: false`
     - `capabilities.drop: ["ALL"]`

# Verification Checklist

Before evaluating, test RBAC impersonation and container runtime hardening:

- `kubectl auth can-i get pods -n audit --as=system:serviceaccount:audit:auditor-sa` (expect `yes`)
- `kubectl auth can-i list configmaps -n audit --as=system:serviceaccount:audit:auditor-sa` (expect `yes`)
- `kubectl auth can-i get secrets -n audit --as=system:serviceaccount:audit:auditor-sa` (expect `no`)
- `kubectl auth can-i delete pods -n audit --as=system:serviceaccount:audit:auditor-sa` (expect `no`)
- `kubectl exec -n audit auditor-pod -- id -u` (expect `1000`)
- `kubectl exec -n audit auditor-pod -- touch /ro-test` (expect read-only failure)
