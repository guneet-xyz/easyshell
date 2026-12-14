# Problem Statement

The shared team server is full. Again. Builds are failing, the intern's Minecraft server has crashed (wait, what?), and someone has posted "who is using all the disk???" in the team chat for the third time this week.

Every teammate has a folder inside `/home/home-dirs/`. One of them has been hoarding. It's time to find out who, and write their name down so everyone can see. Name and shame.

(Spoiler: it's usually the intern. But not always. Sometimes it's a developer with deep virtualenvs and hidden package caches.)

Find the disk hog in your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. `/home/home-dirs/` contains one subdirectory per teammate (`alice`, `bob`, `boss`, `dave`, `intern`).
2. Calculate how much total space each teammate uses across **all** files in their folder, at any depth—including hidden files and hidden folders (like `.npm/` and `.minecraft/`).
3. Remember that many smaller files (and hidden caches) can add up to more than one single large file.
4. Save **only the teammate's bare folder name** (for example `intern`, not `home-dirs/intern/`) to `/home/hog.txt` (i.e. `hog.txt` in `/home`).
5. Leave everything under `/home/home-dirs/` untouched.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your output:

- `cat /home/hog.txt`
