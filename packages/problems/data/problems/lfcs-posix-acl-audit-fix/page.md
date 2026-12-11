# Problem Statement

A security audit flagged `/srv/reports` for overly permissive POSIX ACLs: world (`other`) permissions are wide open (`rwx`), and a stale user account (`staleuser`) still has full read/write/execute ACL entries across both access and default ACLs. Existing subdirectories and report files (`/srv/reports/2026`, `/srv/reports/summary.txt`, `/srv/reports/2026/q1.csv`) were also affected.

Inspect the current ACLs with `getfacl`, clean up the insecure permissions and stale entries, and apply the required access and default ACLs for user `auditor` and group `finance`.

Complete all configuration directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Remove all `other` permissions under `/srv/reports`**:
   - Strip all `other` permissions (`other::---`) on `/srv/reports` and recursively on all existing subdirectories and files.
   - Ensure default ACLs on `/srv/reports` and `/srv/reports/2026` also grant `default:other::---`.
2. **Remove the stale `staleuser` ACL entry**:
   - Remove `user:staleuser` from both access ACLs and default ACLs across `/srv/reports` and every existing subdirectory and file.
3. **Grant access ACLs recursively across `/srv/reports`**:
   - User `auditor`: effective `r-x` on `/srv/reports` and recursively on all existing subdirectories and files.
   - Group `finance`: effective `rwx` on `/srv/reports` and recursively on all existing subdirectories and files.
4. **Configure default ACLs on directories under `/srv/reports`**:
   - On `/srv/reports` and `/srv/reports/2026`, set default ACLs granting:
     - `default:user:auditor:r-x` (effective `r-x`)
     - `default:group:finance:rwx` (effective `rwx`)
     - `default:other::---`

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `getfacl -R /srv/reports`
- `getfacl /srv/reports /srv/reports/2026`
- `getfacl /srv/reports/summary.txt /srv/reports/2026/q1.csv`
