# Problem Statement

Your boss has discovered "paper trails" and now wants one for every deploy. His requirements, written on a sticky note and slapped onto your monitor:

> GOOD NEWS IN ONE FILE. BAD NEWS IN ANOTHER FILE. I WILL READ THE GOOD ONE.

He will not read the bad one. He has been very clear about that. The bad news file exists purely so that, when something breaks, he can say "well, it was in the logs".

Luckily `/home/deploy.sh` already does half the work: progress messages go to **standard output**, and warnings and errors go to **standard error**. Remember Madame Shellena? Same two streams, except this time you're keeping both of them, each in its own bucket—and replacing the stale `deploy.out` and `deploy.err` left behind from yesterday's deploy.

Run the deploy redirection in your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Run `/home/deploy.sh` (i.e. `./deploy.sh` from `/home`).
2. Save everything it prints on **standard output** to `/home/deploy.out`.
3. Save everything it prints on **standard error** to `/home/deploy.err`.
4. Replace the stale contents already in `/home/deploy.out` and `/home/deploy.err` completely—do **not** append with `>>` or `2>>`.
5. Leave `/home/deploy.sh` and `/home/deploy-checklist.txt` completely untouched.

> **Note:** `/home/deploy.sh` exits with a non-zero status (`1`) because the deploy had hiccups. That's completely normal—your job is filling the two buckets cleanly, not fixing the deploy.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect both buckets right in the terminal:

- `cat /home/deploy.out`
- `cat /home/deploy.err`
