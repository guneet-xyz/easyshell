const data = {
  "backup-before-you-wreck": {
    info: {
      id: 48,
      slug: "backup-before-you-wreck",
      title: "Backup Before You Wreck",
      description:
        "Your boss learned about backups. From you. The hard way. 💾",
      difficulty: "easy",
      tags: ["files"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nhash_of() {\n  sha256sum "$1" 2>/dev/null | awk \'{print $1}\'\n}\n\nvisible_manifest=$(cat <<\'EOF\'\nQ3 report/budget (do not open).csv|3509f89a8bcd383974d4fe0f2bbfc82e55f47db4cd7a8b7f1138049e11c1b5a8\nQ3 report/final FINAL v2.txt|e481448f831a608647cc14b229921557c71f15a29989964d966ecf2968293a82\nREADME.md|bcaa460f376ec76b163b0ed32bf776570d290162e6cc1d77a635b6ee893a8c3a\ndocs/ARCHITECTURE.md|313b83317a83c6090b058c583dc40291f5e62e123d305480878961e4c65e15e3\nlogs/today.log|75a8439ce9bba39a1a06d1c1bdd10cd6d74dd5f2f7f4affc8839e1dee4a76d94\nmain.py|657f48834f70413822732360dddb1baf1f591d32941859c0d845c1db83fbee36\nmeeting notes.txt|acca5caaa0646079058061277614e29989c2666d5dfbc85136dfcd9a79485d2f\npyproject.toml|08470add16dd48535e36ecdd48038c7153ec0acd36a60bc5d084dff9c75ffb80\nrequirements.txt|74ca097f2d22759906870def6bfc7755a177a09b8b35080869ce59e772ae22ff\nsrc/__init__.py|e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855\nsrc/app.py|1ca429d798b954f78df2d49cd01f8e48f9dad44817d875f9575747f1f909974a\nsrc/app/__init__.py|e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855\nsrc/app/main.py|8c27e4c9db265e095aee1a6bf4d643fd83cbc9db204cb1ee7ad3151f14027882\nsrc/main.py|09a32954763001ad22e617150bd94b00efbf116a6a0ed3788aa29e64f369551f\nsrc/utils/math.py|af626eb7a9c3d865bc4d7d84f96982d7349f4931c403286d23603d85e6552442\nsrc/utils/strings.py|e8f333a06b198ea88dea8fff9e498828526305f5fa33851aa28a1d8068294959\ntests/test_math.py|5ffb719f136aca4b8d04cb666d9f22ea8f139ac38c6ef4f5c6db79d27115ddf7\nEOF\n)\n\nhidden_manifest=$(cat <<\'EOF\'\n.config/.token|613ab10c97c47a9b807ef03e68dee9066557f47bb8f224d32cff1f32aeaa6caa\n.config/settings.json|a139c412cae29911940ae1fefef8d5b1add11af43233e8dc5281b8103dac018c\n.env.example|1a5663c719a242d0d69bfe211c5dd89c49594ba5b121b35a9123259a0def83d4\n.gitignore|295aa1f18923880afebb2e08aa70a8c4f285cc52baea238b8d2864d10e45d825\n.vscode/extensions.json|6a3f376581fd5846caea5d5b5ce137ca491a6d2a9a1c7e0d3b55f400b8e2b0d8\nlogs/.keep|e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855\nsrc/.cache/results.txt|3d916c4dc0a2614d27c187e4fea8619937d448d08de97fe6c919b3bc08dc8687\nEOF\n)\n\ncheck_tree_manifest() {\n  _root="$1"\n  _manifest="$2"\n  _bad=0\n  while IFS=\'|\' read -r rel expected_hash; do\n    [ -n "$rel" ] || continue\n    _target="$_root/$rel"\n    if [ ! -f "$_target" ] || [ "$(hash_of "$_target")" != "$expected_hash" ]; then\n      _bad=$((_bad + 1))\n    fi\n  done <<EOF\n$_manifest\nEOF\n  printf \'%d\' "$_bad"\n}\n\n# Check 1 (20 pts): /home/project.bak exists as a sibling directory (not nested)\nc1_pass=false\nc1_msg="Directory /home/project.bak does not exist."\nif [ -d /home/project.bak ]; then\n  if [ -e /home/project.bak/project ]; then\n    c1_msg="/home/project.bak/project exists; copy project/ directly to project.bak/ instead of nesting it inside."\n  else\n    c1_pass=true\n    c1_msg="Directory /home/project.bak exists without unwanted nesting."\n  fi\nelif [ -e /home/project.bak ]; then\n  c1_msg="/home/project.bak exists but is not a directory."\nfi\nadd_check "Directory /home/project.bak exists (not nested)" "$c1_pass" 20 "$c1_msg"\n\n# Check 2 (25 pts): Original /home/project and sibling files remain completely intact\nc2_pass=false\nif [ ! -d /home/project ]; then\n  c2_msg="Original directory /home/project is missing (use cp, not mv!)."\nelse\n  orig_vis_bad=$(check_tree_manifest /home/project "$visible_manifest")\n  orig_hid_bad=$(check_tree_manifest /home/project "$hidden_manifest")\n  orig_count=$(find /home/project -type f 2>/dev/null | wc -l | tr -d \' \')\n  sib_bad=0\n  while IFS=\'|\' read -r rel expected_hash; do\n    [ -n "$rel" ] || continue\n    if [ ! -f "/home/$rel" ] || [ "$(hash_of "/home/$rel")" != "$expected_hash" ]; then\n      sib_bad=$((sib_bad + 1))\n    fi\n  done <<\'EOF\'\ncoffee-order.txt|325e998b50e245ccf911737615c7435a8db86e80658cb4648b5410439e8bf219\nlessons-learned.txt|227fb23de516252e74d8ac83badde7efd37b3278456f2cc55ac79cf594232da5\nsticky note.txt|dc478e6537e8d5456d6c41713b4e2ed55a6ee63d27f4f62a5ca5ae08ce9dbf28\nEOF\n  if [ "$orig_vis_bad" -eq 0 ] && [ "$orig_hid_bad" -eq 0 ] && [ "$orig_count" -eq 24 ] && [ "$sib_bad" -eq 0 ]; then\n    c2_pass=true\n    c2_msg="Original /home/project (all 24 files) and sibling files remain completely intact."\n  else\n    c2_msg="Original /home/project or sibling files were modified or removed."\n  fi\nfi\nadd_check "Original /home/project and sibling files remain intact" "$c2_pass" 25 "$c2_msg"\n\n# Check 3 (30 pts): All visible, spaced, and empty files copied accurately to /home/project.bak\nc3_pass=false\nc3_msg="Directory /home/project.bak is missing."\nif [ "$c1_pass" = "true" ]; then\n  bak_vis_bad=$(check_tree_manifest /home/project.bak "$visible_manifest")\n  if [ "$bak_vis_bad" -eq 0 ]; then\n    c3_pass=true\n    c3_msg="All 17 visible, spaced, and empty files are accurately backed up in /home/project.bak."\n  else\n    c3_msg="${bak_vis_bad} of 17 visible, spaced, or empty file(s) are missing or differ in /home/project.bak."\n  fi\nfi\nadd_check "Visible, spaced, and empty files copied to /home/project.bak" "$c3_pass" 30 "$c3_msg"\n\n# Check 4 (25 pts): All hidden files and hidden folders copied accurately with no extra files\nc4_pass=false\nc4_msg="Directory /home/project.bak is missing."\nif [ "$c1_pass" = "true" ]; then\n  bak_hid_bad=$(check_tree_manifest /home/project.bak "$hidden_manifest")\n  bak_count=$(find /home/project.bak -type f 2>/dev/null | wc -l | tr -d \' \')\n  if [ "$bak_hid_bad" -gt 0 ]; then\n    c4_msg="${bak_hid_bad} of 7 hidden file(s) are missing from /home/project.bak (avoid cp -r project/* which skips dotfiles)."\n  elif [ "$bak_count" -ne 24 ]; then\n    c4_msg="/home/project.bak contains ${bak_count} files instead of the expected 24."\n  else\n    c4_pass=true\n    c4_msg="All 7 hidden files and hidden directories are accurately backed up in /home/project.bak."\n  fi\nfi\nadd_check "Hidden files and hidden directories copied to /home/project.bak" "$c4_pass" 25 "$c4_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "backwards-day": {
    info: {
      id: 40,
      slug: "backwards-day",
      title: "Backwards Day",
      description:
        "A spy wrote this message backwards. And upside down. Of course they did. 🕵️",
      difficulty: "easy",
      tags: ["text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout:
            "Agent, this is your contact at the embassy.\nMeet me at the bakery on Fifth Street at noon.\nOrder the croissant. Do NOT order the muffin.\nThe muffin is a trap.\nThis message will not self-destruct. Please delete it manually with rm.\n",
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            'URGENT: the eagle has landed.\nCorrection: the eagle has landed on the wrong roof.\nBring a ladder, a sandwich, and 3 metres of rope.\nThe password is still "password123". Do not tell anyone.\n',
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            "Step 1: Wear the fake moustache.\n\nStep 2: Walk past the guard and whisper the code phrase:\nstep on no pets\nIf he whispers it back, he is one of us.\n\n\nStep 3: If he whispers anything else, run.\nIgnore the parrot. The parrot is a double agent.\n",
        },
      ],
    },
  },
  "base64-postcard": {
    info: {
      id: 83,
      slug: "base64-postcard",
      title: "Base64 Postcard",
      description: "Your pen pal only writes in base64. Very romantic. 💌",
      difficulty: "easy",
      tags: ["encoding"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout:
            "Greetings from Lisbon! The trams are yellow, the custard tarts are warm, and nobody here has heard of Kubernetes. Wish you were here. - Gerald\n",
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            "Dear friend,\n\nReykjavik is cold. I tried to pay for a hot dog with a JSON payload.\nThe vendor did not accept it, but he did accept my apology.\n\nStatus: 200 OK (emotionally)\n- Gerald\n",
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            "Hello from Tokyo! 🗼\n\nI ate ramen at 3 a.m. and a vending machine sold me hot corn soup. 🌽\nZero bugs. Zero standups. Zero regrets.\n\nP.S. Next time I might just send a JPEG. Base64-encoded, obviously. 😎\n- Gerald\n",
        },
        {
          id: 4,
          public: false,
          expected_stdout:
            "Greetings from the airport lounge, gate 404 (I could not find it).\n\nMy flight is delayed, so I wrote this postcard on one single line.\nLine breaks are for people who are not in a hurry. ✈️\n- Gerald\n",
        },
      ],
    },
  },
  "between-the-lines": {
    info: {
      id: 45,
      slug: "between-the-lines",
      title: "Between the Lines",
      description:
        "The good stuff is always between BEGIN and END. Skip the bread, keep the filling. 🥪",
      difficulty: "medium",
      tags: ["text-processing", "regex"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout:
            "email: hunter2\ntwitter clone: correct-horse-battery-staple\n",
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            "bank: 1234\nbank (new, after the incident): 12345\nGrandma's cookie recipe: 2 cups flour, 1 cup butter, 1 cup love,\nand a pinch of something she refuses to name.\n",
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            "wifi: pretty fly for a wifi\nemail: hunter2\ntwitter clone: hunter2\nbank: hunter2\nTwitter clone API token: pWCB9FtISBilgXOPyWdEcSXLHAEjwebPbDTdF12vDuUKeDTM\n\n(the boss said to store it somewhere safe, so here it is)\n",
        },
        {
          id: 4,
          public: false,
          expected_stdout:
            "spy friend's burner phone: 555-0199\ncode phrase: the eagle has landed on the wrong roof\nCaptain Shellbeard's treasure: buried under the third palm tree from the left\n",
        },
      ],
    },
  },
  "bot-hunter": {
    info: {
      id: 58,
      slug: "bot-hunter",
      title: "Bot Hunter",
      description: "Someone's hammering your API at 3 a.m. Unmask the bots. 🤖",
      difficulty: "hard",
      tags: ["logs", "text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        { id: 1, public: true, expected_stdout: "203.0.113.66" },
        {
          id: 2,
          public: true,
          expected_stdout: "10.0.0.10\n192.0.2.200\n203.0.113.9",
        },
        { id: 3, public: false, expected_stdout: "203.0.113.21" },
        {
          id: 4,
          public: false,
          expected_stdout: "198.51.100.7\n2001:db8:bad::b07",
        },
        {
          id: 5,
          public: false,
          expected_stdout: "2001:db8:cafe::1\n203.0.113.250",
        },
      ],
    },
  },
  "bulk-move": {
    info: {
      id: 6,
      slug: "bulk-move",
      title: "Bulk Move",
      description:
        "A scattered mess of log files? Gather them all into one place while leaving everything else untouched! 📂",
      difficulty: "easy",
      tags: ["files"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nhash_of() {\n  sha256sum "$1" 2>/dev/null | awk \'{print $1}\'\n}\n\n# Check 1 (15 pts): /home/logs directory exists\nc1_pass=false\nc1_msg="Directory /home/logs does not exist."\nif [ -d /home/logs ]; then\n  c1_pass=true\n  c1_msg="Directory /home/logs exists."\nelif [ -e /home/logs ]; then\n  c1_msg="/home/logs exists but is not a directory."\nfi\nadd_check "Directory /home/logs exists" "$c1_pass" 15 "$c1_msg"\n\n# Check 2 (40 pts): All 10 .log files moved into /home/logs/ with intact contents and no extra files\nc2_pass=false\nc2_msg="Directory /home/logs is missing."\nif [ "$c1_pass" = "true" ]; then\n  missing=0\n  corrupted=0\n  while IFS=\'|\' read -r name expected_hash; do\n    [ -n "$name" ] || continue\n    target="/home/logs/$name"\n    if [ ! -f "$target" ]; then\n      missing=$((missing + 1))\n    elif [ "$(hash_of "$target")" != "$expected_hash" ]; then\n      corrupted=$((corrupted + 1))\n    fi\n  done <<\'EOF\'\napp.log|370f0090023faab32ac3b5c0d4f192913567d3b65571c6459153b67de7d3aae8\nauth debug.log|ab00c84d69a3821365910bce339f94522bdc0c9264cca71d2c08373822b0c8d6\nboot.log|15b2a3e06ddf13b4ef2ed8050cf995e9232618d58ba731a103d37d63bca93391\ncrash.log|b6092a57ecea20c8a094a36b4a91f9a32dc94fdef6a8e555a6620f824a4c1d65\ndebug.log|18e747dd4daf1cebe44d95274eb2410a24dbf8220cde849cad1951c989e0f47f\ndebug_backup.log|dc6563f478abc109c36d4c56cba045150539aa5213dbd1644b4bf4108639d003\nerror.log|cc69ae70840f82199d977fd4f0d54108c349fcdf7d97722857d7b908e2344211\nkernel.log|e863fc1fabcdf671b116f089f035b6f8ce2520df2589725dfa701a39059948a9\noutput.log|8168c0a6efcf109c3739072d9aaad90820ed6a1ed5a5da2f9f33883b8814bdfc\nsession.log|136f73eeebd53d685296abcd3595ea19172c050e53c2a46ae4d9bbb45f646199\nEOF\n  logs_file_count=$(find /home/logs -type f 2>/dev/null | wc -l | tr -d \' \')\n  logs_subdir_count=$(find /home/logs -mindepth 1 -type d 2>/dev/null | wc -l | tr -d \' \')\n  if [ "$missing" -gt 0 ]; then\n    c2_msg="${missing} of 10 .log files are missing from /home/logs/ (check nested folders and filenames with spaces)."\n  elif [ "$corrupted" -gt 0 ]; then\n    c2_msg="${corrupted} .log file(s) in /home/logs/ have altered contents."\n  elif [ "$logs_file_count" -ne 10 ] || [ "$logs_subdir_count" -ne 0 ]; then\n    c2_msg="/home/logs/ contains unexpected extra files or subdirectories."\n  else\n    c2_pass=true\n    c2_msg="All 10 .log files are present directly inside /home/logs/ with exact original contents."\n  fi\nfi\nadd_check "All 10 .log files moved into /home/logs/ with intact contents" "$c2_pass" 40 "$c2_msg"\n\n# Check 3 (25 pts): No .log files remain outside /home/logs/\nc3_pass=false\nstray=$(find /home -type f -name \'*.log\' ! -path \'/home/logs/*\' 2>/dev/null || true)\nif [ -z "$stray" ]; then\n  c3_pass=true\n  c3_msg="No .log files remain outside /home/logs/."\nelse\n  stray_count=$(printf \'%s\\n\' "$stray" | wc -l | tr -d \' \')\n  c3_msg="${stray_count} .log file(s) still exist outside /home/logs/ (make sure you moved rather than copied)."\nfi\nadd_check "No .log files remain outside /home/logs/" "$c3_pass" 25 "$c3_msg"\n\n# Check 4 (20 pts): All non-.log files remain intact in their original locations\nc4_pass=false\nbad_kept=0\nwhile IFS=\'|\' read -r rel expected_hash; do\n  [ -n "$rel" ] || continue\n  target="/home/$rel"\n  if [ ! -f "$target" ] || [ "$(hash_of "$target")" != "$expected_hash" ]; then\n    bad_kept=$((bad_kept + 1))\n  fi\ndone <<\'EOF\'\nnotes.txt|12dad076939db66b8dd9c84e2f1735b4446c0d7901aed5926a4791580f604a46\nreport.pdf|f008fc957f8107fcad9e92fdbcde47ef6f5d7e151567c8873ae7ad6261777f01\nbackup/archive.zip|98bb7e9351470ede7c64a05c8688074d35aaba43f2a4cad3ec74fe1b70e09231\nservice/logger.txt|d7b4c5f9a5fa6237e813ed699fcce41c3b229e3f0314daee7e0564cde400d858\nservice/readme.txt|6a2e774939645ed249b50e30b4ada3bdaa56a7e20ba9728b672cb4e92481d4dd\nsystem/config.yaml|502c66a73be5974215bc93e510008a83142124a1a6477c7674e84400b98e647e\nuser/data.csv|e0af2be21679d859fa60c48fb33da4de8f26582b08fddc711059172ef378af37\nuser/notes.md|37c5300dffc9b8f25d503c5da0dcf390f93a20a189b3edd9ed54bd67ca63c925\nEOF\nif [ "$bad_kept" -eq 0 ]; then\n  c4_pass=true\n  c4_msg="All 8 non-.log files remain intact in their original locations."\nelse\n  c4_msg="${bad_kept} non-.log file(s) were moved, deleted, or modified."\nfi\nadd_check "All non-.log files remain untouched in their original locations" "$c4_pass" 20 "$c4_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "buried-treasure": {
    info: {
      id: 68,
      slug: "buried-treasure",
      title: "Buried Treasure",
      description:
        "Somewhere in Captain Shellbeard's horribly nested map lies gold. Lots of it. Probably. 🏴‍☠️",
      difficulty: "medium",
      tags: ["json"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        { id: 1, public: true, expected_stdout: "475" },
        { id: 2, public: true, expected_stdout: "5472" },
        { id: 3, public: false, expected_stdout: "1930" },
        { id: 4, public: false, expected_stdout: "515" },
        { id: 5, public: false, expected_stdout: "0" },
      ],
    },
  },
  "caesar-salad": {
    info: {
      id: 88,
      slug: "caesar-salad",
      title: "Caesar Salad",
      description:
        "A Caesar cipher with an unknown shift. Toss every key until the salad makes sense. 🥗",
      difficulty: "hard",
      tags: ["encoding", "scripting", "text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout:
            "To all kitchen staff:\nTonight we serve the special salad to the Roman ambassador.\nWash the lettuce. Grate the parmesan. Do not let anyone near the dressing.\nAnd above all, remember the most important ingredient:\nCROUTONS!\n",
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            "Kitchen inspection tomorrow at noon.\nHide the blowtorch. Label everything. Smile like you mean it.\nWhoever left anchovies in the dessert fridge: I know it was you, Kevin.\nCROUTONS!\n",
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            "Confidential: the secret dressing recipe.\nOlive oil, lemon, garlic, egg yolk, a whisper of anchovy.\nMy nephew Max insists I add a ROT13 password for extra security.\nHe says it is unbreakable. Here it is: PEBHGBAF!\nWhisk it like your career depends on it. It does.\nYours in lettuce,\nChef Julius\nCROUTONS!\n",
        },
        {
          id: 4,
          public: false,
          expected_stdout:
            'Order #1337 for table 12 (VIP, 4 guests):\n- 3x Caesar salad, extra parmesan\n- 1x "Caesar salad, but without the salad" (yes, really)\nTotal: $87.50 + tip. Deliver by 19:45, not 19:46!\nEt tu, sous-chef? Get it right this time: no raisins, no excuses...\nCROUTONS!\n',
        },
      ],
    },
  },
  "cat-out-loud": {
    info: {
      id: 2,
      slug: "cat-out-loud",
      title: "Read a File",
      description:
        "Bring the contents of notes.txt into your terminal view and save an exact transcript—no GUIs allowed! 🖥️",
      difficulty: "easy",
      tags: ["shell-basics", "files"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nhash_of() {\n  sha256sum "$1" 2>/dev/null | awk \'{print $1}\'\n}\n\nnotes="/home/notes.txt"\nout="/home/transcript.txt"\nexpected_hash="4b63e5e6733ec89a62332718510e73a9708af5dc6ced4083fef71e3eb156e6fe"\n\n# Check 1 (25 pts): /home/transcript.txt exists and is non-empty\nc1_pass=false\nc1_msg="File /home/transcript.txt does not exist. Try: cat notes.txt > transcript.txt"\nif [ -f "$out" ]; then\n  if [ -s "$out" ]; then\n    c1_pass=true\n    c1_msg="/home/transcript.txt exists and is non-empty."\n  else\n    c1_msg="/home/transcript.txt exists but is empty."\n  fi\nfi\nadd_check "File /home/transcript.txt exists and is non-empty" "$c1_pass" 25 "$c1_msg"\n\n# Check 2 (50 pts): /home/transcript.txt matches /home/notes.txt byte-for-byte\nc2_pass=false\nc2_msg="Create /home/transcript.txt before verifying its contents."\nif [ "$c1_pass" = "true" ]; then\n  got_hash=$(hash_of "$out")\n  if [ "$got_hash" = "$expected_hash" ]; then\n    c2_pass=true\n    c2_msg="/home/transcript.txt matches /home/notes.txt byte-for-byte."\n  else\n    got_text=$(cat "$out" 2>/dev/null || true)\n    if [ "$got_text" = "notes.txt" ] || [ "$got_text" = "/home/notes.txt" ]; then\n      c2_msg="/home/transcript.txt contains the filename instead of the file\'s contents (use cat, not echo)."\n    else\n      got_lines=$(wc -l < "$out" | tr -d \' \')\n      c2_msg="/home/transcript.txt differs from /home/notes.txt (got ${got_lines} lines; expected exact byte-for-byte match)."\n    fi\n  fi\nfi\nadd_check "/home/transcript.txt matches /home/notes.txt byte-for-byte" "$c2_pass" 50 "$c2_msg"\n\n# Check 3 (25 pts): Original /home/notes.txt remains untouched\nc3_pass=false\nc3_msg="Original file /home/notes.txt is missing or was modified (read it with cat instead of moving it)."\nif [ -f "$notes" ] && [ "$(hash_of "$notes")" = "$expected_hash" ]; then\n  c3_pass=true\n  c3_msg="Original /home/notes.txt remains completely intact."\nfi\nadd_check "Original /home/notes.txt remains intact" "$c3_pass" 25 "$c3_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "coffee-or-takeout": {
    info: {
      id: 30,
      slug: "coffee-or-takeout",
      title: "Coffee or Takeout",
      description:
        "Brew coffee only if the water boils. Otherwise, give up and order takeout. ☕",
      difficulty: "easy",
      tags: ["shell-basics", "scripting"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nhash_of() {\n  sha256sum "$1" 2>/dev/null | awk \'{print $1}\'\n}\n\n# Check 1 (25 pts): 01-monday (both boil and brew succeed — no takeout)\nc1_pass=false\nf1="/home/mornings/01-monday/result.txt"\nh1="b0bcb40626b1af4afc499844ce4aaad71cd1839e1499cf3ec2fc402d1551629d"\nif [ ! -f "$f1" ]; then\n  c1_msg="Missing /home/mornings/01-monday/result.txt."\nelif [ "$(hash_of "$f1")" = "$h1" ]; then\n  c1_pass=true\n  c1_msg="01-monday/result.txt recorded kettle + coffee with no takeout."\nelif grep -q "Ordering takeout" "$f1" 2>/dev/null; then\n  c1_msg="01-monday succeeded—do not print Ordering takeout 🍜 when both scripts succeed (use ||, not ;)."\nelse\n  c1_msg="01-monday/result.txt does not match expected output (make sure you group the chain with { ...; } > result.txt)."\nfi\nadd_check "01-monday: kettle & coffee succeed (no takeout)" "$c1_pass" 25 "$c1_msg"\n\n# Check 2 (25 pts): 02-tuesday (kettle fails — brew must NOT run, order takeout)\nc2_pass=false\nf2="/home/mornings/02-tuesday/result.txt"\nh2="2868cfb50b79111366e3d2a4a68331932de3d2527fcd44e42e0467395fb65d8e"\nif [ ! -f "$f2" ]; then\n  c2_msg="Missing /home/mornings/02-tuesday/result.txt."\nelif [ "$(hash_of "$f2")" = "$h2" ]; then\n  c2_pass=true\n  c2_msg="02-tuesday/result.txt skipped the coffee machine and ordered takeout."\nelif grep -q "COLD water" "$f2" 2>/dev/null; then\n  c2_msg="The Incident of Last Tuesday happened again! brew-coffee.sh ran on cold water—chain with && before ||."\nelse\n  c2_msg="02-tuesday/result.txt does not match expected output (kettle message followed by Ordering takeout 🍜)."\nfi\nadd_check "02-tuesday: kettle fails — skip coffee, order takeout" "$c2_pass" 25 "$c2_msg"\n\n# Check 3 (25 pts): 03-wednesday (kettle succeeds, brew fails — order takeout)\nc3_pass=false\nf3="/home/mornings/03-wednesday/result.txt"\nh3="cb3d122aa758f53187a79927248517fed3ee892ba67d0881cc41340aea8d7e13"\nif [ ! -f "$f3" ]; then\n  c3_msg="Missing /home/mornings/03-wednesday/result.txt."\nelif [ "$(hash_of "$f3")" = "$h3" ]; then\n  c3_pass=true\n  c3_msg="03-wednesday/result.txt captured kettle + coffee error + takeout fallback."\nelif ! grep -q "Ordering takeout 🍜" "$f3" 2>/dev/null; then\n  c3_msg="03-wednesday/result.txt is missing the \'Ordering takeout 🍜\' fallback when brew-coffee.sh fails."\nelse\n  c3_msg="03-wednesday/result.txt does not match expected output (include both scripts\' output plus Ordering takeout 🍜)."\nfi\nadd_check "03-wednesday: kettle succeeds, coffee fails — order takeout" "$c3_pass" 25 "$c3_msg"\n\n# Check 4 (25 pts): 04-thursday (multi-line success) AND all 8 original scripts remain intact\nc4_pass=false\nf4="/home/mornings/04-thursday/result.txt"\nh4="89cf677662c8a74c7d1e393c1d5fc25db72a897e586ebe1a544c2eeb13113db2"\nscripts_bad=0\nwhile IFS=\'|\' read -r rel exp; do\n  [ -n "$rel" ] || continue\n  if [ ! -f "/home/mornings/$rel" ] || [ "$(hash_of "/home/mornings/$rel")" != "$exp" ]; then\n    scripts_bad=$((scripts_bad + 1))\n  fi\ndone <<\'EOF\'\n01-monday/boil-water.sh|708649037f8451f5a9500c4f40137be4be3f477dfe65ae61c752504e87bd59f3\n01-monday/brew-coffee.sh|7fff078065f3f59d246f357514f84399b6b2e52098ff0865ffb0e22c2481ac25\n02-tuesday/boil-water.sh|ac7e3c6ca82a5a7975f9c57afb5dbd9b4031c21a913666a9c4a3394b0b63ccd5\n02-tuesday/brew-coffee.sh|073aa7f876b868e6571a6fbf0c80359f2463922906a42d17f4f95756e8e141b3\n03-wednesday/boil-water.sh|cb33122a42547adf1467cba3895e390461f1e32293955700fca4601379ed4432\n03-wednesday/brew-coffee.sh|1f1212fb81e06e2e71709f5266e4040f7f17ae930c039b32ca6474e5735da40f\n04-thursday/boil-water.sh|e7830ba625c0443fa0d82b97c4407758f356567e1dea1e79cece7e46cd08d98b\n04-thursday/brew-coffee.sh|918233cd01cdb3f47c26471968903663c2cc60e7d4109a0886a39da197fb0079\nEOF\n\nif [ "$scripts_bad" -gt 0 ]; then\n  c4_msg="${scripts_bad} original script(s) under /home/mornings/ were modified or removed."\nelif [ ! -f "$f4" ]; then\n  c4_msg="Missing /home/mornings/04-thursday/result.txt."\nelif [ "$(hash_of "$f4")" = "$h4" ]; then\n  c4_pass=true\n  c4_msg="04-thursday/result.txt matches multi-line success output and all 8 scripts remain intact."\nelse\n  c4_msg="04-thursday/result.txt does not match expected multi-line kettle + coffee output (no takeout)."\nfi\nadd_check "04-thursday multi-line success and original scripts intact" "$c4_pass" 25 "$c4_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "combine-json": {
    info: {
      id: 17,
      slug: "combine-json",
      title: "Combine multiple JSON files",
      description: "Combine a pie of product JSONs.",
      difficulty: "medium",
      tags: ["json", "files"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_fs: {
            "products/3.json":
              '{\n  "id": 3,\n  "title": "Annibale Colombo Bed",\n  "category": "furniture",\n  "price": 1899.99,\n  "description": "Luxury Italian bed with hand-crafted details.",\n  "rating": 4.9,\n  "stock": 5\n}\n',
            "products/product-1.json":
              '{\n  "id": 1,\n  "title": "Apple AirPods Max",\n  "category": "mobile-accessories",\n  "price": 549.99,\n  "description": "High-fidelity audio with Active Noise Cancellation.",\n  "rating": 4.8,\n  "stock": 35\n}\n',
            "products/product-2.json":
              '{\n  "id": 2,\n  "title": "Samsung Galaxy S21",\n  "category": "smartphones",\n  "price": 799.99,\n  "description": "Flagship smartphone with dynamic AMOLED display.",\n  "rating": 4.6,\n  "stock": 50\n}\n',
            "products.json":
              '[\n  {\n    "id": 1,\n    "title": "Apple AirPods Max",\n    "category": "mobile-accessories",\n    "price": 549.99,\n    "description": "High-fidelity audio with Active Noise Cancellation.",\n    "rating": 4.8,\n    "stock": 35\n  },\n  {\n    "id": 2,\n    "title": "Samsung Galaxy S21",\n    "category": "smartphones",\n    "price": 799.99,\n    "description": "Flagship smartphone with dynamic AMOLED display.",\n    "rating": 4.6,\n    "stock": 50\n  },\n  {\n    "id": 3,\n    "title": "Annibale Colombo Bed",\n    "category": "furniture",\n    "price": 1899.99,\n    "description": "Luxury Italian bed with hand-crafted details.",\n    "rating": 4.9,\n    "stock": 5\n  }\n]\n',
          },
        },
        {
          id: 2,
          public: true,
          expected_fs: {
            "products/1.json":
              '{\n  "id": 1,\n  "title": "Apple AirPods Max",\n  "category": "mobile-accessories",\n  "price": 549.99,\n  "description": "High-fidelity audio with Active Noise Cancellation.",\n  "rating": 4.8,\n  "stock": 35\n}\n',
            "products/2.json":
              '{\n  "id": 2,\n  "title": "Essence Mascara Lash Princess",\n  "category": "beauty",\n  "price": 4.99,\n  "description": "Dramatic volume and length for your lashes.",\n  "rating": 4.3,\n  "stock": 200\n}\n',
            "products/new/anvil.json":
              '{\n  "id": 5,\n  "title": "Executive Anvil",\n  "category": "tools",\n  "price": 119.99,\n  "description": "Sleeker than ACME\'s Classic Anvil, perfect for business travelers.",\n  "brand": "ACME",\n  "sku": "0446310786",\n  "rating": 4.4,\n  "stock": 15\n}\n',
            "products/new/game.json":
              '{\n  "id": 4,\n  "title": "Example Board Game",\n  "category": "toys-games",\n  "price": 29.99,\n  "description": "An exciting board game for 2-6 players.",\n  "brand": "GameBrand",\n  "material": ["Cardboard", "Plastic"],\n  "rating": 4.7,\n  "stock": 60\n}\n',
            "products/new/shirt.json":
              '{\n  "id": 3,\n  "title": "Men\'s Casual T-Shirt",\n  "category": "clothing",\n  "price": 19.99,\n  "description": "A comfortable t-shirt for men, made from 100% cotton.",\n  "brand": "FashionBrand",\n  "size": ["Small", "Medium", "Large", "XL"],\n  "color": ["Red", "Blue", "Black"],\n  "rating": 4.2,\n  "stock": 80\n}\n',
            "products.json":
              '[\n  {\n    "id": 1,\n    "title": "Apple AirPods Max",\n    "category": "mobile-accessories",\n    "price": 549.99,\n    "description": "High-fidelity audio with Active Noise Cancellation.",\n    "rating": 4.8,\n    "stock": 35\n  },\n  {\n    "id": 2,\n    "title": "Essence Mascara Lash Princess",\n    "category": "beauty",\n    "price": 4.99,\n    "description": "Dramatic volume and length for your lashes.",\n    "rating": 4.3,\n    "stock": 200\n  },\n  {\n    "id": 3,\n    "title": "Men\'s Casual T-Shirt",\n    "category": "clothing",\n    "price": 19.99,\n    "description": "A comfortable t-shirt for men, made from 100% cotton.",\n    "brand": "FashionBrand",\n    "size": [\n      "Small",\n      "Medium",\n      "Large",\n      "XL"\n    ],\n    "color": [\n      "Red",\n      "Blue",\n      "Black"\n    ],\n    "rating": 4.2,\n    "stock": 80\n  },\n  {\n    "id": 4,\n    "title": "Example Board Game",\n    "category": "toys-games",\n    "price": 29.99,\n    "description": "An exciting board game for 2-6 players.",\n    "brand": "GameBrand",\n    "material": [\n      "Cardboard",\n      "Plastic"\n    ],\n    "rating": 4.7,\n    "stock": 60\n  },\n  {\n    "id": 5,\n    "title": "Executive Anvil",\n    "category": "tools",\n    "price": 119.99,\n    "description": "Sleeker than ACME\'s Classic Anvil, perfect for business travelers.",\n    "brand": "ACME",\n    "sku": "0446310786",\n    "rating": 4.4,\n    "stock": 15\n  }\n]\n',
          },
        },
        {
          id: 3,
          public: false,
          expected_fs: {
            "products/gameboy.json":
              '{\n  "id": 9,\n  "title": "Gameboy Color - Green",\n  "category": "electronics",\n  "price": 35.0,\n  "description": "Classic portable gaming console in green.",\n  "brand": "Nintendo",\n  "rating": 4.8,\n  "stock": 12\n}\n',
            "products/prod_17.json":
              '{\n  "id": 17,\n  "title": "Ceramic Plant Pot",\n  "category": "home-decoration",\n  "price": 9.99,\n  "description": "Minimalist ceramic pot for small indoor plants.",\n  "brand": "GreenSpace",\n  "rating": 4.3,\n  "stock": 120\n}\n',
            "products/product10.json":
              '{\n  "id": 10,\n  "title": "Rank Improvement Stone",\n  "category": "novelty",\n  "price": 199.0,\n  "description": "The Rank Improvement Stone increases Google rankings by up to 47%.",\n  "brand": "Digital Commerce Partners",\n  "rating": 4.8,\n  "stock": 3\n}\n',
            "products/more products/13 and 14/13.json":
              '{\n  "id": 13,\n  "title": "Stainless Steel Water Bottle",\n  "category": "sports-accessories",\n  "price": 15.0,\n  "description": "Keeps your drinks cold for 24 hours or hot for 12.",\n  "brand": "HydroPeak",\n  "rating": 4.6,\n  "stock": 90\n}\n',
            "products/more products/13 and 14/14.json":
              '{\n  "id": 14,\n  "title": "Scented Soy Candle - Lavender",\n  "category": "home-decoration",\n  "price": 11.99,\n  "description": "Relaxing lavender scent in a reusable glass jar.",\n  "brand": "CalmLights",\n  "rating": 4.8,\n  "stock": 40\n}\n',
            "products/more products/12/product.json":
              '{\n  "id": 12,\n  "title": "Organic Avocado Oil",\n  "category": "groceries",\n  "price": 8.49,\n  "description": "Cold-pressed avocado oil for cooking and salads.",\n  "brand": "GreenHarvest",\n  "rating": 4.7,\n  "stock": 150\n}\n',
            "products/more products/11/product.json":
              '{\n  "id": 11,\n  "title": "Wireless Ergonomic Mouse",\n  "category": "electronics",\n  "price": 27.99,\n  "description": "A wireless mouse designed for comfortable all-day use.",\n  "brand": "ClickMaster",\n  "rating": 4.4,\n  "stock": 65\n}\n',
            "products/16/16.json":
              '{\n  "id": 16,\n  "title": "Men\'s Leather Wallet",\n  "category": "mens-accessories",\n  "price": 34.95,\n  "description": "Classic bi-fold wallet made from genuine leather.",\n  "brand": "UrbanGent",\n  "rating": 4.5,\n  "stock": 77\n}\n',
            "products/15/product.json":
              '{\n  "id": 15,\n  "title": "Bluetooth Shower Speaker",\n  "category": "mobile-accessories",\n  "price": 22.5,\n  "description": "Waterproof speaker with suction cup for shower karaoke.",\n  "brand": "SplashTunes",\n  "rating": 4.1,\n  "stock": 33\n}\n',
            "products.json":
              '[\n  {\n    "id": 9,\n    "title": "Gameboy Color - Green",\n    "category": "electronics",\n    "price": 35.0,\n    "description": "Classic portable gaming console in green.",\n    "brand": "Nintendo",\n    "rating": 4.8,\n    "stock": 12\n  },\n  {\n    "id": 10,\n    "title": "Rank Improvement Stone",\n    "category": "novelty",\n    "price": 199.0,\n    "description": "The Rank Improvement Stone increases Google rankings by up to 47%.",\n    "brand": "Digital Commerce Partners",\n    "rating": 4.8,\n    "stock": 3\n  },\n  {\n    "id": 11,\n    "title": "Wireless Ergonomic Mouse",\n    "category": "electronics",\n    "price": 27.99,\n    "description": "A wireless mouse designed for comfortable all-day use.",\n    "brand": "ClickMaster",\n    "rating": 4.4,\n    "stock": 65\n  },\n  {\n    "id": 12,\n    "title": "Organic Avocado Oil",\n    "category": "groceries",\n    "price": 8.49,\n    "description": "Cold-pressed avocado oil for cooking and salads.",\n    "brand": "GreenHarvest",\n    "rating": 4.7,\n    "stock": 150\n  },\n  {\n    "id": 13,\n    "title": "Stainless Steel Water Bottle",\n    "category": "sports-accessories",\n    "price": 15.0,\n    "description": "Keeps your drinks cold for 24 hours or hot for 12.",\n    "brand": "HydroPeak",\n    "rating": 4.6,\n    "stock": 90\n  },\n  {\n    "id": 14,\n    "title": "Scented Soy Candle - Lavender",\n    "category": "home-decoration",\n    "price": 11.99,\n    "description": "Relaxing lavender scent in a reusable glass jar.",\n    "brand": "CalmLights",\n    "rating": 4.8,\n    "stock": 40\n  },\n  {\n    "id": 15,\n    "title": "Bluetooth Shower Speaker",\n    "category": "mobile-accessories",\n    "price": 22.5,\n    "description": "Waterproof speaker with suction cup for shower karaoke.",\n    "brand": "SplashTunes",\n    "rating": 4.1,\n    "stock": 33\n  },\n  {\n    "id": 16,\n    "title": "Men\'s Leather Wallet",\n    "category": "mens-accessories",\n    "price": 34.95,\n    "description": "Classic bi-fold wallet made from genuine leather.",\n    "brand": "UrbanGent",\n    "rating": 4.5,\n    "stock": 77\n  },\n  {\n    "id": 17,\n    "title": "Ceramic Plant Pot",\n    "category": "home-decoration",\n    "price": 9.99,\n    "description": "Minimalist ceramic pot for small indoor plants.",\n    "brand": "GreenSpace",\n    "rating": 4.3,\n    "stock": 120\n  }\n]\n',
          },
        },
      ],
    },
  },
  "comma-chaos": {
    info: {
      id: 73,
      slug: "comma-chaos",
      title: "Comma Chaos",
      description:
        "Somebody put commas inside the CSV fields. Chaos ensues. 🌀",
      difficulty: "hard",
      tags: ["csv", "text-processing", "regex"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        { id: 1, public: true, expected_stdout: "3" },
        { id: 2, public: true, expected_stdout: "7" },
        { id: 3, public: false, expected_stdout: "3" },
        { id: 4, public: false, expected_stdout: "5" },
      ],
    },
  },
  "cookie-monster": {
    info: {
      id: 78,
      slug: "cookie-monster",
      title: "Cookie Monster",
      description:
        "The server hands you a cookie when you log in. Don't eat it; you'll need it. 🍪",
      difficulty: "medium",
      tags: ["http", "json"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout:
            "Welcome back, admin! You have 3 new followers and 0 new friends.",
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            "Welcome back, Cookie Monster! Today's metric: cookies per second.",
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            "Welcome back, Melon! You have 4,096 unread complaints from Legal.",
        },
        {
          id: 4,
          public: false,
          expected_stdout:
            "Welcome back, Grandma! Your recipe post went viral. Again.",
        },
      ],
    },
  },
  "count-files": {
    info: {
      id: 19,
      slug: "count-files",
      title: "Count Files",
      description:
        "Count every regular file (including hidden ones) inside workspace/ and save the total.",
      difficulty: "easy",
      tags: ["files", "text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nout="/home/file-count.txt"\nexpected_files=37\nvisible_only=29\ntotal_with_dirs=52\n\n# Check 1 (25 pts): Output file exists and contains a single integer\nc1_pass=false\nc1_msg="File /home/file-count.txt does not exist."\nrecorded=""\nif [ -f "$out" ]; then\n  non_empty=$(sed \'/^[[:space:]]*$/d\' "$out" 2>/dev/null || true)\n  line_count=0\n  if [ -n "$non_empty" ]; then\n    line_count=$(printf \'%s\\n\' "$non_empty" | wc -l | tr -d \' \')\n  fi\n  trimmed=$(printf \'%s\' "$non_empty" | tr -d \'[:space:]\')\n  if [ "$line_count" -eq 1 ] && printf \'%s\\n\' "$trimmed" | grep -Eq \'^[0-9]+$\'; then\n    recorded="$trimmed"\n    c1_pass=true\n    c1_msg="/home/file-count.txt exists and contains a valid integer (${recorded})."\n  elif [ -z "$non_empty" ]; then\n    c1_msg="/home/file-count.txt exists but is empty."\n  else\n    c1_msg="/home/file-count.txt must contain only a single integer (no filenames or extra lines)."\n  fi\nfi\nadd_check "Output file /home/file-count.txt contains a single integer" "$c1_pass" 25 "$c1_msg"\n\n# Check 2 (50 pts): Recorded count matches all 37 regular files (including hidden files)\nc2_pass=false\nc2_msg="Cannot verify file count until /home/file-count.txt contains a single integer."\nif [ "$c1_pass" = "true" ]; then\n  if [ "$recorded" -eq "$expected_files" ]; then\n    c2_pass=true\n    c2_msg="Recorded count (${recorded}) accurately matches all regular files under /home/workspace."\n  elif [ "$recorded" -eq "$visible_only" ]; then\n    c2_msg="Recorded count (${recorded}) only counts visible files; hidden files and files inside hidden directories must be counted too."\n  elif [ "$recorded" -eq "$total_with_dirs" ]; then\n    c2_msg="Recorded count (${recorded}) includes directories; count regular files only (use -type f)."\n  else\n    c2_msg="Recorded count (${recorded}) does not match the number of regular files under /home/workspace."\n  fi\nfi\nadd_check "Recorded count matches all regular files under /home/workspace" "$c2_pass" 50 "$c2_msg"\n\n# Check 3 (25 pts): Workspace directory remains intact\nc3_pass=false\nc3_msg="Directory /home/workspace is missing or was modified."\nif [ -d /home/workspace ]; then\n  ws_count=$(find /home/workspace -type f 2>/dev/null | wc -l | tr -d \' \')\n  if [ "$ws_count" -eq "$expected_files" ]; then\n    c3_pass=true\n    c3_msg="All files under /home/workspace remain intact."\n  else\n    c3_msg="/home/workspace was modified (expected ${expected_files} files on disk, found ${ws_count})."\n  fi\nfi\nadd_check "Files under /home/workspace remain intact" "$c3_pass" 25 "$c3_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "count-lines": {
    info: {
      id: 20,
      slug: "count-lines",
      title: "Count Lines",
      description: "Count the number of lines in a file",
      difficulty: "easy",
      tags: ["text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        { id: 1, public: true, expected_stdout: "3" },
        { id: 2, public: true, expected_stdout: "4" },
        { id: 3, public: false, expected_stdout: "1" },
        { id: 4, public: false, expected_stdout: "3" },
      ],
    },
  },
  "count-words": {
    info: {
      id: 21,
      slug: "count-words",
      title: "Count Words",
      description: "Count the number of words in a file.",
      difficulty: "easy",
      tags: ["text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        { id: 1, public: true, expected_stdout: "7" },
        { id: 2, public: true, expected_stdout: "3" },
        { id: 3, public: false, expected_stdout: "9" },
        { id: 4, public: false, expected_stdout: "0" },
        { id: 5, public: false, expected_stdout: "8" },
      ],
    },
  },
  "crew-manifest": {
    info: {
      id: 39,
      slug: "crew-manifest",
      title: "Crew Manifest",
      description:
        "Who's actually on this spaceship? Captain Shellbeard would like to know. 🚀",
      difficulty: "easy",
      tags: ["text-processing", "regex"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout: "Shellbeard\nRipley\nZorp\nPickles\nDave\n",
        },
        {
          id: 2,
          public: true,
          expected_stdout: "Shellbeard\nGlorbo\nNova\nBleep\nGary\nMx. Fizz\n",
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            "Shellbeard\nAnne Bonny\nUnit #7\nGlorbo\nSir Reginald Wobblesworth III\nGary\nThe Blob\nPickles\n",
        },
      ],
    },
  },
  "crime-scene": {
    info: {
      id: 56,
      slug: "crime-scene",
      title: "Crime Scene",
      description:
        "Every FATAL error has a backstory. Show the two lines before it. 🔍",
      difficulty: "easy",
      tags: ["logs", "regex"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout:
            "2026-11-14 03:00:37 WARN [disk] /var/log is 99% full\n2026-11-14 03:00:53 ERROR [logger] could not write to app.log\n2026-11-14 03:01:04 FATAL [disk] no space left on device",
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            '2026-11-14 02:58:27 WARN [disk] /var/log is 99% full\n2026-11-14 02:58:39 ERROR [logger] could not write to app.log\n2026-11-14 02:58:43 FATAL [disk] no space left on device\n--\n2026-11-14 03:05:14 INFO [auth] password reset requested for "grandma" from 203.0.113.66\n2026-11-14 03:05:30 WARN [auth] 400 password resets in 1 minute\n2026-11-14 03:05:32 FATAL [auth] rate limiter crashed: integer overflow',
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            '2026-11-14 02:55:30 INFO [auth] password reset requested for "grandma" from 203.0.113.66\n2026-11-14 02:55:35 WARN [auth] 400 password resets in 1 minute\n2026-11-14 02:55:51 FATAL [auth] rate limiter crashed: integer overflow\n2026-11-14 02:56:00 FATAL [storage] bucket deleted itself out of shame\n--\n2026-11-14 02:59:44 WARN [db] connection pool at 10/10\n2026-11-14 03:00:01 ERROR [db] timed out waiting for a free connection\n2026-11-14 03:00:12 FATAL [db] connection pool exhausted, shutting down\n2026-11-14 03:00:32 WARN [feed] heap at 61/64 MiB\n2026-11-14 03:00:33 FATAL [feed] out of memory\n--\n2026-11-14 03:03:19 INFO [deploy] the intern started a deploy (Friday, 16:58)\n2026-11-14 03:03:24 WARN [deploy] skipping tests to save time\n2026-11-14 03:03:26 FATAL [api] config.yaml not found\n2026-11-14 03:03:42 WARN [disk] /var/log is 99% full\n2026-11-14 03:04:05 ERROR [logger] could not write to app.log\n2026-11-14 03:04:08 FATAL [disk] no space left on device\n--\n2026-11-14 03:07:57 INFO [auth] password reset requested for "grandma" from 203.0.113.66\n2026-11-14 03:08:15 WARN [auth] 400 password resets in 1 minute\n2026-11-14 03:08:19 FATAL [auth] rate limiter crashed: integer overflow',
        },
        {
          id: 4,
          public: false,
          expected_stdout:
            "2026-11-14 02:54:11 FATAL [disk] no space left on device\n2026-11-14 02:54:25 WARN [auth] 400 password resets in 1 minute\n2026-11-14 02:54:48 FATAL [auth] rate limiter crashed: integer overflow\n--\n2026-11-14 02:57:51 INFO [cron] Captain Shellbeard's treasure-map backup started\n2026-11-14 02:57:54 ERROR [cron] backup is 4 TB, expected 4 MB\n2026-11-14 02:58:12 FATAL [storage] bucket deleted itself out of shame",
        },
        {
          id: 5,
          public: false,
          expected_stdout:
            '2026-11-14 02:56:47 INFO [search] "rocket" returned 6 results\n2026-11-14 02:57:07 DEBUG [scheduler] tick\n2026-11-14 02:57:11 INFO [games] Kevin won a round of Mortal Kombat in the break room: FATALITY\n--\n2026-11-14 03:02:08 INFO [cron] Captain Shellbeard\'s treasure-map backup started\n2026-11-14 03:02:30 ERROR [cron] backup is 4 TB, expected 4 MB\n2026-11-14 03:02:39 FATAL [storage] bucket deleted itself out of shame',
        },
      ],
    },
  },
  "csv-to-json": {
    info: {
      id: 22,
      slug: "csv-to-json",
      title: "CSV to JSON",
      description: "Extract a CSV column and convert it to JSON.",
      difficulty: "medium",
      tags: ["csv", "json", "text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout:
            '[\n  "john.doe@example.com",\n  "jane.smith@example.com",\n  "bob.jones@example.com",\n  "alice.brown@example.com",\n  "charlie.black@example.com"\n]',
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            '[\n  "harry.potter@example.com",\n  "hermione.granger@example.com",\n  "ron.weasley@example.com",\n  "draco.malfoy@example.com"\n]',
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            '[\n  "rocket.raccoon@example.com",\n  "groot@example.com",\n  "tony.stark@example.com",\n  "steve.rogers@example.com",\n  "natasha.romanoff@example.com"\n]',
        },
        {
          id: 4,
          public: false,
          expected_stdout:
            '[\n  "tester.one@example.com",\n  "tester.two@example.com"\n]',
        },
      ],
    },
  },
  "csv-to-json-2": {
    info: {
      id: 24,
      slug: "csv-to-json-2",
      title: "CSV to JSON 2",
      description:
        "Convert each row of a CSV file into a JSON object and output a JSON list.",
      difficulty: "hard",
      tags: ["csv", "json", "text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout:
            '[\n  {\n    "id": 1,\n    "email": "john.doe@example.com",\n    "name": "John Doe"\n  },\n  {\n    "id": 2,\n    "email": "jane.smith@example.com",\n    "name": "Jane Smith"\n  },\n  {\n    "id": 3,\n    "email": "bob.jones@example.com",\n    "name": "Bob Jones"\n  },\n  {\n    "id": 4,\n    "email": "alice.brown@example.com",\n    "name": "Alice Brown"\n  },\n  {\n    "id": 5,\n    "email": "charlie.black@example.com",\n    "name": "Charlie Black"\n  }\n]',
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            '[\n  {\n    "id": 101,\n    "email": "harry.potter@example.com",\n    "name": "Harry Potter"\n  },\n  {\n    "id": 102,\n    "email": "hermione.granger@example.com",\n    "name": "Hermione Granger"\n  },\n  {\n    "id": 103,\n    "email": "ron.weasley@example.com",\n    "name": "Ron Weasley"\n  },\n  {\n    "id": 104,\n    "email": "draco.malfoy@example.com",\n    "name": "Draco Malfoy"\n  }\n]',
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            '[\n  {\n    "id": 201,\n    "email": "rocket.raccoon@example.com",\n    "name": "Rocket Raccoon"\n  },\n  {\n    "id": 202,\n    "email": "groot@example.com",\n    "name": "Groot"\n  },\n  {\n    "id": 203,\n    "email": "tony.stark@example.com",\n    "name": "Tony Stark"\n  },\n  {\n    "id": 204,\n    "email": "steve.rogers@example.com",\n    "name": "Steve Rogers"\n  },\n  {\n    "id": 205,\n    "email": "natasha.romanoff@example.com",\n    "name": "Natasha Romanoff"\n  }\n]',
        },
        {
          id: 4,
          public: false,
          expected_stdout:
            '[\n  {\n    "id": 1,\n    "email": "tester.one@example.com",\n    "name": "Tester One"\n  },\n  {\n    "id": 2,\n    "email": "tester.two@example.com",\n    "name": "Tester Two"\n  }\n]',
        },
      ],
    },
  },
  "dear-diary": {
    info: {
      id: 26,
      slug: "dear-diary",
      title: "Dear Diary",
      description: "Your feelings deserve a file, not just a terminal. 📔",
      difficulty: "easy",
      tags: ["shell-basics", "files"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nhash_of() {\n  sha256sum "$1" 2>/dev/null | awk \'{print $1}\'\n}\n\ndiary="/home/diary.txt"\nexpected_hash="b493026d8b89ac105746fab492b91e13803b1fb701c0ee1069e8952f1c2315fd"\nold_hash="f8a27271eecbf6f30c50db061b045c1c5d354838f0f7251c25f15edc5aee2217"\ngrocery_hash="4785065c1a9cb3a844db8881892963b955855d3a392cf9bc72f2bc0280342637"\n\n# Check 1 (25 pts): /home/diary.txt exists and has been updated\nc1_pass=false\nc1_msg="File /home/diary.txt does not exist."\nif [ -f "$diary" ]; then\n  if [ ! -s "$diary" ]; then\n    c1_msg="/home/diary.txt exists but is empty."\n  elif [ "$(hash_of "$diary")" = "$old_hash" ]; then\n    c1_msg="/home/diary.txt still contains the untouched old Kevin poetry."\n  else\n    c1_pass=true\n    c1_msg="/home/diary.txt exists and has been updated."\n  fi\nfi\nadd_check "/home/diary.txt exists and was updated" "$c1_pass" 25 "$c1_msg"\n\n# Check 2 (50 pts): /home/diary.txt contains ONLY the exact entry (old poetry completely replaced)\nc2_pass=false\nc2_msg="Update /home/diary.txt with today\'s entry using >."\nif [ "$c1_pass" = "true" ]; then\n  if [ "$(hash_of "$diary")" = "$expected_hash" ]; then\n    c2_pass=true\n    c2_msg="/home/diary.txt contains only today\'s exact entry—the old poetry is gone forever."\n  elif grep -q "Kevin" "$diary" 2>/dev/null; then\n    c2_msg="Old Kevin poetry is still inside /home/diary.txt! Use single > (not >>) to overwrite the file completely."\n  else\n    line_count=$(wc -l < "$diary" | tr -d \' \')\n    c2_msg="/home/diary.txt does not match \\"Dear Diary, today I learned redirection.\\" (got ${line_count} line(s); check exact spelling, punctuation, and trailing newline)."\n  fi\nfi\nadd_check "/home/diary.txt matches today\'s entry byte-for-byte" "$c2_pass" 50 "$c2_msg"\n\n# Check 3 (25 pts): Sibling file /home/grocery-list.txt remains untouched\nc3_pass=false\nc3_msg="Sibling file /home/grocery-list.txt was modified or removed."\nif [ -f /home/grocery-list.txt ] && [ "$(hash_of /home/grocery-list.txt)" = "$grocery_hash" ]; then\n  c3_pass=true\n  c3_msg="Sibling file /home/grocery-list.txt remains completely intact."\nfi\nadd_check "Sibling file /home/grocery-list.txt remains untouched" "$c3_pass" 25 "$c3_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "delete-the-evidence": {
    info: {
      id: 80,
      slug: "delete-the-evidence",
      title: "Delete the Evidence",
      description:
        "Melon Usk posted something regrettable. Again. Make it disappear before Legal wakes up. 🗑️",
      difficulty: "medium",
      tags: ["http", "json"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        { id: 1, public: true, expected_stdout: "CASE-4471-CLOSED" },
        { id: 2, public: true, expected_stdout: "CASE-8812-CLOSED" },
        { id: 3, public: false, expected_stdout: "CASE-3090-CLOSED" },
        { id: 4, public: false, expected_stdout: "CASE-5127-CLOSED" },
      ],
    },
  },
  "disk-hog": {
    info: {
      id: 65,
      slug: "disk-hog",
      title: "Disk Hog",
      description:
        "The shared server is full again. Somebody is hoarding. Name and shame. 🐷",
      difficulty: "medium",
      tags: ["storage", "files"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        { id: 1, public: true, expected_stdout: "intern" },
        { id: 2, public: true, expected_stdout: "boss" },
        { id: 3, public: false, expected_stdout: "dave" },
        { id: 4, public: false, expected_stdout: "dave" },
      ],
    },
  },
  "does-it-spark-joy": {
    info: {
      id: 46,
      slug: "does-it-spark-joy",
      title: "Does It Spark Joy?",
      description:
        "Trailing whitespace does not spark joy. Thank it, and let it go. ✨",
      difficulty: "medium",
      tags: ["text-processing", "regex"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_fs: {
            "notes.md":
              "# Sprint notes\n\nWe shipped the dark mode.\nIt is very dark.\nPossibly too dark?\n\n## Action items\n\n- Find the light switch\n- Ask the intern why every line ends in spaces\n",
          },
        },
        {
          id: 2,
          public: true,
          expected_fs: {
            "notes.md":
              "# Retro\n\nWhat went well:\n- Nothing caught fire\n\nWhat went badly:\n- The intern's Enter key got stuck\n- The intern's Enter key got stuck\n\nWhat to try next:\n- A new keyboard\n",
          },
        },
        {
          id: 3,
          public: false,
          expected_fs: {
            "notes.md":
              "# Onboarding checklist\n\nStep 1: get a laptop\nStep 2: install an editor that trims whitespace\n    (seriously, please)\n\nStep 3:\tsay hi to everyone\n\nStep 4: do not touch the  production   database\n",
          },
        },
        {
          id: 4,
          public: false,
          expected_fs: {
            "notes.md":
              '\n# Meeting minutes\n\nAttendees: you, the intern, the boss\n\nThe boss asked why notes.md is 400 lines long.\n\tThe intern said "it sparks joy".\n\nThe boss did not look joyful.\n\n',
          },
        },
      ],
    },
  },
  "dont-overwrite-grandma": {
    info: {
      id: 27,
      slug: "dont-overwrite-grandma",
      title: "Don't Overwrite Grandma",
      description:
        "Add your secret ingredient to Grandma's recipe book. Do NOT lose her lasagna. 👵",
      difficulty: "easy",
      tags: ["shell-basics", "files"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nhash_of() {\n  sha256sum "$1" 2>/dev/null | awk \'{print $1}\'\n}\n\nrecipes="/home/recipes.txt"\norig_recipes_hash="e39b8ce9d289e69d7511232a28b74c36adbea3ce334d5f9af751a798cbe65ccf"\nexpected_recipes_hash="6d8412b7268da688a582b232c002ed0407d0826f7c256a0c64c28e1a46586a85"\nshopping_hash="c84fb4b07435a8fd866b67f2232d3a85322b52ee70ecf82f8d4657098cc59547"\nideas_hash="27c07c1454baf98ec78fd26968420645e345b80dfdfba2b5a7a0ce4b7928f27a"\n\n# Check 1 (25 pts): Grandma\'s original 32 lines remain intact at the start of /home/recipes.txt\nc1_pass=false\nc1_msg="File /home/recipes.txt does not exist."\nif [ -f "$recipes" ]; then\n  prefix_hash=$(head -n 32 "$recipes" 2>/dev/null | sha256sum | awk \'{print $1}\')\n  if [ "$prefix_hash" = "$orig_recipes_hash" ]; then\n    c1_pass=true\n    c1_msg="All 32 original lines of Grandma\'s recipe book remain intact in order."\n  elif [ "$(wc -l < "$recipes" | tr -d \' \')" -lt 32 ]; then\n    c1_msg="Grandma\'s recipes were overwritten! Use >> (append) instead of > (overwrite)."\n  else\n    c1_msg="The beginning of /home/recipes.txt changed—make sure you append to the end without modifying or prepending before Grandma\'s recipes."\n  fi\nfi\nadd_check "Grandma\'s original recipes remain intact at the top" "$c1_pass" 25 "$c1_msg"\n\n# Check 2 (25 pts): Last line of /home/recipes.txt is "- 1 pinch of shell magic"\nc2_pass=false\nc2_msg="File /home/recipes.txt is missing."\nif [ -f "$recipes" ]; then\n  last_line=$(tail -n 1 "$recipes" 2>/dev/null || true)\n  if [ "$last_line" = "- 1 pinch of shell magic" ]; then\n    c2_pass=true\n    c2_msg="Last line of /home/recipes.txt is \\"- 1 pinch of shell magic\\"."\n  else\n    c2_msg="Expected last line \\"- 1 pinch of shell magic\\", got \\"${last_line}\\"."\n  fi\nfi\nadd_check "Last line of /home/recipes.txt is the secret ingredient" "$c2_pass" 25 "$c2_msg"\n\n# Check 3 (30 pts): Entire /home/recipes.txt matches byte-for-byte\nc3_pass=false\nc3_msg="File /home/recipes.txt is missing."\nif [ -f "$recipes" ]; then\n  if [ "$(hash_of "$recipes")" = "$expected_recipes_hash" ]; then\n    c3_pass=true\n    c3_msg="/home/recipes.txt matches the expected 33-line recipe book byte-for-byte."\n  else\n    line_count=$(wc -l < "$recipes" | tr -d \' \')\n    if [ "$line_count" -gt 33 ]; then\n      c3_msg="/home/recipes.txt has ${line_count} lines instead of 33 (did you append the ingredient more than once?)."\n    else\n      c3_msg="/home/recipes.txt does not match byte-for-byte (check exact text and trailing newline)."\n    fi\n  fi\nfi\nadd_check "/home/recipes.txt matches expected content byte-for-byte" "$c3_pass" 30 "$c3_msg"\n\n# Check 4 (20 pts): Sibling files remain untouched\nc4_pass=false\nc4_msg="One or more sibling files (/home/shopping-list.txt, /home/secret-ingredient-ideas.txt) were modified or removed."\nif [ -f /home/shopping-list.txt ] && [ "$(hash_of /home/shopping-list.txt)" = "$shopping_hash" ] && \\\n   [ -f /home/secret-ingredient-ideas.txt ] && [ "$(hash_of /home/secret-ingredient-ideas.txt)" = "$ideas_hash" ]; then\n  c4_pass=true\n  c4_msg="Sibling files /home/shopping-list.txt and /home/secret-ingredient-ideas.txt remain untouched."\nfi\nadd_check "Sibling files remain untouched" "$c4_pass" 20 "$c4_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "double-trouble": {
    info: {
      id: 64,
      slug: "double-trouble",
      title: "Double Trouble",
      description:
        "You saved the same frog meme four times. Keep one, free the rest. 🐸",
      difficulty: "medium",
      tags: ["files", "storage", "text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_fs: {
            "memes/cat.jpg":
              "  /\\_/\\\n ( -.- )  i can haz free disk space?\n  > ^ <\n",
            "memes/doge.jpg":
              "     /\\_/\\\n    ( o.o )   wow\n     > ^ <        such duplicate\n    /     \\  very disk\n   (_______)          much space\n",
            "memes/frog (1).jpg":
              "    _    _\n   (o)--(o)\n  /.______.\\\n  \\________/\n ./        \\.\n( .        , )\n \\ \\_\\\\//_/ /\n  ~~  ~~  ~~\nit is wednesday my dudes\n",
          },
        },
        {
          id: 2,
          public: true,
          expected_fs: {
            "memes/cat-copy.jpg":
              "  /\\_/\\\n ( -.- )  i can haz free disk space?\n  > ^ <\n",
            "memes/distracted-boyfriend.jpg":
              "  (girlfriend)   (you)  -->  (a new\n      >:(        o_O          shell trick)\n",
            "memes/doge.jpg":
              "     /\\_/\\\n    ( o.o )   wow\n     > ^ <        such duplicate\n    /     \\  very disk\n   (_______)          much space\n",
            "memes/melon.jpg":
              ' .-"""""-.\n/  o   o  \\   "Just reinvented memes. Again."\n|    ^    |          - Melon Usk\n \\  \'-\'  /\n  \'-----\'\n',
            "memes/stonks (1).jpg":
              "          /\n         /\n    /\\  /\n   /  \\/   STONKS\n  /\n /\n",
          },
        },
        {
          id: 3,
          public: false,
          expected_fs: {
            "memes/Frog.jpg":
              "    _    _\n   (o)--(o)\n  /.______.\\\n  \\________/\n ./        \\.\n( .        , )\n \\ \\_\\\\//_/ /\n  ~~  ~~  ~~\nit is wednesday my dudes\n",
            "memes/cat.jpg":
              "  /\\_/\\\n ( -.- )  i can haz free disk space?\n  > ^ <\n",
            "memes/doge-no-newline.jpg":
              "     /\\_/\\\n    ( o.o )   wow\n     > ^ <        such duplicate\n    /     \\  very disk\n   (_______)          much space",
            "memes/doge.jpg":
              "     /\\_/\\\n    ( o.o )   wow\n     > ^ <        such duplicate\n    /     \\  very disk\n   (_______)          much space\n",
            "memes/frog-2.jpg":
              "    _    _\n   (-)--(-)\n  /.______.\\\n  \\___/\\___/\n ./        \\.\n( .        , )\n \\ \\_\\\\//_/ /\n  ~~  ~~  ~~\nfeels bad man\n",
            "memes/stonks-2.jpg":
              " \\\n  \\\n   \\  /\\\n    \\/  \\   NOT STONKS\n         \\\n          \\\n",
            "memes/stonks.jpg":
              "          /\n         /\n    /\\  /\n   /  \\/   STONKS\n  /\n /\n",
          },
        },
        {
          id: 4,
          public: false,
          expected_fs: {
            "memes/Copy of frog.jpg":
              "    _    _\n   (o)--(o)\n  /.______.\\\n  \\________/\n ./        \\.\n( .        , )\n \\ \\_\\\\//_/ /\n  ~~  ~~  ~~\nit is wednesday my dudes\n",
            "memes/doge.jpg":
              "     /\\_/\\\n    ( o.o )   wow\n     > ^ <        such duplicate\n    /     \\  very disk\n   (_______)          much space\n",
            "memes/melon usk final FINAL.jpg":
              ' .-"""""-.\n/  o   o  \\   "Just reinvented memes. Again."\n|    ^    |          - Melon Usk\n \\  \'-\'  /\n  \'-----\'\n',
            "memes/not stonks.jpg":
              " \\\n  \\\n   \\  /\\\n    \\/  \\   NOT STONKS\n         \\\n          \\\n",
            "memes/sad frog.jpg":
              "    _    _\n   (-)--(-)\n  /.______.\\\n  \\___/\\___/\n ./        \\.\n( .        , )\n \\ \\_\\\\//_/ /\n  ~~  ~~  ~~\nfeels bad man\n",
            "memes/stonks.jpg":
              "          /\n         /\n    /\\  /\n   /  \\/   STONKS\n  /\n /\n",
          },
        },
      ],
    },
  },
  "env-to-json": {
    info: {
      id: 69,
      slug: "env-to-json",
      title: "Env to JSON",
      description:
        "The shiny new deploy tool only speaks JSON. Your .env file only speaks .env. Time to translate. 🔁",
      difficulty: "medium",
      tags: ["json", "text-processing", "regex"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout:
            '{\n  "APP_NAME": "Chirp",\n  "PORT": "4000",\n  "CEO": "Melon Usk",\n  "MAX_POST_LENGTH": "280",\n  "EDIT_BUTTON_ENABLED": "false"\n}',
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            '{\n  "APP_NAME": "Chirp",\n  "PORT": "4000",\n  "LOG_LEVEL": "debug",\n  "DB_HOST": "db.internal",\n  "DB_PORT": "5432",\n  "DB_USER": "melon",\n  "EDIT_BUTTON_ENABLED": "false",\n  "BLUE_CHECKMARK_PRICE": "8"\n}',
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            '{\n  "APP_NAME": "Chirp",\n  "APP_ENV": "production",\n  "PORT": "4000",\n  "HOST": "0.0.0.0",\n  "PUBLIC_URL": "https://chirp.dev/?ref=deploy&utm_source=env",\n  "LOG_LEVEL": "warn",\n  "LOG_FORMAT": "json",\n  "DATABASE_URL": "postgres://melon:hunter2@db.internal:5432/chirp?sslmode=require&x=1",\n  "DB_POOL_MIN": "2",\n  "DB_POOL_MAX": "20",\n  "DB_STATEMENT_TIMEOUT_MS": "5000",\n  "REDIS_URL": "redis://cache.internal:6379/0",\n  "CACHE_TTL_SECONDS": "300",\n  "JWT_SECRET": "c2hlbGxiZWFyZCB3YXMgaGVyZQ==",\n  "SESSION_SECRET": "dG90YWxseS1yYW5kb20=",\n  "API_SIGNING_KEY": "a=b=c==",\n  "BEARER_TOKEN": "pWCB9FtISBilgXOPyWdEcSXLHAEjwebPbDTdF12vDuUKeDTM",\n  "BRAND_COLOR": "#1da1f2",\n  "ACCENT_COLOR": "#ff00ff",\n  "TAGLINE": "Say it in 280 characters, or pay 8 dollars for 281",\n  "CEO": "Melon Usk",\n  "SUPPORT_EMAIL": "help+chirp@chirp.dev",\n  "MAX_POST_LENGTH": "280",\n  "MAX_POST_LENGTH_PREMIUM": "281",\n  "RATE_LIMIT": "100/min",\n  "UPLOAD_MAX_MB": "8",\n  "EDIT_BUTTON_ENABLED": "false",\n  "DARK_MODE_ENABLED": "true",\n  "TIMELINE_ALGORITHM": "chronological-ish",\n  "BLUE_CHECKMARK_PRICE": "8",\n  "FEATURE_X": "is_this=a=good_idea?",\n  "SMTP_HOST": "smtp.chirp.dev",\n  "SMTP_PORT": "587",\n  "SMTP_FROM": "Chirp <noreply@chirp.dev>",\n  "METRICS_PORT": "9100",\n  "SENTRY_DSN": "https://abc123@sentry.chirp.dev/42",\n  "HEALTHCHECK_PATH": "/healthz?verbose=1"\n}',
        },
        {
          id: 4,
          public: false,
          expected_stdout:
            '{\n  "APP_NAME": "Chirp (staging)",\n  "PORT": "4001",\n  "EMPTY": "",\n  "SENTRY_DSN": "",\n  "LEGACY_MODE": "",\n  "LOG_LEVEL": "debug",\n  "QUERY_STRING": "a=1&b=&c==",\n  "GREETING": "Hello, world! # this is not a comment, it\'s part of the value",\n  "MOTTO": "\\"move fast and break prod\\"",\n  "NICKNAME": "\'Kev\'",\n  "INDENTED": "   three spaces, on purpose",\n  "TRAILING_EQUALS": "wait==",\n  "CSRF_TOKEN": "Y2hpcnBjaGlycA="\n}',
        },
      ],
    },
  },
  "exit-stage-left": {
    info: {
      id: 34,
      slug: "exit-stage-left",
      title: "Exit Stage Left",
      description:
        "The CI pipeline can't read. Run every check script, capture its exit code, and build the status report. 🚦",
      difficulty: "easy",
      tags: ["shell-basics", "scripting"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nhash_of() {\n  sha256sum "$1" 2>/dev/null | awk \'{print $1}\'\n}\n\nout="/home/exit-codes.txt"\nexpected_hash="a4fffb3f4f2baedf44c88107f06654c3bccf376754c8c8214832d1234674bfa9"\n\n# Check 1 (20 pts): /home/exit-codes.txt exists and has exactly 5 lines\nc1_pass=false\nc1_msg="File /home/exit-codes.txt does not exist."\nif [ -f "$out" ]; then\n  lines=$(wc -l < "$out" | tr -d \' \')\n  if [ "$lines" -eq 5 ]; then\n    c1_pass=true\n    c1_msg="/home/exit-codes.txt exists and has 5 check lines."\n  else\n    c1_msg="/home/exit-codes.txt has ${lines} line(s); expected 5 (silence each check script with >/dev/null 2>&1 so its output doesn\'t leak into the report)."\n  fi\nfi\nadd_check "/home/exit-codes.txt exists with 5 lines" "$c1_pass" 20 "$c1_msg"\n\n# Check 2 (30 pts): All 5 exact exit codes (0, 1, 0, 2, 42) are captured accurately\nc2_pass=false\nc2_msg="Create /home/exit-codes.txt first."\nif [ -f "$out" ] && [ -s "$out" ]; then\n  got_codes=$(awk \'{print $1 ":" $2}\' "$out" 2>/dev/null | tr \'\\n\' \' \')\n  exp_codes="01-lint.sh:0 02-unit-tests.sh:1 03-security-scan.sh:0 04-build.sh:2 05-smoke-test.sh:42 "\n  if [ "$got_codes" = "$exp_codes" ]; then\n    c2_pass=true\n    c2_msg="All 5 script names and exact exit codes (0, 1, 0, 2, 42) are recorded accurately."\n  elif grep -q "02-unit-tests.sh 0" "$out" 2>/dev/null; then\n    c2_msg="Exit codes were recorded as 0! Capture code=\\$? IMMEDIATELY after running the script, before calling basename or any other command."\n  else\n    c2_msg="Script names or exit codes in /home/exit-codes.txt do not match expected values (0, 1, 0, 2, 42)."\n  fi\nfi\nadd_check "All 5 scripts\' exact exit codes captured via \\$?" "$c2_pass" 30 "$c2_msg"\n\n# Check 3 (35 pts): Exact PASS/FAIL classification and byte-for-byte match\nc3_pass=false\nc3_msg="Create /home/exit-codes.txt first."\nif [ -f "$out" ] && [ -s "$out" ]; then\n  if [ "$(hash_of "$out")" = "$expected_hash" ]; then\n    c3_pass=true\n    c3_msg="/home/exit-codes.txt matches expected \'<script> <code> <PASS|FAIL>\' report byte-for-byte."\n  elif grep -qE \'04-build\\.sh 2 PASS|05-smoke-test\\.sh 42 PASS\' "$out" 2>/dev/null; then\n    c3_msg="Non-zero exit codes 2 and 42 must be marked FAIL, not PASS (check [ \\"\\$code\\" -eq 0 ], not [ \\"\\$code\\" -eq 1 ])."\n  else\n    c3_msg="/home/exit-codes.txt format does not match \'<basename> <code> <PASS|FAIL>\' byte-for-byte."\n  fi\nfi\nadd_check "PASS/FAIL classification matches byte-for-byte" "$c3_pass" 35 "$c3_msg"\n\n# Check 4 (15 pts): All 5 check scripts in /home/checks/ remain untouched\nc4_pass=false\nchk_bad=0\nwhile IFS=\'|\' read -r rel exp; do\n  [ -n "$rel" ] || continue\n  if [ ! -f "/home/checks/$rel" ] || [ "$(hash_of "/home/checks/$rel")" != "$exp" ]; then\n    chk_bad=$((chk_bad + 1))\n  fi\ndone <<\'EOF\'\n01-lint.sh|d08a30d70955ca99f40f18e7a5f4c574326621f39c5ac9d5af4e76918e36134d\n02-unit-tests.sh|ab90dc912d4030feb68338b4f5f9e1ba2b9e1bf9a262bbe09fd349aaa5e40182\n03-security-scan.sh|acff1dd4c9da1442283d7a12073881ad0060662e309409ad4b6a06b419c00685\n04-build.sh|15086398a7e000d9722fcfe8f3e967956fbdb40d27c1db3a8b1a75adf40d753f\n05-smoke-test.sh|ce66b8f1a04ff0da40b5ee845a5522bf360b291d01c06175edc0e3315d21cbc3\nEOF\nif [ "$chk_bad" -eq 0 ]; then\n  c4_pass=true\n  c4_msg="All 5 CI scripts in /home/checks/ remain completely intact."\nelse\n  c4_msg="${chk_bad} script(s) in /home/checks/ were modified or removed."\nfi\nadd_check "All 5 scripts in /home/checks/ remain untouched" "$c4_pass" 15 "$c4_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "filter-logs": {
    info: {
      id: 18,
      slug: "filter-logs",
      title: "Filter JSON Logs",
      description: "Extract authentication failures from JSON logs.",
      difficulty: "easy",
      tags: ["json", "logs"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout:
            '{"timestamp":"2025-05-16T13:00:03Z","service":"authentication","level":"warning","info":{"message":"Suspicious login location","ip":"10.0.0.2"}}\n{"timestamp":"2025-05-16T13:00:07Z","service":"authentication","level":"error","info":"JWT validation failed: invalid signature"}',
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            '{"timestamp":"2025-05-16T14:10:10Z","service":"authentication","level":"warning","info":{"message":"Password attempt limit reached"}}\n{"timestamp":"2025-05-16T14:10:12Z","service":"authentication","level":"error","info":"Account locked due to suspicious activity"}\n{"timestamp":"2025-05-16T14:10:20Z","service":"authentication","level":"warning","info":{"ip":"192.168.1.1","message":"Multiple failed logins"}}',
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            '{"timestamp":"2025-05-16T16:20:00Z","service":"authentication","level":"error","info":{"error_code":401,"message":"Unauthorized access"}}\n{"timestamp":"2025-05-16T16:20:05Z","service":"authentication","level":"warning","info":"Session expired"}\n{"timestamp":"2025-05-16T16:20:20Z","service":"authentication","level":"warning","info":{"ip":"10.10.10.10","message":"Unusual device detected"}}',
        },
        {
          id: 4,
          public: false,
          expected_stdout:
            '{"timestamp":"2025-05-16T10:00:03Z","service":"authentication","level":"warning","info":{"message":"Suspicious login location","ip":"10.0.0.2"}}\n{"timestamp":"2025-05-16T10:00:07Z","service":"authentication","level":"error","info":"JWT validation failed: invalid signature"}\n{"timestamp":"2025-05-16T10:01:10Z","service":"authentication","level":"warning","info":{"message":"Password attempt limit reached"}}\n{"timestamp":"2025-05-16T10:01:12Z","service":"authentication","level":"error","info":"Account locked due to suspicious activity"}\n{"timestamp":"2025-05-16T10:01:20Z","service":"authentication","level":"warning","info":{"ip":"192.168.1.1","message":"Multiple failed logins"}}\n{"timestamp":"2025-05-16T10:03:00Z","service":"authentication","level":"error","info":{"error_code":401,"message":"Unauthorized access"}}\n{"timestamp":"2025-05-16T10:03:05Z","service":"authentication","level":"warning","info":"Session expired"}\n{"timestamp":"2025-05-16T10:03:20Z","service":"authentication","level":"warning","info":{"ip":"10.10.10.10","message":"Unusual device detected"}}\n{"timestamp":"2025-05-16T10:04:00Z","service":"authentication","level":"error","info":"JWT validation failed: expired token"}\n{"timestamp":"2025-05-16T10:04:05Z","service":"authentication","level":"warning","info":{"message":"Rate limit exceeded","ip":"203.0.113.42"}}\n{"timestamp":"2025-05-16T10:04:20Z","service":"authentication","level":"error","info":{"message":"Database unavailable during login"}}\n{"timestamp":"2025-05-16T10:04:25Z","service":"authentication","level":"warning","info":"Token refresh failed"}\n{"timestamp":"2025-05-16T10:04:35Z","service":"authentication","level":"error","info":"Unexpected null in credentials"}\n{"timestamp":"2025-05-16T10:04:40Z","service":"authentication","level":"warning","info":{"message":"User session hijack attempt"}}\n{"timestamp":"2025-05-16T10:04:55Z","service":"authentication","level":"error","info":{"message":"LDAP server unreachable"}}\n{"timestamp":"2025-05-16T10:05:00Z","service":"authentication","level":"warning","info":"Unusual login time"}\n{"timestamp":"2025-05-16T10:05:05Z","service":"authentication","level":"error","info":"Session store write failed"}\n{"timestamp":"2025-05-16T10:05:15Z","service":"authentication","level":"warning","info":{"message":"Deprecated auth method used"}}\n{"timestamp":"2025-05-16T10:05:20Z","service":"authentication","level":"error","info":"Token signature mismatch"}\n{"timestamp":"2025-05-16T10:05:25Z","service":"authentication","level":"warning","info":"Failed login from blacklisted IP"}\n{"timestamp":"2025-05-16T10:05:30Z","service":"authentication","level":"error","info":{"message":"Redis cache unavailable"}}\n{"timestamp":"2025-05-16T10:05:40Z","service":"authentication","level":"warning","info":"User account flagged for review"}\n{"timestamp":"2025-05-16T10:05:45Z","service":"authentication","level":"error","info":"OAuth handshake failed"}\n{"timestamp":"2025-05-16T10:05:55Z","service":"authentication","level":"warning","info":{"message":"Multiple accounts linked to same email"}}\n{"timestamp":"2025-05-16T10:06:00Z","service":"authentication","level":"error","info":"Invalid MFA code"}\n{"timestamp":"2025-05-16T10:06:05Z","service":"authentication","level":"warning","info":"Unverified device login attempt"}\n{"timestamp":"2025-05-16T10:06:10Z","service":"authentication","level":"error","info":{"message":"User data corruption detected"}}\n{"timestamp":"2025-05-16T10:06:15Z","service":"authentication","level":"warning","info":"Legacy API token used"}\n{"timestamp":"2025-05-16T10:06:20Z","service":"authentication","level":"error","info":"Password hash mismatch"}\n{"timestamp":"2025-05-16T10:06:25Z","service":"authentication","level":"warning","info":{"message":"Login from TOR network"}}',
        },
      ],
    },
  },
  "find-that-file": {
    info: {
      id: 3,
      slug: "find-that-file",
      title: "Find That File",
      description:
        "Hunt down every target.txt file in the workspace and save their sorted paths—no more guessing where they're hiding! 🔍",
      difficulty: "easy",
      tags: ["files"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nout="/home/found.txt"\nexpected=$(cat <<\'EOF\'\nworkspace/backups/old/target.txt\nworkspace/configs/target.txt\nworkspace/docs/project/target.txt\nworkspace/logs/old_logs/target.txt\nworkspace/media/target.txt\nworkspace/research/old drafts/target.txt\nworkspace/target.txt\nEOF\n)\n\n# Check 1 (20 pts): Output file exists and is non-empty\nc1_pass=false\nc1_msg="File /home/found.txt does not exist."\nraw_lines=""\nif [ -f "$out" ]; then\n  raw_lines=$(sed \'/^[[:space:]]*$/d\' "$out" 2>/dev/null || true)\n  if [ -n "$raw_lines" ]; then\n    c1_pass=true\n    c1_msg="/home/found.txt exists and is non-empty."\n  else\n    c1_msg="/home/found.txt exists but is empty."\n  fi\nfi\nadd_check "Output file /home/found.txt exists and is non-empty" "$c1_pass" 20 "$c1_msg"\n\nnormalized=""\nif [ "$c1_pass" = "true" ]; then\n  normalized=$(printf \'%s\\n\' "$raw_lines" | sed -e \'s|^/home/||\' -e \'s|^\\./||\')\nfi\n\n# Check 2 (35 pts): All 7 target.txt files are listed\nc2_pass=false\nc2_msg="Missing one or more target.txt paths in /home/found.txt."\nif [ "$c1_pass" = "true" ]; then\n  missing=0\n  while IFS= read -r exp_path; do\n    if ! printf \'%s\\n\' "$normalized" | grep -Fxq -- "$exp_path"; then\n      missing=$((missing + 1))\n    fi\n  done <<EOF\n$expected\nEOF\n  if [ "$missing" -eq 0 ]; then\n    c2_pass=true\n    c2_msg="All 7 target.txt files under /home/workspace are listed."\n  else\n    c2_msg="Missing ${missing} of 7 expected target.txt paths (use paths under workspace/ or /home/workspace/)."\n  fi\nfi\nadd_check "All 7 target.txt files under /home/workspace are listed" "$c2_pass" 35 "$c2_msg"\n\n# Check 3 (25 pts): No non-target files or duplicates included\nc3_pass=false\nc3_msg="Cannot validate entries until /home/found.txt is non-empty."\nif [ "$c1_pass" = "true" ]; then\n  line_count=$(printf \'%s\\n\' "$normalized" | wc -l | tr -d \' \')\n  sorted_unique=$(printf \'%s\\n\' "$normalized" | LC_ALL=C sort -u)\n  unique_count=$(printf \'%s\\n\' "$sorted_unique" | wc -l | tr -d \' \')\n  extras=0\n  while IFS= read -r got_path; do\n    if ! printf \'%s\\n\' "$expected" | grep -Fxq -- "$got_path"; then\n      extras=$((extras + 1))\n    fi\n  done <<EOF\n$sorted_unique\nEOF\n  if [ "$extras" -gt 0 ]; then\n    c3_msg="/home/found.txt includes ${extras} unexpected or non-target path(s)."\n  elif [ "$line_count" -ne "$unique_count" ]; then\n    c3_msg="/home/found.txt contains duplicate path entries."\n  else\n    c3_pass=true\n    c3_msg="Only exact target.txt matches are listed with no duplicates."\n  fi\nfi\nadd_check "No non-target files or duplicate paths included" "$c3_pass" 25 "$c3_msg"\n\n# Check 4 (20 pts): Paths are sorted alphabetically\nc4_pass=false\nc4_msg="Cannot check sort order until /home/found.txt is non-empty."\nif [ "$c1_pass" = "true" ]; then\n  sorted_raw=$(printf \'%s\\n\' "$raw_lines" | LC_ALL=C sort)\n  if [ "$raw_lines" = "$sorted_raw" ] && [ "$c2_pass" = "true" ] && [ "$c3_pass" = "true" ]; then\n    c4_pass=true\n    c4_msg="Paths in /home/found.txt are sorted in alphabetical order."\n  elif [ "$raw_lines" != "$sorted_raw" ]; then\n    c4_msg="Paths in /home/found.txt are not sorted alphabetically (pipe through sort)."\n  else\n    c4_msg="Sort order check requires the exact set of 7 target.txt paths."\n  fi\nfi\nadd_check "Paths in /home/found.txt are sorted alphabetically" "$c4_pass" 20 "$c4_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "five-hundred-reasons": {
    info: {
      id: 54,
      slug: "five-hundred-reasons",
      title: "Five Hundred Reasons",
      description:
        "Something keeps throwing 500s. Find the guilty endpoint. 🔥",
      difficulty: "medium",
      tags: ["logs", "text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        { id: 1, public: true, expected_stdout: "/api/feed" },
        { id: 2, public: true, expected_stdout: "/api/notifications" },
        { id: 3, public: false, expected_stdout: "/api/search" },
        { id: 4, public: false, expected_stdout: "/api/hot-takes" },
        { id: 5, public: false, expected_stdout: "/api/upload" },
      ],
    },
  },
  "fix-the-typo": {
    info: {
      id: 79,
      slug: "fix-the-typo",
      title: "Fix the Typo",
      description:
        "You posted a typo. Your boss follows you. Fix it before he wakes up. ✏️",
      difficulty: "medium",
      tags: ["http", "json"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        { id: 1, public: true, expected_stdout: "2-39c91a50" },
        { id: 2, public: true, expected_stdout: "4-376c630c" },
        { id: 3, public: false, expected_stdout: "3-581cf1e6" },
        { id: 4, public: false, expected_stdout: "6-98a45b79" },
      ],
    },
  },
  "flaky-or-not": {
    info: {
      id: 25,
      slug: "flaky-or-not",
      title: "Flaky or Not",
      description:
        "Retry a wildly unreliable script until it finally flies, and save the token it returns!",
      difficulty: "easy",
      tags: ["shell-basics", "scripting"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nhash_of() {\n  sha256sum "$1" 2>/dev/null | awk \'{print $1}\'\n}\n\nout="/home/result.txt"\nscript="/home/flaky.sh"\nstate="/var/tmp/.flaky-attempts"\nexpected_out_hash="fffca6bea8fc7ce374c8ddac8ba8bf743e18fc7cd157d531d0703f448687ec11"\nscript_hash="f93ea1359d27653c70098fd5534f303a259d7c2c750b17c5758a6d1f980e102a"\n\n# Check 1 (25 pts): /home/flaky.sh was retried until it succeeded (>= 6 attempts)\nc1_pass=false\nattempts=0\nif [ -f "$state" ]; then\n  attempts=$(cat "$state" 2>/dev/null | tr -cd \'0-9\')\n  [ -n "$attempts" ] || attempts=0\nfi\nif [ "$attempts" -ge 6 ]; then\n  c1_pass=true\n  c1_msg="/home/flaky.sh was retried until it succeeded (${attempts} invocation(s))."\nelif [ "$attempts" -gt 0 ]; then\n  c1_msg="/home/flaky.sh was only invoked ${attempts} time(s); keep retrying in a loop until it exits with status 0."\nelse\n  c1_msg="/home/flaky.sh has not been executed yet—run it in a retry loop until it exits with status 0."\nfi\nadd_check "/home/flaky.sh was retried until exit status 0" "$c1_pass" 25 "$c1_msg"\n\n# Check 2 (20 pts): /home/result.txt exists and is non-empty\nc2_pass=false\nc2_msg="File /home/result.txt does not exist."\nif [ -f "$out" ]; then\n  if [ -s "$out" ]; then\n    c2_pass=true\n    c2_msg="/home/result.txt exists and is non-empty."\n  else\n    c2_msg="/home/result.txt exists but is empty."\n  fi\nfi\nadd_check "Output file /home/result.txt exists and is non-empty" "$c2_pass" 20 "$c2_msg"\n\n# Check 3 (40 pts): /home/result.txt contains ONLY the clean success token (no error/debug noise)\nc3_pass=false\nc3_msg="Create /home/result.txt by retrying ./flaky.sh first."\nif [ "$c2_pass" = "true" ]; then\n  if [ "$(hash_of "$out")" = "$expected_out_hash" ]; then\n    c3_pass=true\n    c3_msg="/home/result.txt contains the exact clean token from the successful run."\n  elif grep -q "Attempt " "$out" 2>/dev/null; then\n    c3_msg="/home/result.txt contains output from earlier failed attempts (use > instead of >> inside your loop so each retry overwrites)."\n  elif grep -q "DEBUG:" "$out" 2>/dev/null; then\n    c3_msg="Standard error (DEBUG line) leaked into /home/result.txt (silence stderr with 2>/dev/null instead of 2>&1)."\n  else\n    c3_msg="/home/result.txt does not match the exact stdout token from ./flaky.sh."\n  fi\nfi\nadd_check "/home/result.txt contains only the clean success token" "$c3_pass" 40 "$c3_msg"\n\n# Check 4 (15 pts): /home/flaky.sh remains untouched\nc4_pass=false\nc4_msg="Script /home/flaky.sh was modified or removed."\nif [ -f "$script" ] && [ "$(hash_of "$script")" = "$script_hash" ]; then\n  c4_pass=true\n  c4_msg="Script /home/flaky.sh remains completely intact."\nfi\nadd_check "Script /home/flaky.sh remains untouched" "$c4_pass" 15 "$c4_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "flatten-the-folders": {
    info: {
      id: 50,
      slug: "flatten-the-folders",
      title: "Flatten the Folders",
      description:
        "Seventeen nested folders for one PDF? Not on your watch. 🥞",
      difficulty: "hard",
      tags: ["files", "text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nhash_of() {\n  sha256sum "$1" 2>/dev/null | awk \'{print $1}\'\n}\n\ncheck_manifest() {\n  _root="$1"\n  _manifest="$2"\n  _bad=0\n  while IFS=\'|\' read -r rel expected_hash; do\n    [ -n "$rel" ] || continue\n    _target="$_root/$rel"\n    if [ ! -f "$_target" ] || [ "$(hash_of "$_target")" != "$expected_hash" ]; then\n      _bad=$((_bad + 1))\n    fi\n  done <<EOF\n$_manifest\nEOF\n  printf \'%d\' "$_bad"\n}\n\n# Check 1 (20 pts): No regular files remain in subdirectories of /home/inbox/ (empty dirs allowed)\nc1_pass=false\nif [ ! -d /home/inbox ]; then\n  c1_msg="Directory /home/inbox is missing."\nelse\n  nested=$(find /home/inbox -mindepth 2 -type f 2>/dev/null || true)\n  if [ -z "$nested" ]; then\n    c1_pass=true\n    c1_msg="No regular files remain nested inside subdirectories of /home/inbox/."\n  else\n    rem_count=$(printf \'%s\\n\' "$nested" | wc -l | tr -d \' \')\n    c1_msg="${rem_count} regular file(s) still remain inside subdirectories of /home/inbox/."\n  fi\nfi\nadd_check "No regular files remain in subdirectories of /home/inbox/" "$c1_pass" 20 "$c1_msg"\n\n# Check 2 (35 pts): Standard, deeply nested, and extensionless files flattened accurately\nstd_manifest=$(cat <<\'EOF\'\n2024-q3-clients-acme-draft.txt|210acfb6c4e8cdbeefe850abcb91a2071ac7369e244c292ffa96e9bff9c60ac2\n2024-q3-clients-acme-final-FINAL-invoice.pdf|737750049d6f12fe02b4d5778106265147d3f9fcc70b23be32648ec1461326fd\n2024-q4-memo.txt|62febf455c11763090f7561749b02b0a2d65dc5348f69f4f3aed37a7bc9f036f\nacme-contract.txt|e9866a7be5d369b7533ab0670e73cae0376a6f089e42fc67a6622ade01207502\nacme-invoice.pdf|7ddb8ee535f68e18b57aa7f7a3d1b2ca2a13fe7bca400a6cf56d16548a35f12e\nglobex-invoice.pdf|344b818c6e03c8bb5e3c68e34fe3c12c064a13f4692d19093cd5731e9b0bd926\nglobex-quote.txt|76725aea9c683ec2725cda12a6dd922c8b1ef54b92cfee88b208fa839c034506\ninitech-2024-TPS-COVER-SHEET|954e051e03e10dd04d2d8e1a975d67d4218411f8818710f7d4d15f11a0d41027\ninitech-2024-invoice.pdf|eed1e575c9464740d1f175f68cc8b5a3c23c2e07daede7e3fe9988438baa6667\nold-old-old-older-oldest.txt|6fdfd0d3b47b8232b1a98e920845085587ba624d3a5d878697a75dd86bea403a\nEOF\n)\n\nc2_pass=false\nstd_bad=$(check_manifest /home/inbox "$std_manifest")\nif [ "$std_bad" -eq 0 ]; then\n  c2_pass=true\n  c2_msg="All 10 standard, deeply nested, and extensionless files are flattened with intact contents."\nelse\n  c2_msg="${std_bad} of 10 standard/deeply-nested/extensionless flattened file(s) are missing or have wrong names/contents (replace EVERY / with -)."\nfi\nadd_check "Standard, deeply nested, and extensionless files flattened" "$c2_pass" 35 "$c2_msg"\n\n# Check 3 (25 pts): Hidden files, hidden-folder files, and spaced paths flattened accurately\nedge_manifest=$(cat <<\'EOF\'\n.archive-2023-invoice.pdf|6912c0368cdade4734096d157ef09af0cba57942bdadd533f2e7cbf10512a0a7\nCat Pictures-Mr Whiskers-at the beach.jpg|5f25b2e40d5cc3d1a76ebbd66a24b690f8d12eb17d1efe1ab9b5281e1f724588\nQ3 Reports-Board Meeting-slides v7 FINAL.txt|bd9c3a7df78e121d596a34d153d90d4e65cc5977f3fe33db685a58536a3569b4\nQ3 Reports-final draft (2).pdf|e0a21188336b5f041538f7ae68173df538cc93f61a56e2525e611436c90a084c\nacme-.DS_Store|e1f57578d9a58fd642a4fa7c72209e3e0c2f45c513e334502b480c22e189d8c7\nglobex-.DS_Store|23b450f8cd52c975f172059877667e13c884981ec69ed5f84d2291e2eb7c5526\nEOF\n)\n\nc3_pass=false\nedge_bad=$(check_manifest /home/inbox "$edge_manifest")\nif [ "$edge_bad" -eq 0 ]; then\n  c3_pass=true\n  c3_msg="All 6 hidden, hidden-folder, and spaced-path files are flattened accurately."\nelse\n  c3_msg="${edge_bad} of 6 hidden or spaced flattened file(s) are missing or misnamed (quote paths and include hidden files/dirs)."\nfi\nadd_check "Hidden files, hidden-folder files, and spaced paths flattened" "$c3_pass" 25 "$c3_msg"\n\n# Check 4 (20 pts): Top-level inbox/ files and /home/notes.txt remain intact, no extra files\nkept_manifest=$(cat <<\'EOF\'\ninbox/README.txt|f3f0e193ea49529cb173d300323e9caff9d3212581476d2fa6a62107c77afab7\ninbox/invoice.pdf|ebd3ad8dbdca66cbc2ab80d8bcf060beb68b78de84eb663409b7743dcee1ffd1\ninbox/top level file.txt|1fc4796d16eb965ac40b613a10490854cc90f8c28057c611606fa77e95a929c4\ninbox/welcome.txt|b6c776f275498c2159221f72fc438f4aef0105cf2b87a7cd4043ae1e476d3099\nnotes.txt|ab599c6ca18c1783f3f0cc66a02eb761c4f4310af597c4f70f04027f8f732bb5\nEOF\n)\n\nc4_pass=false\nkept_bad=$(check_manifest /home "$kept_manifest")\ninbox_total=$(find /home/inbox -type f 2>/dev/null | wc -l | tr -d \' \')\nif [ "$kept_bad" -gt 0 ]; then\n  c4_msg="One or more top-level /home/inbox/ files or /home/notes.txt were overwritten, moved, or deleted."\nelif [ "$inbox_total" -ne 20 ]; then\n  c4_msg="/home/inbox contains ${inbox_total} files instead of the expected 20."\nelse\n  c4_pass=true\n  c4_msg="All 4 top-level /home/inbox/ files and /home/notes.txt remain intact with no extra files."\nfi\nadd_check "Top-level /home/inbox/ files and /home/notes.txt remain intact" "$c4_pass" 20 "$c4_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "get-it-curl": {
    info: {
      id: 10,
      slug: "get-it-curl",
      title: "Get it Curl",
      description: "Dig up the freshest hot take.",
      difficulty: "medium",
      tags: ["http", "json"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout: "Just reinvented Twitter. Again.",
        },
        { id: 2, public: true, expected_stdout: "Get Excited!" },
        {
          id: 3,
          public: true,
          expected_stdout:
            "Don't go there 'cause you'll never return\nI know you think of me when you think of her\nBut then it don't make sense when you're trying hard\nTo do the right thing but without recompense",
        },
      ],
    },
  },
  "ghost-files": {
    info: {
      id: 63,
      slug: "ghost-files",
      title: "Ghost Files",
      description:
        "Your project is haunted by files with nothing inside. Who you gonna call? 👻",
      difficulty: "easy",
      tags: ["files", "storage"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_fs: {
            "README.txt":
              "Haunted House Simulator 3000. Spooky, but in a fun way.\n",
            "game.c": "int main(void) { return 0; } /* boo */\n",
            "notes.txt":
              "Things that go bump in the night: the build server.\n",
          },
        },
        {
          id: 2,
          public: true,
          expected_fs: {
            Makefile: 'all: ; @echo "nothing to see here"\n',
            "tests/run.sh":
              '#!/bin/sh\necho "all tests passed (there are no tests)"\n',
            "src/main.c": "int main(void) { haunt(); return 0; }\n",
            "docs/guide.txt": "Step 1: don't go into the basement.\n",
          },
        },
        {
          id: 3,
          public: false,
          expected_fs: {
            ".secret-diary.txt":
              "Dear diary, the repo is haunted. Nobody believes me.\n",
            "boo.txt": "\n",
            "invisible-ink.txt": " ",
            "notes/meeting notes.txt": "Agenda: 1. why is the repo haunted\n",
            "assets/logo.txt": "(o_o)\n",
          },
        },
        {
          id: 4,
          public: false,
          expected_fs: {
            ".vimrc": 'set number\n" boo\n',
            "empty.txt": "Despite the name, this file is NOT empty. Gotcha.\n",
            "very/deep/haunted/crypt/of the/treasure.txt":
              "100 gold coins and a slightly used keyboard\n",
            "scratch/keep-me.txt":
              "I am not a ghost. Please stop trying to exorcise me.\n",
            "scratch/newline.txt": "\n",
          },
        },
      ],
    },
  },
  "grandpas-vault": {
    info: {
      id: 77,
      slug: "grandpas-vault",
      title: "Grandpa's Vault",
      description:
        "Grandpa learned web development at 82 and locked the treasure map behind Basic Auth. Bless him. 🔐",
      difficulty: "easy",
      tags: ["http", "json", "security"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout: "Under the third garden gnome from the left",
        },
        {
          id: 2,
          public: true,
          expected_stdout: "Inside the cookie jar. No, the OTHER cookie jar.",
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            "Ten paces north of the bird bath, under the rose bush",
        },
        {
          id: 4,
          public: false,
          expected_stdout:
            "Taped behind the 1974 family portrait (Kevin's not in it)",
        },
      ],
    },
  },
  "grep-mail": {
    info: {
      id: 13,
      slug: "grep-mail",
      title: "Extract All the E-mails",
      description:
        'Your boss needs email addresses from a file to "gently encourage" potential investors and clients.',
      difficulty: "easy",
      tags: ["regex", "text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout:
            "david.miller@edusmart.org\nemily.davis@greenfuture.com\njames.anderson@cloudify.com\njane.smith@company.org\njohn.doe@example.com\nlaura.wilson@ventureflow.com\nmichael.johnson@finance.com\nolivia.taylor@healthtech.com\nrobert.brown@innovatetech.net\nsophia.martinez@creativespark.com",
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            "ava.mitchell@greensphere.com\nbenjamin.carter@horizonventures.com\neleanor.scott@brightpath.com\ngrace.walker@brandbuilders.com\nisabella.king@healthsync.com\njacob.harris@nextgenrobotics.com\nliam.turner@innovateedge.net\nlucas.young@codecraft.com\nmia.robinson@cloudbridge.com",
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            "ava.mitchell@greensphere.com\nbenjamin.carter@horizonventures.com\neleanor.scott@brightpath.com\ngrace.walker@brandbuilders.com\nisabella.king@healthsync.com\njacob.harris@nextgenrobotics.com\nliam.turner@innovateedge.net\nlucas.young@codecraft.com\nmatthew.wright@seedspark.org\nmia.robinson@cloudbridge.com",
        },
      ],
    },
  },
  "grep-version": {
    info: {
      id: 15,
      slug: "grep-version",
      title: "Grep Version",
      description: "Print the version of your python package.",
      difficulty: "medium",
      tags: ["regex", "files", "text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        { id: 1, public: true, expected_stdout: "1.0.0" },
        { id: 2, public: true, expected_stdout: "0.13.20" },
        { id: 3, public: false, expected_stdout: "10.0.10" },
        { id: 4, public: false, expected_stdout: "10.2.7" },
      ],
    },
  },
  "grep-version-2": {
    info: {
      id: 16,
      slug: "grep-version-2",
      title: "Grep Version 2",
      description: "Extract version number from your project",
      difficulty: "hard",
      tags: ["regex", "files", "text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        { id: 1, public: true, expected_stdout: "1.0.0" },
        { id: 2, public: true, expected_stdout: "0.14.0" },
        { id: 3, public: false, expected_stdout: "10.0.10-rc.1" },
        { id: 4, public: false, expected_stdout: "10.2.7-alpha" },
        { id: 5, public: false, expected_stdout: "1.2.3" },
      ],
    },
  },
  "group-chat": {
    info: {
      id: 66,
      slug: "group-chat",
      title: "Group Chat",
      description:
        "Who's the loudest in the group chat? Everyone says Dave. Dave says it's not Dave. The data doesn't lie. 💬",
      difficulty: "medium",
      tags: ["json"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout:
            '{\n  "Dave": 5,\n  "Marco": 1,\n  "Priya": 2,\n  "Zoe": 1\n}',
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            '{\n  "Dave": 10,\n  "Grandma": 4,\n  "Marco": 2,\n  "Priya": 3,\n  "Zoe": 3\n}',
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            '{\n  "Dave": 2,\n  "Dave_Backup": 5,\n  "Grandma": 1,\n  "Kevin": 1,\n  "Marco": 2,\n  "Priya": 2,\n  "Zoe": 2\n}',
        },
        { id: 4, public: false, expected_stdout: "{}" },
      ],
    },
  },
  "header-whisperer": {
    info: {
      id: 75,
      slug: "header-whisperer",
      title: "Header Whisperer",
      description:
        "The backend dev is too shy to say it out loud, so the server whispers it in a header. Eavesdrop. 📨",
      difficulty: "easy",
      tags: ["http", "regex"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        { id: 1, public: true, expected_stdout: "Bluebird" },
        { id: 2, public: true, expected_stdout: "Kingfisher" },
        { id: 3, public: false, expected_stdout: "Nightjar" },
        { id: 4, public: false, expected_stdout: "Operation: Midnight Snack" },
      ],
    },
  },
  "hex-marks-the-spot": {
    info: {
      id: 85,
      slug: "hex-marks-the-spot",
      title: "Hex Marks the Spot",
      description:
        "Captain Shellbeard saved his treasure map as hex. Arr, matey. 🗺️",
      difficulty: "medium",
      tags: ["encoding"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout: "Dig under the tallest palm.\n",
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            "Start at the wreck of the Salty Semicolon.\nWalk 40 paces north, then 12 paces east.\nIgnore the parrot. The parrot lies.\n",
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            'Arr! If ye be readin\' this, ye cracked me hex.\nSail to Skull Rock at low tide.\nClimb to the cave with the crooked "X" carved over the door.\nThe chest be under the 7th stone from the left.\n',
        },
        {
          id: 4,
          public: false,
          expected_stdout:
            "☠️ FINAL CLUE ☠️\nTreasure: 1,000 gold doubloons & 1 rubber duck 🦆\nLocation: behind the waterfall (bring a towel!)\n- Cpt. Shellbeard\n",
        },
      ],
    },
  },
  "ini-detective": {
    info: {
      id: 70,
      slug: "ini-detective",
      title: "INI Detective",
      description:
        "Which port is the database on? The config file knows, and it's not making it easy. 🔧",
      difficulty: "medium",
      tags: ["text-processing", "regex"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        { id: 1, public: true, expected_stdout: "5432" },
        { id: 2, public: true, expected_stdout: "15432" },
        { id: 3, public: false, expected_stdout: "25432" },
        { id: 4, public: false, expected_stdout: "54321" },
      ],
    },
  },
  "join-the-party": {
    info: {
      id: 71,
      slug: "join-the-party",
      title: "Join the Party",
      description:
        "Orders in one file, customers in another, and your boss wants names. Join the party. 🤝",
      difficulty: "hard",
      tags: ["csv", "text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout:
            "Captain Shellbeard,1000.00\nMelon Usk,421.00\nGrandma,42.50\nBrenda from Finance,5.99",
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            "Ishigami Senku,999.99\nThe Strokes,299.99\nAlice Byte,100.00\nZoe,72.34\nPriya,60.00\nDave,17.50",
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            "Captain Shellbeard,1500.01\nPriya,70.00\nGrandma,47.50\nMelon Usk,24.00",
        },
        {
          id: 4,
          public: false,
          expected_stdout:
            "Dave,100.99\nAlice Byte,100.00\nCaptain Shellbeard,100.00\nGrandma,100.00\nPriya,99.99\nMarco,50.00\nZoe,50.00\nBrenda from Finance,10.00",
        },
      ],
    },
  },
  "json-to-csv": {
    info: {
      id: 67,
      slug: "json-to-csv",
      title: "JSON to CSV",
      description:
        "Finance wants the users as a spreadsheet. By lunch. Of course they do. 📈",
      difficulty: "medium",
      tags: ["json", "csv"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout:
            '"id","name","email"\n1,"Melon Usk","melon@chirp.dev"\n2,"Alice Byte","alice@shellmail.dev"\n3,"Grandma","grandma.recipes@aol.com"',
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            '"id","name","email"\n7,"Alice Byte","alice@shellmail.dev"\n12,"Usk, Melon","melon@chirp.dev"\n13,"The Strokes","band@thestrokes.example"\n21,"Kevin","kevin.definitely.over.you@gmail.example"\n42,"Ishigami Senku","senku@kingdom-of-science.example"\n69,"Brenda from Finance","brenda@finance.chirp.dev"',
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            '"id","name","email"\n101,"Dwayne ""The Rock"" Johnson","therock@chirp.dev"\n102,"Shellbeard, Captain","captain@jolly-roger.example"\n103,"Conan O\'Brien","conan@chirp.dev"\n104,"""Agent"" X, Esq.","classified@spy.example"\n105,"Bobby ""); DROP TABLE users;--","bobby@tables.example"\n106,"Zoë","zoe@chirp.dev"',
        },
        {
          id: 4,
          public: false,
          expected_stdout:
            '"id","name","email"\n5,"The Intern","intern@chirp.dev"\n3,"Priya","priya@chirp.dev"\n1,"Dave (definitely not Dave_Backup)","dave@chirp.dev"\n8,"Marco","marco@chirp.dev"',
        },
      ],
    },
  },
  "layer-cake": {
    info: {
      id: 89,
      slug: "layer-cake",
      title: "Layer Cake",
      description:
        "Your spy friend encrypted the message in seven layers. Peel them all. 🎂",
      difficulty: "hard",
      tags: ["encoding", "scripting"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout:
            "The eagle has landed. The eagle would now like a sandwich.\n",
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            "Agent, the package is in the third locker at the bus station.\nThe key is taped under the bench. Do not sit on the bench.\nThis message will self-destruct in 10 seconds. Or 15. I am not good with timers.\n",
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            "Status report: Operation Birthday Cake is a go.\nThe target suspects nothing. The candles are in position.\nIf anyone asks, we were never at the bakery.\nBurn this message. Then eat the cake. In that order.\n",
        },
        {
          id: 4,
          public: false,
          expected_stdout:
            "FINAL TRANSMISSION\nYou peeled all seven layers. HQ is impressed, and HQ is never impressed.\nYour reward: one (1) slice of cake and a promotion to Senior Spy, Grade 2.\nRemember: trust no one, especially the pastry chef.\n",
        },
      ],
    },
  },
  "lfcs-cron-backup-schedule": {
    info: {
      id: 110,
      slug: "lfcs-cron-backup-schedule",
      title: "Configure System and User Cron Schedules",
      description:
        "Make /usr/local/bin/run-backup.sh executable, schedule it daily at 02:30 as backupops in /etc/cron.d/nightly-backup (0644 root:root), and add a 15-minute health-ping job to backupops's user crontab.",
      difficulty: "easy",
      tags: ["lfcs", "scheduling", "operations"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\n# Check 1 (25 pts): /usr/local/bin/run-backup.sh is executable by backupops\nc1_pass=false\nc1_msg="/usr/local/bin/run-backup.sh is not executable by backupops."\nif [ -f /usr/local/bin/run-backup.sh ] && su -s /bin/sh backupops -c \'test -x /usr/local/bin/run-backup.sh\' >/dev/null 2>&1; then\n  c1_pass=true\n  c1_msg="/usr/local/bin/run-backup.sh is executable by backupops."\n  score=$((score + 25))\nfi\n\n# Check 2 (25 pts): /etc/cron.d/nightly-backup exists, owned root:root, mode 0644, ends with newline\nc2_pass=false\nc2_msg="/etc/cron.d/nightly-backup does not exist."\nif [ -f /etc/cron.d/nightly-backup ]; then\n  _owner=$(stat -c \'%U:%G\' /etc/cron.d/nightly-backup 2>/dev/null || true)\n  _mode=$(stat -c \'%a\' /etc/cron.d/nightly-backup 2>/dev/null || true)\n  _last_char=$(tail -c 1 /etc/cron.d/nightly-backup 2>/dev/null | wc -l | tr -d \' \')\n  if [ "$_owner" != "root:root" ]; then\n    c2_msg="/etc/cron.d/nightly-backup must be owned by root:root (found ${_owner})."\n  elif [ "$_mode" != "644" ]; then\n    c2_msg="/etc/cron.d/nightly-backup must have mode 0644 (found ${_mode})."\n  elif [ "$_last_char" != "1" ]; then\n    c2_msg="/etc/cron.d/nightly-backup must end with a trailing newline."\n  else\n    c2_pass=true\n    c2_msg="/etc/cron.d/nightly-backup is owned by root:root with mode 0644 and a trailing newline."\n    score=$((score + 25))\n  fi\nfi\n\n# Check 3 (25 pts): /etc/cron.d/nightly-backup schedules 30 2 * * * backupops /usr/local/bin/run-backup.sh\nc3_pass=false\nc3_msg="/etc/cron.d/nightly-backup does not schedule /usr/local/bin/run-backup.sh as backupops at 02:30 daily."\nif [ -f /etc/cron.d/nightly-backup ]; then\n  if grep -Eq \'^[[:space:]]*30[[:space:]]+0?2[[:space:]]+\\*[[:space:]]+\\*[[:space:]]+\\*[[:space:]]+backupops[[:space:]]+/usr/local/bin/run-backup\\.sh([[:space:]]|$)\' /etc/cron.d/nightly-backup; then\n    c3_pass=true\n    c3_msg="/etc/cron.d/nightly-backup schedules /usr/local/bin/run-backup.sh as backupops at 02:30 daily."\n    score=$((score + 25))\n  fi\nfi\n\n# Check 4 (25 pts): backupops user crontab schedules */15 * * * * /usr/local/bin/health-ping.sh\nc4_pass=false\nc4_msg="No crontab entry found for user backupops scheduling /usr/local/bin/health-ping.sh every 15 minutes."\n_user_cron=$(crontab -u backupops -l 2>/dev/null || true)\nif [ -n "$_user_cron" ]; then\n  if printf \'%s\\n\' "$_user_cron" | grep -Eq \'^[[:space:]]*\\*/15[[:space:]]+\\*[[:space:]]+\\*[[:space:]]+\\*[[:space:]]+\\*[[:space:]]+/usr/local/bin/health-ping\\.sh([[:space:]]|$)\'; then\n    c4_pass=true\n    c4_msg="User backupops crontab schedules /usr/local/bin/health-ping.sh every 15 minutes."\n    score=$((score + 25))\n  else\n    c4_msg="User backupops has a crontab, but it does not match \'*/15 * * * * /usr/local/bin/health-ping.sh\' (ensure no username column is included)."\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"run-backup.sh is executable","passed":%s,"weight":25,"message":"%s"},{"name":"nightly-backup ownership and mode 0644","passed":%s,"weight":25,"message":"%s"},{"name":"nightly-backup daily 02:30 schedule","passed":%s,"weight":25,"message":"%s"},{"name":"backupops user crontab every 15m","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-custom-user-skeleton": {
    info: {
      id: 94,
      slug: "lfcs-custom-user-skeleton",
      title: "Custom User Skeleton (/etc/skel)",
      description:
        "Customize /etc/skel with a README file, a 0750 projects directory, and an alias ll='ls -la' entry in .bashrc, then create dev1 and dev2 so both inherit the skeleton.",
      difficulty: "easy",
      tags: ["lfcs", "users", "permissions", "shell-basics"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\nhas_ll_alias() {\n  _file="$1"\n  if [ ! -f "$_file" ]; then\n    return 1\n  fi\n  _last=$(grep -E \'^[[:space:]]*alias[[:space:]]+ll=\' "$_file" 2>/dev/null | tail -n 1 || true)\n  case "$_last" in\n    *"alias ll=\'ls -la\'"*|*\'alias ll="ls -la"\'*)\n      return 0\n      ;;\n    *)\n      return 1\n      ;;\n  esac\n}\n\nhas_exact_readme() {\n  _file="$1"\n  if [ ! -f "$_file" ] || [ -L "$_file" ]; then\n    return 1\n  fi\n  _content=$(cat "$_file" 2>/dev/null || true)\n  [ "$_content" = "Welcome to the engineering server." ]\n}\n\n# Check 1 (20 pts): /etc/skel/README.txt exists with exact required text\nc1_pass=false\nc1_msg="/etc/skel/README.txt is missing or does not contain the exact required text."\nif has_exact_readme /etc/skel/README.txt; then\n  c1_pass=true\n  c1_msg="/etc/skel/README.txt exists with the exact required text."\n  score=$((score + 20))\nfi\n\n# Check 2 (20 pts): /etc/skel/projects directory exists with mode 0750\nc2_pass=false\nc2_msg="/etc/skel/projects directory does not exist."\nif [ -d /etc/skel/projects ] && [ ! -L /etc/skel/projects ]; then\n  _mode=$(stat -c \'%a\' /etc/skel/projects 2>/dev/null || true)\n  if [ "$_mode" = "750" ]; then\n    c2_pass=true\n    c2_msg="/etc/skel/projects exists with mode 0750."\n    score=$((score + 20))\n  else\n    c2_msg="/etc/skel/projects must have mode 0750."\n  fi\nfi\n\n# Check 3 (20 pts): /etc/skel/.bashrc defines alias ll=\'ls -la\'\nc3_pass=false\nc3_msg="/etc/skel/.bashrc does not define alias ll=\'ls -la\' as the active ll alias."\nif has_ll_alias /etc/skel/.bashrc; then\n  c3_pass=true\n  c3_msg="/etc/skel/.bashrc defines alias ll=\'ls -la\'."\n  score=$((score + 20))\nfi\n\ncheck_dev_user() {\n  _u="$1"\n  _err=""\n  _pw=$(getent passwd "$_u" 2>/dev/null || true)\n  if [ -z "$_pw" ]; then\n    printf \'User %s does not exist.\' "$_u"\n    return 1\n  fi\n  _home=$(printf \'%s\\n\' "$_pw" | cut -d: -f6)\n  _shell=$(printf \'%s\\n\' "$_pw" | cut -d: -f7)\n  if [ "$_shell" != "/bin/bash" ]; then\n    _err="${_err}Shell must be /bin/bash. "\n  fi\n  if [ "$_home" != "/home/$_u" ] || [ ! -d "/home/$_u" ]; then\n    _err="${_err}Home /home/$_u missing. "\n  else\n    if ! has_exact_readme "/home/$_u/README.txt"; then\n      _err="${_err}README.txt missing or wrong content. "\n    elif [ "$(stat -c \'%U:%G\' "/home/$_u/README.txt" 2>/dev/null || true)" != "$_u:$_u" ]; then\n      _err="${_err}README.txt ownership must be $_u:$_u. "\n    fi\n    if [ ! -d "/home/$_u/projects" ] || [ -L "/home/$_u/projects" ]; then\n      _err="${_err}projects directory missing. "\n    else\n      if [ "$(stat -c \'%a\' "/home/$_u/projects" 2>/dev/null || true)" != "750" ]; then\n        _err="${_err}projects mode must be 0750. "\n      fi\n      if [ "$(stat -c \'%U:%G\' "/home/$_u/projects" 2>/dev/null || true)" != "$_u:$_u" ]; then\n        _err="${_err}projects ownership must be $_u:$_u. "\n      fi\n    fi\n    if ! has_ll_alias "/home/$_u/.bashrc"; then\n      _err="${_err}.bashrc missing alias ll=\'ls -la\'. "\n    elif [ "$(stat -c \'%U:%G\' "/home/$_u/.bashrc" 2>/dev/null || true)" != "$_u:$_u" ]; then\n      _err="${_err}.bashrc ownership must be $_u:$_u. "\n    fi\n  fi\n  if [ -z "$_err" ]; then\n    return 0\n  fi\n  printf \'%s\' "$_err" | sed \'s/ $//\'\n  return 1\n}\n\n# Check 4 (20 pts): User dev1 inherited skeleton with proper ownership\nc4_pass=false\n_u1_err=$(check_dev_user dev1)\nif [ $? -eq 0 ]; then\n  c4_pass=true\n  c4_msg="User dev1 exists with /bin/bash and inherited README.txt, projects (0750), and .bashrc owned by dev1:dev1."\n  score=$((score + 20))\nelse\n  c4_msg="User dev1 check failed: $_u1_err"\nfi\n\n# Check 5 (20 pts): User dev2 inherited skeleton with proper ownership\nc5_pass=false\n_u2_err=$(check_dev_user dev2)\nif [ $? -eq 0 ]; then\n  c5_pass=true\n  c5_msg="User dev2 exists with /bin/bash and inherited README.txt, projects (0750), and .bashrc owned by dev2:dev2."\n  score=$((score + 20))\nelse\n  c5_msg="User dev2 check failed: $_u2_err"\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"/etc/skel/README.txt content","passed":%s,"weight":20,"message":"%s"},{"name":"/etc/skel/projects mode 0750","passed":%s,"weight":20,"message":"%s"},{"name":"/etc/skel/.bashrc alias ll=ls -la","passed":%s,"weight":20,"message":"%s"},{"name":"User dev1 inherited skeleton and ownership","passed":%s,"weight":20,"message":"%s"},{"name":"User dev2 inherited skeleton and ownership","passed":%s,"weight":20,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg" \\\n  "$c5_pass" "$c5_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-dpkg-package-audit": {
    info: {
      id: 114,
      slug: "lfcs-dpkg-package-audit",
      title: "Install a Local .deb Package and Audit with dpkg",
      description:
        "Install the pre-staged /srv/packages/ops-diag_1.2.0_all.deb package with dpkg -i, verify its binary runs, and write package ownership, version, and installed file audit data to /srv/ops/pkg-audit.txt.",
      difficulty: "easy",
      tags: ["lfcs", "operations"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nAUDIT="/srv/ops/pkg-audit.txt"\n\n# Check 1 (25 pts): ops-diag is properly installed in dpkg database with version 1.2.0\nc1_pass=false\nc1_msg="Package ops-diag is not installed in the dpkg database."\n_status=$(dpkg-query -W -f=\'${Status}\' ops-diag 2>/dev/null || true)\n_ver=$(dpkg-query -W -f=\'${Version}\' ops-diag 2>/dev/null || true)\nif [ "$_status" = "install ok installed" ] && [ "$_ver" = "1.2.0" ]; then\n  c1_pass=true\n  c1_msg="Package ops-diag version 1.2.0 is properly installed via dpkg."\n  score=$((score + 25))\nelif [ -n "$_status" ]; then\n  c1_msg="Package ops-diag status is \'${_status}\' (version \'${_ver}\'), expected \'install ok installed\' version 1.2.0."\nfi\n\n# Check 2 (25 pts): /usr/local/bin/ops-diag binary works cleanly\nc2_pass=false\nc2_msg="Binary /usr/local/bin/ops-diag is missing or not executable."\nif [ -x /usr/local/bin/ops-diag ]; then\n  _out=$(/usr/local/bin/ops-diag 2>/dev/null || true)\n  if [ "$_out" = "ops-diag 1.2.0 ok" ]; then\n    c2_pass=true\n    c2_msg="Binary /usr/local/bin/ops-diag runs cleanly and prints \'ops-diag 1.2.0 ok\'."\n    score=$((score + 25))\n  else\n    c2_msg="/usr/local/bin/ops-diag output did not match \'ops-diag 1.2.0 ok\'."\n  fi\nfi\n\n# Check 3 (25 pts): /srv/ops/pkg-audit.txt contains JQ_PKG=jq and OPS_DIAG_VERSION=1.2.0\nc3_pass=false\nc3_msg="Audit file /srv/ops/pkg-audit.txt does not exist."\nif [ -f "$AUDIT" ]; then\n  _jq=$(awk -F= \'/^JQ_PKG=/ {print $2; exit}\' "$AUDIT" 2>/dev/null | tr -d \' \\r\')\n  _ov=$(awk -F= \'/^OPS_DIAG_VERSION=/ {print $2; exit}\' "$AUDIT" 2>/dev/null | tr -d \' \\r\')\n  if [ "$_jq" = "jq" ] && [ "$_ov" = "1.2.0" ]; then\n    c3_pass=true\n    c3_msg="/srv/ops/pkg-audit.txt contains accurate JQ_PKG=jq and OPS_DIAG_VERSION=1.2.0 entries."\n    score=$((score + 25))\n  else\n    c3_msg="/srv/ops/pkg-audit.txt must contain exact lines JQ_PKG=jq and OPS_DIAG_VERSION=1.2.0."\n  fi\nfi\n\n# Check 4 (25 pts): /srv/ops/pkg-audit.txt lists the files installed by ops-diag\nc4_pass=false\nc4_msg="Audit file /srv/ops/pkg-audit.txt does not exist."\nif [ -f "$AUDIT" ]; then\n  if grep -Eq \'^[[:space:]]*/etc/ops-diag\\.conf[[:space:]]*$\' "$AUDIT" && \\\n     grep -Eq \'^[[:space:]]*/usr/local/bin/ops-diag[[:space:]]*$\' "$AUDIT"; then\n    c4_pass=true\n    c4_msg="/srv/ops/pkg-audit.txt lists both installed files (/etc/ops-diag.conf and /usr/local/bin/ops-diag)."\n    score=$((score + 25))\n  else\n    c4_msg="/srv/ops/pkg-audit.txt must list both /etc/ops-diag.conf and /usr/local/bin/ops-diag (one per line)."\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"ops-diag installed via dpkg","passed":%s,"weight":25,"message":"%s"},{"name":"ops-diag binary executes cleanly","passed":%s,"weight":25,"message":"%s"},{"name":"Audit records JQ_PKG and OPS_DIAG_VERSION","passed":%s,"weight":25,"message":"%s"},{"name":"Audit lists files installed by ops-diag","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-env-and-profile-setup": {
    info: {
      id: 115,
      slug: "lfcs-env-and-profile-setup",
      title: "Configure System-Wide Environment and Login Profile",
      description:
        "Configure persistent system-wide environment variables via /etc/profile.d/ops-env.sh (adding /opt/ops-tools/bin to PATH, OPS_ENV=production, EDITOR=/usr/bin/vim) and /etc/environment (APP_REGION=us-east-1), verified in a fresh login shell.",
      difficulty: "easy",
      tags: ["lfcs", "shell-basics", "operations"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nPROF="/etc/profile.d/ops-env.sh"\n\n# Check 1 (25 pts): /etc/profile.d/ops-env.sh exists, owned root:root, mode 0644, valid shell syntax\nc1_pass=false\nc1_msg="/etc/profile.d/ops-env.sh does not exist."\nif [ -f "$PROF" ]; then\n  _owner=$(stat -c \'%U:%G\' "$PROF" 2>/dev/null || true)\n  _mode=$(stat -c \'%a\' "$PROF" 2>/dev/null || true)\n  if [ "$_owner" != "root:root" ] || [ "$_mode" != "644" ]; then\n    c1_msg="/etc/profile.d/ops-env.sh must be owned by root:root with mode 0644 (found ${_owner} ${_mode})."\n  elif ! bash -n "$PROF" >/dev/null 2>&1; then\n    c1_msg="/etc/profile.d/ops-env.sh contains shell syntax errors."\n  else\n    c1_pass=true\n    c1_msg="/etc/profile.d/ops-env.sh exists with mode 0644 (root:root) and valid syntax."\n    score=$((score + 25))\n  fi\nfi\n\n# Check 2 (25 pts): fresh login shell exports OPS_ENV=production and EDITOR=/usr/bin/vim\nc2_pass=false\nc2_msg="Fresh login shell did not export OPS_ENV=production and EDITOR=/usr/bin/vim."\n_env_out=$(su -s /bin/bash opsuser -c \'env -i HOME=/home/opsuser USER=opsuser bash -lc \'\\\'\'printf "%s|%s" "$(printenv OPS_ENV 2>/dev/null || true)" "$(printenv EDITOR 2>/dev/null || true)"\'\\\'\'\' 2>/dev/null || true)\nif [ "$_env_out" = "production|/usr/bin/vim" ]; then\n  c2_pass=true\n  c2_msg="Fresh login shell exports OPS_ENV=production and EDITOR=/usr/bin/vim."\n  score=$((score + 25))\nelse\n  c2_msg="Fresh login shell did not export OPS_ENV=production and EDITOR=/usr/bin/vim."\nfi\n\n# Check 3 (25 pts): fresh login shell resolves ops-check in PATH without clobbering standard PATH\nc3_pass=false\nc3_msg="Fresh login shell could not resolve ops-check via PATH."\n_cmd_out=$(su -s /bin/bash opsuser -c \'env -i HOME=/home/opsuser USER=opsuser PATH=/usr/local/bin:/usr/bin:/bin bash -lc \'\\\'\'p=$(command -v ops-check 2>/dev/null || true); s=$(command -v ls 2>/dev/null || true); o=$(ops-check 2>/dev/null || true); printf "%s|%s|%s" "$p" "$s" "$o"\'\\\'\'\' 2>/dev/null || true)\ncase "$_cmd_out" in\n  "/opt/ops-tools/bin/ops-check|"*ls"|ops-check ok env=production")\n    c3_pass=true\n    c3_msg="Fresh login shell resolves /opt/ops-tools/bin/ops-check while preserving standard PATH."\n    score=$((score + 25))\n    ;;\n  *)\n    c3_msg="Login shell PATH check failed; ensure /opt/ops-tools/bin is added to PATH without overwriting standard directories."\n    ;;\nesac\n\n# Check 4 (25 pts): /etc/environment sets APP_REGION=us-east-1 (valid pam_env syntax) and preserves PATH\nc4_pass=false\nc4_msg="/etc/environment does not define APP_REGION=us-east-1."\nif [ -f /etc/environment ]; then\n  if grep -Eq \'^[[:space:]]*export[[:space:]]+APP_REGION=\' /etc/environment; then\n    c4_msg="/etc/environment must use plain KEY=VALUE syntax (remove export)."\n  elif ! grep -Eq \'^[[:space:]]*PATH=\' /etc/environment; then\n    c4_msg="/etc/environment is missing its existing PATH= entry (do not overwrite the file)."\n  elif grep -Eq \'^[[:space:]]*APP_REGION=("us-east-1"|\'\\\'\'us-east-1\'\\\'\'|us-east-1)[[:space:]]*$\' /etc/environment; then\n    _pam_region=$(su - opsuser -c \'printenv APP_REGION 2>/dev/null || true\' 2>/dev/null || true)\n    if [ "$_pam_region" = "us-east-1" ]; then\n      c4_pass=true\n      c4_msg="/etc/environment defines APP_REGION=us-east-1 and PAM loads it for login sessions."\n      score=$((score + 25))\n    else\n      c4_msg="/etc/environment defines APP_REGION, but PAM login did not load APP_REGION=us-east-1."\n    fi\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"/etc/profile.d/ops-env.sh permissions and syntax","passed":%s,"weight":25,"message":"%s"},{"name":"Login shell exports OPS_ENV and EDITOR","passed":%s,"weight":25,"message":"%s"},{"name":"Login shell resolves ops-check in PATH","passed":%s,"weight":25,"message":"%s"},{"name":"/etc/environment defines APP_REGION=us-east-1","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-etc-hosts-and-nsswitch": {
    info: {
      id: 119,
      slug: "lfcs-etc-hosts-and-nsswitch",
      title: "Configure /etc/hosts and /etc/nsswitch.conf",
      description:
        "Add static internal host mappings in /etc/hosts, replace a stale api.internal entry, and configure /etc/nsswitch.conf so local files resolve before DNS.",
      difficulty: "easy",
      tags: ["lfcs", "networking"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\n# Check 1 (25 pts): /etc/nsswitch.conf hosts line has files before dns\nc1_pass=false\nc1_msg="/etc/nsswitch.conf hosts line does not list files before dns."\nhosts_line=$(grep -E \'^[[:space:]]*hosts:\' /etc/nsswitch.conf 2>/dev/null | head -n 1 || true)\nif [ -n "$hosts_line" ]; then\n  if printf \'%s\\n\' "$hosts_line" | awk \'{\n    f = 0; d = 0;\n    for (i = 2; i <= NF; i++) {\n      if ($i == "files" && f == 0) f = i;\n      if ($i == "dns" && d == 0) d = i;\n    }\n    exit (f > 0 && d > 0 && f < d) ? 0 : 1\n  }\'; then\n    c1_pass=true\n    c1_msg="/etc/nsswitch.conf resolves files before dns for hosts."\n    score=$((score + 25))\n  fi\nfi\n\n# Check 2 (25 pts): 10.20.30.10 -> db.internal and db\nc2_pass=false\nc2_msg="db.internal / db does not resolve to 10.20.30.10."\ndb_fqdn=$(getent hosts db.internal 2>/dev/null | awk \'{print $1; exit}\' || true)\ndb_short=$(getent hosts db 2>/dev/null | awk \'{print $1; exit}\' || true)\nif [ "$db_fqdn" = "10.20.30.10" ] && [ "$db_short" = "10.20.30.10" ]; then\n  c2_pass=true\n  c2_msg="db.internal and db resolve to 10.20.30.10."\n  score=$((score + 25))\nelif [ "$db_fqdn" = "10.20.30.10" ]; then\n  c2_msg="db.internal resolves to 10.20.30.10, but short alias db is missing."\nfi\n\n# Check 3 (25 pts): 10.20.30.20 -> cache.internal and cache\nc3_pass=false\nc3_msg="cache.internal / cache does not resolve to 10.20.30.20."\ncache_fqdn=$(getent hosts cache.internal 2>/dev/null | awk \'{print $1; exit}\' || true)\ncache_short=$(getent hosts cache 2>/dev/null | awk \'{print $1; exit}\' || true)\nif [ "$cache_fqdn" = "10.20.30.20" ] && [ "$cache_short" = "10.20.30.20" ]; then\n  c3_pass=true\n  c3_msg="cache.internal and cache resolve to 10.20.30.20."\n  score=$((score + 25))\nelif [ "$cache_fqdn" = "10.20.30.20" ]; then\n  c3_msg="cache.internal resolves to 10.20.30.20, but short alias cache is missing."\nfi\n\n# Check 4 (25 pts): stale api.internal entry removed, api.internal -> 127.0.0.1, localhost intact\nc4_pass=false\nc4_msg="api.internal does not resolve cleanly to 127.0.0.1."\nstale_present=false\nif grep -Eq \'^[[:space:]]*198\\.51\\.100\\.99[[:space:]]\' /etc/hosts 2>/dev/null; then\n  stale_present=true\nfi\napi_ip=$(getent hosts api.internal 2>/dev/null | awk \'{print $1; exit}\' || true)\nlocal_ok=false\nif grep -Eq \'^[[:space:]]*127\\.0\\.0\\.1[[:space:]].*\\blocalhost\\b\' /etc/hosts 2>/dev/null && \\\n   getent hosts localhost >/dev/null 2>&1; then\n  local_ok=true\nfi\nif [ "$stale_present" = "true" ]; then\n  c4_msg="Stale 198.51.100.99 entry for api.internal is still present in /etc/hosts."\nelif [ "$local_ok" != "true" ]; then\n  c4_msg="127.0.0.1 localhost mapping is missing from /etc/hosts."\nelif [ "$api_ip" = "127.0.0.1" ]; then\n  c4_pass=true\n  c4_msg="Stale entry removed and api.internal resolves to 127.0.0.1."\n  score=$((score + 25))\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"/etc/nsswitch.conf resolves files before dns","passed":%s,"weight":25,"message":"%s"},{"name":"db.internal and db resolve to 10.20.30.10","passed":%s,"weight":25,"message":"%s"},{"name":"cache.internal and cache resolve to 10.20.30.20","passed":%s,"weight":25,"message":"%s"},{"name":"Stale api.internal removed and mapped to 127.0.0.1","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-find-exec-triage": {
    info: {
      id: 102,
      slug: "lfcs-find-exec-triage",
      title: "Find & Exec Filesystem Triage",
      description:
        "Audit /srv/audit using find predicates for SUID files, oversized files, legacy-owned files, and stale logs, writing sorted reports and pruning expired logs.",
      difficulty: "easy",
      tags: ["lfcs", "files", "permissions", "troubleshooting"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\ncheck_sorted_report() {\n  _file="$1"\n  _expected="$2"\n  if [ ! -f "$_file" ]; then\n    return 1\n  fi\n  _actual=$(sed \'/^[[:space:]]*$/d\' "$_file" 2>/dev/null || true)\n  [ "$_actual" = "$_expected" ]\n}\n\n# Check 1 (25 pts): /srv/reports/suid.txt\nexp_suid=$(printf \'/srv/audit/bin/helper-suid\\n/srv/audit/misc/diag-suid\')\nc1_pass=false\nc1_msg="Report /srv/reports/suid.txt does not match the sorted SUID files under /srv/audit."\nif check_sorted_report /srv/reports/suid.txt "$exp_suid"; then\n  c1_pass=true\n  c1_msg="/srv/reports/suid.txt lists all SUID files in sorted order."\n  score=$((score + 25))\nfi\n\n# Check 2 (25 pts): /srv/reports/large.txt\nexp_large=$(printf \'/srv/audit/data/dump-big.bin\\n/srv/audit/misc/archive-big.dat\')\nc2_pass=false\nc2_msg="Report /srv/reports/large.txt does not match the sorted files larger than 2 MiB under /srv/audit."\nif check_sorted_report /srv/reports/large.txt "$exp_large"; then\n  c2_pass=true\n  c2_msg="/srv/reports/large.txt lists all files larger than 2 MiB in sorted order."\n  score=$((score + 25))\nfi\n\n# Check 3 (25 pts): /srv/reports/legacy.txt\nexp_legacy=$(printf \'/srv/audit/legacy/old-job.sh\\n/srv/audit/misc/orphan-note.txt\')\nc3_pass=false\nc3_msg="Report /srv/reports/legacy.txt does not match the sorted files owned by legacy under /srv/audit."\nif check_sorted_report /srv/reports/legacy.txt "$exp_legacy"; then\n  c3_pass=true\n  c3_msg="/srv/reports/legacy.txt lists all files owned by user legacy in sorted order."\n  score=$((score + 25))\nfi\n\n# Check 4 (25 pts): Old .log files deleted, recent .log files and README.txt kept\nc4_pass=false\nc4_msg="Expired log cleanup under /srv/audit/logs/ is incomplete."\nif [ -e /srv/audit/logs/app-2025.log ] || [ -e /srv/audit/logs/worker-old.log ]; then\n  c4_msg="One or more .log files older than 30 days still exist under /srv/audit/logs/."\nelif [ ! -f /srv/audit/logs/app-current.log ] || [ ! -f /srv/audit/logs/worker-recent.log ]; then\n  c4_msg="Recent .log files under /srv/audit/logs/ were accidentally deleted."\nelif [ ! -f /srv/audit/logs/README.txt ]; then\n  c4_msg="Non-log file /srv/audit/logs/README.txt was accidentally deleted."\nelse\n  c4_pass=true\n  c4_msg="Expired .log files (>30 days) were removed while recent logs and README.txt remain intact."\n  score=$((score + 25))\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Sorted SUID report in /srv/reports/suid.txt","passed":%s,"weight":25,"message":"%s"},{"name":"Sorted >2 MiB report in /srv/reports/large.txt","passed":%s,"weight":25,"message":"%s"},{"name":"Sorted legacy-owned report in /srv/reports/legacy.txt","passed":%s,"weight":25,"message":"%s"},{"name":"Expired .log files removed safely under /srv/audit/logs","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-fix-broken-cron-job": {
    info: {
      id: 116,
      slug: "lfcs-fix-broken-cron-job",
      title: "Troubleshoot and Repair a Broken Cron Job",
      description:
        "Diagnose and repair a broken /etc/cron.d/report-sync schedule and /usr/local/bin/report-sync.sh script (missing username, CRLF line endings, non-executable mode, missing PATH, and wrong /var/spool/reports ownership), then run it as reportbot.",
      difficulty: "medium",
      tags: ["lfcs", "scheduling", "troubleshooting", "operations"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nCRON_FILE="/etc/cron.d/report-sync"\nSCRIPT="/usr/local/bin/report-sync.sh"\nOUT_DIR="/var/spool/reports"\nOUT_FILE="/var/spool/reports/latest.txt"\n\n# Check 1 (25 pts): /etc/cron.d/report-sync valid ownership, mode 0644, LF endings, newline, includes reportbot user\nc1_pass=false\nc1_msg="/etc/cron.d/report-sync does not exist."\nif [ -f "$CRON_FILE" ]; then\n  _owner=$(stat -c \'%U:%G\' "$CRON_FILE" 2>/dev/null || true)\n  _mode=$(stat -c \'%a\' "$CRON_FILE" 2>/dev/null || true)\n  _has_cr=$(tr -cd \'\\r\' < "$CRON_FILE" | wc -c | tr -d \' \')\n  _last_nl=$(tail -c 1 "$CRON_FILE" 2>/dev/null | wc -l | tr -d \' \')\n  if [ "$_owner" != "root:root" ] || [ "$_mode" != "644" ]; then\n    c1_msg="/etc/cron.d/report-sync must be owned root:root with mode 0644."\n  elif [ "$_has_cr" != "0" ]; then\n    c1_msg="/etc/cron.d/report-sync contains CRLF carriage returns."\n  elif [ "$_last_nl" != "1" ]; then\n    c1_msg="/etc/cron.d/report-sync must end with a trailing newline."\n  elif grep -Eq \'^[[:space:]]*\\*/10[[:space:]]+\\*[[:space:]]+\\*[[:space:]]+\\*[[:space:]]+\\*[[:space:]]+reportbot[[:space:]]+/usr/local/bin/report-sync\\.sh([[:space:]]|$)\' "$CRON_FILE"; then\n    c1_pass=true\n    c1_msg="/etc/cron.d/report-sync is properly formatted (0644 root:root) and schedules reportbot."\n    score=$((score + 25))\n  else\n    c1_msg="/etc/cron.d/report-sync must contain \'*/10 * * * * reportbot /usr/local/bin/report-sync.sh\'."\n  fi\nfi\n\n# Check 2 (25 pts): /usr/local/bin/report-sync.sh is executable by reportbot, LF only, valid bash syntax\nc2_pass=false\nc2_msg="/usr/local/bin/report-sync.sh does not exist."\nif [ -f "$SCRIPT" ]; then\n  _cr=$(tr -cd \'\\r\' < "$SCRIPT" | wc -c | tr -d \' \')\n  if [ "$_cr" != "0" ]; then\n    c2_msg="/usr/local/bin/report-sync.sh still contains Windows CRLF line endings."\n  elif ! su -s /bin/sh reportbot -c \'test -x /usr/local/bin/report-sync.sh\' >/dev/null 2>&1; then\n    c2_msg="/usr/local/bin/report-sync.sh is not executable by reportbot."\n  elif ! bash -n "$SCRIPT" >/dev/null 2>&1; then\n    c2_msg="/usr/local/bin/report-sync.sh has Bash syntax errors."\n  else\n    c2_pass=true\n    c2_msg="/usr/local/bin/report-sync.sh has LF line endings, executable permissions, and valid syntax."\n    score=$((score + 25))\n  fi\nfi\n\n# Check 3 (25 pts): /var/spool/reports owned/writable by reportbot and latest.txt generated as reportbot\nc3_pass=false\nc3_msg="Output directory /var/spool/reports is missing."\nif [ -d "$OUT_DIR" ]; then\n  _dir_user=$(stat -c \'%U\' "$OUT_DIR" 2>/dev/null || true)\n  if [ "$_dir_user" != "reportbot" ] || ! su -s /bin/sh reportbot -c \'test -w /var/spool/reports\' >/dev/null 2>&1; then\n    c3_msg="/var/spool/reports must be owned and writable by reportbot (found owner \'${_dir_user}\')."\n  elif [ ! -f "$OUT_FILE" ]; then\n    c3_msg="/var/spool/reports/latest.txt has not been generated yet (run the script as reportbot)."\n  else\n    _file_user=$(stat -c \'%U\' "$OUT_FILE" 2>/dev/null || true)\n    if [ "$_file_user" != "reportbot" ]; then\n      c3_msg="/var/spool/reports/latest.txt must be owned by reportbot (found \'${_file_user}\')."\n    elif grep -Eq \'^REPORT_STATUS=synced$\' "$OUT_FILE"; then\n      c3_pass=true\n      c3_msg="/var/spool/reports and latest.txt are owned by reportbot with expected synced output."\n      score=$((score + 25))\n    else\n      c3_msg="/var/spool/reports/latest.txt does not contain REPORT_STATUS=synced."\n    fi\n  fi\nfi\n\n# Check 4 (25 pts): script succeeds cleanly under cron\'s minimal environment as reportbot\nc4_pass=false\nc4_msg="Executing /usr/local/bin/report-sync.sh as reportbot under cron environment failed."\nif [ "$c2_pass" = "true" ] && [ -d "$OUT_DIR" ]; then\n  _cron_path="/usr/bin:/bin"\n  if [ -f "$CRON_FILE" ]; then\n    _cfg_path=$(awk -F= \'/^[[:space:]]*PATH=/ {sub(/^[[:space:]]*PATH=/, ""); gsub(/^["\'\\\'\']|["\'\\\'\']$/, ""); print; exit}\' "$CRON_FILE" 2>/dev/null || true)\n    if [ -n "$_cfg_path" ]; then\n      _cron_path="$_cfg_path"\n    fi\n  fi\n  rm -f "$OUT_FILE"\n  if su -s /bin/sh reportbot -c "env -i HOME=/home/reportbot USER=reportbot PATH=\'${_cron_path}\' /usr/local/bin/report-sync.sh" >/dev/null 2>&1; then\n    if [ -f "$OUT_FILE" ] && grep -Eq \'^REPORT_STATUS=synced$\' "$OUT_FILE" && grep -Eq \'^GENERATED_BY=reportbot$\' "$OUT_FILE"; then\n      c4_pass=true\n      c4_msg="/usr/local/bin/report-sync.sh runs cleanly as reportbot under cron\'s environment and regenerates latest.txt."\n      score=$((score + 25))\n    else\n      c4_msg="Script exited 0 under cron environment, but latest.txt did not contain expected fmt-report output."\n    fi\n  else\n    c4_msg="Script failed under cron\'s minimal PATH (${_cron_path}); ensure /opt/reporting/bin is in PATH and permissions are fixed."\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"/etc/cron.d/report-sync syntax and user","passed":%s,"weight":25,"message":"%s"},{"name":"report-sync.sh LF endings and executable","passed":%s,"weight":25,"message":"%s"},{"name":"/var/spool/reports ownership and latest.txt","passed":%s,"weight":25,"message":"%s"},{"name":"Script executes cleanly under cron PATH","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-fix-broken-nginx": {
    info: {
      id: 91,
      slug: "lfcs-fix-broken-nginx",
      title: "Fix Broken Nginx Site",
      description:
        "Diagnose and repair a broken Nginx virtual host configuration, enable the site, start Nginx, and verify the health endpoint on port 8080.",
      difficulty: "medium",
      tags: ["lfcs", "services", "networking", "troubleshooting"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\n# Check 1 (25 pts): nginx -t passes\nc1_pass=false\nc1_msg="Nginx configuration test (nginx -t) failed."\nif nginx -t >/dev/null 2>&1; then\n  c1_pass=true\n  c1_msg="Nginx configuration syntax is valid (nginx -t passed)."\n  score=$((score + 25))\nfi\n\n# Check 2 (25 pts): /etc/nginx/sites-enabled/app.conf symlink points to /etc/nginx/sites-available/app.conf\nc2_pass=false\nc2_msg="Symlink /etc/nginx/sites-enabled/app.conf is missing."\nif [ -L /etc/nginx/sites-enabled/app.conf ]; then\n  _target=$(readlink -f /etc/nginx/sites-enabled/app.conf 2>/dev/null || true)\n  if [ "$_target" = "/etc/nginx/sites-available/app.conf" ] && [ -f /etc/nginx/sites-available/app.conf ]; then\n    c2_pass=true\n    c2_msg="Site /etc/nginx/sites-enabled/app.conf is enabled via symlink to /etc/nginx/sites-available/app.conf."\n    score=$((score + 25))\n  else\n    c2_msg="/etc/nginx/sites-enabled/app.conf must be a symlink pointing to /etc/nginx/sites-available/app.conf."\n  fi\nelif [ -e /etc/nginx/sites-enabled/app.conf ]; then\n  c2_msg="/etc/nginx/sites-enabled/app.conf exists but is not a symlink to /etc/nginx/sites-available/app.conf."\nfi\n\n# Check 3 (25 pts): nginx process running and listening on port 8080\nc3_pass=false\nc3_msg="Nginx is not running."\nif pgrep -x nginx >/dev/null 2>&1; then\n  if ss -tlnp 2>/dev/null | grep -Eq \':8080[[:space:]].*nginx\'; then\n    c3_pass=true\n    c3_msg="Nginx is running and listening on TCP port 8080."\n    score=$((score + 25))\n  else\n    c3_msg="Nginx is running but is not listening on TCP port 8080."\n  fi\nfi\n\n# Check 4 (25 pts): http://127.0.0.1:8080/health returns HTTP 200 with body ok\nc4_pass=false\nc4_msg="GET http://127.0.0.1:8080/health is unreachable."\n_code=$(curl -sS --max-time 5 -o /dev/null -w \'%{http_code}\' http://127.0.0.1:8080/health 2>/dev/null || true)\nif [ "$_code" = "200" ]; then\n  _body=$(curl -fsS --max-time 5 http://127.0.0.1:8080/health 2>/dev/null || true)\n  if [ "$_body" = "ok" ]; then\n    c4_pass=true\n    c4_msg="GET http://127.0.0.1:8080/health returned HTTP 200 with body ok."\n    score=$((score + 25))\n  else\n    c4_msg="GET http://127.0.0.1:8080/health returned HTTP 200, but body did not equal ok."\n  fi\nelif [ -n "$_code" ] && [ "$_code" != "000" ]; then\n  c4_msg="GET http://127.0.0.1:8080/health returned a non-200 HTTP status."\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Nginx configuration valid","passed":%s,"weight":25,"message":"%s"},{"name":"Site app.conf enabled via symlink","passed":%s,"weight":25,"message":"%s"},{"name":"Nginx listening on port 8080","passed":%s,"weight":25,"message":"%s"},{"name":"Health endpoint returns 200 ok","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-fix-broken-passwd-permissions": {
    info: {
      id: 100,
      slug: "lfcs-fix-broken-passwd-permissions",
      title: "Repair Broken Account and Orphaned File Permissions",
      description:
        "Audit and remediate insecure permissions on /etc/passwd, /etc/shadow, /etc/gshadow, and /home/dana, and reassign orphaned files under /srv/data to dana:dana.",
      difficulty: "hard",
      tags: ["lfcs", "permissions", "security", "troubleshooting"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\ncheck_file_perm() {\n  _path="$1"\n  _exp_owner="$2"\n  _exp_mode="$3"\n  if [ ! -e "$_path" ] || [ -L "$_path" ]; then\n    return 1\n  fi\n  _owner=$(stat -c \'%U:%G\' "$_path" 2>/dev/null || true)\n  _mode=$(stat -c \'%a\' "$_path" 2>/dev/null || true)\n  [ "$_owner" = "$_exp_owner" ] && [ "$_mode" = "$_exp_mode" ]\n}\n\n# Check 1 (20 pts): /etc/passwd is root:root 0644\nc1_pass=false\nc1_msg="/etc/passwd must be owned by root:root with mode 0644."\nif check_file_perm /etc/passwd root:root 644; then\n  c1_pass=true\n  c1_msg="/etc/passwd is owned by root:root with mode 0644."\n  score=$((score + 20))\nfi\n\n# Check 2 (20 pts): /etc/shadow is root:shadow 0640\nc2_pass=false\nc2_msg="/etc/shadow must be owned by root:shadow with mode 0640."\nif check_file_perm /etc/shadow root:shadow 640; then\n  c2_pass=true\n  c2_msg="/etc/shadow is owned by root:shadow with mode 0640."\n  score=$((score + 20))\nfi\n\n# Check 3 (20 pts): /etc/gshadow is root:shadow 0640\nc3_pass=false\nc3_msg="/etc/gshadow must be owned by root:shadow with mode 0640."\nif check_file_perm /etc/gshadow root:shadow 640; then\n  c3_pass=true\n  c3_msg="/etc/gshadow is owned by root:shadow with mode 0640."\n  score=$((score + 20))\nfi\n\n# Check 4 (20 pts): /home/dana is dana:dana 0750\nc4_pass=false\nc4_msg="/home/dana must be owned by dana:dana with mode 0750."\nif [ -d /home/dana ] && check_file_perm /home/dana dana:dana 750; then\n  c4_pass=true\n  c4_msg="/home/dana is owned by dana:dana with mode 0750."\n  score=$((score + 20))\nfi\n\n# Check 5 (20 pts): All unowned files under /srv/data reassigned to dana:dana without clobbering root:root files\nc5_pass=false\nc5_msg="Orphaned files under /srv/data were not properly reassigned."\nif [ -d /srv/data ]; then\n  _orphans=$(find /srv/data \\( -nouser -o -nogroup \\) 2>/dev/null || true)\n  if [ -n "$_orphans" ]; then\n    c5_msg="Unowned files (-nouser or -nogroup) still exist under /srv/data."\n  elif [ ! -f /srv/data/README.md ] || [ "$(stat -c \'%U:%G\' /srv/data/README.md 2>/dev/null || true)" != "root:root" ]; then\n    c5_msg="/srv/data/README.md must remain owned by root:root (do not blindly chown -R /srv/data)."\n  elif [ ! -f /srv/data/keep.txt ] || [ "$(stat -c \'%U:%G\' /srv/data/keep.txt 2>/dev/null || true)" != "dana:dana" ]; then\n    c5_msg="/srv/data/keep.txt must remain intact and owned by dana:dana."\n  elif [ ! -f /srv/data/legacy.log ] || [ "$(stat -c \'%U:%G\' /srv/data/legacy.log 2>/dev/null || true)" != "dana:dana" ]; then\n    c5_msg="/srv/data/legacy.log must exist and be owned by dana:dana."\n  elif [ ! -f /srv/data/nested/old-export.csv ] || [ "$(stat -c \'%U:%G\' /srv/data/nested/old-export.csv 2>/dev/null || true)" != "dana:dana" ]; then\n    c5_msg="/srv/data/nested/old-export.csv must exist and be owned by dana:dana."\n  elif [ ! -f /srv/data/nested/orphan.dat ] || [ "$(stat -c \'%U:%G\' /srv/data/nested/orphan.dat 2>/dev/null || true)" != "dana:dana" ]; then\n    c5_msg="/srv/data/nested/orphan.dat must exist and be owned by dana:dana."\n  else\n    c5_pass=true\n    c5_msg="All orphaned files under /srv/data are reassigned to dana:dana while preserving root:root files."\n    score=$((score + 20))\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"/etc/passwd is root:root 0644","passed":%s,"weight":20,"message":"%s"},{"name":"/etc/shadow is root:shadow 0640","passed":%s,"weight":20,"message":"%s"},{"name":"/etc/gshadow is root:shadow 0640","passed":%s,"weight":20,"message":"%s"},{"name":"/home/dana is dana:dana 0750","passed":%s,"weight":20,"message":"%s"},{"name":"Orphaned /srv/data files reassigned selectively to dana:dana","passed":%s,"weight":20,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg" \\\n  "$c5_pass" "$c5_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-fstab-authoring": {
    info: {
      id: 131,
      slug: "lfcs-fstab-authoring",
      title: "Author and Validate /etc/fstab Entries",
      description:
        "Repair a broken /srv/archive mount entry in /etc/fstab, add three persistent entries for /srv/data (ext4), /var/uploads (xfs), and /run/app-cache (tmpfs), create all mountpoint directories, and validate cleanly with findmnt --verify.",
      difficulty: "medium",
      tags: ["lfcs", "storage", "operations"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\nFSTAB="/etc/fstab"\n\nnorm_opts() {\n  printf \'%s\\n\' "$1" | tr \',\' \'\\n\' | sort | tr \'\\n\' \',\' | sed \'s/,$//\'\n}\n\n# Verify a single fstab entry by mountpoint (exact 6 fields, unique target)\nverify_entry() {\n  exp_src="$1"\n  exp_tgt="$2"\n  exp_fstype="$3"\n  exp_opts=$(norm_opts "$4")\n  exp_dump="$5"\n  exp_pass="$6"\n\n  match_count=$(awk -v t="$exp_tgt" \'\n    /^[[:space:]]*#/ || /^[[:space:]]*$/ { next }\n    $2 == t { c++ }\n    END { print c + 0 }\n  \' "$FSTAB" 2>/dev/null)\n\n  if [ "$match_count" != "1" ]; then\n    return 1\n  fi\n\n  line=$(awk -v t="$exp_tgt" \'\n    /^[[:space:]]*#/ || /^[[:space:]]*$/ { next }\n    $2 == t { print $1, $2, $3, $4, $5, $6, NF; exit }\n  \' "$FSTAB" 2>/dev/null)\n\n  set -- $line\n  if [ "${7:-0}" != "6" ]; then\n    return 1\n  fi\n  got_opts=$(norm_opts "$4")\n  if [ "$1" = "$exp_src" ] && [ "$2" = "$exp_tgt" ] && [ "$3" = "$exp_fstype" ] && [ "$got_opts" = "$exp_opts" ] && [ "$5" = "$exp_dump" ] && [ "$6" = "$exp_pass" ]; then\n    return 0\n  fi\n  return 1\n}\n\n# Check 1 (20 pts): Strict 6-field syntax and findmnt --verify clean (0 parse errors, 0 warnings, no non-UUID errors)\nc1_pass=false\nc1_msg="/etc/fstab does not exist."\nif [ -f "$FSTAB" ]; then\n  bad_lines=$(awk \'\n    /^[[:space:]]*#/ || /^[[:space:]]*$/ { next }\n    NF != 6 { bad++; next }\n    $5 !~ /^[01]$/ || $6 !~ /^[012]$/ { bad++; next }\n    END { print bad + 0 }\n  \' "$FSTAB" 2>/dev/null)\n\n  if [ "$bad_lines" != "0" ]; then\n    c1_msg="/etc/fstab has ${bad_lines} active line(s) without valid 6-field syntax (dump 0|1, pass 0|1|2)."\n  else\n    fm_out=$(findmnt --verify --tab-file "$FSTAB" 2>&1 || true)\n    parse_errs=$(printf \'%s\\n\' "$fm_out" | awk \'/parse error/ { print $1; exit }\')\n    warns=$(printf \'%s\\n\' "$fm_out" | awk \'/warning/ { for (i=1; i<=NF; i++) if ($i ~ /^warning/) { print $(i-1); exit } }\')\n    other_errs=$(printf \'%s\\n\' "$fm_out" | grep -E \'\\[E\\]\' | grep -v \'unreachable on boot required source: UUID=\' | wc -l | tr -d \' \')\n    if [ "${parse_errs:-0}" = "0" ] && [ "${warns:-0}" = "0" ] && [ "${other_errs:-0}" = "0" ]; then\n      c1_pass=true\n      c1_msg="/etc/fstab passes 6-field syntax and findmnt --verify (0 parse errors, 0 warnings)."\n      score=$((score + 20))\n    else\n      c1_msg="findmnt --verify reported parse errors (${parse_errs:-?}), warnings (${warns:-?}), or unexpected errors (${other_errs:-?})."\n    fi\n  fi\nfi\n\n# Check 2 (20 pts): Broken /srv/archive entry is fixed\nc2_pass=false\nc2_msg="Legacy /srv/archive entry in /etc/fstab is missing or still broken."\nif [ -f "$FSTAB" ]; then\n  if grep -Fq \'noatme\' "$FSTAB" 2>/dev/null; then\n    c2_msg="Option typo noatme is still present in /etc/fstab."\n  elif verify_entry "UUID=99999999-8888-7777-6666-555555555555" "/srv/archive" "ext4" "defaults,noatime" "0" "2"; then\n    c2_pass=true\n    c2_msg="/srv/archive entry is repaired with defaults,noatime 0 2."\n    score=$((score + 20))\n  else\n    c2_msg="/srv/archive entry must be: UUID=99999999-8888-7777-6666-555555555555 /srv/archive ext4 defaults,noatime 0 2."\n  fi\nfi\n\n# Check 3 (20 pts): /srv/data ext4 entry is present and exact\nc3_pass=false\nc3_msg="/srv/data entry is missing or incorrect in /etc/fstab."\nif [ -f "$FSTAB" ] && verify_entry "UUID=11111111-2222-3333-4444-555555555555" "/srv/data" "ext4" "defaults,noatime" "0" "2"; then\n  c3_pass=true\n  c3_msg="/srv/data ext4 entry matches required UUID, options, dump, and pass fields."\n  score=$((score + 20))\nfi\n\n# Check 4 (20 pts): /var/uploads (xfs) and /run/app-cache (tmpfs) entries are present and exact\nc4_pass=false\nc4_msg="/var/uploads or /run/app-cache entry is missing or incorrect in /etc/fstab."\nif [ -f "$FSTAB" ]; then\n  uploads_ok=false\n  cache_ok=false\n  if verify_entry "UUID=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" "/var/uploads" "xfs" "defaults,nodev,nosuid,noexec" "0" "2"; then\n    uploads_ok=true\n  fi\n  if verify_entry "tmpfs" "/run/app-cache" "tmpfs" "size=128m,mode=0755,noexec,nosuid" "0" "0"; then\n    cache_ok=true\n  fi\n  if [ "$uploads_ok" = "true" ] && [ "$cache_ok" = "true" ]; then\n    c4_pass=true\n    c4_msg="Both /var/uploads (xfs) and /run/app-cache (tmpfs) entries are properly configured."\n    score=$((score + 20))\n  elif [ "$uploads_ok" != "true" ]; then\n    c4_msg="/var/uploads entry must be: UUID=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee /var/uploads xfs defaults,nodev,nosuid,noexec 0 2."\n  else\n    c4_msg="/run/app-cache entry must be: tmpfs /run/app-cache tmpfs size=128m,mode=0755,noexec,nosuid 0 0."\n  fi\nfi\n\n# Check 5 (20 pts): All mountpoint directories exist and /etc/fstab.orig backup is preserved\nc5_pass=false\nc5_msg="One or more mountpoint directories are missing."\ndirs_ok=true\nmissing_item=""\nfor d in /srv/archive /srv/data /var/uploads /run/app-cache; do\n  if [ ! -d "$d" ]; then\n    dirs_ok=false\n    missing_item="$d"\n    break\n  fi\ndone\nif [ "$dirs_ok" = "true" ]; then\n  if [ ! -f /etc/fstab.orig ]; then\n    c5_msg="Backup file /etc/fstab.orig was removed."\n  else\n    c5_pass=true\n    c5_msg="All four mountpoint directories exist and /etc/fstab.orig is preserved."\n    score=$((score + 20))\n  fi\nelse\n  c5_msg="Mountpoint directory ${missing_item} does not exist."\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"/etc/fstab syntax and findmnt --verify checks","passed":%s,"weight":20,"message":"%s"},{"name":"Broken /srv/archive entry repaired","passed":%s,"weight":20,"message":"%s"},{"name":"/srv/data (ext4) entry configured","passed":%s,"weight":20,"message":"%s"},{"name":"/var/uploads (xfs) and /run/app-cache (tmpfs) entries configured","passed":%s,"weight":20,"message":"%s"},{"name":"Mountpoint directories exist and backup preserved","passed":%s,"weight":20,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg" \\\n  "$c5_pass" "$c5_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-git-branch-and-merge-fix": {
    info: {
      id: 104,
      slug: "lfcs-git-branch-and-merge-fix",
      title: "Git Branch Merge Conflict & Release Tag",
      description:
        "Resolve active Git merge conflicts in /srv/repo keeping both features, complete the merge commit on main, and create annotated tag v1.0.0.",
      difficulty: "medium",
      tags: ["lfcs", "git"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\nREPO=/srv/repo\n\n# Check 1 (25 pts): Merge commit completed cleanly on main integrating feature/metrics\nc1_pass=false\nc1_msg="Repository /srv/repo is missing or not a valid Git repository."\nif git -C "$REPO" rev-parse --is-inside-work-tree >/dev/null 2>&1; then\n  branch=$(git -C "$REPO" branch --show-current 2>/dev/null || true)\n  status=$(git -C "$REPO" status --porcelain 2>/dev/null || true)\n  parents=$(git -C "$REPO" rev-list --parents -n 1 HEAD 2>/dev/null || true)\n  parent_count=$(printf \'%s\\n\' "$parents" | awk \'{print NF - 1}\')\n  if [ "$branch" != "main" ]; then\n    c1_msg="Repository must be checked out on branch main."\n  elif [ -f "$REPO/.git/MERGE_HEAD" ]; then\n    c1_msg="Merge is still in progress; stage resolved files and run git commit."\n  elif [ -n "$status" ]; then\n    c1_msg="Working tree in /srv/repo is not clean."\n  elif [ "${parent_count:-0}" -lt 2 ]; then\n    c1_msg="HEAD on main is not a merge commit."\n  elif ! git -C "$REPO" merge-base --is-ancestor feature/metrics main 2>/dev/null; then\n    c1_msg="Branch feature/metrics is not merged into main."\n  else\n    c1_pass=true\n    c1_msg="Merge commit on main cleanly integrates feature/metrics with a clean working tree."\n    score=$((score + 25))\n  fi\nfi\n\n# Check 2 (25 pts): config.env keeps both features with zero conflict markers\nc2_pass=false\nc2_msg="File /srv/repo/config.env does not exist."\nif [ -f "$REPO/config.env" ]; then\n  if grep -Eq \'^(<<<<<<<|=======|>>>>>>>)\' "$REPO/config.env"; then\n    c2_msg="/srv/repo/config.env still contains Git merge conflict markers."\n  elif ! grep -Fxq \'APP_NAME=inventory\' "$REPO/config.env" || ! grep -Fxq \'LOG_LEVEL=info\' "$REPO/config.env"; then\n    c2_msg="/srv/repo/config.env is missing base settings APP_NAME=inventory or LOG_LEVEL=info."\n  elif ! grep -Fxq \'METRICS_ENABLED=true\' "$REPO/config.env"; then\n    c2_msg="/srv/repo/config.env is missing METRICS_ENABLED=true from feature/metrics."\n  elif ! grep -Fxq \'CACHE_TTL=300\' "$REPO/config.env"; then\n    c2_msg="/srv/repo/config.env is missing CACHE_TTL=300 from main."\n  else\n    c2_pass=true\n    c2_msg="/srv/repo/config.env keeps both CACHE_TTL=300 and METRICS_ENABLED=true cleanly."\n    score=$((score + 25))\n  fi\nfi\n\n# Check 3 (25 pts): app.sh keeps both features, passes bash -n, zero conflict markers\nc3_pass=false\nc3_msg="File /srv/repo/app.sh does not exist."\nif [ -f "$REPO/app.sh" ]; then\n  if grep -Eq \'^(<<<<<<<|=======|>>>>>>>)\' "$REPO/app.sh"; then\n    c3_msg="/srv/repo/app.sh still contains Git merge conflict markers."\n  elif ! bash -n "$REPO/app.sh" >/dev/null 2>&1; then\n    c3_msg="/srv/repo/app.sh failed bash -n syntax validation."\n  elif ! grep -Fq \'Starting inventory service\' "$REPO/app.sh"; then\n    c3_msg="/srv/repo/app.sh is missing the base startup message."\n  elif ! grep -Fq \'Metrics exporter enabled\' "$REPO/app.sh"; then\n    c3_msg="/srv/repo/app.sh is missing the metrics message from feature/metrics."\n  elif ! grep -Fq \'Cache layer initialized\' "$REPO/app.sh"; then\n    c3_msg="/srv/repo/app.sh is missing the cache message from main."\n  else\n    c3_pass=true\n    c3_msg="/srv/repo/app.sh passes syntax checks and preserves both features without conflict markers."\n    score=$((score + 25))\n  fi\nfi\n\n# Check 4 (25 pts): Annotated tag v1.0.0 points to main HEAD\nc4_pass=false\nc4_msg="Tag v1.0.0 does not exist in /srv/repo."\nif git -C "$REPO" rev-parse -q --verify refs/tags/v1.0.0 >/dev/null 2>&1; then\n  tag_type=$(git -C "$REPO" cat-file -t refs/tags/v1.0.0 2>/dev/null || true)\n  tag_target=$(git -C "$REPO" rev-list -n 1 v1.0.0 2>/dev/null || true)\n  head_sha=$(git -C "$REPO" rev-parse HEAD 2>/dev/null || true)\n  if [ "$tag_type" != "tag" ]; then\n    c4_msg="Tag v1.0.0 is a lightweight tag; create an annotated tag with git tag -a."\n  elif [ -z "$head_sha" ] || [ "$tag_target" != "$head_sha" ]; then\n    c4_msg="Annotated tag v1.0.0 does not point to the current HEAD merge commit on main."\n  else\n    c4_pass=true\n    c4_msg="Annotated tag v1.0.0 points to the completed merge commit on main."\n    score=$((score + 25))\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Merge commit completed cleanly on main","passed":%s,"weight":25,"message":"%s"},{"name":"config.env resolved keeping both features","passed":%s,"weight":25,"message":"%s"},{"name":"app.sh resolved cleanly and passes bash -n","passed":%s,"weight":25,"message":"%s"},{"name":"Annotated tag v1.0.0 points to merge commit","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-git-stash-and-cherry-pick": {
    info: {
      id: 105,
      slug: "lfcs-git-stash-and-cherry-pick",
      title: "Git Cherry-Pick & Secret Untracking",
      description:
        "Cherry-pick only the security fix commit from hotfix/auth onto release/v2, untrack .env without deleting it from disk, add .env to .gitignore, and commit cleanly.",
      difficulty: "medium",
      tags: ["lfcs", "git", "security"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\nREPO=/srv/service-repo\n\n# Check 1 (25 pts): On release/v2 with clean working tree and security fix applied in auth.sh\nc1_pass=false\nc1_msg="Repository /srv/service-repo is missing or not a valid Git repository."\nif git -C "$REPO" rev-parse --is-inside-work-tree >/dev/null 2>&1; then\n  branch=$(git -C "$REPO" branch --show-current 2>/dev/null || true)\n  status=$(git -C "$REPO" status --porcelain 2>/dev/null || true)\n  if [ "$branch" != "release/v2" ]; then\n    c1_msg="Repository must be checked out on branch release/v2."\n  elif [ -n "$status" ]; then\n    c1_msg="Working tree in /srv/service-repo is not clean; commit or ignore all pending changes."\n  elif [ ! -f "$REPO/auth.sh" ] || ! grep -Fq \'min_len=16\' "$REPO/auth.sh"; then\n    c1_msg="Security fix from hotfix/auth is not present in /srv/service-repo/auth.sh."\n  else\n    c1_pass=true\n    c1_msg="Security fix commit is cleanly applied and committed on release/v2."\n    score=$((score + 25))\n  fi\nfi\n\n# Check 2 (25 pts): Experimental commit from hotfix/auth was NOT merged or cherry-picked\nc2_pass=false\nc2_msg="Repository /srv/service-repo is missing."\nif git -C "$REPO" rev-parse --is-inside-work-tree >/dev/null 2>&1; then\n  if [ -e "$REPO/experimental.flag" ]; then\n    c2_msg="Experimental file experimental.flag is present; cherry-pick only the security commit, do not merge hotfix/auth."\n  elif git -C "$REPO" merge-base --is-ancestor hotfix/auth release/v2 2>/dev/null; then\n    c2_msg="Branch hotfix/auth was merged into release/v2 instead of cherry-picking only the security fix."\n  elif [ ! -f "$REPO/feature.txt" ] || [ "$(cat "$REPO/feature.txt" 2>/dev/null)" != "stable-v2" ]; then\n    c2_msg="File feature.txt was altered by the experimental commit."\n  else\n    c2_pass=true\n    c2_msg="Experimental commit from hotfix/auth was cleanly excluded from release/v2."\n    score=$((score + 25))\n  fi\nfi\n\n# Check 3 (25 pts): .env is untracked in Git while remaining intact on disk\nc3_pass=false\nc3_msg="Repository /srv/service-repo is missing."\nif git -C "$REPO" rev-parse --is-inside-work-tree >/dev/null 2>&1; then\n  if git -C "$REPO" ls-files --error-unmatch .env >/dev/null 2>&1; then\n    c3_msg="File .env is still tracked in Git; run git rm --cached .env and commit."\n  elif [ ! -f "$REPO/.env" ]; then\n    c3_msg="Local file /srv/service-repo/.env was deleted from disk; use git rm --cached .env to preserve it."\n  elif ! grep -Fxq \'API_SECRET=prod-secret-7482\' "$REPO/.env" || ! grep -Fxq \'DB_HOST=127.0.0.1\' "$REPO/.env"; then\n    c3_msg="Local file /srv/service-repo/.env does not have its original contents intact."\n  else\n    c3_pass=true\n    c3_msg=".env is untracked in Git while preserved intact on disk."\n    score=$((score + 25))\n  fi\nfi\n\n# Check 4 (25 pts): .gitignore contains .env, ignores .env, and preserves *.log\nc4_pass=false\nc4_msg="File /srv/service-repo/.gitignore does not exist."\nif [ -f "$REPO/.gitignore" ] && git -C "$REPO" rev-parse --is-inside-work-tree >/dev/null 2>&1; then\n  if ! git -C "$REPO" check-ignore -q .env 2>/dev/null; then\n    c4_msg="File .env is not ignored by /srv/service-repo/.gitignore."\n  elif ! grep -Fxq \'*.log\' "$REPO/.gitignore"; then\n    c4_msg="Existing *.log rule was removed from /srv/service-repo/.gitignore."\n  elif [ -n "$(git -C "$REPO" status --porcelain -- .gitignore 2>/dev/null || true)" ]; then\n    c4_msg="Changes to .gitignore have not been committed."\n  else\n    c4_pass=true\n    c4_msg=".gitignore ignores .env, preserves *.log, and is cleanly committed."\n    score=$((score + 25))\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Security fix cherry-picked onto clean release/v2","passed":%s,"weight":25,"message":"%s"},{"name":"Experimental commit excluded from release/v2","passed":%s,"weight":25,"message":"%s"},{"name":".env untracked in Git but preserved on disk","passed":%s,"weight":25,"message":"%s"},{"name":".gitignore updated and committed for .env","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-hard-and-soft-links": {
    info: {
      id: 101,
      slug: "lfcs-hard-and-soft-links",
      title: "Hard and Soft Links",
      description:
        "Create a hard link, configure a release symlink, prune broken symlinks safely, and record the shared inode number.",
      difficulty: "easy",
      tags: ["lfcs", "files", "storage"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\napp_ino=""\nif [ -f /srv/links/app.bin ] && [ ! -L /srv/links/app.bin ]; then\n  app_ino=$(stat -c \'%i\' /srv/links/app.bin 2>/dev/null || true)\nfi\n\n# Check 1 (25 pts): Hard link /srv/links/release.hard shares inode with /srv/links/app.bin\nc1_pass=false\nc1_msg="Hard link /srv/links/release.hard does not exist."\nif [ -L /srv/links/release.hard ]; then\n  c1_msg="/srv/links/release.hard is a symbolic link, not a hard link."\nelif [ -f /srv/links/release.hard ]; then\n  hard_ino=$(stat -c \'%i\' /srv/links/release.hard 2>/dev/null || true)\n  hard_nlink=$(stat -c \'%h\' /srv/links/release.hard 2>/dev/null || true)\n  if [ -n "$app_ino" ] && [ "$hard_ino" = "$app_ino" ] && [ "${hard_nlink:-0}" -ge 2 ]; then\n    c1_pass=true\n    c1_msg="/srv/links/release.hard is a hard link sharing inode ${app_ino} with /srv/links/app.bin."\n    score=$((score + 25))\n  else\n    c1_msg="/srv/links/release.hard does not share the same inode as /srv/links/app.bin."\n  fi\nfi\n\n# Check 2 (25 pts): Symlink /srv/links/current resolves to /srv/links/releases/v2\nc2_pass=false\nc2_msg="Symbolic link /srv/links/current does not exist."\nif [ -L /srv/links/current ]; then\n  resolved=$(readlink -f /srv/links/current 2>/dev/null || true)\n  if [ "$resolved" = "/srv/links/releases/v2" ] && [ -d /srv/links/current ]; then\n    c2_pass=true\n    c2_msg="/srv/links/current is a symbolic link resolving to /srv/links/releases/v2."\n    score=$((score + 25))\n  else\n    c2_msg="/srv/links/current does not resolve to /srv/links/releases/v2."\n  fi\nelif [ -e /srv/links/current ]; then\n  c2_msg="/srv/links/current exists but is not a symbolic link."\nfi\n\n# Check 3 (25 pts): Broken symlinks removed under /srv/links/broken/, valid entries preserved\nc3_pass=false\nc3_msg="Directory /srv/links/broken is missing."\nif [ -d /srv/links/broken ]; then\n  broken_left=$(find /srv/links/broken -xtype l 2>/dev/null || true)\n  if [ -n "$broken_left" ]; then\n    c3_msg="Broken symbolic links still exist under /srv/links/broken/."\n  elif [ ! -f /srv/links/broken/keep.txt ] || [ -L /srv/links/broken/keep.txt ]; then\n    c3_msg="Regular file /srv/links/broken/keep.txt was removed or modified."\n  elif [ ! -L /srv/links/broken/valid-v1.lnk ] || [ ! -e /srv/links/broken/valid-v1.lnk ]; then\n    c3_msg="Valid symbolic link /srv/links/broken/valid-v1.lnk was removed or broken."\n  else\n    c3_pass=true\n    c3_msg="All broken symlinks under /srv/links/broken/ were removed while valid entries remain intact."\n    score=$((score + 25))\n  fi\nfi\n\n# Check 4 (25 pts): /srv/links/inode.txt contains the shared inode number\nc4_pass=false\nc4_msg="File /srv/links/inode.txt does not exist."\nif [ -f /srv/links/inode.txt ]; then\n  recorded=$(tr -d \'[:space:]\' < /srv/links/inode.txt 2>/dev/null || true)\n  if [ -n "$app_ino" ] && [ "$recorded" = "$app_ino" ]; then\n    c4_pass=true\n    c4_msg="/srv/links/inode.txt matches the shared inode number ${app_ino}."\n    score=$((score + 25))\n  else\n    c4_msg="/srv/links/inode.txt does not contain the expected inode number of /srv/links/app.bin."\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Hard link /srv/links/release.hard shares inode","passed":%s,"weight":25,"message":"%s"},{"name":"Symlink /srv/links/current points to v2 release","passed":%s,"weight":25,"message":"%s"},{"name":"Broken symlinks removed safely under /srv/links/broken","passed":%s,"weight":25,"message":"%s"},{"name":"Shared inode recorded in /srv/links/inode.txt","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-http-socket-troubleshoot": {
    info: {
      id: 127,
      slug: "lfcs-http-socket-troubleshoot",
      title: "Troubleshoot Local HTTP Service and Health Checker",
      description:
        "Diagnose a broken health check using ss, nc, and curl, fix the misconfigured /etc/hosts alias for metrics.local and /etc/healthcheck/targets.conf, and save the passing check output.",
      difficulty: "medium",
      tags: ["lfcs", "networking", "http", "troubleshooting"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\nCONF=/etc/healthcheck/targets.conf\nRESULT=/var/log/healthcheck/result.txt\n\n# Check 1 (25 pts): metrics.local resolves to 127.0.0.1 and bad 198.51.100.77 entry removed\nc1_pass=false\nc1_msg="metrics.local does not resolve cleanly to 127.0.0.1."\nif grep -Eq \'^[[:space:]]*198\\.51\\.100\\.77[[:space:]].*metrics\\.local\' /etc/hosts 2>/dev/null; then\n  c1_msg="Stale 198.51.100.77 metrics.local entry is still present in /etc/hosts."\nelse\n  m_ip=$(getent hosts metrics.local 2>/dev/null | awk \'{print $1; exit}\' || true)\n  if [ "$m_ip" = "127.0.0.1" ]; then\n    c1_pass=true\n    c1_msg="metrics.local resolves to 127.0.0.1 and stale entry was removed."\n    score=$((score + 25))\n  fi\nfi\n\n# Check 2 (25 pts): /etc/healthcheck/targets.conf has TARGET_HOST=metrics.local, TARGET_PORT=18090, TARGET_PATH=/healthz\nc2_pass=false\nc2_msg="/etc/healthcheck/targets.conf does not specify metrics.local, port 18090, and path /healthz."\nif [ -f "$CONF" ]; then\n  t_host=$(awk -F= \'/^[[:space:]]*TARGET_HOST=/ {print $2}\' "$CONF" | tail -n 1 | tr -d \'[:space:]\')\n  t_port=$(awk -F= \'/^[[:space:]]*TARGET_PORT=/ {print $2}\' "$CONF" | tail -n 1 | tr -d \'[:space:]\')\n  t_path=$(awk -F= \'/^[[:space:]]*TARGET_PATH=/ {print $2}\' "$CONF" | tail -n 1 | tr -d \'[:space:]\')\n  if [ "$t_host" = "metrics.local" ] && [ "$t_port" = "18090" ] && [ "$t_path" = "/healthz" ]; then\n    c2_pass=true\n    c2_msg="/etc/healthcheck/targets.conf points to metrics.local:18090/healthz."\n    score=$((score + 25))\n  fi\nfi\n\n# Check 3 (25 pts): Running /usr/local/bin/verify-targets.sh live succeeds\nc3_pass=false\nc3_msg="Running /usr/local/bin/verify-targets.sh failed."\nlive_out=$(/usr/local/bin/verify-targets.sh 2>/dev/null || true)\nif /usr/local/bin/verify-targets.sh >/dev/null 2>&1 && \\\n   [ "$live_out" = "HEALTHCHECK PASS http://metrics.local:18090/healthz" ]; then\n  c3_pass=true\n  c3_msg="Live /usr/local/bin/verify-targets.sh passed against http://metrics.local:18090/healthz."\n  score=$((score + 25))\nfi\n\n# Check 4 (25 pts): /var/log/healthcheck/result.txt contains passing output\nc4_pass=false\nc4_msg="/var/log/healthcheck/result.txt is missing or does not contain the passing healthcheck output."\nif [ -f "$RESULT" ] && grep -Fq "HEALTHCHECK PASS http://metrics.local:18090/healthz" "$RESULT" 2>/dev/null; then\n  c4_pass=true\n  c4_msg="/var/log/healthcheck/result.txt recorded the passing healthcheck output."\n  score=$((score + 25))\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"metrics.local resolves to 127.0.0.1 in /etc/hosts","passed":%s,"weight":25,"message":"%s"},{"name":"/etc/healthcheck/targets.conf configured for 18090 /healthz","passed":%s,"weight":25,"message":"%s"},{"name":"Live /usr/local/bin/verify-targets.sh passes","passed":%s,"weight":25,"message":"%s"},{"name":"Passing output saved to /var/log/healthcheck/result.txt","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-incremental-tar-backup": {
    info: {
      id: 132,
      slug: "lfcs-incremental-tar-backup",
      title: "Incremental Tar Backups & Ordered Restore",
      description:
        "Create a GNU tar Level-0 backup of /srv/docs using a .snar snapshot, apply staged document changes, create a Level-1 incremental backup, and restore both archives in order into /srv/restored/docs so deleted files are cleanly removed.",
      difficulty: "medium",
      tags: ["lfcs", "storage", "archives"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\nSNAR="/srv/backups/docs.snar"\nFULL_TAR="/srv/backups/docs-full.tar.gz"\nINC_TAR="/srv/backups/docs-inc.tar.gz"\nSRC_DIR="/srv/docs"\nRESTORED_DIR="/srv/restored/docs"\n\ntmp_root=$(mktemp -d)\ntrap \'rm -rf "$tmp_root"\' EXIT\n\nfind_doc_root() {\n  base="$1"\n  for cand in "$base" "$base/docs" "$base/srv/docs"; do\n    if [ -f "$cand/README.md" ]; then\n      printf \'%s\' "$cand"\n      return 0\n    fi\n  done\n  return 1\n}\n\n# Check 1 (20 pts): Staged doc changes applied and snapshot file /srv/backups/docs.snar exists\nc1_pass=false\nc1_msg="Staged script /usr/local/bin/apply-doc-changes.sh has not been run yet."\nif [ -f /var/lib/doc-changes.applied ]; then\n  if [ ! -s "$SNAR" ]; then\n    c1_msg="Snapshot file /srv/backups/docs.snar is missing or empty."\n  elif head -c 7 "$SNAR" 2>/dev/null | grep -Fq \'GNU tar\'; then\n    c1_pass=true\n    c1_msg="Staged doc changes were applied and GNU tar snapshot /srv/backups/docs.snar is valid."\n    score=$((score + 20))\n  else\n    c1_msg="/srv/backups/docs.snar does not appear to be a GNU tar incremental snapshot file."\n  fi\nfi\n\n# Check 2 (20 pts): Level-0 archive docs-full.tar.gz captures pre-change state (v1 README + deprecated.md)\nc2_pass=false\nc2_msg="Level-0 archive /srv/backups/docs-full.tar.gz does not exist."\nif [ -f "$FULL_TAR" ]; then\n  if ! gzip -t "$FULL_TAR" >/dev/null 2>&1; then\n    c2_msg="/srv/backups/docs-full.tar.gz is not a valid gzip archive."\n  else\n    mkdir -p "$tmp_root/full"\n    if ! tar --listed-incremental=/dev/null -xzf "$FULL_TAR" -C "$tmp_root/full" >/dev/null 2>&1; then\n      c2_msg="Failed to extract /srv/backups/docs-full.tar.gz with --listed-incremental=/dev/null."\n    else\n      full_root=$(find_doc_root "$tmp_root/full" || true)\n      if [ -z "$full_root" ]; then\n        c2_msg="/srv/backups/docs-full.tar.gz does not contain README.md."\n      elif [ ! -f "$full_root/guides/deprecated.md" ] || ! grep -Fq \'v1.0\' "$full_root/README.md" 2>/dev/null; then\n        c2_msg="/srv/backups/docs-full.tar.gz does not contain the original Level-0 state (take Level-0 before running apply-doc-changes.sh)."\n      elif [ ! -f "$full_root/guides/deploy.md" ]; then\n        c2_msg="/srv/backups/docs-full.tar.gz is missing guides/deploy.md."\n      else\n        c2_pass=true\n        c2_msg="Level-0 archive /srv/backups/docs-full.tar.gz cleanly captured the pre-change /srv/docs state."\n        score=$((score + 20))\n      fi\n    fi\n  fi\nfi\n\n# Check 3 (20 pts): Level-1 archive docs-inc.tar.gz is truly incremental (contains new/modified, omits unchanged deploy.md)\nc3_pass=false\nc3_msg="Level-1 archive /srv/backups/docs-inc.tar.gz does not exist."\nif [ -f "$INC_TAR" ]; then\n  if ! gzip -t "$INC_TAR" >/dev/null 2>&1; then\n    c3_msg="/srv/backups/docs-inc.tar.gz is not a valid gzip archive."\n  else\n    inc_list=$(tar -tzf "$INC_TAR" 2>/dev/null || true)\n    if ! printf \'%s\\n\' "$inc_list" | grep -Eq \'(^|/)guides/rollback\\.md$\'; then\n      c3_msg="Level-1 archive /srv/backups/docs-inc.tar.gz is missing new file guides/rollback.md."\n    elif ! printf \'%s\\n\' "$inc_list" | grep -Eq \'(^|/)README\\.md$\'; then\n      c3_msg="Level-1 archive /srv/backups/docs-inc.tar.gz is missing modified README.md."\n    elif printf \'%s\\n\' "$inc_list" | grep -Eq \'(^|/)guides/deploy\\.md$\'; then\n      c3_msg="Level-1 archive /srv/backups/docs-inc.tar.gz includes unchanged guides/deploy.md (reuse docs.snar without deleting it)."\n    else\n      c3_pass=true\n      c3_msg="Level-1 archive /srv/backups/docs-inc.tar.gz is a valid incremental archive containing only changes."\n      score=$((score + 20))\n    fi\n  fi\nfi\n\n# Check 4 (20 pts): Independent ordered restore of full + inc archives reproduces /srv/docs exactly\nc4_pass=false\nc4_msg="Both /srv/backups/docs-full.tar.gz and /srv/backups/docs-inc.tar.gz are required for restore verification."\nif [ -f "$FULL_TAR" ] && [ -f "$INC_TAR" ] && [ -f /var/lib/doc-changes.applied ]; then\n  mkdir -p "$tmp_root/verify_restore"\n  if tar --listed-incremental=/dev/null -xzf "$FULL_TAR" -C "$tmp_root/verify_restore" >/dev/null 2>&1 \\\n    && tar --listed-incremental=/dev/null -xzf "$INC_TAR" -C "$tmp_root/verify_restore" >/dev/null 2>&1; then\n    vr_root=$(find_doc_root "$tmp_root/verify_restore" || true)\n    if [ -n "$vr_root" ] && diff -ru "$SRC_DIR" "$vr_root" >/dev/null 2>&1; then\n      c4_pass=true\n      c4_msg="Ordered restore of Level-0 and Level-1 archives reproduces /srv/docs identically."\n      score=$((score + 20))\n    else\n      c4_msg="Ordered restore of Level-0 + Level-1 archives does not match /srv/docs."\n    fi\n  else\n    c4_msg="Failed to extract Level-0 and Level-1 archives with --listed-incremental=/dev/null."\n  fi\nfi\n\n# Check 5 (20 pts): /srv/restored/docs matches /srv/docs exactly (including deletion of deprecated.md)\nc5_pass=false\nc5_msg="Restored directory /srv/restored/docs does not exist."\nif [ -d "$RESTORED_DIR" ]; then\n  if [ -e "$RESTORED_DIR/guides/deprecated.md" ]; then\n    c5_msg="Deleted file /srv/restored/docs/guides/deprecated.md still exists (extract with --listed-incremental=/dev/null)."\n  elif [ ! -f /var/lib/doc-changes.applied ]; then\n    c5_msg="Staged doc changes were not applied before restoring."\n  elif diff -ru "$SRC_DIR" "$RESTORED_DIR" >/dev/null 2>&1; then\n    c5_pass=true\n    c5_msg="/srv/restored/docs matches /srv/docs identically with deleted files removed."\n    score=$((score + 20))\n  else\n    c5_msg="/srv/restored/docs does not match /srv/docs."\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Staged changes applied and GNU tar .snar snapshot valid","passed":%s,"weight":20,"message":"%s"},{"name":"Level-0 archive captures pre-change /srv/docs","passed":%s,"weight":20,"message":"%s"},{"name":"Level-1 archive is truly incremental","passed":%s,"weight":20,"message":"%s"},{"name":"Archives support exact ordered incremental restore","passed":%s,"weight":20,"message":"%s"},{"name":"/srv/restored/docs matches /srv/docs exactly","passed":%s,"weight":20,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg" \\\n  "$c5_pass" "$c5_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-inode-and-stat-forensics": {
    info: {
      id: 107,
      slug: "lfcs-inode-and-stat-forensics",
      title: "Inode & File Metadata Forensics",
      description:
        "Investigate /srv/forensics using file, stat, and find -inum to identify a disguised script, all hardlink aliases of anchor.dat, and the newest regular file.",
      difficulty: "medium",
      tags: ["lfcs", "files", "storage", "troubleshooting"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\n# Check 1 (30 pts): /srv/forensics/disguised.txt identifies /srv/forensics/docs/notes.txt\nc1_pass=false\nc1_msg="File /srv/forensics/disguised.txt does not exist."\nif [ -f /srv/forensics/disguised.txt ]; then\n  val=$(sed \'/^[[:space:]]*$/d\' /srv/forensics/disguised.txt 2>/dev/null | tr -d \'\\r\' || true)\n  if [ "$val" = "/srv/forensics/docs/notes.txt" ]; then\n    c1_pass=true\n    c1_msg="/srv/forensics/disguised.txt accurately identifies /srv/forensics/docs/notes.txt."\n    score=$((score + 30))\n  else\n    c1_msg="/srv/forensics/disguised.txt must contain only the full path /srv/forensics/docs/notes.txt."\n  fi\nfi\n\n# Check 2 (35 pts): /srv/forensics/aliases.txt lists all sorted paths sharing anchor.dat\'s inode\nexp_aliases=$(printf \'/srv/forensics/anchor.dat\\n/srv/forensics/archive/mirror-b.dat\\n/srv/forensics/cache/mirror-a.dat\')\nc2_pass=false\nc2_msg="File /srv/forensics/aliases.txt does not exist."\nif [ -f /srv/forensics/aliases.txt ]; then\n  actual_aliases=$(sed \'/^[[:space:]]*$/d\' /srv/forensics/aliases.txt 2>/dev/null | tr -d \'\\r\' || true)\n  if [ "$actual_aliases" = "$exp_aliases" ]; then\n    c2_pass=true\n    c2_msg="/srv/forensics/aliases.txt lists all 3 hardlink paths sharing anchor.dat\'s inode in sorted order."\n    score=$((score + 35))\n  elif printf \'%s\\n\' "$actual_aliases" | grep -Fq \'copy-not-hardlink.dat\'; then\n    c2_msg="/srv/forensics/aliases.txt includes copy-not-hardlink.dat, which has a different inode than anchor.dat."\n  else\n    c2_msg="/srv/forensics/aliases.txt does not match the sorted list of paths sharing anchor.dat\'s inode."\n  fi\nfi\n\n# Check 3 (35 pts): /srv/forensics/newest.txt contains latest-capture.dat\nc3_pass=false\nc3_msg="File /srv/forensics/newest.txt does not exist."\nif [ -f /srv/forensics/newest.txt ]; then\n  newest_val=$(sed \'/^[[:space:]]*$/d\' /srv/forensics/newest.txt 2>/dev/null | tr -d \'\\r\' || true)\n  if [ "$newest_val" = "latest-capture.dat" ]; then\n    c3_pass=true\n    c3_msg="/srv/forensics/newest.txt accurately identifies latest-capture.dat."\n    score=$((score + 35))\n  elif [ "$newest_val" = "/srv/forensics/incoming/latest-capture.dat" ]; then\n    c3_msg="/srv/forensics/newest.txt contains the full path; write only the filename (basename)."\n  else\n    c3_msg="/srv/forensics/newest.txt does not contain the newest original regular file\'s filename."\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Disguised script path in /srv/forensics/disguised.txt","passed":%s,"weight":30,"message":"%s"},{"name":"Sorted hardlink aliases in /srv/forensics/aliases.txt","passed":%s,"weight":35,"message":"%s"},{"name":"Newest original filename in /srv/forensics/newest.txt","passed":%s,"weight":35,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-inode-exhaustion-triage": {
    info: {
      id: 129,
      slug: "lfcs-inode-exhaustion-triage",
      title: "Inode Exhaustion Triage & Safe Cleanup",
      description:
        "Locate the directory flooded with 1,500 stale *.tmp files under /var/spool, safely delete only the *.tmp files while preserving all *.msg files, and record the cleanup summary in /srv/storage/inode-report.txt.",
      difficulty: "easy",
      tags: ["lfcs", "storage", "files", "troubleshooting"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\nQUEUE_DIR="/var/spool/mailqueue"\nREPORT_FILE="/srv/storage/inode-report.txt"\n\n# Check 1 (25 pts): Zero *.tmp files remain anywhere under /var/spool/mailqueue\nc1_pass=false\nc1_msg="Directory /var/spool/mailqueue does not exist."\nif [ -d "$QUEUE_DIR" ]; then\n  tmp_count=$(find "$QUEUE_DIR" -type f -name \'*.tmp\' 2>/dev/null | wc -l | tr -d \' \')\n  if [ "$tmp_count" = "0" ]; then\n    c1_pass=true\n    c1_msg="All stale *.tmp files were removed from /var/spool/mailqueue and its subdirectories."\n    score=$((score + 25))\n  else\n    c1_msg="Found ${tmp_count} remaining *.tmp files under /var/spool/mailqueue."\n  fi\nfi\n\n# Check 2 (30 pts): All 12 critical *.msg files and subdirectories are preserved intact\nc2_pass=false\nc2_msg="Directory /var/spool/mailqueue does not exist."\nif [ -d "$QUEUE_DIR" ]; then\n  msg_ok=true\n  msg_err=""\n\n  for sub in incoming retry archive; do\n    if [ ! -d "${QUEUE_DIR}/${sub}" ]; then\n      msg_ok=false\n      msg_err="Subdirectory ${QUEUE_DIR}/${sub} is missing."\n      break\n    fi\n  done\n\n  if [ "$msg_ok" = "true" ]; then\n    for spec in \\\n      "root-01.msg:msg-id=001" \\\n      "root-02.msg:msg-id=002" \\\n      "root-03.msg:msg-id=003" \\\n      "root-04.msg:msg-id=004" \\\n      "incoming/inc-05.msg:msg-id=005" \\\n      "incoming/inc-06.msg:msg-id=006" \\\n      "incoming/inc-07.msg:msg-id=007" \\\n      "incoming/inc-08.msg:msg-id=008" \\\n      "retry/ret-09.msg:msg-id=009" \\\n      "retry/ret-10.msg:msg-id=010" \\\n      "archive/arc-11.msg:msg-id=011" \\\n      "archive/arc-12.msg:msg-id=012"; do\n      rel="${spec%%:*}"\n      expected="${spec#*:}"\n      full="${QUEUE_DIR}/${rel}"\n      if [ ! -f "$full" ]; then\n        msg_ok=false\n        msg_err="Critical message file ${full} is missing."\n        break\n      fi\n      if ! grep -Fq "$expected" "$full" 2>/dev/null; then\n        msg_ok=false\n        msg_err="Critical message file ${full} was modified."\n        break\n      fi\n    done\n  fi\n\n  if [ "$msg_ok" = "true" ]; then\n    c2_pass=true\n    c2_msg="All 12 critical *.msg files and queue subdirectories are intact."\n    score=$((score + 30))\n  else\n    c2_msg="$msg_err"\n  fi\nfi\n\n# Check 3 (20 pts): Exactly 12 regular files remain under /var/spool/mailqueue\nc3_pass=false\nc3_msg="Directory /var/spool/mailqueue does not exist."\nif [ -d "$QUEUE_DIR" ]; then\n  total_files=$(find "$QUEUE_DIR" -type f 2>/dev/null | wc -l | tr -d \' \')\n  if [ "$total_files" = "12" ]; then\n    c3_pass=true\n    c3_msg="Exactly 12 regular files remain under /var/spool/mailqueue."\n    score=$((score + 20))\n  else\n    c3_msg="Expected 12 regular files under /var/spool/mailqueue, found ${total_files}."\n  fi\nfi\n\n# Check 4 (25 pts): /srv/storage/inode-report.txt accurately records directory and remaining count\nc4_pass=false\nc4_msg="Report file /srv/storage/inode-report.txt does not exist."\nif [ -f "$REPORT_FILE" ]; then\n  dir_val=$(grep -E \'^DIRECTORY=\' "$REPORT_FILE" 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -d \' \\r\' || true)\n  cnt_val=$(grep -E \'^REMAINING_FILES=\' "$REPORT_FILE" 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -d \' \\r\' || true)\n  dir_val="${dir_val%/}"\n  if [ "$dir_val" = "/var/spool/mailqueue" ] && [ "$cnt_val" = "12" ]; then\n    c4_pass=true\n    c4_msg="/srv/storage/inode-report.txt records DIRECTORY=/var/spool/mailqueue and REMAINING_FILES=12."\n    score=$((score + 25))\n  else\n    c4_msg="/srv/storage/inode-report.txt must contain DIRECTORY=/var/spool/mailqueue and REMAINING_FILES=12."\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"All stale *.tmp files deleted","passed":%s,"weight":25,"message":"%s"},{"name":"Critical *.msg files and subdirectories preserved","passed":%s,"weight":30,"message":"%s"},{"name":"Remaining file count is exactly 12","passed":%s,"weight":20,"message":"%s"},{"name":"Cleanup report recorded in /srv/storage/inode-report.txt","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-lock-and-offboard-user": {
    info: {
      id: 93,
      slug: "lfcs-lock-and-offboard-user",
      title: "Lock and Offboard a User",
      description:
        "Offboard user former by locking the account, setting /usr/sbin/nologin, removing sudo membership, and archiving /home/former/work to /srv/archive/former owned by archive:archive.",
      difficulty: "easy",
      tags: ["lfcs", "users", "permissions", "security"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\nuser_in_group() {\n  _u="$1"\n  _g="$2"\n  _groups=$(id -nG "$_u" 2>/dev/null || true)\n  for _grp in $_groups; do\n    if [ "$_grp" = "$_g" ]; then\n      return 0\n    fi\n  done\n  return 1\n}\n\n# Check 1 (20 pts): User former exists and password is locked\nc1_pass=false\nc1_msg="User former does not exist."\n_passwd=$(getent passwd former 2>/dev/null || true)\nif [ -n "$_passwd" ]; then\n  _hash=$(getent shadow former 2>/dev/null | cut -d: -f2)\n  case "$_hash" in\n    !*)\n      c1_pass=true\n      c1_msg="User former exists and account password is locked."\n      score=$((score + 20))\n      ;;\n    *)\n      c1_msg="User former password is not locked (use usermod -L or passwd -l)."\n      ;;\n  esac\nfi\n\n# Check 2 (20 pts): User former shell is /usr/sbin/nologin\nc2_pass=false\nc2_msg="User former does not exist."\nif [ -n "$_passwd" ]; then\n  _shell=$(printf \'%s\\n\' "$_passwd" | cut -d: -f7)\n  if [ "$_shell" = "/usr/sbin/nologin" ]; then\n    c2_pass=true\n    c2_msg="User former login shell is set to /usr/sbin/nologin."\n    score=$((score + 20))\n  else\n    c2_msg="User former login shell must be /usr/sbin/nologin."\n  fi\nfi\n\n# Check 3 (20 pts): User former is removed from sudo group\nc3_pass=false\nc3_msg="User former does not exist."\nif [ -n "$_passwd" ]; then\n  if user_in_group former sudo; then\n    c3_msg="User former is still a member of the sudo group."\n  else\n    c3_pass=true\n    c3_msg="User former has been removed from the sudo group."\n    score=$((score + 20))\n  fi\nfi\n\n# Check 4 (20 pts): Archived work files (including nested & hidden) exist intact in /srv/archive/former\nc4_pass=false\nc4_msg="Archive directory /srv/archive/former does not exist."\nif [ -d /srv/archive/former ] && [ ! -L /srv/archive/former ]; then\n  _missing=""\n  if [ ! -f /srv/archive/former/report.txt ] || ! grep -Fq \'Q4 deployment notes and handoff checklist\' /srv/archive/former/report.txt 2>/dev/null; then\n    _missing="${_missing}report.txt "\n  fi\n  if [ ! -f /srv/archive/former/scripts/deploy.sh ] || ! grep -Fq \'echo deploying\' /srv/archive/former/scripts/deploy.sh 2>/dev/null; then\n    _missing="${_missing}scripts/deploy.sh "\n  fi\n  if [ ! -f /srv/archive/former/.env.bak ] || ! grep -Fq \'ARCHIVE_TAG=handoff-2026\' /srv/archive/former/.env.bak 2>/dev/null; then\n    _missing="${_missing}.env.bak "\n  fi\n  if [ -z "$_missing" ]; then\n    c4_pass=true\n    c4_msg="All work files (report.txt, scripts/deploy.sh, .env.bak) are archived intact in /srv/archive/former."\n    score=$((score + 20))\n  else\n    c4_msg="Missing or incomplete archived files in /srv/archive/former (check nested subdirectories and hidden dotfiles)."\n  fi\nfi\n\n# Check 5 (20 pts): /srv/archive/former recursively owned by archive:archive\nc5_pass=false\nc5_msg="Archive directory /srv/archive/former does not exist."\nif [ -d /srv/archive/former ] && [ ! -L /srv/archive/former ]; then\n  if ! getent passwd archive >/dev/null 2>&1 || ! getent group archive >/dev/null 2>&1; then\n    c5_msg="Account archive:archive does not exist."\n  else\n    _bad=$(find /srv/archive/former \\( ! -user archive -o ! -group archive \\) 2>/dev/null || true)\n    if [ -z "$_bad" ]; then\n      c5_pass=true\n      c5_msg="/srv/archive/former and all archived contents are owned by archive:archive."\n      score=$((score + 20))\n    else\n      c5_msg="One or more entries under /srv/archive/former are not owned by archive:archive."\n    fi\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"User former account locked","passed":%s,"weight":20,"message":"%s"},{"name":"Login shell set to /usr/sbin/nologin","passed":%s,"weight":20,"message":"%s"},{"name":"Removed former from sudo group","passed":%s,"weight":20,"message":"%s"},{"name":"Work directory archived intact to /srv/archive/former","passed":%s,"weight":20,"message":"%s"},{"name":"Archive recursively owned by archive:archive","passed":%s,"weight":20,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg" \\\n  "$c5_pass" "$c5_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-logrotate-policy": {
    info: {
      id: 113,
      slug: "lfcs-logrotate-policy",
      title: "Configure and Test a Logrotate Policy",
      description:
        "Create /etc/logrotate.d/payments-api for /var/log/payments-api/*.log with daily rotation, 14-day retention, delayed compression, and 0640 payments:adm creation permissions, validate with logrotate -d, and execute a forced rotation.",
      difficulty: "medium",
      tags: ["lfcs", "logs", "scheduling", "operations"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nCFG="/etc/logrotate.d/payments-api"\n\n# Check 1 (25 pts): config exists, owned root:root, mode 0644, targets /var/log/payments-api/*.log, passes logrotate -d\nc1_pass=false\nc1_msg="Configuration file /etc/logrotate.d/payments-api does not exist."\nif [ -f "$CFG" ]; then\n  _owner=$(stat -c \'%U:%G\' "$CFG" 2>/dev/null || true)\n  _mode=$(stat -c \'%a\' "$CFG" 2>/dev/null || true)\n  if [ "$_owner" != "root:root" ] || [ "$_mode" != "644" ]; then\n    c1_msg="/etc/logrotate.d/payments-api must be owned by root:root with mode 0644 (found ${_owner} ${_mode})."\n  elif ! grep -Eq \'^[[:space:]]*/var/log/payments-api/\\*\\.log([[:space:]]|\\{)\' "$CFG"; then\n    c1_msg="/etc/logrotate.d/payments-api must target /var/log/payments-api/*.log."\n  elif ! logrotate -d "$CFG" >/dev/null 2>&1; then\n    c1_msg="logrotate -d /etc/logrotate.d/payments-api reported errors."\n  else\n    c1_pass=true\n    c1_msg="/etc/logrotate.d/payments-api is valid (0644 root:root) and passes logrotate -d."\n    score=$((score + 25))\n  fi\nfi\n\n# Check 2 (25 pts): all required directives present\nc2_pass=false\nc2_msg="Configuration file /etc/logrotate.d/payments-api does not exist."\nif [ -f "$CFG" ]; then\n  _missing=""\n  grep -Eq \'^[[:space:]]*daily([[:space:]]|$)\' "$CFG" || _missing="${_missing} daily"\n  grep -Eq \'^[[:space:]]*rotate[[:space:]]+14([[:space:]]|$)\' "$CFG" || _missing="${_missing} \'rotate 14\'"\n  grep -Eq \'^[[:space:]]*compress([[:space:]]|$)\' "$CFG" || _missing="${_missing} compress"\n  grep -Eq \'^[[:space:]]*delaycompress([[:space:]]|$)\' "$CFG" || _missing="${_missing} delaycompress"\n  grep -Eq \'^[[:space:]]*missingok([[:space:]]|$)\' "$CFG" || _missing="${_missing} missingok"\n  grep -Eq \'^[[:space:]]*notifempty([[:space:]]|$)\' "$CFG" || _missing="${_missing} notifempty"\n  grep -Eq \'^[[:space:]]*create[[:space:]]+0?640[[:space:]]+payments[[:space:]]+adm([[:space:]]|$)\' "$CFG" || _missing="${_missing} \'create 0640 payments adm\'"\n  if [ -z "$_missing" ]; then\n    c2_pass=true\n    c2_msg="All required logrotate directives are configured."\n    score=$((score + 25))\n  else\n    c2_msg="/etc/logrotate.d/payments-api is missing required directive(s):${_missing}."\n  fi\nfi\n\n# Check 3 (25 pts): forced rotation produced non-empty .log.1 files (uncompressed due to delaycompress)\nc3_pass=false\nc3_msg="Rotated log files /var/log/payments-api/api.log.1 and worker.log.1 were not found (run logrotate -f)."\nif [ -s /var/log/payments-api/api.log.1 ] && [ -s /var/log/payments-api/worker.log.1 ]; then\n  c3_pass=true\n  c3_msg="Forced rotation succeeded: api.log.1 and worker.log.1 exist and contain the rotated log entries."\n  score=$((score + 25))\nelif [ -f /var/log/payments-api/api.log.1.gz ] || [ -f /var/log/payments-api/worker.log.1.gz ]; then\n  c3_msg="Found .log.1.gz instead of uncompressed .log.1; verify delaycompress is configured before rotating."\nfi\n\n# Check 4 (25 pts): fresh api.log and worker.log created with mode 0640 and owner payments:adm\nc4_pass=false\nc4_msg="Fresh /var/log/payments-api/api.log or worker.log is missing."\nif [ -f /var/log/payments-api/api.log ] && [ -f /var/log/payments-api/worker.log ]; then\n  _o1=$(stat -c \'%U:%G\' /var/log/payments-api/api.log 2>/dev/null || true)\n  _m1=$(stat -c \'%a\' /var/log/payments-api/api.log 2>/dev/null || true)\n  _s1=$(stat -c \'%s\' /var/log/payments-api/api.log 2>/dev/null || true)\n  _o2=$(stat -c \'%U:%G\' /var/log/payments-api/worker.log 2>/dev/null || true)\n  _m2=$(stat -c \'%a\' /var/log/payments-api/worker.log 2>/dev/null || true)\n  _s2=$(stat -c \'%s\' /var/log/payments-api/worker.log 2>/dev/null || true)\n  if [ "$_o1" = "payments:adm" ] && [ "$_m1" = "640" ] && [ "$_o2" = "payments:adm" ] && [ "$_m2" = "640" ] && [ "$_s1" = "0" ] && [ "$_s2" = "0" ]; then\n    c4_pass=true\n    c4_msg="Fresh api.log and worker.log exist with owner payments:adm and mode 0640."\n    score=$((score + 25))\n  else\n    c4_msg="Expected empty api.log and worker.log owned by payments:adm with mode 0640 after forced rotation."\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Logrotate config valid (logrotate -d)","passed":%s,"weight":25,"message":"%s"},{"name":"All required policy directives present","passed":%s,"weight":25,"message":"%s"},{"name":"Forced rotation produced .log.1 files","passed":%s,"weight":25,"message":"%s"},{"name":"Fresh logs recreated as 0640 payments:adm","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-lsof-deleted-open-files": {
    info: {
      id: 130,
      slug: "lfcs-lsof-deleted-open-files",
      title: "Reclaim Disk Space from Deleted Open Files",
      description:
        "Identify the running process holding the deleted 12 MiB /var/log/legacy/ghost.log file open using lsof +L1 or /proc, record its original PID in /srv/storage/reclaimed.txt, and reclaim the leaked disk space cleanly.",
      difficulty: "medium",
      tags: ["lfcs", "storage", "processes", "troubleshooting"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\nORIG_PID_FILE="/var/lib/log-writer/initial.pid"\nREPORT_FILE="/srv/storage/reclaimed.txt"\n\n# Check 1 (30 pts): No deleted ghost.log FD > 1 MiB remains open\nc1_pass=true\nc1_msg="No deleted ghost.log file descriptor larger than 1 MiB remains open."\nleaked_desc=""\nfor fdpath in /proc/[0-9]*/fd/*; do\n  [ -e "$fdpath" ] || [ -L "$fdpath" ] || continue\n  target=$(readlink "$fdpath" 2>/dev/null || true)\n  case "$target" in\n    *"ghost.log"*"(deleted)"*)\n      fsize=$(stat -L -c \'%s\' "$fdpath" 2>/dev/null || echo 0)\n      if [ "$fsize" -gt 1048576 ] 2>/dev/null; then\n        c1_pass=false\n        leaked_desc="${fdpath} (${fsize} bytes)"\n        break\n      fi\n      ;;\n  esac\ndone\nif [ "$c1_pass" = "true" ]; then\n  score=$((score + 30))\nelse\n  c1_msg="Leaked deleted ghost.log FD is still open at ${leaked_desc}."\nfi\n\n# Check 2 (25 pts): log-writer.sh service is running cleanly\nc2_pass=false\nc2_msg="Worker /usr/local/bin/log-writer.sh is not running (truncate FD or use /usr/local/bin/restart-log-writer.sh)."\nif pgrep -f \'/usr/local/bin/log-writer\\.sh\' >/dev/null 2>&1; then\n  c2_pass=true\n  c2_msg="Worker /usr/local/bin/log-writer.sh is running."\n  score=$((score + 25))\nfi\n\n# Check 3 (30 pts): /srv/storage/reclaimed.txt contains the exact original PID\nc3_pass=false\nc3_msg="File /srv/storage/reclaimed.txt does not exist."\norig_pid=$(tr -dc \'0-9\' < "$ORIG_PID_FILE" 2>/dev/null || true)\nif [ -f "$REPORT_FILE" ]; then\n  recorded_pid=$(head -n 1 "$REPORT_FILE" 2>/dev/null | tr -d \' \\t\\r\\n\' || true)\n  if [ -n "$orig_pid" ] && [ "$recorded_pid" = "$orig_pid" ]; then\n    c3_pass=true\n    c3_msg="/srv/storage/reclaimed.txt matches the original leaking PID (${orig_pid})."\n    score=$((score + 30))\n  else\n    c3_msg="Expected original PID ${orig_pid} in /srv/storage/reclaimed.txt, got \'${recorded_pid}\'."\n  fi\nfi\n\n# Check 4 (15 pts): /var/log/legacy/ghost.log is not left behind as a large file on disk\nc4_pass=false\nc4_msg="File /var/log/legacy/ghost.log still occupies more than 1 MiB on disk."\nif [ ! -e /var/log/legacy/ghost.log ]; then\n  c4_pass=true\n  c4_msg="No large leftover /var/log/legacy/ghost.log file exists on disk."\n  score=$((score + 15))\nelse\n  disk_sz=$(stat -c \'%s\' /var/log/legacy/ghost.log 2>/dev/null || echo 0)\n  if [ "$disk_sz" -le 1048576 ] 2>/dev/null; then\n    c4_pass=true\n    c4_msg="/var/log/legacy/ghost.log is <= 1 MiB on disk."\n    score=$((score + 15))\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Leaked deleted ghost.log FD reclaimed","passed":%s,"weight":30,"message":"%s"},{"name":"log-writer.sh service is running","passed":%s,"weight":25,"message":"%s"},{"name":"Original PID recorded in /srv/storage/reclaimed.txt","passed":%s,"weight":30,"message":"%s"},{"name":"No large leftover ghost.log on disk","passed":%s,"weight":15,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-netplan-static-config": {
    info: {
      id: 125,
      slug: "lfcs-netplan-static-config",
      title: "Author Static Netplan v2 Configuration",
      description:
        "Write a valid Netplan v2 YAML file at /etc/netplan/60-static-lan.yaml with static IPv4 addressing, default route, DNS nameservers, search domain, and strict 0600 permissions.",
      difficulty: "medium",
      tags: ["lfcs", "networking", "permissions"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\nCFG=/etc/netplan/60-static-lan.yaml\n\n# Check 1 (20 pts): File exists, root:root, mode 0600, valid YAML dict\nc1_pass=false\nc1_msg="/etc/netplan/60-static-lan.yaml does not exist."\nyaml_ok=false\nif [ -f "$CFG" ] && [ ! -L "$CFG" ]; then\n  own=$(stat -c \'%U:%G\' "$CFG" 2>/dev/null || true)\n  mod=$(stat -c \'%a\' "$CFG" 2>/dev/null || true)\n  if python3 -c \'\nimport sys, yaml\nwith open(sys.argv[1], "r", encoding="utf-8") as f:\n    data = yaml.safe_load(f)\nsys.exit(0 if isinstance(data, dict) else 1)\n\' "$CFG" >/dev/null 2>&1; then\n    yaml_ok=true\n  fi\n  if [ "$own" != "root:root" ]; then\n    c1_msg="/etc/netplan/60-static-lan.yaml must be owned by root:root."\n  elif [ "$mod" != "600" ]; then\n    c1_msg="/etc/netplan/60-static-lan.yaml must have mode 0600 (got ${mod})."\n  elif [ "$yaml_ok" != "true" ]; then\n    c1_msg="/etc/netplan/60-static-lan.yaml is not valid YAML."\n  else\n    c1_pass=true\n    c1_msg="/etc/netplan/60-static-lan.yaml (0600, root:root) is valid YAML."\n    score=$((score + 20))\n  fi\nfi\n\n# Check 2 (20 pts): network.version == 2 and eth0.dhcp4 is False\nc2_pass=false\nc2_msg="Netplan version 2 or eth0 dhcp4: false is not configured."\nif [ "$yaml_ok" = "true" ]; then\n  if python3 -c \'\nimport sys, yaml\nwith open(sys.argv[1], "r", encoding="utf-8") as f:\n    d = yaml.safe_load(f)\nnet = d.get("network") if isinstance(d, dict) else None\neth0 = net.get("ethernets", {}).get("eth0") if isinstance(net, dict) and isinstance(net.get("ethernets"), dict) else None\nok = isinstance(net, dict) and net.get("version") == 2 and isinstance(eth0, dict) and (eth0.get("dhcp4") is False)\nsys.exit(0 if ok else 1)\n\' "$CFG" >/dev/null 2>&1; then\n    c2_pass=true\n    c2_msg="Netplan v2 and eth0 dhcp4: false are configured."\n    score=$((score + 20))\n  fi\nfi\n\n# Check 3 (20 pts): eth0 addresses includes 192.168.50.25/24\nc3_pass=false\nc3_msg="eth0 addresses does not include 192.168.50.25/24."\nif [ "$yaml_ok" = "true" ]; then\n  if python3 -c \'\nimport sys, yaml\nwith open(sys.argv[1], "r", encoding="utf-8") as f:\n    d = yaml.safe_load(f)\neth0 = (d or {}).get("network", {}).get("ethernets", {}).get("eth0", {})\naddrs = eth0.get("addresses") if isinstance(eth0, dict) else None\nok = isinstance(addrs, list) and "192.168.50.25/24" in addrs\nsys.exit(0 if ok else 1)\n\' "$CFG" >/dev/null 2>&1; then\n    c3_pass=true\n    c3_msg="eth0 static address 192.168.50.25/24 is configured."\n    score=$((score + 20))\n  fi\nfi\n\n# Check 4 (20 pts): eth0 routes includes default route via 192.168.50.1\nc4_pass=false\nc4_msg="eth0 routes does not define a default route via 192.168.50.1."\nif [ "$yaml_ok" = "true" ]; then\n  if python3 -c \'\nimport sys, yaml\nwith open(sys.argv[1], "r", encoding="utf-8") as f:\n    d = yaml.safe_load(f)\neth0 = (d or {}).get("network", {}).get("ethernets", {}).get("eth0", {})\nroutes = eth0.get("routes") if isinstance(eth0, dict) else None\nok = isinstance(routes, list) and any(\n    isinstance(r, dict) and r.get("to") in ("default", "0.0.0.0/0") and r.get("via") == "192.168.50.1"\n    for r in routes\n)\nsys.exit(0 if ok else 1)\n\' "$CFG" >/dev/null 2>&1; then\n    c4_pass=true\n    c4_msg="eth0 default route via 192.168.50.1 is configured using routes."\n    score=$((score + 20))\n  fi\nfi\n\n# Check 5 (20 pts): nameservers has 1.1.1.1, 9.9.9.9 and search corp.internal\nc5_pass=false\nc5_msg="eth0 nameservers must include 1.1.1.1, 9.9.9.9, and search domain corp.internal."\nif [ "$yaml_ok" = "true" ]; then\n  if python3 -c \'\nimport sys, yaml\nwith open(sys.argv[1], "r", encoding="utf-8") as f:\n    d = yaml.safe_load(f)\neth0 = (d or {}).get("network", {}).get("ethernets", {}).get("eth0", {})\nns = eth0.get("nameservers") if isinstance(eth0, dict) else None\naddrs = ns.get("addresses") if isinstance(ns, dict) else None\nsearch = ns.get("search") if isinstance(ns, dict) else None\nok = (\n    isinstance(addrs, list) and "1.1.1.1" in addrs and "9.9.9.9" in addrs\n    and isinstance(search, list) and "corp.internal" in search\n)\nsys.exit(0 if ok else 1)\n\' "$CFG" >/dev/null 2>&1; then\n    c5_pass=true\n    c5_msg="eth0 nameservers (1.1.1.1, 9.9.9.9) and search domain corp.internal are configured."\n    score=$((score + 20))\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Valid YAML at /etc/netplan/60-static-lan.yaml (0600, root:root)","passed":%s,"weight":20,"message":"%s"},{"name":"Netplan version 2 and dhcp4 false on eth0","passed":%s,"weight":20,"message":"%s"},{"name":"Static address 192.168.50.25/24 configured","passed":%s,"weight":20,"message":"%s"},{"name":"Default route via 192.168.50.1 configured","passed":%s,"weight":20,"message":"%s"},{"name":"Nameservers 1.1.1.1, 9.9.9.9 and search corp.internal","passed":%s,"weight":20,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg" \\\n  "$c5_pass" "$c5_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-nginx-reverse-proxy": {
    info: {
      id: 123,
      slug: "lfcs-nginx-reverse-proxy",
      title: "Configure Nginx Reverse Proxy",
      description:
        "Configure an Nginx reverse proxy at /etc/nginx/sites-available/app-proxy listening on 127.0.0.1:8080, forwarding /api/ with Host and X-Forwarded-For headers to http://127.0.0.1:9000.",
      difficulty: "medium",
      tags: ["lfcs", "networking", "http", "services"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\n# Check 1 (25 pts): app-proxy symlink enabled, default removed, nginx -t passes\nc1_pass=false\nc1_msg="Nginx site app-proxy is not properly enabled or nginx -t failed."\nif [ -e /etc/nginx/sites-enabled/default ] || [ -L /etc/nginx/sites-enabled/default ]; then\n  c1_msg="/etc/nginx/sites-enabled/default must be removed."\nelif [ ! -L /etc/nginx/sites-enabled/app-proxy ]; then\n  c1_msg="/etc/nginx/sites-enabled/app-proxy must be a symlink to /etc/nginx/sites-available/app-proxy."\nelse\n  target=$(readlink -f /etc/nginx/sites-enabled/app-proxy 2>/dev/null || true)\n  if [ "$target" != "/etc/nginx/sites-available/app-proxy" ] || [ ! -f /etc/nginx/sites-available/app-proxy ]; then\n    c1_msg="/etc/nginx/sites-enabled/app-proxy does not point to /etc/nginx/sites-available/app-proxy."\n  elif ! nginx -t >/dev/null 2>&1; then\n    c1_msg="Nginx configuration test (nginx -t) failed."\n  else\n    c1_pass=true\n    c1_msg="app-proxy symlink enabled, default removed, and nginx -t passed."\n    score=$((score + 25))\n  fi\nfi\n\n# Check 2 (25 pts): nginx running and listening on 127.0.0.1:8080\nc2_pass=false\nc2_msg="Nginx is not running and listening on 127.0.0.1:8080."\nif pgrep -x nginx >/dev/null 2>&1; then\n  if ss -tlnp 2>/dev/null | grep -Eq \'127\\.0\\.0\\.1:8080[[:space:]].*nginx\'; then\n    c2_pass=true\n    c2_msg="Nginx is running and listening on 127.0.0.1:8080."\n    score=$((score + 25))\n  else\n    c2_msg="Nginx is running, but not bound to 127.0.0.1:8080."\n  fi\nfi\n\n# Check 3 (25 pts): Live GET http://127.0.0.1:8080/api/info returns {"upstream":"app-v2"}\nc3_pass=false\nc3_msg="GET http://127.0.0.1:8080/api/info did not return expected upstream payload."\ncode=$(curl -sS --max-time 5 -o /dev/null -w \'%{http_code}\' http://127.0.0.1:8080/api/info 2>/dev/null || true)\nif [ "$code" = "200" ]; then\n  body=$(curl -fsS --max-time 5 http://127.0.0.1:8080/api/info 2>/dev/null || true)\n  if [ "$body" = \'{"upstream":"app-v2"}\' ]; then\n    c3_pass=true\n    c3_msg="GET http://127.0.0.1:8080/api/info returned HTTP 200 with upstream payload."\n    score=$((score + 25))\n  else\n    c3_msg="GET http://127.0.0.1:8080/api/info returned HTTP 200 with unexpected body."\n  fi\nelif [ -n "$code" ] && [ "$code" != "000" ]; then\n  c3_msg="GET http://127.0.0.1:8080/api/info returned HTTP ${code} (check proxy_pass trailing slash)."\nfi\n\n# Check 4 (25 pts): Host and X-Forwarded-For headers forwarded to upstream\nc4_pass=false\nc4_msg="Proxied request did not forward Host and X-Forwarded-For headers."\nhdrs=$(curl -sS --max-time 5 -D - -o /dev/null -H \'Host: proxycheck.local\' http://127.0.0.1:8080/api/info 2>/dev/null | tr -d \'\\r\' || true)\nif printf \'%s\\n\' "$hdrs" | grep -Eiq \'^x-seen-host:[[:space:]]*proxycheck\\.local(:8080)?$\' && \\\n   printf \'%s\\n\' "$hdrs" | grep -Eiq \'^x-seen-xff:[[:space:]]*.*127\\.0\\.0\\.1\'; then\n  c4_pass=true\n  c4_msg="Nginx forwarded Host and X-Forwarded-For headers to the upstream backend."\n  score=$((score + 25))\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"app-proxy enabled, default removed, nginx -t valid","passed":%s,"weight":25,"message":"%s"},{"name":"Nginx listening on 127.0.0.1:8080","passed":%s,"weight":25,"message":"%s"},{"name":"Proxied /api/info returns upstream JSON","passed":%s,"weight":25,"message":"%s"},{"name":"Host and X-Forwarded-For headers forwarded","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-nginx-tls-self-signed": {
    info: {
      id: 124,
      slug: "lfcs-nginx-tls-self-signed",
      title: "Configure Nginx HTTPS with Self-Signed TLS",
      description:
        "Generate a self-signed TLS certificate for portal.local, configure Nginx to serve HTTPS on 127.0.0.1:8443 from /var/www/portal and redirect HTTP on 127.0.0.1:8080 with 301.",
      difficulty: "hard",
      tags: ["lfcs", "networking", "http", "security"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\nCRT=/etc/ssl/certs/portal.crt\nKEY=/etc/ssl/private/portal.key\n\n# Check 1 (20 pts): Cert and key exist, key mode 0600, valid non-expired X.509 cert with CN=portal.local\nc1_pass=false\nc1_msg="TLS certificate or private key is missing or invalid."\nif [ -f "$CRT" ] && [ -f "$KEY" ]; then\n  key_mode=$(stat -c \'%a\' "$KEY" 2>/dev/null || true)\n  if [ "$key_mode" != "600" ]; then\n    c1_msg="/etc/ssl/private/portal.key must have permissions 0600 (got ${key_mode})."\n  elif ! openssl x509 -noout -in "$CRT" >/dev/null 2>&1; then\n    c1_msg="/etc/ssl/certs/portal.crt is not a valid X.509 certificate."\n  elif ! openssl x509 -checkend 0 -noout -in "$CRT" >/dev/null 2>&1; then\n    c1_msg="/etc/ssl/certs/portal.crt is expired."\n  else\n    subj=$(openssl x509 -noout -subject -nameopt RFC2253 -in "$CRT" 2>/dev/null | sed \'s/^subject=[[:space:]]*//\' || true)\n    if printf \'%s\\n\' "$subj" | grep -Eq \'(^|,)CN=portal\\.local(,|$)\'; then\n      c1_pass=true\n      c1_msg="Valid self-signed certificate for CN=portal.local and 0600 private key found."\n      score=$((score + 20))\n    else\n      c1_msg="Certificate subject must include CN=portal.local."\n    fi\n  fi\nfi\n\n# Check 2 (20 pts): Certificate public key matches private key\nc2_pass=false\nc2_msg="Certificate and private key do not match."\nif [ -f "$CRT" ] && [ -f "$KEY" ]; then\n  crt_pub=$(openssl x509 -noout -pubkey -in "$CRT" 2>/dev/null || true)\n  key_pub=$(openssl pkey -pubout -in "$KEY" 2>/dev/null || true)\n  if [ -n "$crt_pub" ] && [ "$crt_pub" = "$key_pub" ]; then\n    c2_pass=true\n    c2_msg="Certificate public key matches /etc/ssl/private/portal.key."\n    score=$((score + 20))\n  fi\nfi\n\n# Check 3 (20 pts): nginx -t passes and nginx listens on 127.0.0.1:8080 and 127.0.0.1:8443\nc3_pass=false\nc3_msg="Nginx is not running with a valid config on ports 8080 and 8443."\nif nginx -t >/dev/null 2>&1 && pgrep -x nginx >/dev/null 2>&1; then\n  sockets=$(ss -tlnp 2>/dev/null || true)\n  if printf \'%s\\n\' "$sockets" | grep -Eq \'127\\.0\\.0\\.1:8080[[:space:]].*nginx\' && \\\n     printf \'%s\\n\' "$sockets" | grep -Eq \'127\\.0\\.0\\.1:8443[[:space:]].*nginx\'; then\n    c3_pass=true\n    c3_msg="Nginx config is valid and listening on 127.0.0.1:8080 and 127.0.0.1:8443."\n    score=$((score + 20))\n  else\n    c3_msg="Nginx is running, but not listening on both 127.0.0.1:8080 and 127.0.0.1:8443."\n  fi\nfi\n\n# Check 4 (20 pts): HTTP 127.0.0.1:8080 redirects with 301 preserving $request_uri\nc4_pass=false\nc4_msg="HTTP 127.0.0.1:8080 did not return a 301 redirect to https://portal.local:8443 with request URI preserved."\nredir_code=$(curl -sS --max-time 5 -o /dev/null -w \'%{http_code}\' \'http://127.0.0.1:8080/dashboard?tab=1\' 2>/dev/null || true)\nredir_loc=$(curl -sS --max-time 5 -D - -o /dev/null \'http://127.0.0.1:8080/dashboard?tab=1\' 2>/dev/null | tr -d \'\\r\' | awk \'tolower($1)=="location:" {print $2; exit}\' || true)\nif [ "$redir_code" = "301" ] && [ "$redir_loc" = "https://portal.local:8443/dashboard?tab=1" ]; then\n  c4_pass=true\n  c4_msg="HTTP 127.0.0.1:8080 returned 301 to https://portal.local:8443/dashboard?tab=1."\n  score=$((score + 20))\nfi\n\n# Check 5 (20 pts): HTTPS 127.0.0.1:8443 serves /var/www/portal/index.html\nc5_pass=false\nc5_msg="HTTPS https://127.0.0.1:8443/ did not return /var/www/portal/index.html."\nhttps_code=$(curl -ksS --max-time 5 -o /dev/null -w \'%{http_code}\' \'https://127.0.0.1:8443/\' 2>/dev/null || true)\nif [ "$https_code" = "200" ]; then\n  https_body=$(curl -kfsS --max-time 5 \'https://127.0.0.1:8443/\' 2>/dev/null || true)\n  expected_body=$(cat /var/www/portal/index.html 2>/dev/null || true)\n  if [ -n "$expected_body" ] && [ "$https_body" = "$expected_body" ]; then\n    c5_pass=true\n    c5_msg="HTTPS https://127.0.0.1:8443/ returned HTTP 200 with portal index.html."\n    score=$((score + 20))\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Self-signed cert (CN=portal.local) and 0600 key","passed":%s,"weight":20,"message":"%s"},{"name":"Certificate and private key match","passed":%s,"weight":20,"message":"%s"},{"name":"Nginx valid and listening on 8080 & 8443","passed":%s,"weight":20,"message":"%s"},{"name":"HTTP 8080 redirects 301 to HTTPS 8443","passed":%s,"weight":20,"message":"%s"},{"name":"HTTPS 8443 serves /var/www/portal/index.html","passed":%s,"weight":20,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg" \\\n  "$c5_pass" "$c5_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-pam-resource-limits": {
    info: {
      id: 99,
      slug: "lfcs-pam-resource-limits",
      title: "PAM Resource Limits (limits.d)",
      description:
        "Create the appworkers group and appuser account, then configure /etc/security/limits.d/app-limits.conf with clean soft/hard nofile, nproc, and core limits.",
      difficulty: "medium",
      tags: ["lfcs", "users", "security"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\nuser_in_group() {\n  _u="$1"\n  _g="$2"\n  _groups=$(id -nG "$_u" 2>/dev/null || true)\n  for _grp in $_groups; do\n    if [ "$_grp" = "$_g" ]; then\n      return 0\n    fi\n  done\n  return 1\n}\n\nCONF="/etc/security/limits.d/app-limits.conf"\n\n# Check 1 (20 pts): Group appworkers and user appuser configured\nc1_pass=false\nc1_msg="Group appworkers or user appuser is missing."\nif getent group appworkers >/dev/null 2>&1; then\n  _pw=$(getent passwd appuser 2>/dev/null || true)\n  if [ -n "$_pw" ]; then\n    _home=$(printf \'%s\\n\' "$_pw" | cut -d: -f6)\n    _shell=$(printf \'%s\\n\' "$_pw" | cut -d: -f7)\n    if [ "$_shell" != "/bin/bash" ]; then\n      c1_msg="User appuser login shell must be /bin/bash."\n    elif [ -z "$_home" ] || [ ! -d "$_home" ]; then\n      c1_msg="User appuser home directory is missing."\n    elif ! user_in_group appuser appworkers; then\n      c1_msg="User appuser is not in group appworkers."\n    else\n      c1_pass=true\n      c1_msg="Group appworkers and user appuser (/bin/bash, home dir, appworkers member) are configured."\n      score=$((score + 20))\n    fi\n  else\n    c1_msg="User appuser does not exist."\n  fi\nfi\n\n# Check 2 (20 pts): limits.d drop-in exists, owned by root:root, valid 4-column syntax, no duplicates\nc2_pass=false\nc2_msg="File /etc/security/limits.d/app-limits.conf does not exist."\nif [ -f "$CONF" ] && [ ! -L "$CONF" ]; then\n  _owner=$(stat -c \'%U:%G\' "$CONF" 2>/dev/null || true)\n  _mode=$(stat -c \'%a\' "$CONF" 2>/dev/null || true)\n  if [ "$_owner" != "root:root" ]; then\n    c2_msg="/etc/security/limits.d/app-limits.conf must be owned by root:root."\n  elif [ "$_mode" != "644" ] && [ "$_mode" != "640" ] && [ "$_mode" != "600" ]; then\n    c2_msg="/etc/security/limits.d/app-limits.conf must have safe permissions (e.g. 0644)."\n  elif awk \'\n    /^[[:space:]]*(#|$)/ { next }\n    {\n      if (NF != 4) { bad=1; exit 1 }\n      if ($2 != "soft" && $2 != "hard" && $2 != "-") { bad=1; exit 1 }\n      key=$1 SUBSEP $2 SUBSEP $3\n      if (seen[key]++) { dup=1; exit 2 }\n      count++\n    }\n    END {\n      if (bad || dup || count == 0) exit 1\n      exit 0\n    }\n  \' "$CONF"; then\n    c2_pass=true\n    c2_msg="/etc/security/limits.d/app-limits.conf has valid 4-column syntax and no duplicate entries."\n    score=$((score + 20))\n  else\n    c2_msg="/etc/security/limits.d/app-limits.conf has invalid syntax or duplicate conflicting entries."\n  fi\nfi\n\nhas_limit_rule() {\n  _dom="$1"\n  _type="$2"\n  _item="$3"\n  _val="$4"\n  awk -v d="$_dom" -v t="$_type" -v it="$_item" -v v="$_val" \'\n    /^[[:space:]]*(#|$)/ { next }\n    NF == 4 && $1 == d && $2 == t && $3 == it && $4 == v { found=1 }\n    END { exit (found ? 0 : 1) }\n  \' "$CONF" 2>/dev/null\n}\n\n# Check 3 (20 pts): @appworkers soft nofile 4096 and hard nofile 8192\nc3_pass=false\nc3_msg="Missing @appworkers soft nofile 4096 or hard nofile 8192 in /etc/security/limits.d/app-limits.conf."\nif [ -f "$CONF" ] && [ ! -L "$CONF" ]; then\n  if has_limit_rule \'@appworkers\' \'soft\' \'nofile\' \'4096\' && has_limit_rule \'@appworkers\' \'hard\' \'nofile\' \'8192\'; then\n    c3_pass=true\n    c3_msg="Configured @appworkers soft nofile 4096 and hard nofile 8192."\n    score=$((score + 20))\n  fi\nfi\n\n# Check 4 (20 pts): @appworkers hard nproc 256 and appuser hard core 0\nc4_pass=false\nc4_msg="Missing @appworkers hard nproc 256 or appuser hard core 0 in /etc/security/limits.d/app-limits.conf."\nif [ -f "$CONF" ] && [ ! -L "$CONF" ]; then\n  if has_limit_rule \'@appworkers\' \'hard\' \'nproc\' \'256\' && has_limit_rule \'appuser\' \'hard\' \'core\' \'0\'; then\n    c4_pass=true\n    c4_msg="Configured @appworkers hard nproc 256 and appuser hard core 0."\n    score=$((score + 20))\n  fi\nfi\n\n# Check 5 (20 pts): Live PAM session limits verified via su -l appuser\nc5_pass=false\nc5_msg="Live PAM session for appuser did not enforce expected ulimits."\nif [ "$c1_pass" = "true" ] && [ "$c2_pass" = "true" ]; then\n  _limits=$(su -l appuser -c \'printf "%s %s %s %s\\n" "$(ulimit -Sn)" "$(ulimit -Hn)" "$(ulimit -Hu)" "$(ulimit -Hc)"\' 2>/dev/null | tail -n 1 || true)\n  if [ "$_limits" = "4096 8192 256 0" ]; then\n    c5_pass=true\n    c5_msg="Live PAM session for appuser enforces soft nofile=4096, hard nofile=8192, hard nproc=256, and hard core=0."\n    score=$((score + 20))\n  else\n    c5_msg="Live PAM session for appuser did not report expected limits (4096 8192 256 0)."\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Group appworkers and user appuser configured","passed":%s,"weight":20,"message":"%s"},{"name":"Clean limits.d syntax with no duplicate entries","passed":%s,"weight":20,"message":"%s"},{"name":"@appworkers soft/hard nofile limits (4096/8192)","passed":%s,"weight":20,"message":"%s"},{"name":"@appworkers hard nproc (256) and appuser hard core (0)","passed":%s,"weight":20,"message":"%s"},{"name":"Live PAM session enforces configured ulimits","passed":%s,"weight":20,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg" \\\n  "$c5_pass" "$c5_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-pcap-traffic-forensics": {
    info: {
      id: 128,
      slug: "lfcs-pcap-traffic-forensics",
      title: "Analyze Packet Capture with tcpdump",
      description:
        "Inspect /srv/captures/incident.pcap with tcpdump to identify the top source IP, targeted destination port, and matching packet count, and write the findings to /srv/captures/report.txt.",
      difficulty: "medium",
      tags: ["lfcs", "networking", "troubleshooting"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\nPCAP=/srv/captures/incident.pcap\nREPORT=/srv/captures/report.txt\n\n# Check 1 (25 pts): report.txt exists and incident.pcap is intact\nc1_pass=false\nc1_msg="/srv/captures/report.txt is missing or empty."\nif [ ! -f "$PCAP" ]; then\n  c1_msg="/srv/captures/incident.pcap is missing (do not delete the capture file)."\nelif [ -s "$REPORT" ]; then\n  c1_pass=true\n  c1_msg="/srv/captures/report.txt exists and capture file is intact."\n  score=$((score + 25))\nfi\n\n# Check 2 (25 pts): TOP_SRC_IP=192.0.2.44\nc2_pass=false\nc2_msg="TOP_SRC_IP is missing or incorrect in /srv/captures/report.txt."\nif [ -f "$REPORT" ] && grep -Eq \'^TOP_SRC_IP=192\\.0\\.2\\.44$\' "$REPORT"; then\n  c2_pass=true\n  c2_msg="TOP_SRC_IP=192.0.2.44 recorded accurately."\n  score=$((score + 25))\nfi\n\n# Check 3 (25 pts): TARGET_PORT=8443\nc3_pass=false\nc3_msg="TARGET_PORT is missing or incorrect in /srv/captures/report.txt."\nif [ -f "$REPORT" ] && grep -Eq \'^TARGET_PORT=8443$\' "$REPORT"; then\n  c3_pass=true\n  c3_msg="TARGET_PORT=8443 recorded accurately."\n  score=$((score + 25))\nfi\n\n# Check 4 (25 pts): PACKET_COUNT=37\nc4_pass=false\nc4_msg="PACKET_COUNT is missing or incorrect in /srv/captures/report.txt."\nif [ -f "$REPORT" ] && grep -Eq \'^PACKET_COUNT=37$\' "$REPORT"; then\n  c4_pass=true\n  c4_msg="PACKET_COUNT=37 recorded accurately."\n  score=$((score + 25))\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Report file exists and capture is intact","passed":%s,"weight":25,"message":"%s"},{"name":"TOP_SRC_IP identified correctly","passed":%s,"weight":25,"message":"%s"},{"name":"TARGET_PORT identified correctly","passed":%s,"weight":25,"message":"%s"},{"name":"PACKET_COUNT identified correctly","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-posix-acl-audit-fix": {
    info: {
      id: 97,
      slug: "lfcs-posix-acl-audit-fix",
      title: "Audit and Fix Broken POSIX ACLs",
      description:
        "Audit overly broad POSIX ACLs on /srv/reports, remove world access and stale user entries, and configure recursive access and default ACLs for auditor (r-x) and finance (rwx).",
      difficulty: "medium",
      tags: ["lfcs", "users", "permissions", "security"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\nALL_PATHS="/srv/reports /srv/reports/2026 /srv/reports/summary.txt /srv/reports/2026/q1.csv"\nDIR_PATHS="/srv/reports /srv/reports/2026"\n\nhas_effective_acl() {\n  _acl="$1"\n  _prefix="$2"\n  _perm="$3"\n  if printf \'%s\\n\' "$_acl" | grep -Eq "^${_prefix}:${_perm}$"; then\n    return 0\n  fi\n  if printf \'%s\\n\' "$_acl" | grep -Eq "^${_prefix}:[^#]+#effective:${_perm}$"; then\n    return 0\n  fi\n  return 1\n}\n\n# Check 1 (20 pts): No other permissions on any path or default ACL under /srv/reports\nc1_pass=true\nc1_msg="All other permissions are stripped across /srv/reports and default ACLs."\nfor _p in $ALL_PATHS; do\n  if [ ! -e "$_p" ]; then\n    c1_pass=false\n    c1_msg="Expected path $_p is missing."\n    break\n  fi\n  _acl=$(getfacl -p "$_p" 2>/dev/null || true)\n  if ! printf \'%s\\n\' "$_acl" | grep -Eq \'^other::---$\'; then\n    c1_pass=false\n    c1_msg="Other permissions must be --- on $_p."\n    break\n  fi\ndone\nif [ "$c1_pass" = "true" ]; then\n  for _d in $DIR_PATHS; do\n    _acl=$(getfacl -p "$_d" 2>/dev/null || true)\n    if ! printf \'%s\\n\' "$_acl" | grep -Eq \'^default:other::---$\'; then\n      c1_pass=false\n      c1_msg="Default other ACL must be --- on directory $_d."\n      break\n    fi\n  done\nfi\nif [ "$c1_pass" = "true" ]; then\n  score=$((score + 20))\nfi\n\n# Check 2 (20 pts): Stale user staleuser removed from all access and default ACLs\nc2_pass=true\nc2_msg="Stale user staleuser ACL entries are completely removed."\nfor _p in $ALL_PATHS; do\n  if [ ! -e "$_p" ]; then\n    c2_pass=false\n    c2_msg="Expected path $_p is missing."\n    break\n  fi\n  _acl=$(getfacl -p "$_p" 2>/dev/null || true)\n  if printf \'%s\\n\' "$_acl" | grep -Eq \'^(default:)?user:staleuser:\'; then\n    c2_pass=false\n    c2_msg="Stale ACL entry for staleuser still exists on $_p."\n    break\n  fi\ndone\nif [ "$c2_pass" = "true" ]; then\n  score=$((score + 20))\nfi\n\n# Check 3 (20 pts): Access ACL grants effective r-x to auditor recursively\nc3_pass=true\nc3_msg="Access ACL grants effective r-x to auditor across /srv/reports and all existing files."\nfor _p in $ALL_PATHS; do\n  if [ ! -e "$_p" ]; then\n    c3_pass=false\n    c3_msg="Expected path $_p is missing."\n    break\n  fi\n  _acl=$(getfacl -p "$_p" 2>/dev/null || true)\n  if ! has_effective_acl "$_acl" \'user:auditor\' \'r-x\'; then\n    c3_pass=false\n    c3_msg="Access ACL for user auditor must grant effective r-x on $_p."\n    break\n  fi\ndone\nif [ "$c3_pass" = "true" ]; then\n  score=$((score + 20))\nfi\n\n# Check 4 (20 pts): Access ACL grants effective rwx to finance recursively\nc4_pass=true\nc4_msg="Access ACL grants effective rwx to finance across /srv/reports and all existing files."\nfor _p in $ALL_PATHS; do\n  if [ ! -e "$_p" ]; then\n    c4_pass=false\n    c4_msg="Expected path $_p is missing."\n    break\n  fi\n  _acl=$(getfacl -p "$_p" 2>/dev/null || true)\n  if ! has_effective_acl "$_acl" \'group:finance\' \'rwx\'; then\n    c4_pass=false\n    c4_msg="Access ACL for group finance must grant effective rwx on $_p."\n    break\n  fi\ndone\nif [ "$c4_pass" = "true" ]; then\n  score=$((score + 20))\nfi\n\n# Check 5 (20 pts): Default ACL on directories grants effective r-x to auditor and rwx to finance\nc5_pass=true\nc5_msg="Default ACLs on /srv/reports and /srv/reports/2026 grant auditor r-x and finance rwx."\nfor _d in $DIR_PATHS; do\n  if [ ! -d "$_d" ]; then\n    c5_pass=false\n    c5_msg="Expected directory $_d is missing."\n    break\n  fi\n  _acl=$(getfacl -p "$_d" 2>/dev/null || true)\n  if ! has_effective_acl "$_acl" \'default:user:auditor\' \'r-x\'; then\n    c5_pass=false\n    c5_msg="Default ACL on $_d must grant effective r-x to user auditor."\n    break\n  fi\n  if ! has_effective_acl "$_acl" \'default:group:finance\' \'rwx\'; then\n    c5_pass=false\n    c5_msg="Default ACL on $_d must grant effective rwx to group finance."\n    break\n  fi\ndone\nif [ "$c5_pass" = "true" ]; then\n  score=$((score + 20))\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"World (other) access removed recursively and in defaults","passed":%s,"weight":20,"message":"%s"},{"name":"Stale user staleuser ACL entries removed","passed":%s,"weight":20,"message":"%s"},{"name":"Recursive access ACL grants auditor r-x","passed":%s,"weight":20,"message":"%s"},{"name":"Recursive access ACL grants finance rwx","passed":%s,"weight":20,"message":"%s"},{"name":"Default ACLs on directories for auditor and finance","passed":%s,"weight":20,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg" \\\n  "$c5_pass" "$c5_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-process-signals-and-nice": {
    info: {
      id: 109,
      slug: "lfcs-process-signals-and-nice",
      title: "Process Signals, Renice, and Reporting",
      description:
        "Gracefully terminate a runaway worker process with SIGTERM, renice a running batch worker to priority 10, and record its PID and final nice value in /srv/ops/process-report.txt.",
      difficulty: "easy",
      tags: ["lfcs", "processes", "operations"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\n# Check 1 (25 pts): runaway-worker is not running and exited gracefully via SIGTERM\nc1_pass=false\nc1_msg="Process /usr/local/bin/runaway-worker is still running."\n_runaway_pids=$(pgrep -f \'/usr/local/bin/runaway-worker\' 2>/dev/null || true)\nif [ -z "$_runaway_pids" ]; then\n  if [ -f /run/ops/runaway-worker.status ] && [ "$(cat /run/ops/runaway-worker.status 2>/dev/null || true)" = "stopped-via-sigterm" ]; then\n    c1_pass=true\n    c1_msg="runaway-worker was gracefully terminated via SIGTERM."\n    score=$((score + 25))\n  else\n    c1_msg="runaway-worker is stopped, but its SIGTERM shutdown handler did not run (avoid SIGKILL / kill -9)."\n  fi\nfi\n\n# Check 2 (25 pts): batch-worker is still running cleanly\nc2_pass=false\nc2_msg="Process /usr/local/bin/batch-worker is not running."\n_batch_pids=$(pgrep -f \'/usr/local/bin/batch-worker\' 2>/dev/null || true)\n_batch_count=$(printf \'%s\\n\' "$_batch_pids" | sed \'/^$/d\' | wc -l | tr -d \' \')\n_batch_pid=""\nif [ "$_batch_count" -eq 1 ]; then\n  _batch_pid=$(printf \'%s\\n\' "$_batch_pids" | sed \'/^$/d\' | head -n 1)\n  c2_pass=true\n  c2_msg="batch-worker is running cleanly."\n  score=$((score + 25))\nelif [ "$_batch_count" -gt 1 ]; then\n  c2_msg="Multiple batch-worker processes are running; expected a single running instance."\nfi\n\n# Check 3 (25 pts): batch-worker has nice value 10\nc3_pass=false\nc3_msg="Cannot check nice value because batch-worker is not running."\nif [ -n "$_batch_pid" ]; then\n  _ni=$(ps -o ni= -p "$_batch_pid" 2>/dev/null | tr -d \' \' || true)\n  if [ "$_ni" = "10" ]; then\n    c3_pass=true\n    c3_msg="batch-worker is running with nice value 10."\n    score=$((score + 25))\n  else\n    c3_msg="batch-worker nice value is ${_ni:-unknown}, expected 10."\n  fi\nfi\n\n# Check 4 (25 pts): /srv/ops/process-report.txt records live batch-worker PID and NICE=10\nc4_pass=false\nc4_msg="File /srv/ops/process-report.txt does not exist."\nif [ -f /srv/ops/process-report.txt ]; then\n  _rep_pid=$(awk -F= \'/^PID=/ {print $2; exit}\' /srv/ops/process-report.txt 2>/dev/null | tr -d \' \\r\')\n  _rep_nice=$(awk -F= \'/^NICE=/ {print $2; exit}\' /srv/ops/process-report.txt 2>/dev/null | tr -d \' \\r\')\n  if [ -n "$_batch_pid" ] && [ "$_rep_pid" = "$_batch_pid" ] && [ "$_rep_nice" = "10" ]; then\n    c4_pass=true\n    c4_msg="/srv/ops/process-report.txt accurately records batch-worker PID and NICE=10."\n    score=$((score + 25))\n  else\n    c4_msg="/srv/ops/process-report.txt must contain PID=<running batch-worker PID> and NICE=10."\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"runaway-worker terminated via SIGTERM","passed":%s,"weight":25,"message":"%s"},{"name":"batch-worker remains running","passed":%s,"weight":25,"message":"%s"},{"name":"batch-worker reniced to 10","passed":%s,"weight":25,"message":"%s"},{"name":"Process report matches live state","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-rsync-mirror-and-exclude": {
    info: {
      id: 126,
      slug: "lfcs-rsync-mirror-and-exclude",
      title: "Mirror Directory with rsync and Exclusions",
      description:
        "Mirror /srv/web-src/ into /srv/web-mirror/ with rsync preserving permissions, timestamps, and symlinks, removing stale destination files, and excluding *.tmp files and .cache/ directories.",
      difficulty: "easy",
      tags: ["lfcs", "networking", "files"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\nSRC=/srv/web-src\nDST=/srv/web-mirror\n\n# Check 1 (25 pts): Required files mirrored directly into /srv/web-mirror with matching content\nc1_pass=false\nc1_msg="Required files were not mirrored directly into /srv/web-mirror."\nif [ -e "$DST/web-src" ]; then\n  c1_msg="Found nested /srv/web-mirror/web-src (missing trailing slash on /srv/web-src/)."\nelif [ -f "$DST/index.html" ] && [ -f "$DST/bin/deploy-hook.sh" ] && [ -f "$DST/assets/logo.svg" ]; then\n  if cmp -s "$SRC/index.html" "$DST/index.html" && \\\n     cmp -s "$SRC/bin/deploy-hook.sh" "$DST/bin/deploy-hook.sh" && \\\n     cmp -s "$SRC/assets/logo.svg" "$DST/assets/logo.svg"; then\n    c1_pass=true\n    c1_msg="Required files mirrored directly into /srv/web-mirror with identical contents."\n    score=$((score + 25))\n  else\n    c1_msg="One or more mirrored files do not match the source contents."\n  fi\nfi\n\n# Check 2 (25 pts): Permissions, timestamps, and symlink preserved\nc2_pass=false\nc2_msg="Permissions, modification timestamps, or symlink were not preserved."\nif [ -f "$DST/bin/deploy-hook.sh" ] && [ -f "$DST/index.html" ] && [ -L "$DST/current" ]; then\n  src_hook_mod=$(stat -c \'%a\' "$SRC/bin/deploy-hook.sh" 2>/dev/null || true)\n  dst_hook_mod=$(stat -c \'%a\' "$DST/bin/deploy-hook.sh" 2>/dev/null || true)\n  src_hook_ts=$(stat -c \'%Y\' "$SRC/bin/deploy-hook.sh" 2>/dev/null || true)\n  dst_hook_ts=$(stat -c \'%Y\' "$DST/bin/deploy-hook.sh" 2>/dev/null || true)\n  src_idx_ts=$(stat -c \'%Y\' "$SRC/index.html" 2>/dev/null || true)\n  dst_idx_ts=$(stat -c \'%Y\' "$DST/index.html" 2>/dev/null || true)\n  link_target=$(readlink "$DST/current" 2>/dev/null || true)\n  if [ "$src_hook_mod" = "$dst_hook_mod" ] && [ "$dst_hook_mod" = "750" ] && \\\n     [ "$src_hook_ts" = "$dst_hook_ts" ] && [ "$src_idx_ts" = "$dst_idx_ts" ] && \\\n     [ "$link_target" = "assets/logo.svg" ]; then\n    c2_pass=true\n    c2_msg="Permissions (0750), modification timestamps, and relative symlink preserved."\n    score=$((score + 25))\n  fi\nfi\n\n# Check 3 (25 pts): Stale destination files deleted\nc3_pass=false\nc3_msg="Stale files still exist in /srv/web-mirror (run rsync with --delete)."\nif [ ! -e "$DST/stale-old.html" ] && [ ! -e "$DST/old-dir" ]; then\n  c3_pass=true\n  c3_msg="Stale files and directories removed from /srv/web-mirror."\n  score=$((score + 25))\nfi\n\n# Check 4 (25 pts): *.tmp files and .cache directories excluded\nc4_pass=false\nc4_msg="Excluded *.tmp files or .cache directories were copied into /srv/web-mirror."\nleaked=$(find "$DST" \\( -name \'*.tmp\' -o -name \'.cache\' \\) 2>/dev/null || true)\nif [ -z "$leaked" ]; then\n  c4_pass=true\n  c4_msg="All *.tmp files and .cache directories were cleanly excluded."\n  score=$((score + 25))\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Source files mirrored directly into /srv/web-mirror","passed":%s,"weight":25,"message":"%s"},{"name":"Permissions, timestamps, and symlinks preserved","passed":%s,"weight":25,"message":"%s"},{"name":"Stale destination files deleted","passed":%s,"weight":25,"message":"%s"},{"name":"*.tmp files and .cache/ directories excluded","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-scoped-sudoers-policy": {
    info: {
      id: 96,
      slug: "lfcs-scoped-sudoers-policy",
      title: "Scoped Sudoers Policy",
      description:
        "Create the ops group and user omar, then write a validated /etc/sudoers.d/ops drop-in granting %ops passwordless sudo strictly for /usr/bin/systemctl restart nginx and /usr/bin/journalctl.",
      difficulty: "medium",
      tags: ["lfcs", "users", "permissions", "security"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\nuser_in_group() {\n  _u="$1"\n  _g="$2"\n  _groups=$(id -nG "$_u" 2>/dev/null || true)\n  for _grp in $_groups; do\n    if [ "$_grp" = "$_g" ]; then\n      return 0\n    fi\n  done\n  return 1\n}\n\n# Check 1 (20 pts): Local group ops exists\nc1_pass=false\nc1_msg="Local group ops does not exist."\nif getent group ops >/dev/null 2>&1; then\n  c1_pass=true\n  c1_msg="Local group ops exists."\n  score=$((score + 20))\nfi\n\n# Check 2 (20 pts): User omar configured with /bin/bash, home dir, and ops membership\nc2_pass=false\nc2_msg="User omar does not exist."\n_pw=$(getent passwd omar 2>/dev/null || true)\nif [ -n "$_pw" ]; then\n  _home=$(printf \'%s\\n\' "$_pw" | cut -d: -f6)\n  _shell=$(printf \'%s\\n\' "$_pw" | cut -d: -f7)\n  _err=""\n  if [ "$_shell" != "/bin/bash" ]; then\n    _err="${_err}User omar login shell must be /bin/bash. "\n  fi\n  if [ -z "$_home" ] || [ ! -d "$_home" ]; then\n    _err="${_err}User omar home directory is missing. "\n  fi\n  if ! user_in_group omar ops; then\n    _err="${_err}User omar is not in group ops. "\n  fi\n  if [ -z "$_err" ]; then\n    c2_pass=true\n    c2_msg="User omar exists with /bin/bash, home directory, and ops group membership."\n    score=$((score + 20))\n  else\n    c2_msg=$(printf \'%s\' "$_err" | sed \'s/ $//\')\n  fi\nfi\n\n# Check 3 (20 pts): /etc/sudoers.d/ops exists with root:root ownership and mode 0440\nc3_pass=false\nc3_msg="File /etc/sudoers.d/ops does not exist."\nif [ -f /etc/sudoers.d/ops ] && [ ! -L /etc/sudoers.d/ops ]; then\n  _owner=$(stat -c \'%U:%G\' /etc/sudoers.d/ops 2>/dev/null || true)\n  _mode=$(stat -c \'%a\' /etc/sudoers.d/ops 2>/dev/null || true)\n  if [ "$_owner" != "root:root" ]; then\n    c3_msg="/etc/sudoers.d/ops must be owned by root:root."\n  elif [ "$_mode" != "440" ]; then\n    c3_msg="/etc/sudoers.d/ops must have permissions 0440."\n  else\n    c3_pass=true\n    c3_msg="/etc/sudoers.d/ops is owned by root:root with mode 0440."\n    score=$((score + 20))\n  fi\nfi\n\n# Check 4 (20 pts): visudo validation passes and drop-in targets %ops without wildcards\nc4_pass=false\nc4_msg="/etc/sudoers.d/ops is missing or invalid."\nif [ -f /etc/sudoers.d/ops ] && [ ! -L /etc/sudoers.d/ops ]; then\n  if ! visudo -cf /etc/sudoers.d/ops >/dev/null 2>&1 || ! visudo -c >/dev/null 2>&1; then\n    c4_msg="/etc/sudoers.d/ops failed visudo syntax validation."\n  elif grep -Eq \'^[[:space:]]*omar[[:space:]]\' /etc/sudoers.d/ops 2>/dev/null; then\n    c4_msg="/etc/sudoers.d/ops must grant privileges to %ops rather than directly to omar."\n  elif ! grep -Eq \'^[[:space:]]*%ops[[:space:]]\' /etc/sudoers.d/ops 2>/dev/null; then\n    c4_msg="/etc/sudoers.d/ops does not define a rule for the %ops group."\n  elif grep -Ev \'^[[:space:]]*(#|$)\' /etc/sudoers.d/ops 2>/dev/null | grep -Fq \'*\'; then\n    c4_msg="/etc/sudoers.d/ops contains a wildcard (*) which is not permitted."\n  else\n    c4_pass=true\n    c4_msg="/etc/sudoers.d/ops passes visudo validation and defines scoped %ops rules."\n    score=$((score + 20))\n  fi\nfi\n\n# Check 5 (20 pts): Effective sudo -l -U omar grants NOPASSWD strictly for the two required commands only\nc5_pass=false\nc5_msg="Cannot verify effective sudo rules for omar."\nif [ "$c2_pass" = "true" ] && [ "$c3_pass" = "true" ] && [ "$c4_pass" = "true" ]; then\n  _sudo_l=$(sudo -l -U omar 2>/dev/null || true)\n  if printf \'%s\\n\' "$_sudo_l" | awk \'\n    BEGIN { in_cmds=0; has_restart=0; has_journal=0; bad=0; seen_rule=0 }\n    /^User omar may run the following commands/ { in_cmds=1; next }\n    in_cmds {\n      line=$0\n      gsub(/^[[:space:]]+|[[:space:]]+$/, "", line)\n      if (line == "") next\n      if (line !~ /^\\([^)]*\\)[[:space:]]+/) { bad=1; next }\n      sub(/^\\([^)]*\\)[[:space:]]+/, "", line)\n      seen_rule=1\n      nopass=0\n      n=split(line, parts, /,/)\n      for (i=1; i<=n; i++) {\n        p=parts[i]\n        gsub(/^[[:space:]]+|[[:space:]]+$/, "", p)\n        if (p ~ /^NOPASSWD:[[:space:]]*/) {\n          nopass=1\n          sub(/^NOPASSWD:[[:space:]]*/, "", p)\n        } else if (p ~ /^PASSWD:[[:space:]]*/) {\n          nopass=0\n          sub(/^PASSWD:[[:space:]]*/, "", p)\n        }\n        if (nopass != 1) { bad=1; continue }\n        if (p == "/usr/bin/systemctl restart nginx") {\n          has_restart=1\n        } else if (p == "/usr/bin/journalctl") {\n          has_journal=1\n        } else {\n          bad=1\n        }\n      }\n    }\n    END {\n      if (seen_rule && has_restart && has_journal && !bad) exit 0\n      exit 1\n    }\n  \'; then\n    c5_pass=true\n    c5_msg="User omar has passwordless sudo strictly for /usr/bin/systemctl restart nginx and /usr/bin/journalctl only."\n    score=$((score + 20))\n  else\n    c5_msg="Effective sudo privileges for omar must grant NOPASSWD strictly for /usr/bin/systemctl restart nginx and /usr/bin/journalctl with no extra commands or ALL wildcards."\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Local group ops exists","passed":%s,"weight":20,"message":"%s"},{"name":"User omar configured in ops group","passed":%s,"weight":20,"message":"%s"},{"name":"/etc/sudoers.d/ops ownership and 0440 mode","passed":%s,"weight":20,"message":"%s"},{"name":"visudo validation and %%ops group targeting","passed":%s,"weight":20,"message":"%s"},{"name":"Least-privilege NOPASSWD commands verified","passed":%s,"weight":20,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg" \\\n  "$c5_pass" "$c5_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-service-daemon-recovery": {
    info: {
      id: 118,
      slug: "lfcs-service-daemon-recovery",
      title: "Recover a Broken Local Service Daemon",
      description:
        "Diagnose and fix four planted defects preventing /usr/local/bin/inventory-daemon from starting (invalid port config, stale lockfile, wrong log directory ownership, and non-executable helper script), start it as invsvc, and verify http://127.0.0.1:18080/health.",
      difficulty: "hard",
      tags: ["lfcs", "services", "processes", "troubleshooting"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\nCONF="/etc/inventory/daemon.conf"\nLOCK="/run/inventory/daemon.lock"\nLOG_DIR="/var/log/inventory"\nLOG_FILE="/var/log/inventory/daemon.log"\nHELPER="/usr/local/lib/inventory/preflight-check.sh"\n\n# Check 1 (25 pts): all 4 defects repaired (PORT=18080, helper executable, log dir owned by invsvc, stale lock cleared)\nc1_pass=false\nc1_err=""\nif [ ! -f "$CONF" ] || ! grep -Eq \'^[[:space:]]*PORT=18080[[:space:]]*$\' "$CONF"; then\n  c1_err="${c1_err} PORT=18080 missing in daemon.conf;"\nfi\nif ! su -s /bin/sh invsvc -c "test -x \'$HELPER\'" >/dev/null 2>&1; then\n  c1_err="${c1_err} $HELPER is not executable by invsvc;"\nfi\n_log_dir_owner=$(stat -c \'%U\' "$LOG_DIR" 2>/dev/null || true)\n_log_file_owner=$(stat -c \'%U\' "$LOG_FILE" 2>/dev/null || true)\nif [ "$_log_dir_owner" != "invsvc" ] || [ "$_log_file_owner" != "invsvc" ]; then\n  c1_err="${c1_err} $LOG_DIR and $LOG_FILE must be owned by invsvc;"\nfi\nif [ -f "$LOCK" ] && [ "$(tr -d \' \\r\\n\' < "$LOCK" 2>/dev/null || true)" = "99991" ]; then\n  c1_err="${c1_err} stale lockfile $LOCK (PID 99991) was not removed;"\nfi\nif [ -z "$c1_err" ]; then\n  c1_pass=true\n  c1_msg="All four defects (config port, helper executable bit, log ownership, stale lockfile) are repaired."\n  score=$((score + 25))\nelse\n  c1_msg="Unresolved defect(s):${c1_err}"\nfi\n\n# Check 2 (25 pts): inventory-daemon process is running as user invsvc and lockfile holds its live PID\nc2_pass=false\nc2_msg="Process /usr/local/bin/inventory-daemon is not running."\n_daemon_line=$(ps -eo pid=,user=,comm=,args= 2>/dev/null | awk \'($3 == "python3" || $3 ~ /^inventory-daem/) && /\\/usr\\/local\\/bin\\/inventory-daemon/ && !/awk/ {print $1, $2; exit}\')\n_daemon_pid=$(printf \'%s\\n\' "$_daemon_line" | awk \'{print $1}\')\n_daemon_user=$(printf \'%s\\n\' "$_daemon_line" | awk \'{print $2}\')\nif [ -n "$_daemon_pid" ]; then\n  if [ "$_daemon_user" != "invsvc" ]; then\n    c2_msg="inventory-daemon is running as \'${_daemon_user}\', expected user \'invsvc\'."\n  elif [ ! -f "$LOCK" ]; then\n    c2_msg="inventory-daemon is running as invsvc, but lockfile $LOCK is missing."\n  else\n    _lock_pid=$(tr -d \' \\r\\n\' < "$LOCK" 2>/dev/null || true)\n    if [ "$_lock_pid" = "$_daemon_pid" ]; then\n      c2_pass=true\n      c2_msg="inventory-daemon is running cleanly as invsvc (PID ${_daemon_pid}) with matching lockfile."\n      score=$((score + 25))\n    else\n      c2_msg="Lockfile $LOCK contains \'${_lock_pid}\', expected live daemon PID \'${_daemon_pid}\'."\n    fi\n  fi\nfi\n\n# Check 3 (25 pts): daemon is listening on 127.0.0.1:18080 and wrote startup entry to daemon.log\nc3_pass=false\nc3_msg="No daemon listening on 127.0.0.1:18080."\nif ss -tln 2>/dev/null | grep -Eq \'127\\.0\\.0\\.1:18080[[:space:]]\'; then\n  if [ -f "$LOG_FILE" ] && grep -Eq \'inventory-daemon started .*listen=127\\.0\\.0\\.1:18080\' "$LOG_FILE"; then\n    c3_pass=true\n    c3_msg="inventory-daemon is listening on 127.0.0.1:18080 and recorded startup in /var/log/inventory/daemon.log."\n    score=$((score + 25))\n  else\n    c3_msg="Port 127.0.0.1:18080 is listening, but /var/log/inventory/daemon.log lacks the inventory-daemon startup entry."\n  fi\nfi\n\n# Check 4 (25 pts): http://127.0.0.1:18080/health returns HTTP 200 with {"status":"ok"}\nc4_pass=false\nc4_msg="GET http://127.0.0.1:18080/health is unreachable."\n_code=$(curl -sS --max-time 5 -o /dev/null -w \'%{http_code}\' http://127.0.0.1:18080/health 2>/dev/null || true)\nif [ "$_code" = "200" ]; then\n  _body=$(curl -fsS --max-time 5 http://127.0.0.1:18080/health 2>/dev/null || true)\n  if printf \'%s\' "$_body" | jq -e \'.status == "ok"\' >/dev/null 2>&1; then\n    c4_pass=true\n    c4_msg="GET http://127.0.0.1:18080/health returned HTTP 200 with JSON status ok."\n    score=$((score + 25))\n  else\n    c4_msg="GET http://127.0.0.1:18080/health returned HTTP 200, but JSON body did not have status ok."\n  fi\nelif [ -n "$_code" ] && [ "$_code" != "000" ]; then\n  c4_msg="GET http://127.0.0.1:18080/health returned HTTP ${_code} instead of 200."\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"All 4 daemon defects repaired","passed":%s,"weight":25,"message":"%s"},{"name":"inventory-daemon running as invsvc","passed":%s,"weight":25,"message":"%s"},{"name":"Listening on 127.0.0.1:18080 and logging","passed":%s,"weight":25,"message":"%s"},{"name":"Health endpoint returns 200 ok JSON","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-shell-script-health-monitor": {
    info: {
      id: 108,
      slug: "lfcs-shell-script-health-monitor",
      title: "Shell Script Target Health Monitor",
      description:
        "Write an executable Bash health-monitoring script at /usr/local/bin/check-targets.sh that validates configured files against minimum byte sizes, prints OK/FAIL statuses, appends log summaries, and exits 0 or 1.",
      difficulty: "hard",
      tags: ["lfcs", "scripting", "operations"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\nSCRIPT=/usr/local/bin/check-targets.sh\nLOG=/var/log/target-health.log\n\ntmp_dir=$(mktemp -d)\ntrap \'rm -rf "$tmp_dir"\' EXIT\n\n# Check 1 (20 pts): Script exists, mode 0755, valid Bash shebang, passes bash -n\nc1_pass=false\nc1_msg="Script /usr/local/bin/check-targets.sh does not exist."\nif [ -f "$SCRIPT" ] && [ ! -L "$SCRIPT" ]; then\n  mode=$(stat -c \'%a\' "$SCRIPT" 2>/dev/null || true)\n  shebang=$(head -n 1 "$SCRIPT" 2>/dev/null || true)\n  if [ "$mode" != "755" ]; then\n    c1_msg="/usr/local/bin/check-targets.sh must have permissions 0755."\n  elif [ "$shebang" != "#!/usr/bin/env bash" ] && [ "$shebang" != "#!/bin/bash" ]; then\n    c1_msg="/usr/local/bin/check-targets.sh must start with #!/usr/bin/env bash or #!/bin/bash."\n  elif ! bash -n "$SCRIPT" >/dev/null 2>&1; then\n    c1_msg="/usr/local/bin/check-targets.sh failed bash -n syntax validation."\n  else\n    c1_pass=true\n    c1_msg="/usr/local/bin/check-targets.sh (0755) has a valid Bash shebang and clean syntax."\n    score=$((score + 20))\n  fi\nfi\n\n# Baseline log line count before running verification invocations\nlog_before=0\nif [ -f "$LOG" ]; then\n  log_before=$(wc -l < "$LOG" | tr -d \'[:space:]\')\nfi\n\n# Check 2 (20 pts): Default config /etc/health/targets.conf produces expected stdout and exit 1\nc2_pass=false\nc2_msg="Script is not executable; skipped default config test."\nlog_after_1=0\nlog_line_1=""\nif [ "$c1_pass" = "true" ]; then\n  out1=$("$SCRIPT" 2>/dev/null)\n  rc1=$?\n  exp1=$(printf \'OK app-config\\nOK metrics-dump\\nFAIL empty-check\')\n  if [ -f "$LOG" ]; then\n    log_after_1=$(wc -l < "$LOG" | tr -d \'[:space:]\')\n    log_line_1=$(tail -n 1 "$LOG" 2>/dev/null || true)\n  fi\n  if [ "$rc1" -ne 1 ]; then\n    c2_msg="Default config run expected exit code 1 (got ${rc1})."\n  elif [ "$out1" != "$exp1" ]; then\n    c2_msg="Default config stdout did not match expected OK/FAIL lines (also check comment and blank line skipping)."\n  else\n    c2_pass=true\n    c2_msg="Default config /etc/health/targets.conf printed expected OK/FAIL lines and exited 1."\n    score=$((score + 20))\n  fi\nfi\n\n# Check 3 (20 pts): Custom all-passing config (with exact min_bytes boundary, blanks, comments) exits 0\nc3_pass=false\nc3_msg="Script is not executable; skipped all-passing config test."\nlog_after_2=0\nlog_line_2=""\nif [ "$c1_pass" = "true" ]; then\n  truncate -s 32 "$tmp_dir/exact.dat"\n  truncate -s 128 "$tmp_dir/big.dat"\n  cat <<EOF > "$tmp_dir/pass.conf"\n# All-passing temporary config\n\n  # Indented comment\nexact-size:$tmp_dir/exact.dat:32\nbigger-file:$tmp_dir/big.dat:64\nEOF\n  out2=$("$SCRIPT" "$tmp_dir/pass.conf" 2>/dev/null)\n  rc2=$?\n  exp2=$(printf \'OK exact-size\\nOK bigger-file\')\n  if [ -f "$LOG" ]; then\n    log_after_2=$(wc -l < "$LOG" | tr -d \'[:space:]\')\n    log_line_2=$(tail -n 1 "$LOG" 2>/dev/null || true)\n  fi\n  if [ "$rc2" -ne 0 ]; then\n    c3_msg="All-passing custom config expected exit code 0 (got ${rc2})."\n  elif [ "$out2" != "$exp2" ]; then\n    c3_msg="All-passing custom config stdout did not match expected OK lines (verify \\$1 support and >= min_bytes boundary)."\n  else\n    c3_pass=true\n    c3_msg="Custom all-passing config (including exact min_bytes boundary) printed OK lines and exited 0."\n    score=$((score + 20))\n  fi\nfi\n\n# Check 4 (20 pts): Custom failing config (missing file + undersized file + valid file) exits 1\nc4_pass=false\nc4_msg="Script is not executable; skipped failing config test."\nlog_after_3=0\nlog_line_3=""\nif [ "$c1_pass" = "true" ]; then\n  truncate -s 5 "$tmp_dir/short.dat"\n  truncate -s 50 "$tmp_dir/good.dat"\n  cat <<EOF > "$tmp_dir/fail.conf"\n# Failing temporary config\nmissing-target:$tmp_dir/does-not-exist.dat:10\ntoo-small:$tmp_dir/short.dat:25\n\ngood-target:$tmp_dir/good.dat:50\nEOF\n  out3=$("$SCRIPT" "$tmp_dir/fail.conf" 2>/dev/null)\n  rc3=$?\n  exp3=$(printf \'FAIL missing-target\\nFAIL too-small\\nOK good-target\')\n  if [ -f "$LOG" ]; then\n    log_after_3=$(wc -l < "$LOG" | tr -d \'[:space:]\')\n    log_line_3=$(tail -n 1 "$LOG" 2>/dev/null || true)\n  fi\n  if [ "$rc3" -ne 1 ]; then\n    c4_msg="Failing custom config expected exit code 1 (got ${rc3})."\n  elif [ "$out3" != "$exp3" ]; then\n    c4_msg="Failing custom config stdout did not match expected FAIL/OK lines."\n  else\n    c4_pass=true\n    c4_msg="Custom failing config detected missing and undersized targets and exited 1."\n    score=$((score + 20))\n  fi\nfi\n\n# Check 5 (20 pts): /var/log/target-health.log appends one summary line per run with passed/failed counts\nc5_pass=false\nc5_msg="Log file /var/log/target-health.log was not written."\nif [ "$c1_pass" = "true" ] && [ -f "$LOG" ]; then\n  exp_l1=$((log_before + 1))\n  exp_l2=$((log_before + 2))\n  exp_l3=$((log_before + 3))\n  if [ "$log_after_1" -ne "$exp_l1" ] || [ "$log_after_2" -ne "$exp_l2" ] || [ "$log_after_3" -ne "$exp_l3" ]; then\n    c5_msg="/var/log/target-health.log must append exactly one summary line per run (do not overwrite with >)."\n  elif ! printf \'%s\\n\' "$log_line_1" | grep -Eq \'passed=2.*failed=1|failed=1.*passed=2\'; then\n    c5_msg="Summary line for default run must record passed=2 and failed=1."\n  elif ! printf \'%s\\n\' "$log_line_2" | grep -Eq \'passed=2.*failed=0|failed=0.*passed=2\'; then\n    c5_msg="Summary line for all-passing run must record passed=2 and failed=0."\n  elif ! printf \'%s\\n\' "$log_line_3" | grep -Eq \'passed=1.*failed=2|failed=2.*passed=1\'; then\n    c5_msg="Summary line for failing run must record passed=1 and failed=2."\n  else\n    c5_pass=true\n    c5_msg="/var/log/target-health.log appended accurate summary lines on every run."\n    score=$((score + 20))\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Executable Bash script at /usr/local/bin/check-targets.sh","passed":%s,"weight":20,"message":"%s"},{"name":"Default /etc/health/targets.conf check and exit code","passed":%s,"weight":20,"message":"%s"},{"name":"Custom all-passing config and boundary check","passed":%s,"weight":20,"message":"%s"},{"name":"Custom failing config (missing and undersized)","passed":%s,"weight":20,"message":"%s"},{"name":"Append-only summary logging in /var/log/target-health.log","passed":%s,"weight":20,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg" \\\n  "$c5_pass" "$c5_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-sparse-and-swap-prep": {
    info: {
      id: 133,
      slug: "lfcs-sparse-and-swap-prep",
      title: "Prepare Swapfile & Sparse Disk Image",
      description:
        "Create a non-sparse 64 MiB swapfile at /srv/swap/app.swap with 0600 permissions, format it with mkswap, register it persistently in /etc/fstab, and provision a 512 MiB sparse disk image at /srv/images/disk.img.",
      difficulty: "easy",
      tags: ["lfcs", "storage"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\nSWAP_FILE="/srv/swap/app.swap"\nSPARSE_IMG="/srv/images/disk.img"\nFSTAB="/etc/fstab"\n\n# Check 1 (20 pts): /srv/swap/app.swap is exactly 64 MiB and non-sparse\nc1_pass=false\nc1_msg="Swapfile /srv/swap/app.swap does not exist."\nif [ -f "$SWAP_FILE" ]; then\n  sw_size=$(stat -c \'%s\' "$SWAP_FILE" 2>/dev/null || echo 0)\n  sw_blocks=$(stat -c \'%b\' "$SWAP_FILE" 2>/dev/null || echo 0)\n  if [ "$sw_size" != "67108864" ]; then\n    c1_msg="/srv/swap/app.swap must be exactly 64 MiB (67108864 bytes), found ${sw_size} bytes."\n  elif [ "$sw_blocks" -lt 131072 ] 2>/dev/null; then\n    c1_msg="/srv/swap/app.swap appears sparse (${sw_blocks} 512-byte blocks allocated); use dd or fallocate instead of truncate."\n  else\n    c1_pass=true\n    c1_msg="/srv/swap/app.swap is a fully allocated 64 MiB non-sparse file (${sw_blocks} blocks)."\n    score=$((score + 20))\n  fi\nfi\n\n# Check 2 (20 pts): /srv/swap/app.swap has 0600 permissions and root:root ownership\nc2_pass=false\nc2_msg="Swapfile /srv/swap/app.swap does not exist."\nif [ -f "$SWAP_FILE" ]; then\n  sw_mode=$(stat -c \'%a\' "$SWAP_FILE" 2>/dev/null || true)\n  sw_owner=$(stat -c \'%U:%G\' "$SWAP_FILE" 2>/dev/null || true)\n  if [ "$sw_mode" = "600" ] && [ "$sw_owner" = "root:root" ]; then\n    c2_pass=true\n    c2_msg="/srv/swap/app.swap has secure permissions 0600 and root:root ownership."\n    score=$((score + 20))\n  else\n    c2_msg="/srv/swap/app.swap must have mode 0600 and owner root:root (found mode ${sw_mode}, owner ${sw_owner})."\n  fi\nfi\n\n# Check 3 (20 pts): /srv/swap/app.swap has a valid Linux swap signature\nc3_pass=false\nc3_msg="Swapfile /srv/swap/app.swap does not exist."\nif [ -f "$SWAP_FILE" ]; then\n  sw_type=$(blkid -o value -s TYPE "$SWAP_FILE" 2>/dev/null || true)\n  if [ "$sw_type" = "swap" ]; then\n    c3_pass=true\n    c3_msg="blkid confirms /srv/swap/app.swap contains a valid Linux swap signature."\n    score=$((score + 20))\n  else\n    c3_msg="/srv/swap/app.swap does not have a valid swap signature (run mkswap /srv/swap/app.swap)."\n  fi\nfi\n\n# Check 4 (20 pts): /etc/fstab contains valid \'/srv/swap/app.swap none swap sw 0 0\' entry\nc4_pass=false\nc4_msg="/etc/fstab does not contain a valid swap entry for /srv/swap/app.swap."\nif [ -f "$FSTAB" ]; then\n  fstab_ok=$(awk \'\n    /^[[:space:]]*#/ || /^[[:space:]]*$/ { next }\n    NF == 6 && $1 == "/srv/swap/app.swap" && $2 == "none" && $3 == "swap" && $4 == "sw" && $5 == "0" && $6 == "0" { found = 1 }\n    END { print found + 0 }\n  \' "$FSTAB" 2>/dev/null)\n  if [ "$fstab_ok" = "1" ]; then\n    c4_pass=true\n    c4_msg="/etc/fstab contains persistent entry: /srv/swap/app.swap none swap sw 0 0."\n    score=$((score + 20))\n  else\n    c4_msg="/etc/fstab must contain the exact 6-field entry: /srv/swap/app.swap none swap sw 0 0."\n  fi\nfi\n\n# Check 5 (20 pts): /srv/images/disk.img is a 512 MiB sparse file (size=536870912, blocks=0)\nc5_pass=false\nc5_msg="Sparse image /srv/images/disk.img does not exist."\nif [ -f "$SPARSE_IMG" ]; then\n  img_size=$(stat -c \'%s\' "$SPARSE_IMG" 2>/dev/null || echo 0)\n  img_blocks=$(stat -c \'%b\' "$SPARSE_IMG" 2>/dev/null || echo 1)\n  if [ "$img_size" != "536870912" ]; then\n    c5_msg="/srv/images/disk.img apparent size must be 512 MiB (536870912 bytes), found ${img_size} bytes."\n  elif [ "$img_blocks" != "0" ]; then\n    c5_msg="/srv/images/disk.img must be sparse with 0 allocated blocks (found ${img_blocks} blocks); use truncate -s 512M."\n  else\n    c5_pass=true\n    c5_msg="/srv/images/disk.img is a 512 MiB sparse file with 0 allocated blocks."\n    score=$((score + 20))\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Non-sparse 64 MiB swapfile allocated","passed":%s,"weight":20,"message":"%s"},{"name":"Swapfile permissions are 0600 (root:root)","passed":%s,"weight":20,"message":"%s"},{"name":"Valid Linux swap signature formatted with mkswap","passed":%s,"weight":20,"message":"%s"},{"name":"Persistent swap entry added to /etc/fstab","passed":%s,"weight":20,"message":"%s"},{"name":"512 MiB sparse disk image has 0 allocated blocks","passed":%s,"weight":20,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg" \\\n  "$c5_pass" "$c5_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-ss-port-conflict-fix": {
    info: {
      id: 122,
      slug: "lfcs-ss-port-conflict-fix",
      title: "Resolve TCP Port Conflict with ss",
      description:
        "Use ss or lsof to identify and stop a rogue listener occupying TCP 127.0.0.1:8085, start the real billing API via /usr/local/bin/start-api.sh, and verify /status.",
      difficulty: "medium",
      tags: ["lfcs", "networking", "processes", "troubleshooting"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\n# Check 1 (25 pts): Rogue placeholder listener is stopped\nc1_pass=false\nc1_msg="Rogue placeholder listener is still running."\nif ! pgrep -f \'placeholder-listener\\.py\' >/dev/null 2>&1; then\n  c1_pass=true\n  c1_msg="Rogue placeholder listener has been stopped."\n  score=$((score + 25))\nfi\n\n# Check 2 (25 pts): Real billing API server process is running\nc2_pass=false\nc2_msg="Billing API process (/opt/billing-api/server.py) is not running."\nif pgrep -f \'/opt/billing-api/server\\.py\' >/dev/null 2>&1; then\n  c2_pass=true\n  c2_msg="Billing API process is running."\n  score=$((score + 25))\nfi\n\n# Check 3 (25 pts): TCP listener active on 127.0.0.1:8085\nc3_pass=false\nc3_msg="No TCP socket is listening on 127.0.0.1:8085."\nif ss -tln 2>/dev/null | grep -Eq \'127\\.0\\.0\\.1:8085[[:space:]]\'; then\n  c3_pass=true\n  c3_msg="TCP socket is actively listening on 127.0.0.1:8085."\n  score=$((score + 25))\nfi\n\n# Check 4 (25 pts): GET http://127.0.0.1:8085/status returns expected JSON\nc4_pass=false\nc4_msg="GET http://127.0.0.1:8085/status did not return expected billing-api JSON."\ncode=$(curl -sS --max-time 5 -o /dev/null -w \'%{http_code}\' http://127.0.0.1:8085/status 2>/dev/null || true)\nif [ "$code" = "200" ]; then\n  body=$(curl -fsS --max-time 5 http://127.0.0.1:8085/status 2>/dev/null || true)\n  if [ "$body" = \'{"service":"billing-api","ok":true}\' ]; then\n    c4_pass=true\n    c4_msg="GET http://127.0.0.1:8085/status returned HTTP 200 with billing-api payload."\n    score=$((score + 25))\n  else\n    c4_msg="GET http://127.0.0.1:8085/status returned unexpected body (possible rogue listener still bound)."\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Rogue listener terminated","passed":%s,"weight":25,"message":"%s"},{"name":"Billing API process running","passed":%s,"weight":25,"message":"%s"},{"name":"Listening on 127.0.0.1:8085","passed":%s,"weight":25,"message":"%s"},{"name":"Billing API /status returns expected JSON","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-ssh-keys-and-client-config": {
    info: {
      id: 121,
      slug: "lfcs-ssh-keys-and-client-config",
      title: "Generate SSH Keys and Client Config",
      description:
        "Generate a passphrase-less ed25519 SSH keypair for deployops, authorize its public key in authorized_keys with strict permissions, and configure a prod-web host alias in ~/.ssh/config.",
      difficulty: "easy",
      tags: ["lfcs", "networking", "security"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\nSSH_DIR=/home/deployops/.ssh\nPRIV=$SSH_DIR/id_ed25519\nPUB=$SSH_DIR/id_ed25519.pub\nAUTH=$SSH_DIR/authorized_keys\nCFG=$SSH_DIR/config\n\n# Check 1 (25 pts): .ssh dir (0700), private key (0600), public key (0644), owned deployops:deployops\nc1_pass=false\nc1_msg="/home/deployops/.ssh or key files are missing."\nif [ -d "$SSH_DIR" ] && [ -f "$PRIV" ] && [ -f "$PUB" ]; then\n  d_own=$(stat -c \'%U:%G\' "$SSH_DIR" 2>/dev/null || true)\n  d_mod=$(stat -c \'%a\' "$SSH_DIR" 2>/dev/null || true)\n  k_own=$(stat -c \'%U:%G\' "$PRIV" 2>/dev/null || true)\n  k_mod=$(stat -c \'%a\' "$PRIV" 2>/dev/null || true)\n  p_own=$(stat -c \'%U:%G\' "$PUB" 2>/dev/null || true)\n  p_mod=$(stat -c \'%a\' "$PUB" 2>/dev/null || true)\n  if [ "$d_own" != "deployops:deployops" ] || [ "$d_mod" != "700" ]; then\n    c1_msg="/home/deployops/.ssh must be owned by deployops:deployops with mode 0700."\n  elif [ "$k_own" != "deployops:deployops" ] || [ "$k_mod" != "600" ]; then\n    c1_msg="/home/deployops/.ssh/id_ed25519 must be owned by deployops:deployops with mode 0600."\n  elif [ "$p_own" != "deployops:deployops" ] || [ "$p_mod" != "644" ]; then\n    c1_msg="/home/deployops/.ssh/id_ed25519.pub must be owned by deployops:deployops with mode 0644."\n  else\n    c1_pass=true\n    c1_msg="SSH directory and keypair have correct ownership and strict permissions."\n    score=$((score + 25))\n  fi\nfi\n\n# Check 2 (25 pts): Valid passphrase-less ed25519 keypair matching .pub\nc2_pass=false\nc2_msg="Keypair is not a valid passphrase-less ed25519 pair."\nderived_key=""\nif [ -f "$PRIV" ] && [ -f "$PUB" ]; then\n  derived=$(ssh-keygen -y -P "" -f "$PRIV" </dev/null 2>/dev/null || true)\n  derived_key=$(printf \'%s\\n\' "$derived" | awk \'{print $1 " " $2}\')\n  pub_key=$(awk \'{print $1 " " $2; exit}\' "$PUB" 2>/dev/null || true)\n  case "$derived_key" in\n    "ssh-ed25519 "*)\n      if [ -n "$pub_key" ] && [ "$derived_key" = "$pub_key" ]; then\n        c2_pass=true\n        c2_msg="Valid passphrase-less ed25519 keypair verified."\n        score=$((score + 25))\n      else\n        c2_msg="Public key file does not match private key /home/deployops/.ssh/id_ed25519."\n      fi\n      ;;\n    *)\n      c2_msg="Private key must be a passphrase-less ed25519 key."\n      ;;\n  esac\nfi\n\n# Check 3 (25 pts): authorized_keys (0600, deployops:deployops) contains public key\nc3_pass=false\nc3_msg="/home/deployops/.ssh/authorized_keys is missing or does not authorize the generated key."\nif [ -f "$AUTH" ]; then\n  a_own=$(stat -c \'%U:%G\' "$AUTH" 2>/dev/null || true)\n  a_mod=$(stat -c \'%a\' "$AUTH" 2>/dev/null || true)\n  if [ "$a_own" != "deployops:deployops" ] || [ "$a_mod" != "600" ]; then\n    c3_msg="/home/deployops/.ssh/authorized_keys must be owned by deployops:deployops with mode 0600."\n  elif [ -n "$derived_key" ] && grep -Fq "$derived_key" "$AUTH" 2>/dev/null; then\n    c3_pass=true\n    c3_msg="authorized_keys (0600, deployops:deployops) authorizes the generated ed25519 public key."\n    score=$((score + 25))\n  else\n    c3_msg="/home/deployops/.ssh/authorized_keys does not contain the generated ed25519 public key."\n  fi\nfi\n\n# Check 4 (25 pts): ~/.ssh/config (0600, deployops:deployops) resolves prod-web via ssh -G\nc4_pass=false\nc4_msg="/home/deployops/.ssh/config is missing or prod-web alias does not match requirements."\nif [ -f "$CFG" ]; then\n  c_own=$(stat -c \'%U:%G\' "$CFG" 2>/dev/null || true)\n  c_mod=$(stat -c \'%a\' "$CFG" 2>/dev/null || true)\n  if [ "$c_own" != "deployops:deployops" ] || [ "$c_mod" != "600" ]; then\n    c4_msg="/home/deployops/.ssh/config must be owned by deployops:deployops with mode 0600."\n  else\n    ssh_g=$(su -s /bin/sh deployops -c \'ssh -G prod-web\' 2>/dev/null || true)\n    if printf \'%s\\n\' "$ssh_g" | grep -Eq \'^hostname 10\\.50\\.0\\.12$\' && \\\n       printf \'%s\\n\' "$ssh_g" | grep -Eq \'^user deployops$\' && \\\n       printf \'%s\\n\' "$ssh_g" | grep -Eq \'^port 2222$\' && \\\n       printf \'%s\\n\' "$ssh_g" | grep -Eq \'^identityfile (~|/home/deployops)/\\.ssh/id_ed25519$\'; then\n      c4_pass=true\n      c4_msg="SSH client config (0600) resolves prod-web to deployops@10.50.0.12:2222 with id_ed25519."\n      score=$((score + 25))\n    else\n      c4_msg="ssh -G prod-web did not resolve HostName 10.50.0.12, User deployops, Port 2222, IdentityFile ~/.ssh/id_ed25519."\n    fi\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":".ssh directory and keypair ownership/permissions","passed":%s,"weight":25,"message":"%s"},{"name":"Valid passphrase-less ed25519 keypair","passed":%s,"weight":25,"message":"%s"},{"name":"Public key authorized in authorized_keys","passed":%s,"weight":25,"message":"%s"},{"name":"SSH client config Host prod-web","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-sshd-hardening": {
    info: {
      id: 120,
      slug: "lfcs-sshd-hardening",
      title: "Harden OpenSSH Server Configuration",
      description:
        "Harden the OpenSSH server via /etc/ssh/sshd_config.d/99-hardening.conf (or /etc/ssh/sshd_config) on port 2222, disable root and password authentication, restrict access to deployops, and validate with sshd -t and sshd -T.",
      difficulty: "medium",
      tags: ["lfcs", "networking", "security", "services"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\n# Check 1 (20 pts): sshd -t passes\nc1_pass=false\nc1_msg="OpenSSH configuration test (sshd -t) failed."\neff=""\nif sshd -t >/dev/null 2>&1; then\n  c1_pass=true\n  c1_msg="OpenSSH configuration syntax is valid (sshd -t passed)."\n  score=$((score + 20))\n  eff=$(sshd -T 2>/dev/null || true)\nfi\n\n# Check 2 (20 pts): Effective Port is 2222 only (not 22)\nc2_pass=false\nc2_msg="Effective sshd port is not set exclusively to 2222."\nif [ "$c1_pass" = "true" ]; then\n  if printf \'%s\\n\' "$eff" | grep -Eq \'^port 2222$\' && ! printf \'%s\\n\' "$eff" | grep -Eq \'^port 22$\'; then\n    c2_pass=true\n    c2_msg="Effective sshd port is 2222."\n    score=$((score + 20))\n  elif printf \'%s\\n\' "$eff" | grep -Eq \'^port 22$\'; then\n    c2_msg="Effective sshd configuration still includes port 22."\n  fi\nfi\n\n# Check 3 (20 pts): PermitRootLogin no and PasswordAuthentication no\nc3_pass=false\nc3_msg="PermitRootLogin and PasswordAuthentication are not both set to no."\nif [ "$c1_pass" = "true" ]; then\n  if printf \'%s\\n\' "$eff" | grep -Eq \'^permitrootlogin no$\' && printf \'%s\\n\' "$eff" | grep -Eq \'^passwordauthentication no$\'; then\n    c3_pass=true\n    c3_msg="PermitRootLogin no and PasswordAuthentication no are active."\n    score=$((score + 20))\n  fi\nfi\n\n# Check 4 (20 pts): PubkeyAuthentication yes and MaxAuthTries 3\nc4_pass=false\nc4_msg="PubkeyAuthentication yes and/or MaxAuthTries 3 not active."\nif [ "$c1_pass" = "true" ]; then\n  if printf \'%s\\n\' "$eff" | grep -Eq \'^pubkeyauthentication yes$\' && printf \'%s\\n\' "$eff" | grep -Eq \'^maxauthtries 3$\'; then\n    c4_pass=true\n    c4_msg="PubkeyAuthentication yes and MaxAuthTries 3 are active."\n    score=$((score + 20))\n  fi\nfi\n\n# Check 5 (20 pts): AllowUsers deployops\nc5_pass=false\nc5_msg="AllowUsers is not restricted to deployops."\nif [ "$c1_pass" = "true" ]; then\n  if printf \'%s\\n\' "$eff" | grep -Eq \'^allowusers deployops$\'; then\n    c5_pass=true\n    c5_msg="AllowUsers is restricted to deployops."\n    score=$((score + 20))\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"sshd -t syntax validation","passed":%s,"weight":20,"message":"%s"},{"name":"Effective Port 2222","passed":%s,"weight":20,"message":"%s"},{"name":"Root and password auth disabled","passed":%s,"weight":20,"message":"%s"},{"name":"PubkeyAuthentication yes and MaxAuthTries 3","passed":%s,"weight":20,"message":"%s"},{"name":"AllowUsers deployops enforced","passed":%s,"weight":20,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg" \\\n  "$c5_pass" "$c5_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-sticky-bit-dropzone": {
    info: {
      id: 95,
      slug: "lfcs-sticky-bit-dropzone",
      title: "Sticky Bit Shared Dropzone",
      description:
        "Configure the staff group, users sara and tom, and a sticky-bit shared dropzone at /srv/dropzone owned by root:staff with mode 1770.",
      difficulty: "easy",
      tags: ["lfcs", "users", "permissions"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\nuser_in_group() {\n  _u="$1"\n  _g="$2"\n  _groups=$(id -nG "$_u" 2>/dev/null || true)\n  for _grp in $_groups; do\n    if [ "$_grp" = "$_g" ]; then\n      return 0\n    fi\n  done\n  return 1\n}\n\n# Check 1 (20 pts): Local group staff exists\nc1_pass=false\nc1_msg="Local group staff does not exist."\nif getent group staff >/dev/null 2>&1; then\n  c1_pass=true\n  c1_msg="Local group staff exists."\n  score=$((score + 20))\nfi\n\n# Check 2 (20 pts): Users sara and tom configured in staff group\nc2_pass=true\nc2_err=""\nfor _u in sara tom; do\n  _pw=$(getent passwd "$_u" 2>/dev/null || true)\n  if [ -z "$_pw" ]; then\n    c2_pass=false\n    c2_err="${c2_err}User ${_u} does not exist. "\n    continue\n  fi\n  _home=$(printf \'%s\\n\' "$_pw" | cut -d: -f6)\n  _shell=$(printf \'%s\\n\' "$_pw" | cut -d: -f7)\n  if [ "$_shell" != "/bin/bash" ]; then\n    c2_pass=false\n    c2_err="${c2_err}User ${_u} shell is not /bin/bash. "\n  fi\n  if [ -z "$_home" ] || [ ! -d "$_home" ]; then\n    c2_pass=false\n    c2_err="${c2_err}User ${_u} home directory is missing. "\n  fi\n  if ! user_in_group "$_u" staff; then\n    c2_pass=false\n    c2_err="${c2_err}User ${_u} is not in group staff. "\n  fi\ndone\nif [ "$c2_pass" = "true" ]; then\n  c2_msg="Users sara and tom exist with /bin/bash, home directories, and staff group membership."\n  score=$((score + 20))\nelse\n  c2_msg=$(printf \'%s\' "$c2_err" | sed \'s/ $//\')\nfi\n\n# Check 3 (20 pts): /srv/dropzone exists and is owned by root:staff\nc3_pass=false\nc3_msg="Directory /srv/dropzone does not exist."\nif [ -d /srv/dropzone ] && [ ! -L /srv/dropzone ]; then\n  _owner=$(stat -c \'%U:%G\' /srv/dropzone 2>/dev/null || true)\n  if [ "$_owner" = "root:staff" ]; then\n    c3_pass=true\n    c3_msg="Directory /srv/dropzone is owned by root:staff."\n    score=$((score + 20))\n  else\n    c3_msg="Directory /srv/dropzone must be owned by root:staff."\n  fi\nfi\n\n# Check 4 (20 pts): /srv/dropzone has mode 1770\nc4_pass=false\nc4_msg="Directory /srv/dropzone does not exist."\nif [ -d /srv/dropzone ] && [ ! -L /srv/dropzone ]; then\n  _mode=$(stat -c \'%a\' /srv/dropzone 2>/dev/null || true)\n  if [ "$_mode" = "1770" ]; then\n    c4_pass=true\n    c4_msg="Directory /srv/dropzone has mode 1770 (sticky bit set, no other access)."\n    score=$((score + 20))\n  else\n    c4_msg="Directory /srv/dropzone must have exact mode 1770 (sticky bit + rwx for owner/group, 0 for others)."\n  fi\nfi\n\n# Check 5 (20 pts): Behavioral test via su that sara and tom can create files but cannot delete each other\'s files\nc5_pass=false\nc5_msg="Cannot run sticky-bit behavior check until users sara, tom, and /srv/dropzone are configured."\nif [ "$c2_pass" = "true" ] && [ -d /srv/dropzone ] && [ ! -L /srv/dropzone ]; then\n  _p1="/srv/dropzone/.verify-sara-$$"\n  _p2="/srv/dropzone/.verify-tom-$$"\n  rm -f "$_p1" "$_p2" 2>/dev/null || true\n  if ! su -s /bin/sh sara -c "touch \'$_p1\'" >/dev/null 2>&1; then\n    c5_msg="User sara could not create a file in /srv/dropzone."\n  elif ! su -s /bin/sh tom -c "touch \'$_p2\'" >/dev/null 2>&1; then\n    c5_msg="User tom could not create a file in /srv/dropzone."\n  else\n    su -s /bin/sh tom -c "rm -f \'$_p1\'" >/dev/null 2>&1 || true\n    su -s /bin/sh sara -c "rm -f \'$_p2\'" >/dev/null 2>&1 || true\n    if [ -f "$_p1" ] && [ -f "$_p2" ]; then\n      c5_pass=true\n      c5_msg="Both sara and tom can create files in /srv/dropzone and cannot delete each other\'s files."\n      score=$((score + 20))\n    else\n      c5_msg="Sticky bit protection failed: one user was able to delete the other user\'s file in /srv/dropzone."\n    fi\n  fi\n  rm -f "$_p1" "$_p2" 2>/dev/null || true\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Local group staff exists","passed":%s,"weight":20,"message":"%s"},{"name":"Users sara and tom configured in staff","passed":%s,"weight":20,"message":"%s"},{"name":"/srv/dropzone ownership is root:staff","passed":%s,"weight":20,"message":"%s"},{"name":"/srv/dropzone mode is 1770","passed":%s,"weight":20,"message":"%s"},{"name":"Sticky-bit create and delete protection works","passed":%s,"weight":20,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg" \\\n  "$c5_pass" "$c5_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-syslog-incident-triage": {
    info: {
      id: 117,
      slug: "lfcs-syslog-incident-triage",
      title: "Syslog Incident Triage and JSON Summary",
      description:
        "Analyze multi-service logs in /var/log/incidents/app.log and /var/log/incidents/auth.log using standard CLI tools and write a structured triage summary to /srv/triage/summary.json.",
      difficulty: "medium",
      tags: ["lfcs", "logs", "json", "troubleshooting"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nOUT="/srv/triage/summary.json"\n\n# Check 1 (25 pts): /srv/triage/summary.json exists and is a valid JSON object\nc1_pass=false\nc1_msg="File /srv/triage/summary.json does not exist."\nif [ -f "$OUT" ]; then\n  if jq -e \'type == "object"\' "$OUT" >/dev/null 2>&1; then\n    c1_pass=true\n    c1_msg="/srv/triage/summary.json exists and is a valid JSON object."\n    score=$((score + 25))\n  else\n    c1_msg="/srv/triage/summary.json is not a valid JSON object."\n  fi\nfi\n\n# Check 2 (25 pts): top_error_service == "payments-worker" and error_count == 7 (integer)\nc2_pass=false\nc2_msg="Cannot verify top_error_service / error_count because summary.json is invalid."\nif [ "$c1_pass" = "true" ]; then\n  if jq -e \'(.top_error_service | type == "string") and .top_error_service == "payments-worker" and (.error_count | type == "number") and .error_count == 7\' "$OUT" >/dev/null 2>&1; then\n    c2_pass=true\n    c2_msg="top_error_service (\'payments-worker\') and error_count (7) are accurate."\n    score=$((score + 25))\n  else\n    c2_msg="Expected top_error_service=\'payments-worker\' (string) and error_count=7 (number)."\n  fi\nfi\n\n# Check 3 (25 pts): failed_ssh_users == ["admin","backup","deploy","root"]\nc3_pass=false\nc3_msg="Cannot verify failed_ssh_users because summary.json is invalid."\nif [ "$c1_pass" = "true" ]; then\n  if jq -e \'.failed_ssh_users == ["admin","backup","deploy","root"]\' "$OUT" >/dev/null 2>&1; then\n    c3_pass=true\n    c3_msg="failed_ssh_users accurately lists the deduplicated, sorted failed SSH usernames."\n    score=$((score + 25))\n  else\n    c3_msg="failed_ssh_users must be a deduplicated, alphabetically sorted JSON array of all Failed password users (handling \'invalid user\')."\n  fi\nfi\n\n# Check 4 (25 pts): oom_pid == 6482 (integer)\nc4_pass=false\nc4_msg="Cannot verify oom_pid because summary.json is invalid."\nif [ "$c1_pass" = "true" ]; then\n  if jq -e \'(.oom_pid | type == "number") and .oom_pid == 6482\' "$OUT" >/dev/null 2>&1; then\n    c4_pass=true\n    c4_msg="oom_pid (6482) matches the OOM-killed process in app.log."\n    score=$((score + 25))\n  else\n    c4_msg="Expected oom_pid to be the integer PID killed by the OOM killer in /var/log/incidents/app.log."\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"summary.json is valid JSON object","passed":%s,"weight":25,"message":"%s"},{"name":"top_error_service and error_count accurate","passed":%s,"weight":25,"message":"%s"},{"name":"failed_ssh_users deduplicated and sorted","passed":%s,"weight":25,"message":"%s"},{"name":"oom_pid integer accurate","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-systemd-service-unit": {
    info: {
      id: 111,
      slug: "lfcs-systemd-service-unit",
      title: "Author and Verify a Systemd Service Unit",
      description:
        "Create /etc/systemd/system/metrics-agent.service for /usr/local/bin/metrics-agent --port 9105 running as user metrics, enable it under multi-user.target.wants, and validate it with systemd-analyze verify.",
      difficulty: "medium",
      tags: ["lfcs", "services", "operations"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nUNIT="/etc/systemd/system/metrics-agent.service"\nLINK="/etc/systemd/system/multi-user.target.wants/metrics-agent.service"\n\n# Helper: print key=value lines inside a specific [Section]\nsection_lines() {\n  awk -v target="$1" \'\n    /^[[:space:]]*\\[.*\\][[:space:]]*$/ {\n      s = $0\n      gsub(/^[[:space:]]*\\[|\\][[:space:]]*$/, "", s)\n      in_sec = (s == target)\n      next\n    }\n    in_sec && !/^[[:space:]]*([#;]|$)/ {\n      gsub(/^[[:space:]]+|[[:space:]]+$/, "", $0)\n      print $0\n    }\n  \' "$UNIT" 2>/dev/null\n}\n\n# Check 1 (25 pts): [Unit] section has Description and After=network-online.target\nc1_pass=false\nc1_msg="Unit file /etc/systemd/system/metrics-agent.service does not exist."\nif [ -f "$UNIT" ]; then\n  _unit_sec=$(section_lines "Unit")\n  if printf \'%s\\n\' "$_unit_sec" | grep -Eq \'^Description=.+\' && \\\n     printf \'%s\\n\' "$_unit_sec" | grep -Eq \'^After=(.*[[:space:]])?network-online\\.target([[:space:]].*)?$\'; then\n    c1_pass=true\n    c1_msg="[Unit] section defines Description and After=network-online.target."\n    score=$((score + 25))\n  else\n    c1_msg="[Unit] section must include a non-empty Description= and After=network-online.target."\n  fi\nfi\n\n# Check 2 (25 pts): [Service] section has required directives\nc2_pass=false\nc2_msg="Unit file /etc/systemd/system/metrics-agent.service does not exist."\nif [ -f "$UNIT" ]; then\n  _svc_sec=$(section_lines "Service")\n  _missing=""\n  printf \'%s\\n\' "$_svc_sec" | grep -Eq \'^User=metrics$\' || _missing="${_missing} User=metrics"\n  printf \'%s\\n\' "$_svc_sec" | grep -Eq \'^WorkingDirectory=/var/lib/metrics-agent$\' || _missing="${_missing} WorkingDirectory=/var/lib/metrics-agent"\n  printf \'%s\\n\' "$_svc_sec" | grep -Eq \'^ExecStart=/usr/local/bin/metrics-agent[[:space:]]+--port[[:space:]]+9105$\' || _missing="${_missing} ExecStart=/usr/local/bin/metrics-agent --port 9105"\n  printf \'%s\\n\' "$_svc_sec" | grep -Eq \'^Restart=on-failure$\' || _missing="${_missing} Restart=on-failure"\n  printf \'%s\\n\' "$_svc_sec" | grep -Eq \'^RestartSec=5s?$\' || _missing="${_missing} RestartSec=5"\n  if [ -z "$_missing" ]; then\n    c2_pass=true\n    c2_msg="[Service] section contains all required directives."\n    score=$((score + 25))\n  else\n    c2_msg="[Service] section is missing or has incorrect directive(s):${_missing}."\n  fi\nfi\n\n# Check 3 (25 pts): [Install] WantedBy=multi-user.target and symlink enabled\nc3_pass=false\nc3_msg="Unit is not enabled via symlink at /etc/systemd/system/multi-user.target.wants/metrics-agent.service."\nif [ -f "$UNIT" ]; then\n  _inst_sec=$(section_lines "Install")\n  if ! printf \'%s\\n\' "$_inst_sec" | grep -Eq \'^WantedBy=(.*[[:space:]])?multi-user\\.target([[:space:]].*)?$\'; then\n    c3_msg="[Install] section must contain WantedBy=multi-user.target."\n  elif [ ! -L "$LINK" ]; then\n    c3_msg="/etc/systemd/system/multi-user.target.wants/metrics-agent.service must be a symlink."\n  else\n    _target=$(readlink -f "$LINK" 2>/dev/null || true)\n    if [ "$_target" = "$UNIT" ]; then\n      c3_pass=true\n      c3_msg="[Install] WantedBy=multi-user.target is configured and enabled via symlink."\n      score=$((score + 25))\n    else\n      c3_msg="Symlink $LINK points to ${_target:-nothing}, expected $UNIT."\n    fi\n  fi\nfi\n\n# Check 4 (25 pts): systemd-analyze verify passes cleanly\nc4_pass=false\nc4_msg="systemd-analyze verify failed on /etc/systemd/system/metrics-agent.service."\nif [ -f "$UNIT" ]; then\n  if systemd-analyze verify "$UNIT" >/dev/null 2>&1; then\n    c4_pass=true\n    c4_msg="systemd-analyze verify passed with exit code 0."\n    score=$((score + 25))\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"[Unit] metadata and ordering","passed":%s,"weight":25,"message":"%s"},{"name":"[Service] execution and restart policy","passed":%s,"weight":25,"message":"%s"},{"name":"[Install] target and enablement symlink","passed":%s,"weight":25,"message":"%s"},{"name":"systemd-analyze verify passes","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-systemd-timer-unit": {
    info: {
      id: 112,
      slug: "lfcs-systemd-timer-unit",
      title: "Author a Systemd Oneshot Service and Calendar Timer",
      description:
        "Create /etc/systemd/system/db-cleanup.service (Type=oneshot, User=dbops) and matching /etc/systemd/system/db-cleanup.timer (daily at 03:15:00, Persistent=true, RandomizedDelaySec=5m), enable the timer symlink, and validate with systemd-analyze verify.",
      difficulty: "medium",
      tags: ["lfcs", "services", "scheduling", "operations"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nSVC="/etc/systemd/system/db-cleanup.service"\nTMR="/etc/systemd/system/db-cleanup.timer"\nLINK="/etc/systemd/system/timers.target.wants/db-cleanup.timer"\n\nsection_lines() {\n  awk -v target="$2" \'\n    /^[[:space:]]*\\[.*\\][[:space:]]*$/ {\n      s = $0\n      gsub(/^[[:space:]]*\\[|\\][[:space:]]*$/, "", s)\n      in_sec = (s == target)\n      next\n    }\n    in_sec && !/^[[:space:]]*([#;]|$)/ {\n      gsub(/^[[:space:]]+|[[:space:]]+$/, "", $0)\n      print $0\n    }\n  \' "$1" 2>/dev/null\n}\n\n# Check 1 (25 pts): db-cleanup.service defines oneshot service as dbops\nc1_pass=false\nc1_msg="Service unit /etc/systemd/system/db-cleanup.service does not exist."\nif [ -f "$SVC" ]; then\n  _svc_sec=$(section_lines "$SVC" "Service")\n  _missing=""\n  printf \'%s\\n\' "$_svc_sec" | grep -Eq \'^Type=oneshot$\' || _missing="${_missing} Type=oneshot"\n  printf \'%s\\n\' "$_svc_sec" | grep -Eq \'^User=dbops$\' || _missing="${_missing} User=dbops"\n  printf \'%s\\n\' "$_svc_sec" | grep -Eq \'^ExecStart=/usr/local/bin/db-cleanup\\.sh$\' || _missing="${_missing} ExecStart=/usr/local/bin/db-cleanup.sh"\n  if [ -z "$_missing" ]; then\n    c1_pass=true\n    c1_msg="db-cleanup.service configures Type=oneshot, User=dbops, and ExecStart=/usr/local/bin/db-cleanup.sh."\n    score=$((score + 25))\n  else\n    c1_msg="db-cleanup.service [Service] is missing or has incorrect directive(s):${_missing}."\n  fi\nfi\n\n# Check 2 (25 pts): db-cleanup.timer defines schedule, persistence, delay, and timers.target\nc2_pass=false\nc2_msg="Timer unit /etc/systemd/system/db-cleanup.timer does not exist."\nif [ -f "$TMR" ]; then\n  _tmr_sec=$(section_lines "$TMR" "Timer")\n  _inst_sec=$(section_lines "$TMR" "Install")\n  _missing=""\n  printf \'%s\\n\' "$_tmr_sec" | grep -Eq \'^OnCalendar=\\*-\\*-\\*[[:space:]]+03:15:00$\' || _missing="${_missing} OnCalendar=*-*-* 03:15:00"\n  printf \'%s\\n\' "$_tmr_sec" | grep -Eq \'^Persistent=(true|yes)$\' || _missing="${_missing} Persistent=true"\n  printf \'%s\\n\' "$_tmr_sec" | grep -Eq \'^RandomizedDelaySec=(5m|5min|300s?)$\' || _missing="${_missing} RandomizedDelaySec=5m"\n  printf \'%s\\n\' "$_inst_sec" | grep -Eq \'^WantedBy=(.*[[:space:]])?timers\\.target([[:space:]].*)?$\' || _missing="${_missing} WantedBy=timers.target"\n  if [ -z "$_missing" ]; then\n    c2_pass=true\n    c2_msg="db-cleanup.timer configures OnCalendar, Persistent=true, RandomizedDelaySec=5m, and WantedBy=timers.target."\n    score=$((score + 25))\n  else\n    c2_msg="db-cleanup.timer is missing or has incorrect directive(s):${_missing}."\n  fi\nfi\n\n# Check 3 (25 pts): timer symlink enabled under /etc/systemd/system/timers.target.wants/db-cleanup.timer\nc3_pass=false\nc3_msg="Enablement symlink /etc/systemd/system/timers.target.wants/db-cleanup.timer is missing."\nif [ -L "$LINK" ]; then\n  _target=$(readlink -f "$LINK" 2>/dev/null || true)\n  if [ "$_target" = "$TMR" ] && [ -f "$TMR" ]; then\n    c3_pass=true\n    c3_msg="Timer is enabled via symlink /etc/systemd/system/timers.target.wants/db-cleanup.timer."\n    score=$((score + 25))\n  else\n    c3_msg="Symlink $LINK points to ${_target:-nothing}, expected $TMR."\n  fi\nelif [ -e "$LINK" ]; then\n  c3_msg="$LINK exists but is not a symbolic link to $TMR."\nfi\n\n# Check 4 (25 pts): systemd-analyze verify passes on both units\nc4_pass=false\nc4_msg="systemd-analyze verify failed on db-cleanup.service / db-cleanup.timer."\nif [ -f "$SVC" ] && [ -f "$TMR" ]; then\n  if systemd-analyze verify "$SVC" "$TMR" >/dev/null 2>&1; then\n    c4_pass=true\n    c4_msg="systemd-analyze verify passed cleanly on both units."\n    score=$((score + 25))\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"db-cleanup.service oneshot config","passed":%s,"weight":25,"message":"%s"},{"name":"db-cleanup.timer schedule and options","passed":%s,"weight":25,"message":"%s"},{"name":"Timer enabled in timers.target.wants","passed":%s,"weight":25,"message":"%s"},{"name":"systemd-analyze verify passes","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-tar-preserve-acls-and-perms": {
    info: {
      id: 106,
      slug: "lfcs-tar-preserve-acls-and-perms",
      title: "Archive & Restore with ACLs and Permissions",
      description:
        "Archive /srv/project into /srv/backups/project.tar.gz preserving ownership, SGID permissions, and POSIX ACLs, then restore cleanly into /srv/restored/project.",
      difficulty: "medium",
      tags: ["lfcs", "archives", "permissions"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\ntmp_extract=$(mktemp -d)\ntrap \'rm -rf "$tmp_extract"\' EXIT\n\n# Check 1 (25 pts): /srv/backups/project.tar.gz is a valid gzip tar archive preserving ACLs\nc1_pass=false\nc1_msg="Archive /srv/backups/project.tar.gz does not exist."\nif [ -f /srv/backups/project.tar.gz ]; then\n  if ! gzip -t /srv/backups/project.tar.gz >/dev/null 2>&1; then\n    c1_msg="/srv/backups/project.tar.gz is not a valid gzip-compressed file."\n  elif ! tar --acls --xattrs -xpzf /srv/backups/project.tar.gz -C "$tmp_extract" >/dev/null 2>&1; then\n    c1_msg="/srv/backups/project.tar.gz could not be extracted with tar --acls --xattrs -xpzf."\n  else\n    probe_audit=""\n    for cand in \\\n      "$tmp_extract/project/reports/audit.txt" \\\n      "$tmp_extract/reports/audit.txt" \\\n      "$tmp_extract/srv/project/reports/audit.txt"; do\n      if [ -f "$cand" ]; then\n        probe_audit="$cand"\n        break\n      fi\n    done\n    if [ -z "$probe_audit" ]; then\n      c1_msg="Archive /srv/backups/project.tar.gz does not contain reports/audit.txt."\n    elif getfacl -p "$probe_audit" 2>/dev/null | grep -Eq \'^user:auditor:r--$\'; then\n      c1_pass=true\n      c1_msg="Archive /srv/backups/project.tar.gz is a valid gzip tarball with POSIX ACLs preserved."\n      score=$((score + 25))\n    else\n      c1_msg="Archive /srv/backups/project.tar.gz does not contain the preserved user:auditor:r-- ACL (recreate with --acls --xattrs)."\n    fi\n  fi\nfi\n\n# Check 2 (25 pts): /srv/restored/project exists with intact file contents\nc2_pass=false\nc2_msg="Restored directory /srv/restored/project does not exist."\nif [ -d /srv/restored/project ]; then\n  if [ ! -f /srv/restored/project/configs/app.conf ] || [ ! -f /srv/restored/project/reports/audit.txt ]; then\n    c2_msg="Expected restored files under /srv/restored/project/configs/app.conf and reports/audit.txt are missing."\n  elif ! cmp -s /srv/project/configs/app.conf /srv/restored/project/configs/app.conf || ! cmp -s /srv/project/reports/audit.txt /srv/restored/project/reports/audit.txt; then\n    c2_msg="Restored file contents under /srv/restored/project do not match /srv/project."\n  else\n    c2_pass=true\n    c2_msg="Restored files under /srv/restored/project match /srv/project."\n    score=$((score + 25))\n  fi\nfi\n\n# Check 3 (25 pts): Ownership (builder:devs) and modes (2750 dirs, 640 files) preserved\nc3_pass=false\nc3_msg="Restored directory /srv/restored/project does not exist."\nif [ -d /srv/restored/project ]; then\n  perm_ok=true\n  perm_err=""\n  for _d in /srv/restored/project /srv/restored/project/configs /srv/restored/project/reports; do\n    if [ ! -d "$_d" ]; then\n      perm_ok=false\n      perm_err="Missing directory ${_d}."\n      break\n    fi\n    _o=$(stat -c \'%U:%G\' "$_d" 2>/dev/null || true)\n    _m=$(stat -c \'%a\' "$_d" 2>/dev/null || true)\n    if [ "$_o" != "builder:devs" ] || [ "$_m" != "2750" ]; then\n      perm_ok=false\n      perm_err="Directory ${_d} must be owned by builder:devs with mode 2750."\n      break\n    fi\n  done\n  if [ "$perm_ok" = "true" ]; then\n    for _f in /srv/restored/project/configs/app.conf /srv/restored/project/reports/audit.txt; do\n      if [ ! -f "$_f" ]; then\n        perm_ok=false\n        perm_err="Missing file ${_f}."\n        break\n      fi\n      _o=$(stat -c \'%U:%G\' "$_f" 2>/dev/null || true)\n      _m=$(stat -c \'%a\' "$_f" 2>/dev/null || true)\n      if [ "$_o" != "builder:devs" ] || [ "$_m" != "640" ]; then\n        perm_ok=false\n        perm_err="File ${_f} must be owned by builder:devs with mode 0640."\n        break\n      fi\n    done\n  fi\n  if [ "$perm_ok" = "true" ]; then\n    c3_pass=true\n    c3_msg="Ownership (builder:devs), SGID directory modes (2750), and file modes (0640) were preserved."\n    score=$((score + 25))\n  else\n    c3_msg="$perm_err"\n  fi\nfi\n\n# Check 4 (25 pts): Restored POSIX ACL user:auditor:r-- preserved on audit.txt\nc4_pass=false\nc4_msg="Restored file /srv/restored/project/reports/audit.txt does not exist."\nif [ -f /srv/restored/project/reports/audit.txt ]; then\n  _acl=$(getfacl -p /srv/restored/project/reports/audit.txt 2>/dev/null || true)\n  if printf \'%s\\n\' "$_acl" | grep -Eq \'^user:auditor:r--$\'; then\n    c4_pass=true\n    c4_msg="POSIX ACL user:auditor:r-- was preserved on /srv/restored/project/reports/audit.txt."\n    score=$((score + 25))\n  else\n    c4_msg="POSIX ACL user:auditor:r-- is missing on /srv/restored/project/reports/audit.txt."\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Gzipped tar archive preserves POSIX ACLs","passed":%s,"weight":25,"message":"%s"},{"name":"Project files restored to /srv/restored/project","passed":%s,"weight":25,"message":"%s"},{"name":"Ownership and SGID/file permissions preserved","passed":%s,"weight":25,"message":"%s"},{"name":"POSIX ACL preserved on restored audit.txt","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-team-shared-directory": {
    info: {
      id: 90,
      slug: "lfcs-team-shared-directory",
      title: "Team Shared Directory",
      description:
        "Provision a local devops group, team user accounts, an SGID shared directory with default POSIX ACLs, and scoped passwordless sudo access.",
      difficulty: "medium",
      tags: ["lfcs", "users", "permissions", "security"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\nuser_in_group() {\n  _u="$1"\n  _g="$2"\n  _groups=$(id -nG "$_u" 2>/dev/null || true)\n  for _grp in $_groups; do\n    if [ "$_grp" = "$_g" ]; then\n      return 0\n    fi\n  done\n  return 1\n}\n\n# Check 1 (20 pts): Local group devops exists\nc1_pass=false\nc1_msg="Local group devops does not exist."\nif getent group devops >/dev/null 2>&1; then\n  c1_pass=true\n  c1_msg="Local group devops exists."\n  score=$((score + 20))\nfi\n\n# Check 2 (20 pts): Users alice and bob configured\nc2_pass=true\nc2_err=""\nfor _u in alice bob; do\n  _passwd_entry=$(getent passwd "$_u" 2>/dev/null || true)\n  if [ -z "$_passwd_entry" ]; then\n    c2_pass=false\n    c2_err="${c2_err}User ${_u} does not exist. "\n    continue\n  fi\n  _home=$(printf \'%s\\n\' "$_passwd_entry" | cut -d: -f6)\n  _shell=$(printf \'%s\\n\' "$_passwd_entry" | cut -d: -f7)\n  if [ "$_shell" != "/bin/bash" ]; then\n    c2_pass=false\n    c2_err="${c2_err}User ${_u} login shell is not /bin/bash. "\n  fi\n  if [ -z "$_home" ] || [ ! -d "$_home" ]; then\n    c2_pass=false\n    c2_err="${c2_err}User ${_u} home directory is missing. "\n  fi\n  if ! user_in_group "$_u" devops; then\n    c2_pass=false\n    c2_err="${c2_err}User ${_u} is not in group devops. "\n  fi\ndone\nif [ "$c2_pass" = "true" ]; then\n  c2_msg="Users alice and bob exist with /bin/bash, home directories, and devops membership."\n  score=$((score + 20))\nelse\n  c2_msg=$(printf \'%s\' "$c2_err" | sed \'s/ $//\')\nfi\n\n# Check 3 (20 pts): /srv/devops owned by root:devops with mode 2770\nc3_pass=false\nc3_msg="Directory /srv/devops does not exist."\nif [ -d /srv/devops ] && [ ! -L /srv/devops ]; then\n  _owner=$(stat -c \'%U:%G\' /srv/devops 2>/dev/null || true)\n  _mode=$(stat -c \'%a\' /srv/devops 2>/dev/null || true)\n  if [ "$_owner" = "root:devops" ] && [ "$_mode" = "2770" ]; then\n    c3_pass=true\n    c3_msg="Directory /srv/devops is owned by root:devops with permissions 2770."\n    score=$((score + 20))\n  elif [ "$_owner" != "root:devops" ] && [ "$_mode" != "2770" ]; then\n    c3_msg="Directory /srv/devops must be owned by root:devops with mode 2770."\n  elif [ "$_owner" != "root:devops" ]; then\n    c3_msg="Directory /srv/devops must be owned by root:devops."\n  else\n    c3_msg="Directory /srv/devops must have mode 2770 (including the SGID bit)."\n  fi\nfi\n\n# Check 4 (20 pts): Default POSIX ACL on /srv/devops grants rwx to group devops\nc4_pass=false\nc4_msg="Default POSIX ACL granting rwx to group devops is not set on /srv/devops."\nif [ -d /srv/devops ] && [ ! -L /srv/devops ]; then\n  _acl=$(getfacl -p /srv/devops 2>/dev/null || true)\n  if printf \'%s\\n\' "$_acl" | grep -Eq \'^default:group:devops:rwx$\'; then\n    c4_pass=true\n    c4_msg="Default POSIX ACL on /srv/devops grants rwx to group devops."\n    score=$((score + 20))\n  elif printf \'%s\\n\' "$_acl" | grep -Eq \'^default:group:devops:rwx[[:space:]]+#effective:\'; then\n    c4_msg="Default POSIX ACL for group devops is masked; effective permissions must be rwx."\n  fi\nfi\n\n# Check 5 (20 pts): Scoped passwordless sudo for alice on /usr/bin/systemctl\nc5_pass=false\nc5_msg="File /etc/sudoers.d/alice does not exist."\nif [ -f /etc/sudoers.d/alice ] && [ ! -L /etc/sudoers.d/alice ]; then\n  _sowner=$(stat -c \'%U:%G\' /etc/sudoers.d/alice 2>/dev/null || true)\n  _smode=$(stat -c \'%a\' /etc/sudoers.d/alice 2>/dev/null || true)\n  if [ "$_sowner" != "root:root" ]; then\n    c5_msg="/etc/sudoers.d/alice must be owned by root:root."\n  elif [ "$_smode" != "440" ]; then\n    c5_msg="/etc/sudoers.d/alice must have permissions 0440."\n  elif ! visudo -cf /etc/sudoers.d/alice >/dev/null 2>&1 || ! visudo -c >/dev/null 2>&1; then\n    c5_msg="/etc/sudoers.d/alice failed visudo syntax validation."\n  elif ! getent passwd alice >/dev/null 2>&1; then\n    c5_msg="User alice must exist to verify sudo privileges."\n  else\n    _sudo_l=$(sudo -l -U alice 2>/dev/null || true)\n    if printf \'%s\\n\' "$_sudo_l" | grep -Eq \'(NOPASSWD:|\\))[[:space:]]*ALL([[:space:]]*$|[[:space:]]*,)\'; then\n      c5_msg="User alice has overly broad sudo privileges; restrict NOPASSWD sudo to /usr/bin/systemctl only."\n    elif printf \'%s\\n\' "$_sudo_l" | grep -Eq \'^[[:space:]]*\\([^)]*\\)[[:space:]]+NOPASSWD:[[:space:]]*/usr/bin/systemctl[[:space:]]*$\'; then\n      c5_pass=true\n      c5_msg="/etc/sudoers.d/alice (0440) passes visudo and grants alice passwordless sudo for /usr/bin/systemctl."\n      score=$((score + 20))\n    else\n      c5_msg="User alice does not have passwordless sudo specifically for /usr/bin/systemctl."\n    fi\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Local group devops exists","passed":%s,"weight":20,"message":"%s"},{"name":"Users alice and bob configured","passed":%s,"weight":20,"message":"%s"},{"name":"Shared directory /srv/devops ownership and 2770 mode","passed":%s,"weight":20,"message":"%s"},{"name":"Default POSIX ACL on /srv/devops for devops group","passed":%s,"weight":20,"message":"%s"},{"name":"Passwordless sudo for alice on /usr/bin/systemctl","passed":%s,"weight":20,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg" \\\n  "$c5_pass" "$c5_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-umask-and-default-perms": {
    info: {
      id: 98,
      slug: "lfcs-umask-and-default-perms",
      title: "System-Wide Umask and Default Permissions",
      description:
        "Configure a system-wide default umask of 0027 in /etc/login.defs and /etc/profile.d/umask.sh and verify login shells create files as 640 and directories as 750.",
      difficulty: "medium",
      tags: ["lfcs", "permissions", "shell-basics"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\n# Check 1 (25 pts): /etc/login.defs sets active UMASK to 027 or 0027 without conflicting lines\nc1_pass=false\nc1_msg="/etc/login.defs does not set UMASK to 027."\nif [ -f /etc/login.defs ]; then\n  _umasks=$(awk \'/^[[:space:]]*UMASK[[:space:]]+/ { print $2 }\' /etc/login.defs 2>/dev/null || true)\n  if [ -n "$_umasks" ]; then\n    _ok=true\n    for _val in $_umasks; do\n      if [ "$_val" != "027" ] && [ "$_val" != "0027" ]; then\n        _ok=false\n      fi\n    done\n    if [ "$_ok" = "true" ]; then\n      c1_pass=true\n      c1_msg="/etc/login.defs sets active UMASK to 027 with no conflicting UMASK lines."\n      score=$((score + 25))\n    else\n      c1_msg="/etc/login.defs has an active UMASK value other than 027 (remove or update UMASK 022)."\n    fi\n  fi\nfi\n\n# Check 2 (25 pts): /etc/profile.d/umask.sh exists, is readable by regular users, and sets umask 0027/027\nc2_pass=false\nc2_msg="File /etc/profile.d/umask.sh does not exist."\nif [ -f /etc/profile.d/umask.sh ] && [ ! -L /etc/profile.d/umask.sh ]; then\n  if ! su -s /bin/sh tester -c \'test -r /etc/profile.d/umask.sh\' >/dev/null 2>&1; then\n    c2_msg="/etc/profile.d/umask.sh is not readable by non-root users (set mode 0644)."\n  elif grep -Eq \'^[[:space:]]*umask[[:space:]]+(0027|027)([[:space:]]*#.*|[[:space:]]*)$\' /etc/profile.d/umask.sh 2>/dev/null; then\n    c2_pass=true\n    c2_msg="/etc/profile.d/umask.sh is readable and configures umask 0027."\n    score=$((score + 25))\n  else\n    c2_msg="/etc/profile.d/umask.sh does not set umask 0027."\n  fi\nfi\n\n# Check 3 (25 pts): Fresh login shell reports umask 0027\nc3_pass=false\nc3_msg="A fresh login shell for tester did not report umask 0027."\n_reported=$(su -l tester -c \'umask\' 2>/dev/null | tail -n 1 | tr -d \'[:space:]\' || true)\nif [ "$_reported" = "0027" ]; then\n  c3_pass=true\n  c3_msg="Fresh login shell (su -l tester) reports umask 0027."\n  score=$((score + 25))\nfi\n\n# Check 4 (25 pts): Fresh login shell creates files as 640 and directories as 750\nc4_pass=false\nc4_msg="New files and directories in a login shell did not receive 640 and 750 permissions."\n_probe_dir="/tmp/umask-verify-$$"\nrm -rf "$_probe_dir" 2>/dev/null || true\nmkdir -p "$_probe_dir"\nchown tester:tester "$_probe_dir"\n_modes=$(su -l tester -c "touch \'$_probe_dir/probe.txt\' && mkdir \'$_probe_dir/probedir\' && stat -c \'%a\' \'$_probe_dir/probe.txt\' \'$_probe_dir/probedir\'" 2>/dev/null || true)\n_fmode=$(printf \'%s\\n\' "$_modes" | sed -n \'1p\')\n_dmode=$(printf \'%s\\n\' "$_modes" | sed -n \'2p\')\nrm -rf "$_probe_dir" 2>/dev/null || true\nif [ "$_fmode" = "640" ] && [ "$_dmode" = "750" ]; then\n  c4_pass=true\n  c4_msg="Fresh login shell creates files with mode 640 and directories with mode 750."\n  score=$((score + 25))\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"/etc/login.defs UMASK set to 027","passed":%s,"weight":25,"message":"%s"},{"name":"/etc/profile.d/umask.sh configured and readable","passed":%s,"weight":25,"message":"%s"},{"name":"Fresh login shell reports umask 0027","passed":%s,"weight":25,"message":"%s"},{"name":"Login shell creates 640 files and 750 directories","passed":%s,"weight":25,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-user-lifecycle-and-aging": {
    info: {
      id: 92,
      slug: "lfcs-user-lifecycle-and-aging",
      title: "User Lifecycle and Password Aging",
      description:
        "Provision the local developers group and user carol with a fixed UID, GECOS comment, bash shell, password aging policy, and account expiration date.",
      difficulty: "easy",
      tags: ["lfcs", "users"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\n# Check 1 (20 pts): Local group developers exists\nc1_pass=false\nc1_msg="Local group developers does not exist."\nif getent group developers >/dev/null 2>&1; then\n  c1_pass=true\n  c1_msg="Local group developers exists."\n  score=$((score + 20))\nfi\n\n# Check 2 (20 pts): User carol identity, UID 2100, GECOS, shell, home dir\nc2_pass=false\nc2_msg="User carol does not exist."\n_passwd=$(getent passwd carol 2>/dev/null || true)\nif [ -n "$_passwd" ]; then\n  _uid=$(printf \'%s\\n\' "$_passwd" | cut -d: -f3)\n  _gecos=$(printf \'%s\\n\' "$_passwd" | cut -d: -f5 | cut -d, -f1)\n  _home=$(printf \'%s\\n\' "$_passwd" | cut -d: -f6)\n  _shell=$(printf \'%s\\n\' "$_passwd" | cut -d: -f7)\n  _err=""\n  if [ "$_uid" != "2100" ]; then\n    _err="${_err}UID must be 2100. "\n  fi\n  if [ "$_gecos" != "Carol Engineer" ]; then\n    _err="${_err}GECOS comment must be Carol Engineer. "\n  fi\n  if [ "$_shell" != "/bin/bash" ]; then\n    _err="${_err}Login shell must be /bin/bash. "\n  fi\n  if [ "$_home" != "/home/carol" ] || [ ! -d /home/carol ] || [ -L /home/carol ]; then\n    _err="${_err}Home directory /home/carol is missing. "\n  else\n    _howner=$(stat -c \'%U\' /home/carol 2>/dev/null || true)\n    if [ "$_howner" != "carol" ]; then\n      _err="${_err}Home directory /home/carol must be owned by carol. "\n    fi\n  fi\n  if [ -z "$_err" ]; then\n    c2_pass=true\n    c2_msg="User carol exists with UID 2100, comment Carol Engineer, shell /bin/bash, and home /home/carol."\n    score=$((score + 20))\n  else\n    c2_msg=$(printf \'%s\' "$_err" | sed \'s/ $//\')\n  fi\nfi\n\n# Check 3 (20 pts): carol has developers as a supplementary group\nc3_pass=false\nc3_msg="User carol is not a supplementary member of group developers."\nif [ -n "$_passwd" ] && getent group developers >/dev/null 2>&1; then\n  _pgrp=$(id -ng carol 2>/dev/null || true)\n  _members=$(getent group developers 2>/dev/null | cut -d: -f4)\n  if [ "$_pgrp" = "developers" ]; then\n    c3_msg="Group developers must be a supplementary group (-G), not carol primary group (-g)."\n  elif printf \',%s,\\n\' "$_members" | grep -Fq \',carol,\'; then\n    c3_pass=true\n    c3_msg="User carol belongs to developers as a supplementary group."\n    score=$((score + 20))\n  fi\nfi\n\n# Check 4 (20 pts): Password aging min=7, max=90, warn=14\nc4_pass=false\nc4_msg="Password aging for carol is not configured (expected min=7, max=90, warn=14)."\n_shadow=$(getent shadow carol 2>/dev/null || true)\nif [ -n "$_shadow" ]; then\n  _min=$(printf \'%s\\n\' "$_shadow" | cut -d: -f4)\n  _max=$(printf \'%s\\n\' "$_shadow" | cut -d: -f5)\n  _warn=$(printf \'%s\\n\' "$_shadow" | cut -d: -f6)\n  if [ "$_min" = "7" ] && [ "$_max" = "90" ] && [ "$_warn" = "14" ]; then\n    c4_pass=true\n    c4_msg="Password aging for carol matches min=7, max=90, warn=14."\n    score=$((score + 20))\n  else\n    c4_msg="Password aging mismatch: expected min=7, max=90, warn=14 in /etc/shadow."\n  fi\nfi\n\n# Check 5 (20 pts): Account expiration date is 2030-12-31\nc5_pass=false\nc5_msg="Account expiration date for carol is not set to 2030-12-31."\nif [ -n "$_shadow" ]; then\n  _exp=$(printf \'%s\\n\' "$_shadow" | cut -d: -f8)\n  _expected_days=$(($(date -u -d \'2030-12-31\' +%s) / 86400))\n  if [ "$_exp" = "$_expected_days" ]; then\n    c5_pass=true\n    c5_msg="Account expiration date for carol is set to 2030-12-31."\n    score=$((score + 20))\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Local group developers exists","passed":%s,"weight":20,"message":"%s"},{"name":"User carol UID, comment, shell, and home","passed":%s,"weight":20,"message":"%s"},{"name":"Supplementary group developers membership","passed":%s,"weight":20,"message":"%s"},{"name":"Password aging policy (7/90/14)","passed":%s,"weight":20,"message":"%s"},{"name":"Account expiration date 2030-12-31","passed":%s,"weight":20,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg" \\\n  "$c5_pass" "$c5_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "lfcs-vim-config-surgery": {
    info: {
      id: 103,
      slug: "lfcs-vim-config-surgery",
      title: "Config File Surgery",
      description:
        "Back up a messy /etc/app/service.conf, strip comments and duplicate keys, update service settings, and remove the deprecated [legacy] section.",
      difficulty: "easy",
      tags: ["lfcs", "text-processing", "files"],
      runtime: "linux-container",
      resource_limits: {
        memory_mb: 256,
        cpus: 0.5,
        network_mode: "none",
        timeout_ms: 60000,
      },
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\n\ntmp_orig=$(mktemp)\ntrap \'rm -f "$tmp_orig"\' EXIT\n\ncat <<\'EOF\' > "$tmp_orig"\n# Production service configuration\n# TODO: clean up before deployment\n\n[service]\nname = orders-api\n# old port setting\nport = 3000\nhost = 0.0.0.0\n# duplicate port entry left from staging\nport = 3000\nlog_level = debug\ntls_enabled = false\nworkers = 4\n# duplicate log_level\nlog_level = debug\n\n# Deprecated settings below - remove entire section\n[legacy]\ncompat_mode = true\nfallback_port = 8080\nEOF\n\n# Check 1 (20 pts): Backup /etc/app/service.conf.bak matches original exactly\nc1_pass=false\nc1_msg="Backup file /etc/app/service.conf.bak does not exist."\nif [ -f /etc/app/service.conf.bak ]; then\n  if cmp -s "$tmp_orig" /etc/app/service.conf.bak; then\n    c1_pass=true\n    c1_msg="/etc/app/service.conf.bak is an exact backup of the original configuration."\n    score=$((score + 20))\n  else\n    c1_msg="/etc/app/service.conf.bak does not match the original unmodified service.conf."\n  fi\nfi\n\n# Check 2 (20 pts): No comments, blank lines, or [legacy] section/keys\nc2_pass=false\nc2_msg="File /etc/app/service.conf does not exist."\nif [ -f /etc/app/service.conf ]; then\n  if grep -Eq \'^[[:space:]]*#\' /etc/app/service.conf; then\n    c2_msg="/etc/app/service.conf still contains comment lines."\n  elif grep -Eq \'^[[:space:]]*$\' /etc/app/service.conf; then\n    c2_msg="/etc/app/service.conf still contains blank lines."\n  elif grep -Eq \'^\\[legacy\\]|compat_mode|fallback_port\' /etc/app/service.conf; then\n    c2_msg="/etc/app/service.conf still contains the deprecated [legacy] section or keys."\n  else\n    c2_pass=true\n    c2_msg="Comments, blank lines, and deprecated [legacy] section were cleanly removed."\n    score=$((score + 20))\n  fi\nfi\n\n# Check 3 (20 pts): No duplicate keys in /etc/app/service.conf\nc3_pass=false\nc3_msg="File /etc/app/service.conf does not exist."\nif [ -f /etc/app/service.conf ]; then\n  dup_keys=$(awk -F\'=\' \'/=/{k=$1; gsub(/^[ \\t]+|[ \\t]+$/, "", k); count[k]++} END{for (k in count) if (count[k] > 1) print k}\' /etc/app/service.conf 2>/dev/null || true)\n  if [ -n "$dup_keys" ]; then\n    c3_msg="Duplicate keys remain in /etc/app/service.conf."\n  else\n    c3_pass=true\n    c3_msg="No duplicate keys exist in /etc/app/service.conf."\n    score=$((score + 20))\n  fi\nfi\n\n# Check 4 (40 pts): [service] section has exact required key = value entries and no extras\nc4_pass=false\nc4_msg="File /etc/app/service.conf does not exist."\nif [ -f /etc/app/service.conf ]; then\n  first_line=$(head -n 1 /etc/app/service.conf 2>/dev/null || true)\n  line_count=$(wc -l < /etc/app/service.conf 2>/dev/null | tr -d \'[:space:]\')\n  if [ "$first_line" != "[service]" ]; then\n    c4_msg="/etc/app/service.conf must begin with the [service] section header."\n  elif [ "$line_count" -ne 7 ]; then\n    c4_msg="/etc/app/service.conf must contain exactly 7 lines ([service] plus 6 unique keys)."\n  elif ! grep -Fxq \'name = orders-api\' /etc/app/service.conf; then\n    c4_msg="Missing or incorrect entry: name = orders-api."\n  elif ! grep -Fxq \'port = 8443\' /etc/app/service.conf; then\n    c4_msg="Missing or incorrect entry: port = 8443."\n  elif ! grep -Fxq \'host = 0.0.0.0\' /etc/app/service.conf; then\n    c4_msg="Missing or incorrect entry: host = 0.0.0.0."\n  elif ! grep -Fxq \'log_level = warn\' /etc/app/service.conf; then\n    c4_msg="Missing or incorrect entry: log_level = warn."\n  elif ! grep -Fxq \'tls_enabled = true\' /etc/app/service.conf; then\n    c4_msg="Missing or incorrect entry: tls_enabled = true."\n  elif ! grep -Fxq \'workers = 4\' /etc/app/service.conf; then\n    c4_msg="Missing or incorrect entry: workers = 4."\n  else\n    c4_pass=true\n    c4_msg="All required [service] settings are cleanly configured with exact values."\n    score=$((score + 40))\n  fi\nfi\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\nprintf \'{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Original backup saved at /etc/app/service.conf.bak","passed":%s,"weight":20,"message":"%s"},{"name":"Comments, blank lines, and [legacy] section removed","passed":%s,"weight":20,"message":"%s"},{"name":"Duplicate keys eliminated","passed":%s,"weight":20,"message":"%s"},{"name":"Production [service] settings exact","passed":%s,"weight":40,"message":"%s"}]}\\n\' \\\n  "$overall" "$score" "$max_score" \\\n  "$c1_pass" "$c1_msg" \\\n  "$c2_pass" "$c2_msg" \\\n  "$c3_pass" "$c3_msg" \\\n  "$c4_pass" "$c4_msg"\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "line-forty-two": {
    info: {
      id: 38,
      slug: "line-forty-two",
      title: "Line Forty-Two",
      description:
        "The answer to life, the universe and everything is on line 42. Obviously. 🌌",
      difficulty: "easy",
      tags: ["text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout:
            "The Answer to the Ultimate Question of Life, the Universe, and Everything is: 42\n",
        },
        {
          id: 2,
          public: true,
          expected_stdout: "ANSWER: Forty-two. You're not going to like it.\n",
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            "Computation complete. The answer is 42. Please do not ask what the question was.\n",
        },
        {
          id: 4,
          public: false,
          expected_stdout:
            "    So long, and thanks for all the fish.   (answer: 42)\n",
        },
      ],
    },
  },
  "literally-dollars": {
    info: {
      id: 33,
      slug: "literally-dollars",
      title: "Literally Dollars",
      description:
        "Write a script with the shell, without the shell eating your dollar signs. 💸",
      difficulty: "medium",
      tags: ["shell-basics", "scripting"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nhash_of() {\n  sha256sum "$1" 2>/dev/null | awk \'{print $1}\'\n}\n\nout="/home/pay-day.sh"\nexpected_hash="94ab21f74fd864b757603b7e39b4b4d3d27d04ab7408a91f10b31b9a0366c014"\nold_hash="f6341e85509c853b978ae6c0f69e9bae8d271abf333b5c7b1869fc8f52bb028c"\nnotes_hash="0dbe98905e9fa16dc5121459c2802c27755e27e981172c7e0504a1b4144ca363"\ncsv_hash="b06152b2382e069b80972fccba0f12c2f13577212e683619ff2766cf3cbafb21"\n\n# Check 1 (20 pts): /home/pay-day.sh exists, was overwritten, and has exactly 6 lines\nc1_pass=false\nif [ ! -f "$out" ]; then\n  c1_msg="File /home/pay-day.sh does not exist."\nelif [ "$(hash_of "$out")" = "$old_hash" ]; then\n  c1_msg="/home/pay-day.sh still contains the old expanded script."\nelse\n  lines=$(wc -l < "$out" | tr -d \' \')\n  if [ "$lines" -eq 6 ]; then\n    c1_pass=true\n    c1_msg="/home/pay-day.sh exists and has exactly 6 lines."\n  else\n    c1_msg="/home/pay-day.sh has ${lines} line(s); expected 6 (use > instead of >> to replace the old script)."\n  fi\nfi\nadd_check "/home/pay-day.sh exists with exactly 6 lines" "$c1_pass" 20 "$c1_msg"\n\n# Check 2 (30 pts): All literal $, command substitutions, backticks, and \\$5 survived unexpanded\nc2_pass=false\nc2_msg="Create /home/pay-day.sh first."\nif [ -f "$out" ]; then\n  if grep -Fq \'$USER\' "$out" && \\\n     grep -Fq \'$(date +%A)\' "$out" && \\\n     grep -Fq \'`whoami`\' "$out" && \\\n     grep -Fq \'$1,000,000\' "$out" && \\\n     grep -Fq \'\\$5\' "$out"; then\n    c2_pass=true\n    c2_msg="All literal \\$ variables, command substitutions, backticks, and backslashes were preserved."\n  else\n    c2_msg="One or more \\$, \\$(...), backticks, or \\\\\\$5 were expanded by the shell! Quote the heredoc delimiter: <<\'EOF\'."\n  fi\nfi\nadd_check "Variables, backticks, and backslashes remained literal" "$c2_pass" 30 "$c2_msg"\n\n# Check 3 (35 pts): Exact byte-for-byte match\nc3_pass=false\nc3_msg="File /home/pay-day.sh does not exist."\nif [ -f "$out" ]; then\n  if [ "$(hash_of "$out")" = "$expected_hash" ]; then\n    c3_pass=true\n    c3_msg="/home/pay-day.sh matches the required 6-line script byte-for-byte."\n  else\n    c3_msg="/home/pay-day.sh differs from the required script (verify exact quotes, spacing, and trailing newline)."\n  fi\nfi\nadd_check "/home/pay-day.sh matches required script byte-for-byte" "$c3_pass" 35 "$c3_msg"\n\n# Check 4 (15 pts): Sibling files /home/notes.txt and /home/timesheet.csv remain untouched\nc4_pass=false\nc4_msg="Sibling file /home/notes.txt or /home/timesheet.csv was modified or removed."\nif [ -f /home/notes.txt ] && [ "$(hash_of /home/notes.txt)" = "$notes_hash" ] && \\\n   [ -f /home/timesheet.csv ] && [ "$(hash_of /home/timesheet.csv)" = "$csv_hash" ]; then\n  c4_pass=true\n  c4_msg="Sibling files /home/notes.txt and /home/timesheet.csv remain completely intact."\nfi\nadd_check "Sibling files remain untouched" "$c4_pass" 15 "$c4_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  matryoshka: {
    info: {
      id: 61,
      slug: "matryoshka",
      title: "Matryoshka",
      description:
        'Your spy friend wrapped the intel in "a few" layers of security. It\'s archives all the way down. 🪆',
      difficulty: "hard",
      tags: ["archives", "scripting"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout:
            "The eagle has landed.\nAlso, please water my plants while I'm in hiding.\n",
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            "AGENT, YOUR MISSION:\nBuy milk. The good kind, not the one Kevin buys.\nThis message will self-destruct in 5... 4... (it won't, I can't code that)\n",
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            'The password for the safehouse WiFi is "password".\nI told you this was top secret.\n',
        },
        {
          id: 4,
          public: false,
          expected_stdout:
            "CLASSIFIED // EYES ONLY // BURN AFTER READING\n\nI have infiltrated the office.\nYour boss is not a robot. I checked twice.\nThe intern, however, remains unconfirmed.\n\nDelete this message.\n(Or don't. You're not my supervisor.)\n",
        },
      ],
    },
  },
  "mdx-no-more": {
    info: {
      id: 14,
      slug: "mdx-no-more",
      title: "Bye Bye MDX, Hello MD!",
      description:
        "Rename all .mdx files to .md because your plugin can't handle the fancy stuff.",
      difficulty: "hard",
      tags: ["files", "regex", "text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nhash_of() {\n  sha256sum "$1" 2>/dev/null | awk \'{print $1}\'\n}\n\n# Check 1 (25 pts): No .mdx files remain anywhere under /home\nc1_pass=false\nremaining_mdx=$(find /home -type f -name \'*.mdx\' 2>/dev/null || true)\nif [ -z "$remaining_mdx" ]; then\n  c1_pass=true\n  c1_msg="No .mdx files remain anywhere under /home."\nelse\n  rem_count=$(printf \'%s\\n\' "$remaining_mdx" | wc -l | tr -d \' \')\n  c1_msg="${rem_count} .mdx file(s) still remain under /home (check subdirectories and filenames with spaces)."\nfi\nadd_check "No .mdx files remain anywhere under /home" "$c1_pass" 25 "$c1_msg"\n\n# Check 2 (45 pts): All 9 renamed .md files exist at their expected paths with exact original contents\nc2_pass=false\nmissing=0\ncorrupted=0\nwhile IFS=\'|\' read -r rel expected_hash; do\n  [ -n "$rel" ] || continue\n  target="/home/$rel"\n  if [ ! -f "$target" ]; then\n    missing=$((missing + 1))\n  elif [ "$(hash_of "$target")" != "$expected_hash" ]; then\n    corrupted=$((corrupted + 1))\n  fi\ndone <<\'EOF\'\napp/bash_tricks.md|e6eb79012b9f7daa76b4bbd7768334c6c983734e61648515ec59ca710360a634\napp/networking.commands.md|e2c0560bdcce1bfff6395ed54e021462e06b7c01b574f6d89db16bd21f7ca6cb\nintro_to_terminal.md|8adb50e23a82eb3378d4ca21b191504599ad912da59b8ead2401675f37d40010\nlinux_basics.md|df7d0c818dffd2439237bbf73b05216a2faddfa4060bd0cf6384160d6d7adf79\nmdx-docs/migration guide.md|e00a505e0a2417ac07936ba591bacfdede909749aaa0760c3aaf867ac9fe6295\npages/debugging_tips.md|ce7c7d13deee16a81217393e2a39717faf56efefd35fc6fdabe81f29f659252c\npages/terminal-shortcuts.md|0988e729cd34352210aa64e4fcd0c92dfd669d1b7c46a52ab5ea443c946d1934\nscripting.md|215021b71332262c2b3a973146ca2eefe463934eb4b0e88a01c320a6bbb265df\nsrc/process_management.md|f5d53a45ba8f752cb96ca168b687622a15bdcb0f2f59d9f9c60eba046c771172\nEOF\nif [ "$missing" -eq 0 ] && [ "$corrupted" -eq 0 ]; then\n  c2_pass=true\n  c2_msg="All 9 renamed .md files exist at the right paths (including multi-dot and spaced names) with exact contents."\nelif [ "$missing" -gt 0 ]; then\n  c2_msg="${missing} of 9 expected renamed .md file(s) are missing (check mdx-docs/migration guide.md and nested folders)."\nelse\n  c2_msg="${corrupted} renamed .md file(s) have altered contents."\nfi\nadd_check "All 9 renamed .md files exist with exact original contents" "$c2_pass" 45 "$c2_msg"\n\n# Check 3 (30 pts): All existing .md and other non-.mdx files remain untouched\nc3_pass=false\nbad_kept=0\nwhile IFS=\'|\' read -r rel expected_hash; do\n  [ -n "$rel" ] || continue\n  target="/home/$rel"\n  if [ ! -f "$target" ] || [ "$(hash_of "$target")" != "$expected_hash" ]; then\n    bad_kept=$((bad_kept + 1))\n  fi\ndone <<\'EOF\'\nblogs/permissions.md|fc5b086433df704d76e2493f0ee7efbcdb187d1923b8926d6c6c8ec7050688b1\ncommands.json|32cff35d1a7a9433be3efb67bbb3cbff51cd15ec8afff195b557e5d379d0b4a0\nmdx-docs/notes.txt|084c579606b91629f5905a6b0255260235cfd64b9348b55edca409e4da89926d\npage.md|47f14abb3c5bd95ce163a7347905a4650ff8383c5810ce7dba4e0441214619bb\npages/shell-humor.md|225a54084249d440baedcb7ab2a81ea1a708c5e5db5e672b7b0ba83748e421d1\nregex.txt|a47ee50363e20da03c88954b0e73d96d0a2f7f13315cb7b119c1bb2554ffcd2a\nsrc/file-management.md|77409e68b8ff87131f9c545b8931a0167efcf2ae36de6c784bfb38b4f317143d\nsrc/index.html|e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855\nEOF\nif [ ! -d /home/mdx-docs ]; then\n  c3_msg="Directory /home/mdx-docs/ was renamed or removed (only replace the trailing .mdx extension)."\nelif [ "$bad_kept" -gt 0 ]; then\n  c3_msg="${bad_kept} existing non-.mdx file(s) were modified or removed."\nelse\n  c3_pass=true\n  c3_msg="All 8 non-.mdx files and the /home/mdx-docs/ directory remain untouched."\nfi\nadd_check "All non-.mdx files and directories remain untouched" "$c3_pass" 30 "$c3_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "mission-briefing": {
    info: {
      id: 31,
      slug: "mission-briefing",
      title: "Mission Briefing",
      description:
        "This message will self-destruct... right after you load the variables. 🕶️",
      difficulty: "easy",
      tags: ["shell-basics", "scripting"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nhash_of() {\n  sha256sum "$1" 2>/dev/null | awk \'{print $1}\'\n}\n\nout="/home/briefing.txt"\nexpected_hash="79052643cb7c7e26d8230eeb9aa7f1cd9942b879ca60981482cb576796cdcc4e"\n\n# Check 1 (15 pts): /home/briefing.txt exists and has 4 lines\nc1_pass=false\nc1_msg="File /home/briefing.txt does not exist."\nif [ -f "$out" ]; then\n  line_count=$(wc -l < "$out" | tr -d \' \')\n  if [ "$line_count" -eq 4 ]; then\n    c1_pass=true\n    c1_msg="/home/briefing.txt exists and has 4 briefing lines."\n  else\n    c1_msg="/home/briefing.txt has ${line_count} line(s); expected 4 (one per mission file in /home/missions/)."\n  fi\nfi\nadd_check "/home/briefing.txt exists with 4 briefing lines" "$c1_pass" 15 "$c1_msg"\n\n# Check 2 (25 pts): Unquoted missions (01-nightshade, 02-moonpie) are formatted accurately\nc2_pass=false\nc2_msg="Create /home/briefing.txt with all 4 briefings first."\nif [ -f "$out" ] && [ -s "$out" ]; then\n  l1=$(sed -n \'1p\' "$out")\n  l2=$(sed -n \'2p\' "$out")\n  if [ "$l1" = "Agent Nightshade, your target is Kevin. You have until midnight." ] && \\\n     [ "$l2" = "Agent Moonpie, your target is Shellbeard. You have until Tuesday." ]; then\n    c2_pass=true\n    c2_msg="Missions 01 and 02 are formatted accurately."\n  else\n    c2_msg="Lines 1–2 do not match missions 01-nightshade.env and 02-moonpie.env (make sure you source each .env file with \'.\' in alphabetical order)."\n  fi\nfi\nadd_check "Unquoted missions (01 & 02) formatted accurately" "$c2_pass" 25 "$c2_msg"\n\n# Check 3 (45 pts): Quoted/commented missions (03-duck, 04-bagel) and full byte-for-byte match\nc3_pass=false\nc3_msg="Create /home/briefing.txt first."\nif [ -f "$out" ] && [ -s "$out" ]; then\n  if [ "$(hash_of "$out")" = "$expected_hash" ]; then\n    c3_pass=true\n    c3_msg="All 4 briefings (including quoted spaces, single quotes, and comments) match byte-for-byte."\n  elif grep -q \'"\' "$out" 2>/dev/null; then\n    c3_msg="Literal quote characters appear in /home/briefing.txt! Source each file with \'.\' instead of parsing with grep/cut."\n  else\n    c3_msg="Lines 3–4 (or file formatting) do not match 03-duck.env and 04-bagel.env cleanly."\n  fi\nfi\nadd_check "Quoted & commented missions (03 & 04) match byte-for-byte" "$c3_pass" 45 "$c3_msg"\n\n# Check 4 (15 pts): All 4 files in /home/missions/ remain untouched\nc4_pass=false\nenv_bad=0\nwhile IFS=\'|\' read -r rel exp; do\n  [ -n "$rel" ] || continue\n  if [ ! -f "/home/missions/$rel" ] || [ "$(hash_of "/home/missions/$rel")" != "$exp" ]; then\n    env_bad=$((env_bad + 1))\n  fi\ndone <<\'EOF\'\n01-nightshade.env|f5dee0a3bf52cd2e6441193ff82226d6d388d7edb92f81c8a6b27e9f3169cb34\n02-moonpie.env|13f472906b8808606242459ec0fd4789723f5250fd71b43bab19697b158a9383\n03-duck.env|c93527eb40b8dff4850fb0ac80a392fef368ecd261a4eb9528fd1745fa521025\n04-bagel.env|ecf6d310dbef8b9ff0bf08b56db8f28bbcadb8219ada68dcfe71ee8fe215ecc5\nEOF\nif [ "$env_bad" -eq 0 ]; then\n  c4_pass=true\n  c4_msg="All 4 mission files in /home/missions/ remain completely intact."\nelse\n  c4_msg="${env_bad} mission file(s) in /home/missions/ were modified or removed."\nfi\nadd_check "All 4 files in /home/missions/ remain untouched" "$c4_pass" 15 "$c4_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "move-and-rename": {
    info: {
      id: 5,
      slug: "move-and-rename",
      title: "Move And Rename",
      description:
        "Sometimes, files end up in the wrong place with the wrong name.",
      difficulty: "easy",
      tags: ["files"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nhash_of() {\n  sha256sum "$1" 2>/dev/null | awk \'{print $1}\'\n}\n\nindex_hash="626aecaec995eec74299ab03a658051d677b6e504516f7aa5dab92beb841bf79"\nabout_hash="169a6eaf29bc2d1808370017f943d79097dbb9975397c0c676f76aa50b65d5b3"\nstyles_hash="2962b955b6555f16d7c88fb953cd750aa33acd50d57e528478970e3b531ad0cb"\n\n# Check 1 (45 pts): /home/index.html exists with exact original content\nc1_pass=false\nc1_msg="File /home/index.html does not exist."\nif [ -f /home/index.html ]; then\n  if [ "$(hash_of /home/index.html)" = "$index_hash" ]; then\n    c1_pass=true\n    c1_msg="/home/index.html exists with the exact original contents of index.htlm."\n  else\n    c1_msg="/home/index.html exists, but its contents do not match the original index.htlm."\n  fi\nfi\nadd_check "File /home/index.html exists with exact original contents" "$c1_pass" 45 "$c1_msg"\n\n# Check 2 (35 pts): Old mistyped /home/index.htlm no longer exists\nc2_pass=false\nc2_msg="Old file /home/index.htlm still exists (use mv to rename, not cp)."\nif [ ! -e /home/index.htlm ]; then\n  c2_pass=true\n  c2_msg="Mistyped file /home/index.htlm has been removed."\nfi\nadd_check "Mistyped file /home/index.htlm no longer exists" "$c2_pass" 35 "$c2_msg"\n\n# Check 3 (20 pts): Sibling files remain untouched\nc3_pass=false\nc3_msg="One or more sibling files (/home/about.html, /home/styles.css) were modified or removed."\nif [ -f /home/about.html ] && [ "$(hash_of /home/about.html)" = "$about_hash" ] &&\n   [ -f /home/styles.css ] && [ "$(hash_of /home/styles.css)" = "$styles_hash" ]; then\n  c3_pass=true\n  c3_msg="Sibling files (/home/about.html and /home/styles.css) remain untouched."\nfi\nadd_check "Sibling files remain untouched" "$c3_pass" 20 "$c3_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "move-that-file": {
    info: {
      id: 4,
      slug: "move-that-file",
      title: "Move That File",
      description:
        "Move a file from one location to another—because sometimes, things just need to be somewhere else. 🚀",
      difficulty: "easy",
      tags: ["files"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nhash_of() {\n  sha256sum "$1" 2>/dev/null | awk \'{print $1}\'\n}\n\npayload_hash="54177f443f93d0ec2fa7fc2a15948578ed301bfb3a95ffc21527bf4682e312c7"\nnotes_hash="19166636ff741415571717bce8c26386461dd525affa301d5b8a0a61c45533a9"\nother_hash="1d68d8f7359d5510a6b636e8dfc5bbe100b6271a6be550d30c7f1025a7535079"\n\n# Check 1 (25 pts): /home/datadir exists as a directory\nc1_pass=false\nc1_msg="Directory /home/datadir does not exist."\nif [ -d /home/datadir ]; then\n  c1_pass=true\n  c1_msg="Directory /home/datadir exists."\nelif [ -e /home/datadir ]; then\n  c1_msg="/home/datadir exists as a file, not a directory (create the directory with mkdir -p before moving)."\nfi\nadd_check "Directory /home/datadir exists" "$c1_pass" 25 "$c1_msg"\n\n# Check 2 (35 pts): /home/datadir/payload.json exists with exact original content\nc2_pass=false\nc2_msg="File /home/datadir/payload.json does not exist."\nif [ -f /home/datadir/payload.json ]; then\n  if [ "$(hash_of /home/datadir/payload.json)" = "$payload_hash" ]; then\n    extra=$(find /home/datadir -mindepth 1 ! -path \'/home/datadir/payload.json\' 2>/dev/null || true)\n    if [ -z "$extra" ]; then\n      c2_pass=true\n      c2_msg="/home/datadir/payload.json exists with exact original contents."\n    else\n      c2_msg="/home/datadir/ contains unexpected extra files."\n    fi\n  else\n    c2_msg="/home/datadir/payload.json exists, but its contents do not match the original payload.json."\n  fi\nfi\nadd_check "File /home/datadir/payload.json exists with original contents" "$c2_pass" 35 "$c2_msg"\n\n# Check 3 (20 pts): Original /home/payload.json was moved (not copied)\nc3_pass=false\nc3_msg="Original /home/payload.json still exists (use mv instead of cp)."\nif [ ! -e /home/payload.json ] && [ "$c2_pass" = "true" ]; then\n  c3_pass=true\n  c3_msg="Original /home/payload.json was moved cleanly with no leftover copy."\nelif [ ! -e /home/payload.json ]; then\n  c3_msg="Original /home/payload.json is gone, but it has not landed intact at /home/datadir/payload.json."\nfi\nadd_check "Original /home/payload.json was moved (no copy left behind)" "$c3_pass" 20 "$c3_msg"\n\n# Check 4 (20 pts): Unrelated files remain untouched\nc4_pass=false\nc4_msg="One or more unrelated files were modified or removed."\nif [ -f /home/notes.txt ] && [ "$(hash_of /home/notes.txt)" = "$notes_hash" ] &&\n   [ -f /home/archive/other_payload.json ] && [ "$(hash_of /home/archive/other_payload.json)" = "$other_hash" ]; then\n  c4_pass=true\n  c4_msg="Unrelated files (/home/notes.txt and /home/archive/other_payload.json) remain untouched."\nfi\nadd_check "Unrelated files remain untouched" "$c4_pass" 20 "$c4_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "nuke-all-matches": {
    info: {
      id: 9,
      slug: "nuke-all-matches",
      title: "Nuke All Matches",
      description:
        "Some files are just junk, and they’re everywhere! Find them all and wipe them out. 💥",
      difficulty: "easy",
      tags: ["files"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nhash_of() {\n  sha256sum "$1" 2>/dev/null | awk \'{print $1}\'\n}\n\n# Check 1 (60 pts): No .log files remain anywhere under /home\nc1_pass=false\nremaining_logs=$(find /home -type f -name \'*.log\' 2>/dev/null || true)\nif [ -z "$remaining_logs" ]; then\n  c1_pass=true\n  c1_msg="All .log files (including nested, hidden, and spaced filenames) have been removed."\nelse\n  rem_count=$(printf \'%s\\n\' "$remaining_logs" | wc -l | tr -d \' \')\n  c1_msg="${rem_count} .log file(s) still remain under /home (check deep folders, hidden files, and filenames with spaces)."\nfi\nadd_check "No .log files remain anywhere under /home" "$c1_pass" 60 "$c1_msg"\n\n# Check 2 (20 pts): Non-.log files inside /home/logs/ remain intact\nc2_pass=false\nbad_in_logs=0\nwhile IFS=\'|\' read -r rel expected_hash; do\n  [ -n "$rel" ] || continue\n  target="/home/$rel"\n  if [ ! -f "$target" ] || [ "$(hash_of "$target")" != "$expected_hash" ]; then\n    bad_in_logs=$((bad_in_logs + 1))\n  fi\ndone <<\'EOF\'\nlogs/archive.zip|919b0c86711b9db52ed0af534115036eae3d5c52f9b33c4a9ff71c52055df1be\nlogs/debug.txt|a74a1dbc77245e323dcbc4d54d31a5cd634b28b074549ce73f6d1558e5f48a66\nlogs/log-config.yaml|fee4a23a4dca64618d2902a17308ce65615b27d066b9e4420b13f913bdbe6d30\nlogs/notes.txt|70070178a1c05f66fcd54d32d25b72446addddb88156fc65f5a3c96d40c7b94b\nlogs/old_data.json|e1e8315dcdc2e93fd74b3083d7ea3d848fe019aad66975243cb180c1d38b5f7f\nEOF\nif [ "$bad_in_logs" -eq 0 ]; then\n  c2_pass=true\n  c2_msg="All 5 non-.log files inside /home/logs/ remain intact."\nelse\n  c2_msg="${bad_in_logs} non-.log file(s) inside /home/logs/ were deleted or modified (do not delete the logs/ folder itself!)."\nfi\nadd_check "Non-.log files inside /home/logs/ remain intact" "$c2_pass" 20 "$c2_msg"\n\n# Check 3 (20 pts): Non-.log files outside /home/logs/ remain intact\nc3_pass=false\nbad_other=0\nwhile IFS=\'|\' read -r rel expected_hash; do\n  [ -n "$rel" ] || continue\n  target="/home/$rel"\n  if [ ! -f "$target" ] || [ "$(hash_of "$target")" != "$expected_hash" ]; then\n    bad_other=$((bad_other + 1))\n  fi\ndone <<\'EOF\'\nREADME.md|a9134816511043fbf6b049e25aaba2e343e007f6c3281276a0ac2917a7f7e3b4\ndata.csv|3078305d75f5f2ea1004cd8ac4e805b5cad1e00f902a7f828a9108d518dc3b18\nreport.txt|a01192bb8ccb07900936065f72dd78a487365060f8d3fcfbac582d4afd20bc49\nscript.sh|b4d644d4279594903f1a9911956432d9473041f2984fc6014c14d7402c7d126c\nsystem/config.yaml|4bf4273568ac413e0cac73e1aff404dc8ac1dd75daf028e7b8dd153a916f5d2f\nuser/preferences.json|711faa113e1141f30416d2786718fbc878548570b7a18181360a356e2326e14f\nEOF\nif [ "$bad_other" -eq 0 ]; then\n  c3_pass=true\n  c3_msg="All 6 other non-.log files across /home, /home/system/, and /home/user/ remain intact."\nelse\n  c3_msg="${bad_other} non-.log file(s) in /home, /home/system/, or /home/user/ were deleted or modified."\nfi\nadd_check "All other non-.log files remain intact" "$c3_pass" 20 "$c3_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "one-of-each": {
    info: {
      id: 41,
      slug: "one-of-each",
      title: "One of Each",
      description:
        "Everyone RSVP'd three times. Grandma RSVP'd nine. The caterer is not amused. 🎉",
      difficulty: "easy",
      tags: ["text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout:
            "Captain Shellbeard\nDave\nGrandma\nMelon Usk\nPriya\nThe Intern\n",
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            "Alice\nBob\nCarlos\nFatima\nGrandma\nHank\nMei\nOlu\nYusuf\nZoe\n",
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            "Ada Lovelace\nAlan Turing\nBarbara Liskov\nBjarne Stroustrup\nBrian Kernighan\nCaptain Shellbeard\nDennis Ritchie\nDonald Knuth\nGrace Hopper\nGrandma\nGuido van Rossum\nKen Thompson\nLarry Wall\nLinus Torvalds\nMargaret Hamilton\nMelon Usk\nRadia Perlman\nRichard Stallman\nSteve Bourne\nThe Strokes\n",
        },
        {
          id: 4,
          public: false,
          expected_stdout:
            "Alice\nAnna\nBOB\nBob\nDJ Kevin\nGrandma\nMr. Whiskers\nPriya\nZed\nalice\nanna\ndj kevin\nmr. whiskers\nzed\n",
        },
      ],
    },
  },
  "page-turner": {
    info: {
      id: 81,
      slug: "page-turner",
      title: "Page Turner",
      description:
        'The API only hands out 10 posts at a time, and nobody\'s clicking "next" 40 times. 📖',
      difficulty: "medium",
      tags: ["http", "json", "scripting"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        { id: 1, public: true, expected_stdout: "3" },
        { id: 2, public: true, expected_stdout: "11" },
        { id: 3, public: false, expected_stdout: "2" },
        { id: 4, public: false, expected_stdout: "7" },
      ],
    },
  },
  "penny-pincher": {
    info: {
      id: 47,
      slug: "penny-pincher",
      title: "Penny Pincher",
      description: "Where did all your money go? Let awk do the crying. 💸",
      difficulty: "medium",
      tags: ["text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        { id: 1, public: true, expected_stdout: "35.25\n" },
        { id: 2, public: true, expected_stdout: "24.50\n" },
        { id: 3, public: false, expected_stdout: "29.35\n" },
        { id: 4, public: false, expected_stdout: "0.00\n" },
      ],
    },
  },
  "pivot-the-grades": {
    info: {
      id: 72,
      slug: "pivot-the-grades",
      title: "Pivot the Grades",
      description: "Grandma wants a table, not a list. Spin it around! 🔄",
      difficulty: "hard",
      tags: ["csv", "json", "text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout:
            "student,Baking,Knife Skills,Soups\nDave,58,12,41\nMarco,90,84,73\nPriya,95,79,88",
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            "student,Baking,Knife Skills,Pastry,Sauces\nAlice,81,90,77,68\nIshigami Senku,100,100,99,100\nZoe,64,72,85,91",
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            "student,Baking,Souffles,Soups\nDave,0,-,49\nKevin,55,0,61\nMarco,82,-,70\nPriya,97,93,-",
        },
        {
          id: 4,
          public: false,
          expected_stdout:
            "student,Baking,Knife Skills,Plating,Seafood\nAlice,83,90,74,59\nBrenda,92,-,85,79\nCaptain Shellbeard,2,97,-,100\nDave,45,-,38,40\nMarco,71,88,80,-\nThe Intern,3,0,100,-\nZoe,81,77,-,66",
        },
      ],
    },
  },
  "post-it": {
    info: {
      id: 11,
      slug: "post-it",
      title: "Make a Post Request",
      description:
        "Good job on fetching the most recent post! Now, let's make a post of our own.",
      difficulty: "medium",
      tags: ["http", "json"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        { id: 1, public: true, expected_stdout: "101" },
        { id: 2, public: false, expected_stdout: "445" },
      ],
    },
  },
  "post-with-token": {
    info: {
      id: 12,
      slug: "post-with-token",
      title: "Make a POST Request using an Auth Token",
      description: "Your boss is mad! Do it again and do it right.",
      difficulty: "medium",
      tags: ["http", "json"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        { id: 1, public: true, expected_stdout: "1235" },
        { id: 2, public: false, expected_stdout: "2346" },
      ],
    },
  },
  "pulse-check": {
    info: {
      id: 74,
      slug: "pulse-check",
      title: "Pulse Check",
      description:
        "It's 2 a.m. and the pager is screaming. Is the server alive? Just give me the number. 🩺",
      difficulty: "easy",
      tags: ["http"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        { id: 1, public: true, expected_stdout: "200" },
        { id: 2, public: true, expected_stdout: "503" },
        { id: 3, public: false, expected_stdout: "418" },
        { id: 4, public: false, expected_stdout: "500" },
      ],
    },
  },
  "redact-the-ex": {
    info: {
      id: 44,
      slug: "redact-the-ex",
      title: "Redact the Ex",
      description:
        "Your best-man speech mentions the groom's ex 14 times. The wedding starts in an hour. 💍",
      difficulty: "easy",
      tags: ["text-processing", "regex"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_fs: {
            "speech.txt":
              "Good evening, everyone! For those who don't know me, I'm the best man.\nI've known Sam since we were six years old.\nBack then Sam had two best friends: me, and [REDACTED].\n[REDACTED] and Sam did everything together. [REDACTED] was always there.\nBut tonight isn't about the past. Tonight is about Sam and Alex.\nPlease raise your glasses!\n",
          },
        },
        {
          id: 2,
          public: true,
          expected_fs: {
            "speech.txt":
              'Ladies and gentlemen, thank you all for coming.\nWhen Sam first told me about Alex, I said: "Is this another [REDACTED] situation?"\nSam said no. Sam said Alex was nothing like [REDACTED].\nAnd Sam was right! Alex is kind, Alex is funny, and Alex has never once\nborrowed my car and returned it with the fuel light on, unlike [REDACTED], [REDACTED], [REDACTED].\nTo Sam and Alex!\n',
          },
        },
        {
          id: 3,
          public: false,
          expected_fs: {
            "speech.txt":
              "Hello everyone, and welcome to the best day of Sam's life!\n\nI'll keep this short, because Sam told me \"no stories about [REDACTED]\".\nSo, no stories about [REDACTED]. Not the one where [REDACTED] forgot Sam's birthday.\nNot the one where [REDACTED] forgot Sam's birthday AGAIN. Not the one where [REDACTED]\nshowed up to Sam's graduation dressed as a pirate, or the one where [REDACTED]\ntaught Sam's parrot to say \"[REDACTED], [REDACTED], [REDACTED]\" every morning at 5 a.m.\n\nNone of those stories. Instead, let's talk about Alex.\nAlex is everything [REDACTED] wasn't: punctual, honest, and allergic to drama.\n\n[REDACTED], if you're watching the livestream: [REDACTED], [REDACTED], [REDACTED]. Move on.\n\nCheers!\n",
          },
        },
        {
          id: 4,
          public: false,
          expected_fs: {
            "speech.txt":
              "Good evening! I've been asked to say a few words about Sam.\nWe all remember the [REDACTED] years. We all remember [REDACTED]'s guitar.\nWe all remember [REDACTED]'s \"band\", the [REDACTED]ators, and their one song, \"[REDACTED]ology\".\nSam even had a #Team[REDACTED] T-shirt. Sam, I found it last week. I burned it.\nBut then Sam met Alex, and Alex's playlist does not contain a single [REDACTED]'s-greatest-hits.\nSo let's raise a glass: to Sam, to Alex, and to never hearing about [REDACTED] or [REDACTED]Con again.\n",
          },
        },
      ],
    },
  },
  "rm-that-file": {
    info: {
      id: 7,
      slug: "rm-that-file",
      title: "Remove That File",
      description:
        "A single file is standing in the way—time to delete it and clear the clutter! 🗑️",
      difficulty: "easy",
      tags: ["files"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nhash_of() {\n  sha256sum "$1" 2>/dev/null | awk \'{print $1}\'\n}\n\n# Check 1 (70 pts): /home/logs.txt has been removed\nc1_pass=false\nc1_msg="File /home/logs.txt still exists."\nif [ ! -e /home/logs.txt ]; then\n  c1_pass=true\n  c1_msg="File /home/logs.txt has been permanently removed."\nfi\nadd_check "File /home/logs.txt has been removed" "$c1_pass" 70 "$c1_msg"\n\n# Check 2 (30 pts): All other files remain intact\nc2_pass=false\nbad=0\nwhile IFS=\'|\' read -r rel expected_hash; do\n  [ -n "$rel" ] || continue\n  target="/home/$rel"\n  if [ ! -f "$target" ] || [ "$(hash_of "$target")" != "$expected_hash" ]; then\n    bad=$((bad + 1))\n  fi\ndone <<\'EOF\'\nconfig.yaml|a0a7806ab67e9c1bf95291c4acb873008f70fd34f85fc08765dc0665a4ac66ba\nlogs-backup.txt|dacca873efe57ab2618649c6e1a7523b77e54c70fe3c5d0361fa9b1fa3ad2b83\nreadme.txt|9949d1227723e852e11282b1c11015511de34823d23bd9a3d0ec3e9410298bd8\nEOF\nif [ "$bad" -eq 0 ]; then\n  c2_pass=true\n  c2_msg="All sibling files (/home/readme.txt, /home/logs-backup.txt, /home/config.yaml) remain intact."\nelse\n  c2_msg="${bad} sibling file(s) were accidentally removed or modified (avoid broad wildcards like logs*)."\nfi\nadd_check "All other files in /home remain intact" "$c2_pass" 30 "$c2_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "rot13-roulette": {
    info: {
      id: 84,
      slug: "rot13-roulette",
      title: "ROT13 Roulette",
      description:
        "Your nerdy friend encrypted the party address with ROT13. Twice would've been funnier. 🎲",
      difficulty: "easy",
      tags: ["encoding", "text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout:
            "You are invited to a SECRET party!\nWhere: the old arcade on Pixel Street\nWhen: Saturday night\nBring snacks. Do NOT bring Kevin.\n",
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            "Psst. The party moved.\nNew location: the rooftop above the Laundromat\nPassword at the door: Rubber Duck\nDress code: pajamas, but make it fancy\n",
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            "FINAL UPDATE (v3.2, I promise):\nAddress: 221B Baker St., Apartment #7 - knock 3 times!!\nTime: 21:30 sharp... or 22:00-ish?\nWi-Fi: \"N0tR0t13\" (yes, that's the real one; no, it isn't encrypted).\nRSVP to party@example.com & bring a board game :)\n",
        },
        {
          id: 4,
          public: false,
          expected_stdout:
            'P.S. If you are reading this, you cracked my UNBREAKABLE cipher.\nPlease act surprised when I tell you about it at the party.\nMention "Julius Caesar" and I will pretend to be impressed.\n',
        },
      ],
    },
  },
  "rotated-and-zipped": {
    info: {
      id: 57,
      slug: "rotated-and-zipped",
      title: "Rotated and Zipped",
      description:
        "Logrotate ate your evidence and gzipped it. Count the 404s anyway. 🗜️",
      difficulty: "medium",
      tags: ["logs", "archives", "text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        { id: 1, public: true, expected_stdout: "47" },
        { id: 2, public: true, expected_stdout: "80" },
        { id: 3, public: false, expected_stdout: "44" },
        { id: 4, public: false, expected_stdout: "47" },
        { id: 5, public: false, expected_stdout: "52" },
      ],
    },
  },
  "rush-hour": {
    info: {
      id: 53,
      slug: "rush-hour",
      title: "Rush Hour",
      description: "When does everyone doomscroll? Find the busiest hour. ⏰",
      difficulty: "medium",
      tags: ["logs", "text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        { id: 1, public: true, expected_stdout: "21 21" },
        { id: 2, public: true, expected_stdout: "13 100" },
        { id: 3, public: false, expected_stdout: "21 131" },
        { id: 4, public: false, expected_stdout: "09 31" },
        { id: 5, public: false, expected_stdout: "07 54" },
      ],
    },
  },
  "say-hello": {
    info: {
      id: 1,
      slug: "say-hello",
      title: "Say Hello to the Shell",
      description:
        'Print "Hello, World!" and save it to greeting.txt—your first step into the world of shell commands.',
      difficulty: "easy",
      tags: ["shell-basics"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nhash_of() {\n  sha256sum "$1" 2>/dev/null | awk \'{print $1}\'\n}\n\nout="/home/greeting.txt"\nexpected_hash="c98c24b677eff44860afea6f493bbaec5bb1c4cbb209c6fc2bbb47f66ff2ad31"\nwelcome_hash="d426f11d9c9fee5229070925242aca01d634b1962bfc98a560674755be7e42aa"\n\n# Check 1 (25 pts): /home/greeting.txt exists and is non-empty\nc1_pass=false\nc1_msg="File /home/greeting.txt does not exist yet. Try: echo \\"Hello, World!\\" > greeting.txt"\nif [ -f "$out" ]; then\n  if [ -s "$out" ]; then\n    c1_pass=true\n    c1_msg="/home/greeting.txt exists and is non-empty."\n  else\n    c1_msg="/home/greeting.txt exists but is empty."\n  fi\nfi\nadd_check "File /home/greeting.txt exists and is non-empty" "$c1_pass" 25 "$c1_msg"\n\n# Check 2 (55 pts): /home/greeting.txt contains exact "Hello, World!" with trailing newline\nc2_pass=false\nc2_msg="Create /home/greeting.txt before checking its contents."\nif [ "$c1_pass" = "true" ]; then\n  got_hash=$(hash_of "$out")\n  if [ "$got_hash" = "$expected_hash" ]; then\n    c2_pass=true\n    c2_msg="/home/greeting.txt contains the exact greeting \\"Hello, World!\\"."\n  else\n    first_line=$(head -n 1 "$out" 2>/dev/null || true)\n    line_count=$(wc -l < "$out" | tr -d \' \')\n    if [ "$first_line" = "Hello, World!" ] && [ "$line_count" -eq 0 ]; then\n      c2_msg="/home/greeting.txt is missing a trailing newline (use echo \\"Hello, World!\\" > greeting.txt)."\n    elif [ "$first_line" = "Hello, World!" ] && [ "$line_count" -gt 1 ]; then\n      c2_msg="/home/greeting.txt has ${line_count} lines; it should contain only \\"Hello, World!\\"."\n    else\n      c2_msg="Expected exact text \\"Hello, World!\\" (check capitalization, comma, space, and exclamation mark)."\n    fi\n  fi\nfi\nadd_check "/home/greeting.txt matches \\"Hello, World!\\" exactly" "$c2_pass" 55 "$c2_msg"\n\n# Check 3 (20 pts): Welcome file /home/hello-there.txt remains untouched\nc3_pass=false\nc3_msg="Existing file /home/hello-there.txt was modified or removed."\nif [ -f /home/hello-there.txt ] && [ "$(hash_of /home/hello-there.txt)" = "$welcome_hash" ]; then\n  c3_pass=true\n  c3_msg="Existing file /home/hello-there.txt remains untouched."\nfi\nadd_check "Existing file /home/hello-there.txt remains untouched" "$c3_pass" 20 "$c3_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "search-party": {
    info: {
      id: 76,
      slug: "search-party",
      title: "Search Party",
      description:
        "Search for posts full of spaces, ampersands and other things URLs hate. 🔎",
      difficulty: "medium",
      tags: ["http", "json"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        { id: 1, public: true, expected_stdout: "4" },
        { id: 2, public: true, expected_stdout: "2" },
        { id: 3, public: false, expected_stdout: "2" },
        { id: 4, public: false, expected_stdout: "3" },
      ],
    },
  },
  "shhh-errors": {
    info: {
      id: 28,
      slug: "shhh-errors",
      title: "Shhh, Errors",
      description:
        "A fortune teller who won't stop complaining. Keep the fortunes, silence the drama. 🤫",
      difficulty: "easy",
      tags: ["shell-basics"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nhash_of() {\n  sha256sum "$1" 2>/dev/null | awk \'{print $1}\'\n}\n\nout="/home/fortunes.txt"\nscript="/home/fortune-teller.sh"\nexpected_out_hash="3083313225be0a929aeced5349f8bf1497e7f316ad4245cc7b53af1c0cab7288"\nscript_hash="9b0e8e3d87773999b9027277ca8570548b44ec16258dc55fc29b68a7d113fa00"\n\nexpected_fortunes=$(cat <<\'EOF\'\n🔮 A pleasant surprise is waiting for you in your inbox.\n🔮 Your next git push will go through on the first try.\n🔮 Beware of anyone who says WARNING in all caps.\n🔮 An ERROR in your past will turn out to be a feature.\n🔮 The coffee machine will work today. Enjoy it while it lasts.\n🔮 You will meet a stack trace that changes your life.\n🔮 Grandma will finally share her secret ingredient.\n🔮 Today is a great day to read standard error. Just not right now.\nEOF\n)\n\n# Check 1 (20 pts): /home/fortunes.txt exists and is non-empty\nc1_pass=false\nc1_msg="File /home/fortunes.txt does not exist. Run: ./fortune-teller.sh > fortunes.txt 2>/dev/null"\nif [ -f "$out" ]; then\n  if [ -s "$out" ]; then\n    c1_pass=true\n    c1_msg="/home/fortunes.txt exists and is non-empty."\n  else\n    c1_msg="/home/fortunes.txt exists but is empty."\n  fi\nfi\nadd_check "Output file /home/fortunes.txt exists and is non-empty" "$c1_pass" 20 "$c1_msg"\n\n# Check 2 (35 pts): All 8 genuine stdout fortunes are present (including ones mentioning WARNING/ERROR)\nc2_pass=false\nc2_msg="Create /home/fortunes.txt first."\nif [ "$c1_pass" = "true" ]; then\n  missing=0\n  while IFS= read -r line; do\n    if ! grep -Fxq -- "$line" "$out" 2>/dev/null; then\n      missing=$((missing + 1))\n    fi\n  done <<EOF\n$expected_fortunes\nEOF\n  if [ "$missing" -eq 0 ]; then\n    c2_pass=true\n    c2_msg="All 8 stdout fortunes (including ones mentioning WARNING and ERROR) are present."\n  else\n    c2_msg="Missing ${missing} of 8 stdout fortunes (don\'t filter with grep -v; separate streams by file descriptor)."\n  fi\nfi\nadd_check "All 8 stdout fortunes are present in /home/fortunes.txt" "$c2_pass" 35 "$c2_msg"\n\n# Check 3 (30 pts): No stderr drama leaked and exact byte-for-byte match\nc3_pass=false\nc3_msg="Create /home/fortunes.txt first."\nif [ "$c1_pass" = "true" ]; then\n  if [ "$(hash_of "$out")" = "$expected_out_hash" ]; then\n    c3_pass=true\n    c3_msg="/home/fortunes.txt contains only stdout fortunes in exact order with zero stderr leakage."\n  elif grep -qE \'crystal ball|Mercury|tarot|Kevin will text back|Senior Vice President\' "$out" 2>/dev/null; then\n    c3_msg="Standard error lines leaked into /home/fortunes.txt! Redirect stderr separately with 2>/dev/null instead of merging with 2>&1."\n  else\n    got_lines=$(wc -l < "$out" | tr -d \' \')\n    c3_msg="/home/fortunes.txt does not match exact stdout (got ${got_lines} lines; expected 8 exact lines in order)."\n  fi\nfi\nadd_check "Zero stderr leakage and exact byte-for-byte match" "$c3_pass" 30 "$c3_msg"\n\n# Check 4 (15 pts): /home/fortune-teller.sh remains untouched\nc4_pass=false\nc4_msg="Script /home/fortune-teller.sh was modified or removed."\nif [ -f "$script" ] && [ "$(hash_of "$script")" = "$script_hash" ]; then\n  c4_pass=true\n  c4_msg="Script /home/fortune-teller.sh remains completely intact."\nfi\nadd_check "Script /home/fortune-teller.sh remains untouched" "$c4_pass" 15 "$c4_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "shout-it-out": {
    info: {
      id: 37,
      slug: "shout-it-out",
      title: "Shout It Out",
      description: "Marketing wants the announcement LOUDER. Much LOUDER. 📢",
      difficulty: "easy",
      tags: ["text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout:
            "BIG NEWS, EVERYONE!\nOUR TWITTER CLONE NOW LETS YOU EDIT POSTS AFTER YOU PUBLISH THEM.\nYOU'RE WELCOME, MELON USK.\n",
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            "INTRODUCING DARK MODE 🌙\nIT IS LIKE LIGHT MODE, BUT DARKER.\nWE ARE VERY PROUD OF THIS ONE.\n",
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            "VERSION 2.0.1 IS OUT NOW!!!\n\nWHAT'S NEW:\n- 37% FEWER BUGS (WE COUNTED TWICE).\n- POSTS CAN NOW BE 281 CHARACTERS LONG. THAT'S 1 MORE!\n- FIXED A CRASH WHEN YOU TYPED \"HELLO\" AT 3:00 A.M. ON A TUESDAY.\n\nQUESTIONS? EMAIL SUPPORT@EXAMPLE.COM & WE'LL REPLY IN 5-7 BUSINESS DAYS. 📬\n",
        },
        {
          id: 4,
          public: false,
          expected_stdout:
            "BREAKING: WE ARE NOW AVAILABLE ON IPHONE, ANDROID AND YOUR SMART FRIDGE.\nOUR CEO SAYS IT'S \"THE BIGGEST LAUNCH SINCE THE IPOD\".\nMCDONALD'S HAS NOT RESPONDED TO OUR PARTNERSHIP REQUEST. YET.\nDOWNLOAD IT TODAY 🚀🚀🚀\n",
        },
      ],
    },
  },
  "show-hidden-files": {
    info: {
      id: 23,
      slug: "show-hidden-files",
      title: "Show Hidden Files",
      description:
        "Reveal all the sneaky hidden files and folders inside workspace/ and save their sorted paths.",
      difficulty: "easy",
      tags: ["files"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nout="/home/hidden-files.txt"\nexpected=$(cat <<\'EOF\'\nworkspace/.cache\nworkspace/.cache/index.bin\nworkspace/.config.json\nworkspace/.gitignore\nworkspace/.hidden_folder\nworkspace/.hidden_folder/.deep_secret\nworkspace/.hidden_folder/.more_hidden\nworkspace/.hidden_folder/.more_hidden/hidden_file.txt\nworkspace/.hidden_folder/data.txt\nworkspace/.hidden_folder/nested\nworkspace/.hidden_folder/nested/notes.txt\nworkspace/.secret_note\nworkspace/.secrets\nworkspace/docs/.draft-notes.md\nEOF\n)\n\n# Check 1 (20 pts): Output file exists and is non-empty\nc1_pass=false\nc1_msg="File /home/hidden-files.txt does not exist."\nraw_lines=""\nif [ -f "$out" ]; then\n  raw_lines=$(sed \'/^[[:space:]]*$/d\' "$out" 2>/dev/null || true)\n  if [ -n "$raw_lines" ]; then\n    c1_pass=true\n    c1_msg="/home/hidden-files.txt exists and is non-empty."\n  else\n    c1_msg="/home/hidden-files.txt exists but is empty."\n  fi\nfi\nadd_check "Output file /home/hidden-files.txt exists and is non-empty" "$c1_pass" 20 "$c1_msg"\n\nnormalized=""\nif [ "$c1_pass" = "true" ]; then\n  normalized=$(printf \'%s\\n\' "$raw_lines" | sed -e \'s|^/home/||\' -e \'s|^\\./||\')\nfi\n\n# Check 2 (35 pts): All hidden files, hidden folders, and their recursive contents are listed\nc2_pass=false\nc2_msg="Missing one or more hidden entries in /home/hidden-files.txt."\nif [ "$c1_pass" = "true" ]; then\n  missing=0\n  while IFS= read -r exp_path; do\n    if ! printf \'%s\\n\' "$normalized" | grep -Fxq -- "$exp_path"; then\n      missing=$((missing + 1))\n    fi\n  done <<EOF\n$expected\nEOF\n  if [ "$missing" -eq 0 ]; then\n    c2_pass=true\n    c2_msg="All 14 hidden files, hidden folders, and nested contents under /home/workspace are listed."\n  else\n    c2_msg="Missing ${missing} of 14 expected hidden entries (make sure contents inside hidden directories are included recursively)."\n  fi\nfi\nadd_check "All hidden files, hidden folders, and recursive contents are listed" "$c2_pass" 35 "$c2_msg"\n\n# Check 3 (25 pts): No non-hidden entries, root markers, or duplicates included\nc3_pass=false\nc3_msg="Cannot validate entries until /home/hidden-files.txt is non-empty."\nif [ "$c1_pass" = "true" ]; then\n  line_count=$(printf \'%s\\n\' "$normalized" | wc -l | tr -d \' \')\n  sorted_unique=$(printf \'%s\\n\' "$normalized" | LC_ALL=C sort -u)\n  unique_count=$(printf \'%s\\n\' "$sorted_unique" | wc -l | tr -d \' \')\n  extras=0\n  while IFS= read -r got_path; do\n    if ! printf \'%s\\n\' "$expected" | grep -Fxq -- "$got_path"; then\n      extras=$((extras + 1))\n    fi\n  done <<EOF\n$sorted_unique\nEOF\n  if [ "$extras" -gt 0 ]; then\n    c3_msg="/home/hidden-files.txt includes ${extras} unexpected non-hidden or malformed entry/entries."\n  elif [ "$line_count" -ne "$unique_count" ]; then\n    c3_msg="/home/hidden-files.txt contains duplicate entries."\n  else\n    c3_pass=true\n    c3_msg="Only hidden files, hidden folders, and their contents are listed with no duplicates."\n  fi\nfi\nadd_check "No non-hidden files or duplicate entries included" "$c3_pass" 25 "$c3_msg"\n\n# Check 4 (20 pts): Sorted alphabetically\nc4_pass=false\nc4_msg="Cannot check sort order until /home/hidden-files.txt is non-empty."\nif [ "$c1_pass" = "true" ]; then\n  sorted_raw=$(printf \'%s\\n\' "$raw_lines" | LC_ALL=C sort)\n  if [ "$raw_lines" = "$sorted_raw" ] && [ "$c2_pass" = "true" ] && [ "$c3_pass" = "true" ]; then\n    c4_pass=true\n    c4_msg="Paths in /home/hidden-files.txt are sorted alphabetically."\n  elif [ "$raw_lines" != "$sorted_raw" ]; then\n    c4_msg="Paths in /home/hidden-files.txt are not sorted alphabetically."\n  else\n    c4_msg="Sort order check requires the exact set of 14 hidden entries."\n  fi\nfi\nadd_check "Paths in /home/hidden-files.txt are sorted alphabetically" "$c4_pass" 20 "$c4_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "snail-mail": {
    info: {
      id: 55,
      slug: "snail-mail",
      title: "Snail Mail",
      description:
        "Some requests are slower than a snail carrying a fridge. 🐌",
      difficulty: "medium",
      tags: ["logs", "text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout:
            "2400 GET /api/trending\n1830 GET /api/search?q=melon+usk\n1210 POST /api/posts\n990 GET /api/users/melon-usk\n845 GET /api/feed?page=2",
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            "9001 GET /api/feed?page=9000\n4200 GET /api/trending\n4200 GET /api/feed\n4200 POST /api/posts\n3900 GET /api/search?q=how+to+exit+vim",
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            "12000 POST /api/upload\n10500 GET /api/users/melon-usk/followers\n9950 GET /api/trending\n995 POST /api/posts/121/like\n993 POST /login",
        },
        {
          id: 4,
          public: false,
          expected_stdout: "1203 GET /api/feed\n450 POST /login\n87 GET /",
        },
        {
          id: 5,
          public: false,
          expected_stdout:
            "8000 GET /api/notifications\n7000 POST /api/posts\n3000 GET /api/users/kevin\n3000 GET /api/feed?page=3\n3000 POST /login",
        },
      ],
    },
  },
  "sort-by-extension": {
    info: {
      id: 49,
      slug: "sort-by-extension",
      title: "Sort by Extension",
      description:
        "Your Downloads folder is a crime scene. Organize the evidence. 🗂️",
      difficulty: "medium",
      tags: ["files", "scripting"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nhash_of() {\n  sha256sum "$1" 2>/dev/null | awk \'{print $1}\'\n}\n\ncheck_manifest() {\n  _root="$1"\n  _manifest="$2"\n  _bad=0\n  while IFS=\'|\' read -r rel expected_hash; do\n    [ -n "$rel" ] || continue\n    _target="$_root/$rel"\n    if [ ! -f "$_target" ] || [ "$(hash_of "$_target")" != "$expected_hash" ]; then\n      _bad=$((_bad + 1))\n    fi\n  done <<EOF\n$_manifest\nEOF\n  printf \'%d\' "$_bad"\n}\n\n# Check 1 (20 pts): No unsorted regular files remain directly inside /home/downloads/\nc1_pass=false\nif [ ! -d /home/downloads ]; then\n  c1_msg="Directory /home/downloads is missing."\nelse\n  top_files=$(find /home/downloads -maxdepth 1 -type f 2>/dev/null || true)\n  if [ -z "$top_files" ]; then\n    c1_pass=true\n    c1_msg="No unsorted files remain directly inside /home/downloads/."\n  else\n    rem_count=$(printf \'%s\\n\' "$top_files" | wc -l | tr -d \' \')\n    c1_msg="${rem_count} file(s) still sit directly inside /home/downloads/ (check hidden files like .DS_Store and .secret-plans.txt)."\n  fi\nfi\nadd_check "No unsorted files remain directly in /home/downloads/" "$c1_pass" 20 "$c1_msg"\n\n# Check 2 (35 pts): Standard, multi-dot, spaced, and case-sensitive extension files sorted accurately\nstd_manifest=$(cat <<\'EOF\'\nJPG/IMG_0001.JPG|a6da1c4b61e18cbf523150d8388cb22c9133451e6c49229dae8e27f4a58d93d4\nPDF/Invoice.PDF|209822cba89ba30e945f5e7608a36ff2a4f78954b9dfa80e2e171e6be0896989\nTXT/notes.TXT|0b01d477f67fe69e58c31fb1da99fe2e54d1bb7346892d0b6b602c2dac057f9e\ncsv/budget final.csv|424534fe0eb3aac3167f45c37158e91363362134c281431fada5a6cee9917d38\nexe/zoom-installer (1).exe|a88709d1890fd7074877f932ed8c5da8e6705a8e455afc0823e841e37b2de739\nexe/zoom-installer.exe|1e1a9f1c63ea3165af1b36de50816d7c398b8cac4738b324cf7a579b31e111e9\ngz/archive.tar.gz|79d65b45ba5835e20d664b03dd8d0d59ea13ab4736659c795e64f66deffd38c4\njpg/IMG_0002.jpg|af83c2adf3bf9cd8237802b2d42ec685def4fcdbc013b7efa664767064eb765a\njpg/cat-meme.jpg|e90d7c5a5f5015836805dab3623649af86f36fd44126a6137d9dc0d24d476a0d\nmp3/never-gonna-give-you-up.mp3|a9d71158b6ce2c430e767c144d967f700a9151bbf9236de726451dcf68a75af0\npdf/boarding-pass.pdf|0bf60b152957592d7b776f076384c0dc0dd1197a54c9319c50d8abfb0950fa26\npdf/invoice.pdf|0e50e056e22be6377f44cc7bcd0644d66fee686456eb2c04e11c79c483d225d0\npdf/report.v1.0.pdf|756987da87b565e82e4b9fccf0de4ff87bf6c861c114e8a62b15d3d8dfa79f90\npdf/tax-return-2023.pdf|dd93a1223bcbeec67508085237ab63c0cbb770d0336daeb879735b6c34d07bd1\npng/Screenshot 2024-03-01 at 10.15.32.png|930a8848fdae67f425a807a4c83bbbea0656964b85f731b2c01482fdfbcd04e6\npng/meme (1).png|3a5d1566685fe0c91b12eadd4fd61b0422390b2fe12fe325d5a4cdb3841f2914\npng/meme.png|daf8daa329fa22d54abe426415a358cb0793fcac3a69d2389ac9f5b10d38f178\ntxt/notes.txt|7b1175c4ac2bb44388e94c706486ddc04b313b63440cf971f2cf13d698bc4db4\nzip/backup.2024.01.15.zip|5b5929e2dbc1db38093e8de7d293c23fbd5dbb45b3d70b1c9d1a1299f5bba492\nEOF\n)\n\nc2_pass=false\nstd_bad=$(check_manifest /home/downloads "$std_manifest")\nif [ "$std_bad" -eq 0 ]; then\n  c2_pass=true\n  c2_msg="All 19 standard, multi-dot, spaced, and case-sensitive extension files are sorted accurately."\nelse\n  c2_msg="${std_bad} of 19 extension files are missing or in the wrong folder (use text after the LAST dot and preserve extension case)."\nfi\nadd_check "Standard, multi-dot, spaced, and case-sensitive files sorted" "$c2_pass" 35 "$c2_msg"\n\n# Check 3 (25 pts): Extensionless and hidden files sorted accurately\nedge_manifest=$(cat <<\'EOF\'\nmisc/.DS_Store|64000429e56f5cdd394c85e0a05e14ae1230b446fb720571bf3416953010d9ae\nmisc/CHANGELOG|0cf8811f6d7ad8ee55c9c0e93664b5c13f6fa56b10dfe499805ffb297ad46253\nmisc/LICENSE|ea9fa81498dc59458eaf1217faf37d8e866724d121a93d4c80bd601787a1e7ef\nmisc/Makefile|609c67d2becc0cfe5d7a45ba54b9b45eb36f6c791eaf0069a4c7f43ceda82cea\nmisc/README|77963ea537c0971ecbf7395c4d1bf8be44101ce28a49be5354b3d61c0448c3e2\nmisc/untitled|e73d885411a52a0d29142e830e104e0cc9252fbb1dc3c92a430ef7c369f089ef\nmisc/untitled (3)|94452528f338686b9505bc33ff32d0a30e17ce528ba0996c08dde7b9f4cef8e1\ntxt/.secret-plans.txt|02dc2c4aaedb5a9208156b30067fe96089b510c6679e93a2b8a5ed092cf1702f\nEOF\n)\n\nc3_pass=false\nedge_bad=$(check_manifest /home/downloads "$edge_manifest")\nif [ "$edge_bad" -eq 0 ]; then\n  c3_pass=true\n  c3_msg="All 8 extensionless and hidden files (.DS_Store -> misc/, .secret-plans.txt -> txt/) are sorted accurately."\nelse\n  c3_msg="${edge_bad} of 8 extensionless or hidden file(s) are missing or misfiled (leading dot does not count as an extension)."\nfi\nadd_check "Extensionless and hidden files sorted accurately" "$c3_pass" 25 "$c3_msg"\n\n# Check 4 (20 pts): Pre-existing subdirectories and /home/todo.txt remain intact, no extra files\nc4_pass=false\nkept_manifest=$(cat <<\'EOF\'\ndownloads/pdf/2022-invoice.pdf|02ca189b00e33b6a97879447cb6f1c3963e7dabb66168491738b24716146fbdd\ndownloads/photos/beach.jpg|24b70e744e11fd54c6e8d1e36f7763f68ca8b8d26e95695405bab917812e44f7\ntodo.txt|e96d2f4453cae8b2be2d092557c1b3fc15a1ef8d34a3b3dc5b020a8dfb4e57ac\nEOF\n)\nkept_bad=$(check_manifest /home "$kept_manifest")\ndl_total=$(find /home/downloads -type f 2>/dev/null | wc -l | tr -d \' \')\nif [ "$kept_bad" -gt 0 ]; then\n  c4_msg="Pre-existing nested files (downloads/pdf/2022-invoice.pdf, downloads/photos/beach.jpg) or /home/todo.txt were moved or altered."\nelif [ "$dl_total" -ne 29 ]; then\n  c4_msg="/home/downloads contains ${dl_total} total files instead of the expected 29."\nelse\n  c4_pass=true\n  c4_msg="Pre-existing subdirectories and /home/todo.txt remain completely intact with no extra files."\nfi\nadd_check "Pre-existing subdirectories and /home/todo.txt remain intact" "$c4_pass" 20 "$c4_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "spaces-are-evil": {
    info: {
      id: 32,
      slug: "spaces-are-evil",
      title: "Spaces Are Evil",
      description: '"final report (FINAL) v2.txt". Who does this? Fix it. 😤',
      difficulty: "medium",
      tags: ["shell-basics", "files", "scripting"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nhash_of() {\n  sha256sum "$1" 2>/dev/null | awk \'{print $1}\'\n}\n\nrenamed_manifest=$(cat <<\'EOF\'\n_leading_space.txt|e69b55b9e144ed19159f17f482e1d003dc4183f9fe96e23b83173520909418e5\n$HOME_sweet_$HOME.txt|be2b9edff04e0523e794a4ab8da813e4ad6625e2215b1bc5c76719389bc5dd3b\nQ3___numbers.csv|e1462838068a8919dd8914c19a51c1e518f37da62218ff7a7142c748fdfcd938\nfinal_report_(FINAL)_v2.txt|0197b15975fa97d994a921efaec540cd2befdecd8a94c3c41167a2382767f911\nfinal_report.txt|7f35824b761de96f01e4de1adf4084c5f77e4f35ebe8d6736d6c0fb3aa2d6d37\nit\'s_$5_off.txt|5f8c30526ded85102fdca40b62af027bc561f927240f4326eacd51e0f9054814\nmeeting_notes.txt|da04ab1ad93c9093bb0ab2eabcd317f9cc4118df59114af409f790a66d70c4ce\nmy_cat__photo.png|15d9136bc95e63aab548eb58742ab4109c97a3770ceff8005a550f475f209d1e\nnew_logo.png|c4afaffcb892b3774d103bea91eb69d5f4578ac868915adea33cce96f25dc3d3\npress_release.txt|68b1779d75bd6fe50815caf5f5800180a6cbf4d0b5eabdfb4dfb63d481533dee\nteam_brainstorm_-_do_not_delete.md|a6f86d5395df65524412fd15988b10f233ea0337503f3b3f25307a83667b909f\ntrailing_space.txt_|819e96fdb932838e15f7eec297e363a5e96dfcb6a9a1c0f00749e5d52cb44a1e\nwhy_(just_why).txt|91939b5282cce855da05751cbecfb45d1c0a018d136e87b1e349aa8fbaa3acfa\nEOF\n)\n\nuntouched_top_manifest=$(cat <<\'EOF\'\nREADME.txt|bda52539408f661f5ae664d6b057dca13bd338b13fd30ad140a1c72f194aa8e6\nbudget.csv|832da7afb2099900e0303c53ba60ce82442dd3aebd2e377d7b03be38d9c898f0\nfine_already.txt|e276b8461c0dfdba3843da9f5967223ad40ccef3dcc2ec6748b6e0564c09dd0e\nnotes.txt|831d37efca941e27863bc5b6573fd1e7c0386f81f18da31b31e9be5857ac1d44\nEOF\n)\n\nsubdir_manifest=$(cat <<\'EOF\'\nMarketing Assets/brand guide.txt|54492d9867005048ba05425c23625ec66ea0aa5ada0219b4958ef5ce94c63b5a\nMarketing Assets/old logo.png|b03362b3ad1d3796095e1230a18c345177b4d6f435c41c5cfe7b20e8f7f372f1\narchive/old draft.txt|899a91c9d1187035cd7330e87307dd082937f842f16fab6b94e6dee9c0f1dab7\narchive/readme.txt|bdb22f86a0ca43d34e2a7fda4a050b65952c4778f122199d43e987d1c9cfe3aa\nEOF\n)\n\ncheck_manifest() {\n  _manifest="$1"\n  _bad=0\n  while IFS=\'|\' read -r rel exp; do\n    [ -n "$rel" ] || continue\n    if [ ! -f "/home/$rel" ] || [ "$(hash_of "/home/$rel")" != "$exp" ]; then\n      _bad=$((_bad + 1))\n    fi\n  done <<EOF\n$_manifest\nEOF\n  printf \'%d\' "$_bad"\n}\n\n# Check 1 (30 pts): All 13 spaced top-level files renamed with _ and identical contents\nc1_pass=false\nrenamed_bad=$(check_manifest "$renamed_manifest")\nif [ "$renamed_bad" -eq 0 ]; then\n  c1_pass=true\n  c1_msg="All 13 spaced top-level files (including multi-space, leading/trailing spaces, and \\$/\'/() characters) are renamed accurately."\nelse\n  c1_msg="${renamed_bad} of 13 renamed top-level file(s) are missing or differ in content (quote \\"\\$f\\" and preserve every space as \'_\')."\nfi\nadd_check "All 13 spaced top-level files renamed with underscores" "$c1_pass" 30 "$c1_msg"\n\n# Check 2 (20 pts): Zero spaced regular files remain directly in /home\nc2_pass=false\nleftover=$(find /home -maxdepth 1 -type f -name \'* *\' 2>/dev/null | wc -l | tr -d \' \')\nif [ "$leftover" -eq 0 ] && [ "$c1_pass" = "true" ]; then\n  c2_pass=true\n  c2_msg="No old spaced regular files remain directly in /home."\nelif [ "$leftover" -gt 0 ]; then\n  c2_msg="${leftover} regular file(s) with spaces still remain directly in /home (use mv, not cp)."\nelse\n  c2_msg="Ensure all 13 renamed files exist before clearing originals."\nfi\nadd_check "No spaced regular files remain directly in /home" "$c2_pass" 20 "$c2_msg"\n\n# Check 3 (25 pts): Unspaced top-level files untouched and exact top-level file count (17)\nc3_pass=false\ntop_bad=$(check_manifest "$untouched_top_manifest")\ntop_count=$(find /home -maxdepth 1 -type f ! -name \'.ash_history\' ! -name \'.sh_history\' ! -name \'.bash_history\' 2>/dev/null | wc -l | tr -d \' \')\nif [ "$top_bad" -eq 0 ] && [ "$top_count" -eq 17 ]; then\n  c3_pass=true\n  c3_msg="All 4 unspaced top-level files remain intact with exact top-level count (17)."\nelif [ "$top_bad" -gt 0 ]; then\n  c3_msg="${top_bad} unspaced top-level file(s) were modified or removed."\nelse\n  c3_msg="Found ${top_count} top-level files in /home instead of the expected 17."\nfi\nadd_check "Unspaced top-level files untouched and no extra files" "$c3_pass" 25 "$c3_msg"\n\n# Check 4 (25 pts): Subdirectories (including \'Marketing Assets\') and all nested files untouched\nc4_pass=false\nsub_bad=$(check_manifest "$subdir_manifest")\nsub_count=$(find /home -mindepth 2 -type f 2>/dev/null | wc -l | tr -d \' \')\nif [ -d "/home/Marketing Assets" ] && [ ! -e "/home/Marketing_Assets" ] && [ -d "/home/archive" ] && \\\n   [ "$sub_bad" -eq 0 ] && [ "$sub_count" -eq 4 ]; then\n  c4_pass=true\n  c4_msg="Subdirectories \'Marketing Assets/\' and \'archive/\' and all 4 nested files remain untouched."\nelif [ -e "/home/Marketing_Assets" ] || [ ! -d "/home/Marketing Assets" ]; then\n  c4_msg="Directory \'Marketing Assets\' was renamed or removed! Check [ -f \\"\\$f\\" ] so directories are skipped."\nelse\n  c4_msg="Nested files inside subdirectories were modified or renamed (touch only regular files directly in /home)."\nfi\nadd_check "Subdirectories and nested files remain untouched" "$c4_pass" 25 "$c4_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "status-report": {
    info: {
      id: 52,
      slug: "status-report",
      title: "Status Report",
      description: "Your boss wants a status report. You take it literally. 📊",
      difficulty: "easy",
      tags: ["logs", "text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout:
            "200 40\n201 1\n204 3\n301 1\n304 1\n404 1\n500 2\n503 1",
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            "200 404\n201 28\n204 29\n301 2\n304 14\n401 2\n404 3\n418 1\n429 4\n500 3\n502 2\n503 1",
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            "200 125\n201 7\n204 15\n304 5\n401 1\n404 6\n500 2\n503 2",
        },
        { id: 4, public: false, expected_stdout: "200 75" },
      ],
    },
  },
  "strings-attached": {
    info: {
      id: 86,
      slug: "strings-attached",
      title: "Strings Attached",
      description:
        "The admin password is somewhere inside this binary. Probably. 🧵",
      difficulty: "easy",
      tags: ["encoding", "regex", "security"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        { id: 1, public: true, expected_stdout: "hunter2" },
        {
          id: 2,
          public: true,
          expected_stdout: "correct-horse-battery-staple",
        },
        { id: 3, public: false, expected_stdout: "Tw33t_Tw33t!" },
        { id: 4, public: false, expected_stdout: "x=y+z==chirp" },
      ],
    },
  },
  "the-heavyweight": {
    info: {
      id: 62,
      slug: "the-heavyweight",
      title: "The Heavyweight",
      description:
        "Disk usage: 99%. Somewhere in there is a file that's been eating well. 🍔",
      difficulty: "easy",
      tags: ["files", "storage"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout: "storage/backups/db-2025-11.sql",
        },
        { id: 2, public: true, expected_stdout: "storage/logs/app.log" },
        {
          id: 3,
          public: false,
          expected_stdout: "storage/.cache/thumbnails.db",
        },
        {
          id: 4,
          public: false,
          expected_stdout:
            "storage/archive/2019/q3/old stuff/DO NOT DELETE/final final (2).iso",
        },
      ],
    },
  },
  "thirty-days-of-files": {
    info: {
      id: 36,
      slug: "thirty-days-of-files",
      title: "Thirty Days of Files",
      description:
        "You promised to journal every day this month. Pre-create the guilt. 📅",
      difficulty: "medium",
      tags: ["shell-basics", "scripting", "files"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nhash_of() {\n  sha256sum "$1" 2>/dev/null | awk \'{print $1}\'\n}\n\ndays_hash="9961d158a7e0e2f990765971a9e490af826c0743b7d603020f34cc8944319fcb"\ndiary_hash="b493026d8b89ac105746fab492b91e13803b1fb701c0ee1069e8952f1c2315fd"\nold_day1_hash="25bad8d6a0f0d5923e3927391daab50fb68fd63025475fbcf46ddc06095c95c5"\n\n# Check 1 (15 pts): /home/journal exists and contains exactly 28 regular files (matching days.txt)\nc1_pass=false\nif [ ! -d /home/journal ]; then\n  c1_msg="Directory /home/journal does not exist."\nelse\n  j_count=$(find /home/journal -maxdepth 1 -type f 2>/dev/null | wc -l | tr -d \' \')\n  nested=$(find /home/journal -mindepth 2 2>/dev/null | wc -l | tr -d \' \')\n  if [ "$j_count" -eq 28 ] && [ "$nested" -eq 0 ]; then\n    c1_pass=true\n    c1_msg="/home/journal exists and contains exactly 28 regular files (matching /home/days.txt)."\n  elif [ "$j_count" -eq 30 ]; then\n    c1_msg="/home/journal contains 30 files, but /home/days.txt specifies 28 days—read the count from /home/days.txt instead of hardcoding 30."\n  else\n    c1_msg="/home/journal contains ${j_count} file(s) (expected 28, matching /home/days.txt, with no extra files)."\n  fi\nfi\nadd_check "/home/journal contains exactly 28 files (matching days.txt)" "$c1_pass" 15 "$c1_msg"\n\n# Check 2 (30 pts): Single-digit days day-01.txt..day-09.txt padded in filename, unpadded in content\nc2_pass=false\nc2_msg="Directory /home/journal does not exist."\nif [ -d /home/journal ]; then\n  bad_single=0\n  padded_content=0\n  unpadded_name=0\n  old_day1_left=0\n  i=1\n  while [ "$i" -le 9 ]; do\n    f="/home/journal/day-0${i}.txt"\n    exp_hash=$(printf \'Day %d: TODO\\n\' "$i" | sha256sum | awk \'{print $1}\')\n    if [ -f "/home/journal/day-${i}.txt" ]; then\n      unpadded_name=$((unpadded_name + 1))\n    fi\n    if [ ! -f "$f" ]; then\n      bad_single=$((bad_single + 1))\n    else\n      got_h=$(hash_of "$f")\n      if [ "$got_h" != "$exp_hash" ]; then\n        bad_single=$((bad_single + 1))\n        if [ "$i" -eq 1 ] && [ "$got_h" = "$old_day1_hash" ]; then\n          old_day1_left=1\n        fi\n        if grep -Fxq "Day 0${i}: TODO" "$f" 2>/dev/null; then\n          padded_content=$((padded_content + 1))\n        fi\n      fi\n    fi\n    i=$((i + 1))\n  done\n  if [ "$bad_single" -eq 0 ] && [ "$unpadded_name" -eq 0 ]; then\n    c2_pass=true\n    c2_msg="day-01.txt through day-09.txt have zero-padded filenames and unpadded \'Day N: TODO\' contents (including overwritten day-01.txt)."\n  elif [ "$unpadded_name" -gt 0 ]; then\n    c2_msg="Found unpadded filenames like day-1.txt—zero-pad filenames with printf \'day-%02d.txt\'."\n  elif [ "$padded_content" -gt 0 ]; then\n    c2_msg="Found zero-padded day numbers inside files (e.g. \'Day 01: TODO\')—use unpadded \'Day 1: TODO\' for contents (avoid seq -w for both)."\n  elif [ "$old_day1_left" -eq 1 ]; then\n    c2_msg="/home/journal/day-01.txt still has the old optimistic entry—overwrite existing files with >."\n  else\n    c2_msg="${bad_single} of 9 files (day-01.txt..day-09.txt) are missing or have incorrect contents."\n  fi\nfi\nadd_check "day-01.txt..day-09.txt padded filenames & unpadded contents" "$c2_pass" 30 "$c2_msg"\n\n# Check 3 (35 pts): Two-digit days day-10.txt..day-28.txt exist with exact contents\nc3_pass=false\nc3_msg="Directory /home/journal does not exist."\nif [ -d /home/journal ]; then\n  bad_double=0\n  i=10\n  while [ "$i" -le 28 ]; do\n    f="/home/journal/day-${i}.txt"\n    exp_hash=$(printf \'Day %d: TODO\\n\' "$i" | sha256sum | awk \'{print $1}\')\n    if [ ! -f "$f" ] || [ "$(hash_of "$f")" != "$exp_hash" ]; then\n      bad_double=$((bad_double + 1))\n    fi\n    i=$((i + 1))\n  done\n  if [ "$bad_double" -eq 0 ]; then\n    c3_pass=true\n    c3_msg="All 19 files day-10.txt through day-28.txt exist with exact \'Day N: TODO\' contents."\n  else\n    c3_msg="${bad_double} of 19 files (day-10.txt..day-28.txt) are missing or have incorrect contents."\n  fi\nfi\nadd_check "day-10.txt..day-28.txt exist with exact \'Day N: TODO\' contents" "$c3_pass" 35 "$c3_msg"\n\n# Check 4 (20 pts): /home/days.txt and /home/diary.txt remain untouched with no stray top-level files\nc4_pass=false\ntop_count=$(find /home -maxdepth 1 -type f ! -name \'.ash_history\' ! -name \'.sh_history\' ! -name \'.bash_history\' 2>/dev/null | wc -l | tr -d \' \')\nif [ -f /home/days.txt ] && [ "$(hash_of /home/days.txt)" = "$days_hash" ] && \\\n   [ -f /home/diary.txt ] && [ "$(hash_of /home/diary.txt)" = "$diary_hash" ] && \\\n   [ "$top_count" -eq 2 ]; then\n  c4_pass=true\n  c4_msg="/home/days.txt and /home/diary.txt remain completely intact with no stray files."\nelse\n  c4_msg="/home/days.txt or /home/diary.txt was modified/removed, or stray files were created outside /home/journal/."\nfi\nadd_check "/home/days.txt and /home/diary.txt remain untouched" "$c4_pass" 20 "$c4_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "top-of-the-pops": {
    info: {
      id: 42,
      slug: "top-of-the-pops",
      title: "Top of the Pops",
      description:
        "Your music app's Year-in-Review is due tomorrow. You have a log file and a dream. 🎧",
      difficulty: "medium",
      tags: ["text-processing", "logs"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout: "14 Reptilia\n11 Someday\n9 Last Nite\n",
        },
        {
          id: 2,
          public: true,
          expected_stdout: "15 Take On Me\n12 Bohemian Rhapsody\n8 Africa\n",
        },
        {
          id: 3,
          public: false,
          expected_stdout: "21 Wonderwall\n17 Hey Ya!\n9 Crazy in Love\n",
        },
        {
          id: 4,
          public: false,
          expected_stdout: "13 7 Rings\n10 1979\n10 22\n",
        },
      ],
    },
  },
  "traffic-light": {
    info: {
      id: 35,
      slug: "traffic-light",
      title: "Traffic Light",
      description:
        "The intern wrote the city's traffic light controller and quit. Red means stop. Purple means panic. 🚥",
      difficulty: "easy",
      tags: ["shell-basics", "scripting"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nhash_of() {\n  sha256sum "$1" 2>/dev/null | awk \'{print $1}\'\n}\n\nout="/home/actions.txt"\nsig="/home/signals.txt"\nexpected_hash="bde4ee25d06a5ba9e94f4611ce35791f5eefe1aeb73d2cf5436c9dbc50c9bd11"\nsig_hash="69dd0ff91873edec31f43f97b10a0b36a9aad1a83fe367383b41db9c8efe0d99"\n\n# Check 1 (15 pts): /home/actions.txt exists and has 8 lines\nc1_pass=false\nc1_msg="File /home/actions.txt does not exist."\nif [ -f "$out" ]; then\n  lines=$(wc -l < "$out" | tr -d \' \')\n  if [ "$lines" -eq 8 ]; then\n    c1_pass=true\n    c1_msg="/home/actions.txt exists and has all 8 translated actions."\n  else\n    c1_msg="/home/actions.txt has ${lines} line(s); expected 8 (make sure unknown colours like purple/Red/GREEN hit the *) fallback instead of being skipped)."\n  fi\nfi\nadd_check "/home/actions.txt exists with 8 action lines" "$c1_pass" 15 "$c1_msg"\n\n# Check 2 (30 pts): Valid lowercase signals (lines 1, 2, 3, 7, 8) map to STOP, GO, SLOW DOWN\nc2_pass=false\nc2_msg="Create /home/actions.txt first."\nif [ -f "$out" ] && [ -s "$out" ]; then\n  l1=$(sed -n \'1p\' "$out")\n  l2=$(sed -n \'2p\' "$out")\n  l3=$(sed -n \'3p\' "$out")\n  l7=$(sed -n \'7p\' "$out")\n  l8=$(sed -n \'8p\' "$out")\n  if [ "$l1" = "STOP" ] && [ "$l2" = "GO" ] && [ "$l3" = "SLOW DOWN" ] && [ "$l7" = "GO" ] && [ "$l8" = "SLOW DOWN" ]; then\n    c2_pass=true\n    c2_msg="Valid lowercase signals (red, green, yellow) are mapped accurately."\n  else\n    c2_msg="Valid lowercase signals (red -> STOP, yellow -> SLOW DOWN, green -> GO) do not match on lines 1, 2, 3, 7, 8."\n  fi\nfi\nadd_check "Valid lowercase signals mapped to STOP, SLOW DOWN, GO" "$c2_pass" 30 "$c2_msg"\n\n# Check 3 (40 pts): Case-sensitive fallback (purple, Red, GREEN -> CALL A MECHANIC) & exact match\nc3_pass=false\nc3_msg="Create /home/actions.txt first."\nif [ -f "$out" ] && [ -s "$out" ]; then\n  if [ "$(hash_of "$out")" = "$expected_hash" ]; then\n    c3_pass=true\n    c3_msg="All 8 signals (including purple, Red, and GREEN -> CALL A MECHANIC) match byte-for-byte."\n  else\n    l5=$(sed -n \'5p\' "$out")\n    l6=$(sed -n \'6p\' "$out")\n    if [ "$l5" = "STOP" ] || [ "$l6" = "GO" ]; then\n      c3_msg="Matching must be case-sensitive! \'Red\' and \'GREEN\' must map to CALL A MECHANIC (do not lowercase the input)."\n    else\n      c3_msg="Fallback lines (purple, Red, GREEN -> CALL A MECHANIC) or formatting do not match byte-for-byte."\n    fi\n  fi\nfi\nadd_check "Case-sensitive fallback & full output match byte-for-byte" "$c3_pass" 40 "$c3_msg"\n\n# Check 4 (15 pts): /home/signals.txt remains untouched\nc4_pass=false\nc4_msg="Input file /home/signals.txt was modified or removed."\nif [ -f "$sig" ] && [ "$(hash_of "$sig")" = "$sig_hash" ]; then\n  c4_pass=true\n  c4_msg="Input file /home/signals.txt remains completely intact."\nfi\nadd_check "Input file /home/signals.txt remains untouched" "$c4_pass" 15 "$c4_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "trust-but-verify": {
    info: {
      id: 87,
      slug: "trust-but-verify",
      title: "Trust but Verify",
      description:
        "You downloaded everything from a sketchy mirror. Which files were tampered with? 🧪",
      difficulty: "medium",
      tags: ["security", "files"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        { id: 1, public: true, expected_stdout: "install.sh" },
        {
          id: 2,
          public: true,
          expected_stdout: "changelog.txt\nplugins.txt\nthemes.txt",
        },
        { id: 3, public: false, expected_stdout: "ALL CLEAR" },
        { id: 4, public: false, expected_stdout: "index.txt" },
      ],
    },
  },
  "try-try-again": {
    info: {
      id: 82,
      slug: "try-try-again",
      title: "Try, Try Again",
      description:
        "The fortune server is having a bad day. Keep asking nicely until it answers. 🔁",
      difficulty: "medium",
      tags: ["http", "scripting"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout:
            "A bug you fixed today will come back on Friday at 4:59 p.m.\n",
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            "You will finally understand regular expressions. Not today.\n",
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            "Persistence pays off.\n(Unlike the free tier, which doesn't pay at all.)\n",
        },
        {
          id: 4,
          public: false,
          expected_stdout:
            "Your fortune: Melon Usk will follow you back. Run.\n",
        },
      ],
    },
  },
  "two-buckets": {
    info: {
      id: 29,
      slug: "two-buckets",
      title: "Two Buckets",
      description:
        "Good news in one bucket, bad news in the other. Your boss only reads the first one. 🪣🪣",
      difficulty: "medium",
      tags: ["shell-basics"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nhash_of() {\n  sha256sum "$1" 2>/dev/null | awk \'{print $1}\'\n}\n\nout_file="/home/deploy.out"\nerr_file="/home/deploy.err"\nscript="/home/deploy.sh"\nchecklist="/home/deploy-checklist.txt"\n\nexpected_out_hash="b09f60eaa528e02847e8af1f98019a18df50301f4d369ee8cb1921207e3f8c0c"\nexpected_err_hash="165f682d9f29b00ff64d826dac188b23b4e9bd632bda8ad75edf1f2a7b0b3530"\nstale_out_hash="d629f4e08da98295bffa2f51dacd5755f926b08143b297d3c13a111e957c172b"\nstale_err_hash="b1fba778cbe107cb977bc9c57573eea31a197927ee1c5bcc2e2284632e398912"\nscript_hash="519223803192c64c50ac7648e5e1a6ede9a5909ba722d41381a865124204f47d"\nchecklist_hash="07c5cd26205f9f87fb17852cdf99c4f90961103f454fd0ed89de1e13e4de0cab"\n\n# Check 1 (20 pts): Both /home/deploy.out and /home/deploy.err exist and were updated\nc1_pass=false\nif [ ! -f "$out_file" ] || [ ! -f "$err_file" ]; then\n  c1_msg="Both /home/deploy.out and /home/deploy.err must exist."\nelif [ "$(hash_of "$out_file")" = "$stale_out_hash" ] && [ "$(hash_of "$err_file")" = "$stale_err_hash" ]; then\n  c1_msg="/home/deploy.out and /home/deploy.err still contain the stale logs from the previous deploy."\nelse\n  c1_pass=true\n  c1_msg="Both /home/deploy.out and /home/deploy.err exist and have been updated."\nfi\nadd_check "Both /home/deploy.out and /home/deploy.err exist and were updated" "$c1_pass" 20 "$c1_msg"\n\n# Check 2 (35 pts): /home/deploy.out matches ./deploy.sh stdout byte-for-byte\nc2_pass=false\nc2_msg="File /home/deploy.out is missing."\nif [ -f "$out_file" ]; then\n  got_out=$(hash_of "$out_file")\n  if [ "$got_out" = "$expected_out_hash" ]; then\n    c2_pass=true\n    c2_msg="/home/deploy.out matches ./deploy.sh standard output exactly."\n  elif grep -q "Flawless victory" "$out_file" 2>/dev/null; then\n    c2_msg="/home/deploy.out still contains stale lines from the previous deploy (use > instead of >> to overwrite)."\n  elif grep -qE "warning:|error:" "$out_file" 2>/dev/null; then\n    c2_msg="Standard error leaked into /home/deploy.out (redirect streams separately with > deploy.out 2> deploy.err, not 2>&1)."\n  else\n    c2_msg="/home/deploy.out does not match ./deploy.sh standard output."\n  fi\nfi\nadd_check "/home/deploy.out captures stdout cleanly (overwritten)" "$c2_pass" 35 "$c2_msg"\n\n# Check 3 (30 pts): /home/deploy.err matches ./deploy.sh stderr byte-for-byte\nc3_pass=false\nc3_msg="File /home/deploy.err is missing."\nif [ -f "$err_file" ]; then\n  got_err=$(hash_of "$err_file")\n  if [ "$got_err" = "$expected_err_hash" ]; then\n    c3_pass=true\n    c3_msg="/home/deploy.err matches ./deploy.sh standard error exactly."\n  elif grep -q "everything is on fire" "$err_file" 2>/dev/null; then\n    c3_msg="/home/deploy.err still contains stale errors from the previous deploy (use 2> instead of 2>> to overwrite)."\n  elif grep -q "Pulling the latest changes" "$err_file" 2>/dev/null; then\n    c3_msg="Standard output landed in /home/deploy.err (check that stdout goes to deploy.out and stderr goes to deploy.err)."\n  else\n    c3_msg="/home/deploy.err does not match ./deploy.sh standard error."\n  fi\nfi\nadd_check "/home/deploy.err captures stderr cleanly (overwritten)" "$c3_pass" 30 "$c3_msg"\n\n# Check 4 (15 pts): /home/deploy.sh and /home/deploy-checklist.txt remain untouched\nc4_pass=false\nc4_msg="Existing file /home/deploy.sh or /home/deploy-checklist.txt was modified or removed."\nif [ -f "$script" ] && [ "$(hash_of "$script")" = "$script_hash" ] && \\\n   [ -f "$checklist" ] && [ "$(hash_of "$checklist")" = "$checklist_hash" ]; then\n  c4_pass=true\n  c4_msg="/home/deploy.sh and /home/deploy-checklist.txt remain completely intact."\nfi\nadd_check "/home/deploy.sh and /home/deploy-checklist.txt remain untouched" "$c4_pass" 15 "$c4_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "unwrap-the-present": {
    info: {
      id: 59,
      slug: "unwrap-the-present",
      title: "Unwrap the Present",
      description:
        "Grandma learned what a tarball is. Your birthday will never be the same. 🎁",
      difficulty: "easy",
      tags: ["archives"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_fs: {
            "card.txt":
              "Happy birthday, sweetie!\n\nThe nice young intern at your office showed me how to send things\n\"the way computer people do\". He said you would love it.\n\nI put a card inside the present so you'd know who it's from.\n\nLove,\nGrandma\n",
          },
        },
        {
          id: 2,
          public: true,
          expected_fs: {
            "wishlist.txt":
              "BIRTHDAY WISHLIST\n- a mechanical keyboard\n- more RAM\n- literally anything that isn't socks\n",
            "box/note.txt":
              "Keep going, sweetie. Your present is in the smallest box.\nGrandma always says: the best things come in small boxes.\n",
            "box/smaller-box/note.txt": "Almost there! Don't give up now.\n",
            "box/smaller-box/even-smaller-box/socks.txt":
              "  _____      _____\n |     |    |     |\n |     |    |     |\n |     |    |     |\n |      \\_  |      \\_\n |_______/  |_______/\n\nOne pair of hand-knitted socks.\nThey're wool. They itch. You'll love them.\n",
          },
        },
        {
          id: 3,
          public: false,
          expected_fs: {
            "thank-you-note-draft.txt":
              "Dear Grandma,\n\nThank you so much for the\n\n(TODO: open the present first)\n",
            ".money-for-you.txt": "$20. Don't spend it all on candy.\n",
            "card.txt":
              "Happy birthday, sweetie!\n\nThere's a sweater in here, and I hid something extra for you.\nThe intern says computer people hide their files with a dot in front\nof the name. Let's see if you're a real computer person.\n\nLove,\nGrandma\n",
            "sweater/sweater.txt":
              'One (1) sweater. Reindeer pattern. Two sizes too big.\n"You\'ll grow into it."\n',
            ".cookies/secret-recipe.txt":
              "GRANDMA'S SECRET CHOCOLATE CHIP COOKIES\n(do not show this to your aunt)\n\n- 2 1/4 cups flour\n- 1 cup butter, softened\n- 3/4 cup sugar\n- 3/4 cup brown sugar\n- 2 eggs\n- 1 tsp vanilla\n- 2 cups chocolate chips\n- the secret ingredient: a pinch of salt and a lot of love\n\nBake at 375 F for 10 minutes. Eat 3 straight from the tray.\n",
          },
        },
      ],
    },
  },
  "who-knocked": {
    info: {
      id: 51,
      slug: "who-knocked",
      title: "Who Knocked?",
      description:
        "Your Twitter clone went viral overnight. How many humans (or toasters) showed up? 🚪",
      difficulty: "easy",
      tags: ["logs", "text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        { id: 1, public: true, expected_stdout: "9" },
        { id: 2, public: true, expected_stdout: "73" },
        { id: 3, public: false, expected_stdout: "35" },
        { id: 4, public: false, expected_stdout: "11" },
        { id: 5, public: false, expected_stdout: "1" },
      ],
    },
  },
  "wipe-that-folder": {
    info: {
      id: 8,
      slug: "wipe-that-folder",
      title: "Wipe That Folder",
      description:
        "A whole folder needs to be erased. Make sure it’s gone—completely! 🚮",
      difficulty: "easy",
      tags: ["files"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    },
    verify_script:
      '#!/bin/sh\nset -u\n\nscore=0\nmax_score=100\nchecks_json=\'[]\'\n\nadd_check() {\n  _name="$1"\n  _passed="$2"\n  _weight="$3"\n  _msg="$4"\n  if [ "$_passed" = "true" ]; then\n    score=$((score + _weight))\n  fi\n  checks_json=$(jq -cn \\\n    --argjson checks "$checks_json" \\\n    --arg name "$_name" \\\n    --argjson passed "$_passed" \\\n    --argjson weight "$_weight" \\\n    --arg message "$_msg" \\\n    \'$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]\')\n}\n\nhash_of() {\n  sha256sum "$1" 2>/dev/null | awk \'{print $1}\'\n}\n\n# Check 1 (60 pts): /home/logs directory and all its contents are completely gone\nc1_pass=false\nc1_msg="Directory /home/logs still exists."\nif [ ! -e /home/logs ]; then\n  c1_pass=true\n  c1_msg="Directory /home/logs and all its contents have been completely removed."\nelif [ -d /home/logs ]; then\n  remaining=$(find /home/logs -mindepth 1 2>/dev/null | wc -l | tr -d \' \')\n  if [ "$remaining" -eq 0 ]; then\n    c1_msg="/home/logs is empty, but the directory itself still exists (remove the folder itself with rm -r logs)."\n  else\n    c1_msg="/home/logs still exists with ${remaining} item(s) inside (including hidden files or subdirectories)."\n  fi\nfi\nadd_check "Directory /home/logs completely removed" "$c1_pass" 60 "$c1_msg"\n\n# Check 2 (20 pts): Sibling top-level files remain intact\nc2_pass=false\nbad_top=0\nwhile IFS=\'|\' read -r rel expected_hash; do\n  [ -n "$rel" ] || continue\n  target="/home/$rel"\n  if [ ! -f "$target" ] || [ "$(hash_of "$target")" != "$expected_hash" ]; then\n    bad_top=$((bad_top + 1))\n  fi\ndone <<\'EOF\'\nREADME.md|cc240b5ff56b2cfa934c384277a1a1d5acc674c64fafaebac358d00876e3938b\ndata.csv|d768153e78174931a5d4aa34eeb13cd8af4834c93dd52c4fb6029cd8f2a30b35\nreport.txt|7963fca1db03d266a23e07389d2e5c14daf332b960300f39db337b8fbbd53a78\nscript.sh|4cd170152c4cdc851a8d365a7ce19868dff1006779c2186108e6b7ae0253d8b4\nEOF\nif [ "$bad_top" -eq 0 ]; then\n  c2_pass=true\n  c2_msg="All top-level sibling files remain intact."\nelse\n  c2_msg="${bad_top} top-level sibling file(s) were removed or modified."\nfi\nadd_check "Top-level sibling files remain intact" "$c2_pass" 20 "$c2_msg"\n\n# Check 3 (20 pts): Sibling directories (/home/system and /home/user) remain intact\nc3_pass=false\nbad_dirs=0\nwhile IFS=\'|\' read -r rel expected_hash; do\n  [ -n "$rel" ] || continue\n  target="/home/$rel"\n  if [ ! -f "$target" ] || [ "$(hash_of "$target")" != "$expected_hash" ]; then\n    bad_dirs=$((bad_dirs + 1))\n  fi\ndone <<\'EOF\'\nsystem/boot.log|31e032e441c13f51d651d65619bc6ef4b87c05502c98fa42bf985b6a63f3872a\nsystem/config.yaml|9cf3a5f89adc05f90e87b284d40f8e39e1b763d9f9df307327e6f127ed492175\nsystem/kernel.log|27828b83066e7aaf107fa018f8716a3361ebddafe81f056d799b70ece2ee1b83\nuser/preferences.json|285b3abf51145af18a6c44f634e320f129057ca1e4a5a573d69e3e13efc8438e\nuser/session.log|d51941e762bd139a3e17b746c5075ff0f44689d4b91cc00197d05f6f44707ba6\nEOF\nif [ "$bad_dirs" -eq 0 ]; then\n  c3_pass=true\n  c3_msg="Sibling directories /home/system/ and /home/user/ (including their .log files) remain intact."\nelse\n  c3_msg="${bad_dirs} file(s) inside /home/system/ or /home/user/ were removed or modified."\nfi\nadd_check "Sibling directories /home/system/ and /home/user/ remain intact" "$c3_pass" 20 "$c3_msg"\n\noverall=false\nif [ "$score" -eq "$max_score" ]; then\n  overall=true\nfi\n\njq -cn \\\n  --argjson passed "$overall" \\\n  --argjson score "$score" \\\n  --argjson max_score "$max_score" \\\n  --argjson checks "$checks_json" \\\n  \'{passed: $passed, score: $score, max_score: $max_score, checks: $checks}\'\n\nif [ "$overall" = "true" ]; then\n  exit 0\nfi\nexit 1\n',
  },
  "word-up": {
    info: {
      id: 43,
      slug: "word-up",
      title: "Word Up",
      description:
        "Which word could Shakespeare just not stop saying? Thou shalt find out. 📜",
      difficulty: "hard",
      tags: ["text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout: "and 5\nthou 4\nfair 3\nof 3\ns 3\n",
        },
        {
          id: 2,
          public: true,
          expected_stdout: "i 69\nand 41\nromeo 40\nto 40\nthe 34\n",
        },
        {
          id: 3,
          public: false,
          expected_stdout: "the 54\nof 50\nand 48\nto 48\ni 32\n",
        },
        {
          id: 4,
          public: false,
          expected_stdout: "the 73\nand 59\nyou 58\ni 57\ncitizen 52\n",
        },
        {
          id: 5,
          public: false,
          expected_stdout: "the 20\nand 18\nto 16\na 12\ni 11\n",
        },
      ],
    },
  },
  "zip-peek": {
    info: {
      id: 60,
      slug: "zip-peek",
      title: "Zip Peek",
      description:
        "The intern swears the database backup is in that zip. Look before you leap. 👀",
      difficulty: "medium",
      tags: ["archives", "text-processing"],
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout: "README.txt\ndb-dump-2026-11-13.sql\nschema.sql",
        },
        {
          id: 2,
          public: true,
          expected_stdout:
            "README.txt\ndump/old/orders-2019.sql\ndump/orders.sql\ndump/users.sql\nminecraft/server.properties\nminecraft/world/level.dat",
        },
        {
          id: 3,
          public: false,
          expected_stdout:
            ".passwords.txt\nVacation Photos/IMG 0042.txt\nVacation Photos/beach day.txt\ndump/.gitkeep\ndump/users.sql\ntodo list.txt",
        },
        {
          id: 4,
          public: false,
          expected_stdout:
            "Desktop/new-folder-final-2.txt\nDesktop/untitled.txt\nREADME.txt\nZzz.txt\napple.txt\nsrv/backups/2026/11/13/RESTORE-ME.txt\nsrv/backups/2026/11/13/database.sql",
        },
      ],
    },
  },
}
export default data
