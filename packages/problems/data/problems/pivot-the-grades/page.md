# Problem Statement

Grandma has retired from retirement. She now runs an evening cooking class at the community centre, and she takes grading **very** seriously. (Kevin signed up. Nobody knows why. Grandma says he "has potential". Grandma is wrong.)

The community centre's grading system exports every score as a long list in `/home/scores.csv`, one line per student and subject:

```csv
student,subject,score
Priya,Soups,88
Dave,Soups,41
Priya,Baking,95
Dave,Baking,58
Priya,Knife Skills,79
```

Grandma has looked at this list through her reading glasses, then through her other reading glasses, and has declared it "useless". She wants a proper table in `/home/ledger.csv`, with one row per student and one column per subject, like the paper ledger she's used since 1974.

Run your command in the live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. `/home/scores.csv` has a header row, then lines of `student,subject,score`. Fields never contain commas. Each student/subject pair appears at most once, and the lines are in arbitrary order.
2. Pivot the data into a CSV table and save it to `/home/ledger.csv` (i.e. `ledger.csv` in `/home`).
3. The first line is the header: `student`, followed by every unique subject that appears in `/home/scores.csv`, sorted alphabetically.
4. Then write one line per unique student, sorted alphabetically: the student's name, followed by their score in each subject, in the exact column order of the header.
5. If a student has no score for a subject, write `-` in that column. A score of `0` is still a score (sorry, Kevin), so write it as `0`.
6. Separate fields by commas with no extra spaces around them, keep scores exactly as written, and leave `/home/scores.csv` untouched.

# Example

For the `scores.csv` above, `/home/ledger.csv` should contain:

```csv
student,Baking,Knife Skills,Soups
Dave,58,-,41
Priya,95,79,88
```

Dave skipped Knife Skills. Grandma has noted it in the ledger.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your output file:

- `cat /home/ledger.csv`
- `head -n 1 /home/ledger.csv`
