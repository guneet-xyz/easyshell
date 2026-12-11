import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-custom-user-skeleton"

const config: ProblemConfig = {
  id: 94,
  slug: SLUG,
  title: "Custom User Skeleton (/etc/skel)",
  description:
    "Customize /etc/skel with a README file, a 0750 projects directory, and an alias ll='ls -la' entry in .bashrc, then create dev1 and dev2 so both inherit the skeleton.",
  difficulty: "easy",
  runtime: "linux-container",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 256,
    cpus: 0.5,
    network_mode: "none",
    timeout_ms: 60_000,
  },
  tags: ["lfcs", "users", "skel", "useradd", "bashrc", "permissions"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
printf 'Welcome to the engineering server.\\n' > /etc/skel/README.txt
chmod 0644 /etc/skel/README.txt
mkdir -m 0750 /etc/skel/projects
printf "\\nalias ll='ls -la'\\n" >> /etc/skel/.bashrc
useradd -m -s /bin/bash dev1
useradd -m -s /bin/bash dev2`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
echo "Welcome to the engineering server." > /etc/skel/README.txt
mkdir -p /etc/skel/projects
chmod 0750 /etc/skel/projects
sed -i "s|^alias ll=.*|alias ll='ls -la'|" /etc/skel/.bashrc
useradd -m -s /bin/bash dev1
useradd -m -s /bin/bash dev2`,
    },
    {
      // Trap: created users BEFORE updating /etc/skel so homes did not inherit items
      testcase: "all",
      pass: false,
      input: `set -e
useradd -m -s /bin/bash dev1
useradd -m -s /bin/bash dev2
printf 'Welcome to the engineering server.\\n' > /etc/skel/README.txt
mkdir -m 0750 /etc/skel/projects
printf "\\nalias ll='ls -la'\\n" >> /etc/skel/.bashrc`,
    },
    {
      // Trap: /etc/skel/projects has mode 0755 instead of 0750
      testcase: "all",
      pass: false,
      input: `set -e
printf 'Welcome to the engineering server.\\n' > /etc/skel/README.txt
mkdir -m 0755 /etc/skel/projects
printf "\\nalias ll='ls -la'\\n" >> /etc/skel/.bashrc
useradd -m -s /bin/bash dev1
useradd -m -s /bin/bash dev2`,
    },
    {
      // Trap: forgot to update alias ll in /etc/skel/.bashrc (Ubuntu default ls -alF remains)
      testcase: "all",
      pass: false,
      input: `set -e
printf 'Welcome to the engineering server.\\n' > /etc/skel/README.txt
mkdir -m 0750 /etc/skel/projects
useradd -m -s /bin/bash dev1
useradd -m -s /bin/bash dev2`,
    },
  ],
}

export default config
