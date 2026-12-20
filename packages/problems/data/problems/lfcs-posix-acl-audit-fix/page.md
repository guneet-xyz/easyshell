# Problem Statement

A security audit flagged **`/srv/reports`** (including `/srv/reports/2026`, `/srv/reports/summary.txt`, and `/srv/reports/2026/q1.csv`) for world-accessible POSIX ACLs and stale **`staleuser`** entries. Remediate all access and default ACLs across the tree.

# Requirements

- Remove all **`other`** permissions (`other::---`) across **`/srv/reports`** and all existing subdirectories and files, and set **`default:other::---`** on **`/srv/reports`** and **`/srv/reports/2026`**.
- Remove **`staleuser`** from all access and default ACLs under **`/srv/reports`**.
- Grant recursive access ACLs across **`/srv/reports`** and every existing subdirectory and file:
  - User **`auditor`**: effective **`r-x`**
  - Group **`finance`**: effective **`rwx`**
- Set default ACLs on **`/srv/reports`** and **`/srv/reports/2026`** granting effective **`r-x`** to user **`auditor`** and effective **`rwx`** to group **`finance`**.
