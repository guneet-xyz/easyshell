#!/bin/sh
set -u

score=0
max_score=100

SNAR="/srv/backups/docs.snar"
FULL_TAR="/srv/backups/docs-full.tar.gz"
INC_TAR="/srv/backups/docs-inc.tar.gz"
SRC_DIR="/srv/docs"
RESTORED_DIR="/srv/restored/docs"

tmp_root=$(mktemp -d)
trap 'rm -rf "$tmp_root"' EXIT

find_doc_root() {
  base="$1"
  for cand in "$base" "$base/docs" "$base/srv/docs"; do
    if [ -f "$cand/README.md" ]; then
      printf '%s' "$cand"
      return 0
    fi
  done
  return 1
}

# Check 1 (20 pts): Staged doc changes applied and snapshot file /srv/backups/docs.snar exists
c1_pass=false
c1_msg="Staged script /usr/local/bin/apply-doc-changes.sh has not been run yet."
if [ -f /var/lib/doc-changes.applied ]; then
  if [ ! -s "$SNAR" ]; then
    c1_msg="Snapshot file /srv/backups/docs.snar is missing or empty."
  elif head -c 7 "$SNAR" 2>/dev/null | grep -Fq 'GNU tar'; then
    c1_pass=true
    c1_msg="Staged doc changes were applied and GNU tar snapshot /srv/backups/docs.snar is valid."
    score=$((score + 20))
  else
    c1_msg="/srv/backups/docs.snar does not appear to be a GNU tar incremental snapshot file."
  fi
fi

# Check 2 (20 pts): Level-0 archive docs-full.tar.gz captures pre-change state (v1 README + deprecated.md)
c2_pass=false
c2_msg="Level-0 archive /srv/backups/docs-full.tar.gz does not exist."
if [ -f "$FULL_TAR" ]; then
  if ! gzip -t "$FULL_TAR" >/dev/null 2>&1; then
    c2_msg="/srv/backups/docs-full.tar.gz is not a valid gzip archive."
  else
    mkdir -p "$tmp_root/full"
    if ! tar --listed-incremental=/dev/null -xzf "$FULL_TAR" -C "$tmp_root/full" >/dev/null 2>&1; then
      c2_msg="Failed to extract /srv/backups/docs-full.tar.gz with --listed-incremental=/dev/null."
    else
      full_root=$(find_doc_root "$tmp_root/full" || true)
      if [ -z "$full_root" ]; then
        c2_msg="/srv/backups/docs-full.tar.gz does not contain README.md."
      elif [ ! -f "$full_root/guides/deprecated.md" ] || ! grep -Fq 'v1.0' "$full_root/README.md" 2>/dev/null; then
        c2_msg="/srv/backups/docs-full.tar.gz does not contain the original Level-0 state (take Level-0 before running apply-doc-changes.sh)."
      elif [ ! -f "$full_root/guides/deploy.md" ]; then
        c2_msg="/srv/backups/docs-full.tar.gz is missing guides/deploy.md."
      else
        c2_pass=true
        c2_msg="Level-0 archive /srv/backups/docs-full.tar.gz cleanly captured the pre-change /srv/docs state."
        score=$((score + 20))
      fi
    fi
  fi
fi

# Check 3 (20 pts): Level-1 archive docs-inc.tar.gz is truly incremental (contains new/modified, omits unchanged deploy.md)
c3_pass=false
c3_msg="Level-1 archive /srv/backups/docs-inc.tar.gz does not exist."
if [ -f "$INC_TAR" ]; then
  if ! gzip -t "$INC_TAR" >/dev/null 2>&1; then
    c3_msg="/srv/backups/docs-inc.tar.gz is not a valid gzip archive."
  else
    inc_list=$(tar -tzf "$INC_TAR" 2>/dev/null || true)
    if ! printf '%s\n' "$inc_list" | grep -Eq '(^|/)guides/rollback\.md$'; then
      c3_msg="Level-1 archive /srv/backups/docs-inc.tar.gz is missing new file guides/rollback.md."
    elif ! printf '%s\n' "$inc_list" | grep -Eq '(^|/)README\.md$'; then
      c3_msg="Level-1 archive /srv/backups/docs-inc.tar.gz is missing modified README.md."
    elif printf '%s\n' "$inc_list" | grep -Eq '(^|/)guides/deploy\.md$'; then
      c3_msg="Level-1 archive /srv/backups/docs-inc.tar.gz includes unchanged guides/deploy.md (reuse docs.snar without deleting it)."
    else
      c3_pass=true
      c3_msg="Level-1 archive /srv/backups/docs-inc.tar.gz is a valid incremental archive containing only changes."
      score=$((score + 20))
    fi
  fi
fi

# Check 4 (20 pts): Independent ordered restore of full + inc archives reproduces /srv/docs exactly
c4_pass=false
c4_msg="Both /srv/backups/docs-full.tar.gz and /srv/backups/docs-inc.tar.gz are required for restore verification."
if [ -f "$FULL_TAR" ] && [ -f "$INC_TAR" ] && [ -f /var/lib/doc-changes.applied ]; then
  mkdir -p "$tmp_root/verify_restore"
  if tar --listed-incremental=/dev/null -xzf "$FULL_TAR" -C "$tmp_root/verify_restore" >/dev/null 2>&1 \
    && tar --listed-incremental=/dev/null -xzf "$INC_TAR" -C "$tmp_root/verify_restore" >/dev/null 2>&1; then
    vr_root=$(find_doc_root "$tmp_root/verify_restore" || true)
    if [ -n "$vr_root" ] && diff -ru "$SRC_DIR" "$vr_root" >/dev/null 2>&1; then
      c4_pass=true
      c4_msg="Ordered restore of Level-0 and Level-1 archives reproduces /srv/docs identically."
      score=$((score + 20))
    else
      c4_msg="Ordered restore of Level-0 + Level-1 archives does not match /srv/docs."
    fi
  else
    c4_msg="Failed to extract Level-0 and Level-1 archives with --listed-incremental=/dev/null."
  fi
fi

# Check 5 (20 pts): /srv/restored/docs matches /srv/docs exactly (including deletion of deprecated.md)
c5_pass=false
c5_msg="Restored directory /srv/restored/docs does not exist."
if [ -d "$RESTORED_DIR" ]; then
  if [ -e "$RESTORED_DIR/guides/deprecated.md" ]; then
    c5_msg="Deleted file /srv/restored/docs/guides/deprecated.md still exists (extract with --listed-incremental=/dev/null)."
  elif [ ! -f /var/lib/doc-changes.applied ]; then
    c5_msg="Staged doc changes were not applied before restoring."
  elif diff -ru "$SRC_DIR" "$RESTORED_DIR" >/dev/null 2>&1; then
    c5_pass=true
    c5_msg="/srv/restored/docs matches /srv/docs identically with deleted files removed."
    score=$((score + 20))
  else
    c5_msg="/srv/restored/docs does not match /srv/docs."
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Staged changes applied and GNU tar .snar snapshot valid","passed":%s,"weight":20,"message":"%s"},{"name":"Level-0 archive captures pre-change /srv/docs","passed":%s,"weight":20,"message":"%s"},{"name":"Level-1 archive is truly incremental","passed":%s,"weight":20,"message":"%s"},{"name":"Archives support exact ordered incremental restore","passed":%s,"weight":20,"message":"%s"},{"name":"/srv/restored/docs matches /srv/docs exactly","passed":%s,"weight":20,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg" \
  "$c5_pass" "$c5_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
