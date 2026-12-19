# Problem Statement

Configure least-privilege RBAC and launch a hardened non-root Pod named **`auditor-pod`** in namespace **`audit`**.

# Requirements

- Create namespace **`audit`** and ServiceAccount **`auditor-sa`**.
- Create Role **`pod-reader`** in **`audit`** granting **only**:
  - `apiGroups: [""]`
  - `resources: ["pods", "configmaps"]`
  - `verbs: ["get", "list", "watch"]`
  - Must **not** allow `secrets`, `create`, `delete`, or wildcards (`*`).
- Create RoleBinding **`auditor-binding`** in **`audit`** binding Role **`pod-reader`** to ServiceAccount **`auditor-sa`**.
- Create a running Pod **`auditor-pod`** in **`audit`** using **`busybox:1.36`** and **`serviceAccountName: auditor-sa`** with hardened `securityContext`:
  - `runAsNonRoot: true` and `runAsUser: 1000`
  - `readOnlyRootFilesystem: true`
  - `allowPrivilegeEscalation: false`
  - `capabilities.drop: ["ALL"]`

# Environment

- Airgapped cluster with pre-loaded `busybox:1.36`: set **`imagePullPolicy: Never`**.
