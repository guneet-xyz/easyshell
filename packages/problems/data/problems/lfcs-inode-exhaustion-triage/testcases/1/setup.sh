#!/usr/bin/env bash
set -euo pipefail

rm -rf /var/spool/mailqueue /var/spool/reports /srv/storage
mkdir -p \
  /var/spool/mailqueue/incoming \
  /var/spool/mailqueue/retry \
  /var/spool/mailqueue/archive \
  /var/spool/reports \
  /srv/storage

# Normal decoy files in /var/spool/reports
for i in 1 2 3 4 5; do
  printf 'report-%02d ok\n' "$i" > "/var/spool/reports/daily-0${i}.log"
done

# 12 critical *.msg files that MUST be preserved
printf 'msg-id=001\nsubject=billing-export\n' > /var/spool/mailqueue/root-01.msg
printf 'msg-id=002\nsubject=alert-pager\n' > /var/spool/mailqueue/root-02.msg
printf 'msg-id=003\nsubject=backup-ok\n' > /var/spool/mailqueue/root-03.msg
printf 'msg-id=004\nsubject=cert-renewal\n' > /var/spool/mailqueue/root-04.msg

printf 'msg-id=005\nsubject=order-1005\n' > /var/spool/mailqueue/incoming/inc-05.msg
printf 'msg-id=006\nsubject=order-1006\n' > /var/spool/mailqueue/incoming/inc-06.msg
printf 'msg-id=007\nsubject=order-1007\n' > /var/spool/mailqueue/incoming/inc-07.msg
printf 'msg-id=008\nsubject=order-1008\n' > /var/spool/mailqueue/incoming/inc-08.msg

printf 'msg-id=009\nsubject=retry-smtp-09\n' > /var/spool/mailqueue/retry/ret-09.msg
printf 'msg-id=010\nsubject=retry-smtp-10\n' > /var/spool/mailqueue/retry/ret-10.msg

printf 'msg-id=011\nsubject=audit-archive-11\n' > /var/spool/mailqueue/archive/arc-11.msg
printf 'msg-id=012\nsubject=audit-archive-12\n' > /var/spool/mailqueue/archive/arc-12.msg

# Flood /var/spool/mailqueue with 1,500 tiny stale *.tmp files efficiently
perl -e '
  sub make_files {
    my ($dir, $start, $end) = @_;
    for my $i ($start .. $end) {
      my $p = sprintf("%s/stale-%04d.tmp", $dir, $i);
      open(my $fh, ">", $p) or die "open $p: $!";
      print $fh "stale\n";
      close($fh);
    }
  }
  make_files("/var/spool/mailqueue/incoming", 1, 900);
  make_files("/var/spool/mailqueue/retry", 901, 1300);
  make_files("/var/spool/mailqueue", 1301, 1500);
'
