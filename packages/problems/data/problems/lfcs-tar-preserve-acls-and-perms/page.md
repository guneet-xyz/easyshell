# Problem Statement

Archive **`/srv/project`** into **`/srv/backups/project.tar.gz`** without losing ownership, special permissions, extended attributes, or POSIX ACLs, then restore and verify the archive at **`/srv/restored/project`**.

# Requirements

- Create gzip-compressed tar archive **`/srv/backups/project.tar.gz`** from **`/srv/project`** preserving ownership, permissions, extended attributes, and POSIX ACLs (including `user:auditor:r--` on `reports/audit.txt`).
- Extract the archive so the restored tree lives at **`/srv/restored/project`** with intact **`configs/app.conf`** and **`reports/audit.txt`** matching `/srv/project`.
- Preserve all metadata on the restored tree:
  - Ownership **`builder:devs`** across directories and files
  - Directory mode **`2750`** (SGID) on `/srv/restored/project`, `configs`, and `reports`, and file mode **`0640`** on `configs/app.conf` and `reports/audit.txt`
  - POSIX ACL **`user:auditor:r--`** on **`/srv/restored/project/reports/audit.txt`**
