# Changelog

## [0.26.3](https://github.com/guneet-xyz/easyshell/compare/v0.26.2...v0.26.3) (2026-12-29)


### Bug Fixes

* **coordinator:** grade an exam answer again if easyshell couldn't grade it ([1e08da8](https://github.com/guneet-xyz/easyshell/commit/1e08da89789850cca4ef1caf291a17fdc9a145a9))
* **website:** count an exam answer that was submitted in time, even if it is graded after the page is closed or the exam has ended ([358cc7c](https://github.com/guneet-xyz/easyshell/commit/358cc7c107c79409b085c050d72dc156ee5ceca6)), closes [#741](https://github.com/guneet-xyz/easyshell/issues/741)

## [0.26.2](https://github.com/guneet-xyz/easyshell/compare/v0.26.1...v0.26.2) (2026-12-28)


### Bug Fixes

* **coordinator:** don't crash when the database connection drops, by updating the `postgres` driver from 3.4.8 to 4.4.0 (the website and migrator use it too) ([42b2cdc](https://github.com/guneet-xyz/easyshell/commit/42b2cdcc1bd6bf5f40219a8c969d6c43b900cd38)), closes [#731](https://github.com/guneet-xyz/easyshell/issues/731)
* **coordinator:** don't leave submissions on "Running" after a sudden stop ([9ff47ad](https://github.com/guneet-xyz/easyshell/commit/9ff47ad3cb55a7b7e6cd395f7c229158c8f80a17)), closes [#731](https://github.com/guneet-xyz/easyshell/issues/731)
* **coordinator:** end a testcase whose result can't be stored, and don't let late updates touch newer work ([11a7339](https://github.com/guneet-xyz/easyshell/commit/11a733943e8873b72d6792522ec8998fbfa54771))
* **coordinator:** take a result that arrives before its runner's accept reply ([c408c5c](https://github.com/guneet-xyz/easyshell/commit/c408c5c9fdd83c406c13056d0d533f6f2de8ca5f))
* **runner:** give up on results the coordinator keeps refusing, and stop them from blocking others ([1b317b4](https://github.com/guneet-xyz/easyshell/commit/1b317b4f2e7152f6117a04c2ae188ccb3c04c946))
* **runner:** keep learners' output, files and commands out of the runner's log ([891b4b1](https://github.com/guneet-xyz/easyshell/commit/891b4b18c3d39937bed37b01f40f6357fdb5f6d3)), closes [#733](https://github.com/guneet-xyz/easyshell/issues/733)
* **website:** don't reload or break a page that is waiting for a result during an update ([1e77186](https://github.com/guneet-xyz/easyshell/commit/1e77186197e70c24e438be534b60cee2b87d19f4))
* **website:** keep an answer being typed when the page reloads ([a1cc42c](https://github.com/guneet-xyz/easyshell/commit/a1cc42cee192d91939d446e790f8765054e9f96a))
* **website:** load a page's scripts from the right website during an update ([bb5be04](https://github.com/guneet-xyz/easyshell/commit/bb5be04121ec52d95f343cf733d15b27c4306dd1))
* **website:** show testcases that couldn't be graded as "Not graded", not as a wrong answer ([2697389](https://github.com/guneet-xyz/easyshell/commit/2697389ac7f8c72af6edd3fe84675d8e1e181fbf)), ([10608a8](https://github.com/guneet-xyz/easyshell/commit/10608a8c5d1efc76458b7e8a03c861d350a57599)), closes [#732](https://github.com/guneet-xyz/easyshell/issues/732)

## [0.26.1](https://github.com/guneet-xyz/easyshell/compare/v0.26.0...v0.26.1) (2026-12-27)


### Bug Fixes

* **coordinator:** don't undo a finished result when an old check on a lost runner ends late ([36a0370](https://github.com/guneet-xyz/easyshell/commit/36a03707cedc607d412fd3dd52b10697f3e7a7fe))
* **runner:** send submission results as soon as grading finishes ([3ff8dbb](https://github.com/guneet-xyz/easyshell/commit/3ff8dbb54d43c5aab6e29297cab95782c676f07b))
* **website:** keep checking for a submission result after the connection drops ([df3811d](https://github.com/guneet-xyz/easyshell/commit/df3811d40e977bc399f7347cccc0ceb2a5f31317))
* **website:** show the result, or say what to do, when a waiting page can't load it ([97be5e7](https://github.com/guneet-xyz/easyshell/commit/97be5e7823309011bbce54bcd2bcbc7374dc5b62))
* **website:** wait for a website update to finish before reloading a page that needs a result ([e784e1f](https://github.com/guneet-xyz/easyshell/commit/e784e1fac63e2116f28cac754d7caaac9522a42a))

## [0.26.0](https://github.com/guneet-xyz/easyshell/compare/v0.25.1...v0.26.0) (2026-12-26)


### Features

* **website:** search the full text of wiki pages ([2871846](https://github.com/guneet-xyz/easyshell/commit/2871846e341a0275703fa5bffa11b5fbc87958be))


### Bug Fixes

* **problems:** shorten problem summaries to one plain sentence ([8368f41](https://github.com/guneet-xyz/easyshell/commit/8368f41fc6964d3b63471fa388319d433dc79873))
* **runner:** wait for a starting container's terminal before connecting ([9150dfe](https://github.com/guneet-xyz/easyshell/commit/9150dfe1893880be575668302774a25402acbe9f)), closes [#709](https://github.com/guneet-xyz/easyshell/issues/709)
* **website:** announce the number of wiki search results to screen readers ([6bc3ccc](https://github.com/guneet-xyz/easyshell/commit/6bc3ccc87ae38505adf7907411ea94cbf49d17f3))
* **website:** keep filters reset on slow pages and correct the empty browse hint ([19a2a74](https://github.com/guneet-xyz/easyshell/commit/19a2a7489a46c76ded73d2c7f211bea291bbe43f))
* **website:** make switches easier to see when off ([ca77742](https://github.com/guneet-xyz/easyshell/commit/ca77742ad84e18f2fd692d6d9fe7fcad853147b2))
* **website:** match curly and straight quotes in wiki search ([63e05c8](https://github.com/guneet-xyz/easyshell/commit/63e05c89ec46d17bafda97b3953b431169ecc42b))
* **website:** open the problem when a Browse row icon is clicked ([e4dbda0](https://github.com/guneet-xyz/easyshell/commit/e4dbda05923b0b38928718e76c79f83f2847e1f2)), closes [#714](https://github.com/guneet-xyz/easyshell/issues/714)
* **website:** open the Prompt settings dialog from the Submissions tab ([b96380c](https://github.com/guneet-xyz/easyshell/commit/b96380c7e0f6bd3284ff40e1092d90e3f6e13e9a))

## [0.25.1](https://github.com/guneet-xyz/easyshell/compare/v0.25.0...v0.25.1) (2026-12-22)


### Bug Fixes

* **runner:** bound and memory-check Firecracker snapshot builds ([#692](https://github.com/guneet-xyz/easyshell/issues/692)) ([#704](https://github.com/guneet-xyz/easyshell/issues/704)) ([f1f0414](https://github.com/guneet-xyz/easyshell/commit/f1f04146e742648cf5090244a7dcdecdff859445))
* **website:** exempt Better Auth /ok health endpoint from rate limiting ([#702](https://github.com/guneet-xyz/easyshell/issues/702)) ([a43b255](https://github.com/guneet-xyz/easyshell/commit/a43b255a67fe0ab69be6c269afcf32bd7b59ff7a)), closes [#701](https://github.com/guneet-xyz/easyshell/issues/701)

## [0.25.0](https://github.com/guneet-xyz/easyshell/compare/v0.24.0...v0.25.0) (2026-12-21)


### Features

* **website:** harden GitHub, Google, and Discord OAuth linking and UX ([#699](https://github.com/guneet-xyz/easyshell/issues/699)) ([877d0da](https://github.com/guneet-xyz/easyshell/commit/877d0da7b87941619603109b750679620eeb9998))

## [0.24.0](https://github.com/guneet-xyz/easyshell/compare/v0.23.0...v0.24.0) (2026-12-21)


### Features

* **coordinator,website,runner:** add /healthz drain grace and runner SIGTERM draining ([#697](https://github.com/guneet-xyz/easyshell/issues/697)) ([b5bdd8b](https://github.com/guneet-xyz/easyshell/commit/b5bdd8bea1ecabee75ae198a1ade1600e6c79d95))


### Bug Fixes

* **coordinator:** strip NUL bytes from fs snapshots, outputs, and errors before PostgreSQL jsonb/text insert ([#695](https://github.com/guneet-xyz/easyshell/issues/695)) ([b0acb90](https://github.com/guneet-xyz/easyshell/commit/b0acb9080468f44690120013babc9ad27c1f54ac))

## [0.23.0](https://github.com/guneet-xyz/easyshell/compare/v0.22.0...v0.23.0) (2026-12-20)


### Features

* **website:** add workspace Practice Timer (stopwatch, countdown presets, hide toggle & auto-pause on solve) ([#689](https://github.com/guneet-xyz/easyshell/issues/689)) ([f05bf3d](https://github.com/guneet-xyz/easyshell/commit/f05bf3d06f1d6be98858ee08e828113be87b34d8))


### Bug Fixes

* **coordinator,website:** graceful SIGTERM HTTP/WS drain, queue-poller SKIP LOCKED & fast /healthz endpoint ([#690](https://github.com/guneet-xyz/easyshell/issues/690)) ([d3255b4](https://github.com/guneet-xyz/easyshell/commit/d3255b4c91be3fc825cab45934025a7963a6e20d))

## [0.22.0](https://github.com/guneet-xyz/easyshell/compare/v0.21.0...v0.22.0) (2026-12-20)


### Features

* **problems,website:** soft-retire 24 legacy labs, switch Tracks to many-to-many Series composition & reorganize into 19 topic series ([#679](https://github.com/guneet-xyz/easyshell/issues/679)) ([5d6fffb](https://github.com/guneet-xyz/easyshell/commit/5d6fffbe3ce6bd3fe5569670cdaf05165a09f913))
* **problems:** add 5 airgapped k8s-cluster labs ([#180](https://github.com/guneet-xyz/easyshell/issues/180)-[#184](https://github.com/guneet-xyz/easyshell/issues/184)) ([#685](https://github.com/guneet-xyz/easyshell/issues/685)) ([e1078cf](https://github.com/guneet-xyz/easyshell/commit/e1078cf1d55b891ff87dd5f05d2be3cb06d697ef))
* **problems:** add 5 airgapped k8s-cluster labs ([#185](https://github.com/guneet-xyz/easyshell/issues/185)-[#189](https://github.com/guneet-xyz/easyshell/issues/189)) ([#686](https://github.com/guneet-xyz/easyshell/issues/686)) ([a7683cf](https://github.com/guneet-xyz/easyshell/commit/a7683cffa2d11def81964e1d59e3d5883f6bf7f6))
* **problems:** add 5 airgapped k8s-cluster labs ([#190](https://github.com/guneet-xyz/easyshell/issues/190)-[#194](https://github.com/guneet-xyz/easyshell/issues/194)) ([#684](https://github.com/guneet-xyz/easyshell/issues/684)) ([b1a547a](https://github.com/guneet-xyz/easyshell/commit/b1a547a782594f1f449454902bc4676c4428f411))

## [0.21.0](https://github.com/guneet-xyz/easyshell/compare/v0.20.0...v0.21.0) (2026-12-20)


### Features

* **coordinator,runner:** live RAM-aware scheduling, warmup reservations, and /admin/runners memory stats ([#672](https://github.com/guneet-xyz/easyshell/issues/672)) ([0e948f9](https://github.com/guneet-xyz/easyshell/commit/0e948f9c5e1a2eb5303d1c6026b204f0472ab9e9))
* **runner:** add Firecracker VM snapshot caching and fast restore ([#668](https://github.com/guneet-xyz/easyshell/issues/668)) ([12ee885](https://github.com/guneet-xyz/easyshell/commit/12ee885175ce92faa0ea64adf6eba51e23c211b1))


### Bug Fixes

* **website:** resolve P0 mobile clipping, /daily CTA, workspace header, /browse layout & P1 UX polish ([#673](https://github.com/guneet-xyz/easyshell/issues/673)) ([40b0bc1](https://github.com/guneet-xyz/easyshell/commit/40b0bc1cc74ac191d374854fed373c0450347ab6))

## [0.20.0](https://github.com/guneet-xyz/easyshell/compare/v0.19.0...v0.20.0) (2026-12-19)


### Features

* **runner:** add per-runtime concurrency caps and guardrailed stress-test harness ([#666](https://github.com/guneet-xyz/easyshell/issues/666)) ([52c301b](https://github.com/guneet-xyz/easyshell/commit/52c301b9da901077072efec45888ae5d0f5e74a5))
* **website:** enforce sequential hint unlocking while keeping solved auto-unlock ([#662](https://github.com/guneet-xyz/easyshell/issues/662)) ([170a397](https://github.com/guneet-xyz/easyshell/commit/170a397b54073fdcb58b7ca48dd26d53592e7738))


### Bug Fixes

* **deps:** remediate pnpm-lock.yaml dependency vulnerabilities ([#658](https://github.com/guneet-xyz/easyshell/issues/658)) ([b9d1987](https://github.com/guneet-xyz/easyshell/commit/b9d198733c64ac1dc553b52e2f00aef0471d7305)), closes [#625](https://github.com/guneet-xyz/easyshell/issues/625)
* **entrypoint:** enforce VMADDR_CID_HOST peer check on AF_VSOCK and prevent setsid descendant hangs ([#656](https://github.com/guneet-xyz/easyshell/issues/656)) ([6525d94](https://github.com/guneet-xyz/easyshell/commit/6525d947fc7e4d843e7efc3d6b376e22c1d7ebff))


### Performance Improvements

* **runner:** avoid sync busybox reads on container start and enforce Firecracker PTY backpressure ([#659](https://github.com/guneet-xyz/easyshell/issues/659)) ([e2518c3](https://github.com/guneet-xyz/easyshell/commit/e2518c3d0838f95c7e7fd00ce48de9b229f125d5))
* **website:** cache compiled server-side MDX across getWikiConcept, editorials, and /wiki/[slug] SSR ([#657](https://github.com/guneet-xyz/easyshell/issues/657)) ([05bb28c](https://github.com/guneet-xyz/easyshell/commit/05bb28c983fd68c874ad954db40ba91c8370ffcf))

## [0.19.0](https://github.com/guneet-xyz/easyshell/compare/v0.18.0...v0.19.0) (2026-12-17)


### Features

* **problems,website:** complete 100% LFCS syllabus with Stage B3 Networking & Stage B4 Operations KVM labs ([#158](https://github.com/guneet-xyz/easyshell/issues/158)-[#169](https://github.com/guneet-xyz/easyshell/issues/169)) ([#649](https://github.com/guneet-xyz/easyshell/issues/649)) ([01873f9](https://github.com/guneet-xyz/easyshell/commit/01873f962ca5bd9e1ac6b7fd1247ae2306fc30fb)), closes [#648](https://github.com/guneet-xyz/easyshell/issues/648)
* **problems,website:** launch CKAD course with 10 airgapped k3s Firecracker labs ([#170](https://github.com/guneet-xyz/easyshell/issues/170)-[#179](https://github.com/guneet-xyz/easyshell/issues/179)), 5 study guides, /tracks/ckad & mock exams ([#651](https://github.com/guneet-xyz/easyshell/issues/651)) ([c1cafd4](https://github.com/guneet-xyz/easyshell/commit/c1cafd46641de913ae49359fc42a82624c771138))
* **problems:** add 8 LFCS Stage B2 Storage Firecracker VM labs ([#150](https://github.com/guneet-xyz/easyshell/issues/150)-[#157](https://github.com/guneet-xyz/easyshell/issues/157)) ([#647](https://github.com/guneet-xyz/easyshell/issues/647)) ([6352c8b](https://github.com/guneet-xyz/easyshell/commit/6352c8b23e301e79c8d8b88b6028658549280c99)), closes [#645](https://github.com/guneet-xyz/easyshell/issues/645)
* **runner,problems:** add Firecracker extra_disks, k8s-cluster airgapped base & custom vmlinux builder ([#642](https://github.com/guneet-xyz/easyshell/issues/642)) ([0ad0a5f](https://github.com/guneet-xyz/easyshell/commit/0ad0a5f878f4cf75c69da02bec4ccef9807457ee))
* **website:** generalize multi-track & exams UI for CKAD, add k8s-cluster badges, and wire systemd VM labs into LFCS ([#646](https://github.com/guneet-xyz/easyshell/issues/646)) ([f6a18ed](https://github.com/guneet-xyz/easyshell/commit/f6a18ed8dd1cc432ff0b3c1a674e30b8d53223cd))

## [0.18.0](https://github.com/guneet-xyz/easyshell/compare/v0.17.0...v0.18.0) (2026-12-17)


### Features

* **coordinator:** priority runner routing, 3-strike health/PTY ping stale detection, dropped session cleanup & failover tests ([#639](https://github.com/guneet-xyz/easyshell/issues/639)) ([84adaf7](https://github.com/guneet-xyz/easyshell/commit/84adaf78dcfcc7e9dd9fe5f20337aa1c58ed2499))
* **problems:** add 5 new Firecracker linux-systemd labs ([#145](https://github.com/guneet-xyz/easyshell/issues/145)-[#149](https://github.com/guneet-xyz/easyshell/issues/149)) ([#640](https://github.com/guneet-xyz/easyshell/issues/640)) ([8d69fc3](https://github.com/guneet-xyz/easyshell/commit/8d69fc3cf0c6b1082a02b72fa5d7662e9200f6e4))
* **runner:** support optional RUNNER_HOST bind address ([#633](https://github.com/guneet-xyz/easyshell/issues/633)) ([781ec30](https://github.com/guneet-xyz/easyshell/commit/781ec30848246c26601de92125d38a5610053bd1))

## [0.17.0](https://github.com/guneet-xyz/easyshell/compare/v0.16.1...v0.17.0) (2026-12-17)


### Features

* **entrypoint:** add -mode vm-agent over AF_VSOCK for Firecracker microVMs ([#614](https://github.com/guneet-xyz/easyshell/issues/614)) ([67a5261](https://github.com/guneet-xyz/easyshell/commit/67a5261d3ae58ec707e4e06cd581c4638cad1ad8))
* **problems:** add easyshell-base-systemd image and first 3 Firecracker linux-systemd labs ([#624](https://github.com/guneet-xyz/easyshell/issues/624)) ([963e546](https://github.com/guneet-xyz/easyshell/commit/963e54618a20a1d18ffcd3d986d56adc87f208ab))
* **runner:** implement FirecrackerBackend with jailer, vsock vm-agent client, and OCI-to-ext4 CoW cache ([#622](https://github.com/guneet-xyz/easyshell/issues/622)) ([925791c](https://github.com/guneet-xyz/easyshell/commit/925791c0ad3db3c219f219d39990b26b9e9b01a7))
* **website:** add Ctrl+C cancel-line shortcut hint to PTY terminal toolbar ([#631](https://github.com/guneet-xyz/easyshell/issues/631)) ([a7beb4e](https://github.com/guneet-xyz/easyshell/commit/a7beb4e9564a0264d58334392d4034a54a593176))
* **website:** add First Try badges & profile achievements, unlock hints when solved, and fix series tracker spacing ([#629](https://github.com/guneet-xyz/easyshell/issues/629)) ([6e55a25](https://github.com/guneet-xyz/easyshell/commit/6e55a2502c66fbaaab2405686077c6c6640b10e0))
* **website:** add in-workspace Editorial tab and upgrade /wiki pages to SSR SEO landing pages ([#628](https://github.com/guneet-xyz/easyshell/issues/628)) ([6a7f33b](https://github.com/guneet-xyz/easyshell/commit/6a7f33b1fea9390e31e0f406896860d00c2cd6f8))

## [0.16.1](https://github.com/guneet-xyz/easyshell/compare/v0.16.0...v0.16.1) (2026-12-16)


### Bug Fixes

* **coordinator:** fail closed in jobs.reportResult when required verify_result is missing ([#609](https://github.com/guneet-xyz/easyshell/issues/609)) ([73290c3](https://github.com/guneet-xyz/easyshell/commit/73290c32ab748b91d9a002c56571308259612b0c))
* **runner:** prevent container binary tampering from forging snapshots or verify_script results ([#611](https://github.com/guneet-xyz/easyshell/issues/611)) ([04b233a](https://github.com/guneet-xyz/easyshell/commit/04b233a750502cf9092e6abc709ea5558890446e))

## [0.16.0](https://github.com/guneet-xyz/easyshell/compare/v0.15.1...v0.16.0) (2026-12-16)


### Features

* **problems,website:** add 8-lab Production SRE Incidents series with isolated sidecars ([#607](https://github.com/guneet-xyz/easyshell/issues/607)) ([03bd532](https://github.com/guneet-xyz/easyshell/commit/03bd532629cdcb5739f2eacffd6a5293bd845dab))
* **website:** add inline "Read More" concept dialog for wiki & study guide links ([#608](https://github.com/guneet-xyz/easyshell/issues/608)) ([b59aefc](https://github.com/guneet-xyz/easyshell/commit/b59aefcd69e22106fc500b69edbf238b1cfe0193))
* **website:** add route-specific OpenGraph social cards and pre-launch UX polish ([#605](https://github.com/guneet-xyz/easyshell/issues/605)) ([939a769](https://github.com/guneet-xyz/easyshell/commit/939a769abd2548bd4c56efd0935b17517a3b154e))

## [0.15.1](https://github.com/guneet-xyz/easyshell/compare/v0.15.0...v0.15.1) (2026-12-15)


### Bug Fixes

* **runner:** fall back to locally cached Docker image when registry pull fails ([#599](https://github.com/guneet-xyz/easyshell/issues/599)) ([a120ed4](https://github.com/guneet-xyz/easyshell/commit/a120ed42f062d5399467899098dc3a39fc8f238e))

## [0.15.0](https://github.com/guneet-xyz/easyshell/compare/v0.14.0...v0.15.0) (2026-12-15)


### Features

* **website:** update solved status icon immediately on solve and add ProblemNavBar progress drawer ([#596](https://github.com/guneet-xyz/easyshell/issues/596)) ([6a22f6f](https://github.com/guneet-xyz/easyshell/commit/6a22f6fb62e02e527a3dd89955b9940164958ccc))

## [0.14.0](https://github.com/guneet-xyz/easyshell/compare/v0.13.0...v0.14.0) (2026-12-15)


### Features

* **problems:** migrate all 12 HTTP daemon problems to isolated --internal sidecar containers ([#594](https://github.com/guneet-xyz/easyshell/issues/594)) ([476cd7d](https://github.com/guneet-xyz/easyshell/commit/476cd7df73279c3fe264b5c7c57aad8494c88b09))
* **runner,coordinator,entrypoint:** execute multi-testcase submissions via detached dockerExec with optional stdin verify.sh ([#592](https://github.com/guneet-xyz/easyshell/issues/592)) ([e3d9c63](https://github.com/guneet-xyz/easyshell/commit/e3d9c63df05cb1b3fa99c52523ee36d15505a8cf))
* **runner,coordinator,problems:** add isolated --internal sidecar container and admin.sock verification support ([#593](https://github.com/guneet-xyz/easyshell/issues/593)) ([6b95bca](https://github.com/guneet-xyz/easyshell/commit/6b95bcaa3fb1651c12b96e6e34dc5fc1e63c8b7a))


### Bug Fixes

* **db:** add submitted_at index on easyshell_submissions for /admin/telemetry queries ([#590](https://github.com/guneet-xyz/easyshell/issues/590)) ([5b508dd](https://github.com/guneet-xyz/easyshell/commit/5b508ddea838f672280b72b404dc7e2f3080b644))

## [0.13.0](https://github.com/guneet-xyz/easyshell/compare/v0.12.0...v0.13.0) (2026-12-15)


### Features

* restore multi-testcase script grading for 89 core problems while preserving man pages ([#586](https://github.com/guneet-xyz/easyshell/issues/586)) ([c23de1f](https://github.com/guneet-xyz/easyshell/commit/c23de1f01073937a1f57b64c2da65c2ba7d40e93)), closes [#583](https://github.com/guneet-xyz/easyshell/issues/583)


### Bug Fixes

* **website:** rename "Evaluate Environment" to "Submit & Evaluate" for live_verify clarity ([#589](https://github.com/guneet-xyz/easyshell/issues/589)) ([9589bf7](https://github.com/guneet-xyz/easyshell/commit/9589bf7082c4a8ce7e251674806fa30772996a5c))

## [0.12.0](https://github.com/guneet-xyz/easyshell/compare/v0.11.0...v0.12.0) (2026-12-14)


### Features

* **problems,website:** migrate log-detective series (8 problems) to live_verify ([#578](https://github.com/guneet-xyz/easyshell/issues/578)) ([cdba50c](https://github.com/guneet-xyz/easyshell/commit/cdba50c7ae95a7973151a2447e52cc2a01717f26))
* **problems,website:** migrate text-surgery series (13 problems) to live_verify ([#574](https://github.com/guneet-xyz/easyshell/issues/574)) ([2512a5d](https://github.com/guneet-xyz/easyshell/commit/2512a5d8f3602a25b3422b6484cec8ee651cd079))
* **problems:** include man and help pages in alpine-shell and linux-container images ([#579](https://github.com/guneet-xyz/easyshell/issues/579)) ([26d5940](https://github.com/guneet-xyz/easyshell/commit/26d5940f6eb3743ba16fc635e6d68ce3f949cc92))
* **problems:** migrate archive-janitor and secrets-and-ciphers (14 problems) to live_verify ([#573](https://github.com/guneet-xyz/easyshell/issues/573)) ([5884dfc](https://github.com/guneet-xyz/easyshell/commit/5884dfcfcdb1becd93c2727d611348827bdc980c))
* **problems:** migrate data-wrangling series (10 problems) to live_verify ([#568](https://github.com/guneet-xyz/easyshell/issues/568)) ([1c5fbc5](https://github.com/guneet-xyz/easyshell/commit/1c5fbc5775f6e5c66a22674b5b1298440d44bc8c))
* **problems:** migrate file-management series (13 problems) to live_verify ([#564](https://github.com/guneet-xyz/easyshell/issues/564)) ([f563c12](https://github.com/guneet-xyz/easyshell/commit/f563c1226389d8f44907fbf61a892b3e7a58b0ad))
* **problems:** migrate parsing and talking-to-servers (17 problems) to live_verify ([#575](https://github.com/guneet-xyz/easyshell/issues/575)) ([871f708](https://github.com/guneet-xyz/easyshell/commit/871f708c1c52ece2d25b0338d8f384fe2d9d74c0))
* **problems:** migrate shell-basics series (14 problems) to live_verify ([#569](https://github.com/guneet-xyz/easyshell/issues/569)) ([2147dce](https://github.com/guneet-xyz/easyshell/commit/2147dce7a7eecf8a6555bbe840e1ae4ab47f269a))

## [0.11.0](https://github.com/guneet-xyz/easyshell/compare/v0.10.0...v0.11.0) (2026-12-14)


### Features

* **website,problems:** Phase 0 platform prep for migrating all problems to live_verify ([#562](https://github.com/guneet-xyz/easyshell/issues/562)) ([64d6370](https://github.com/guneet-xyz/easyshell/commit/64d6370132df632d5c24cfcb2895ebe20248a708))


### Bug Fixes

* **website:** lock problem terminal pane to viewport height without outer scrolling ([#558](https://github.com/guneet-xyz/easyshell/issues/558)) ([0470350](https://github.com/guneet-xyz/easyshell/commit/0470350ef7a0a0e9d58fab1e67bb633e2a29e7bd))

## [0.10.0](https://github.com/guneet-xyz/easyshell/compare/v0.9.0...v0.10.0) (2026-12-14)


### Features

* **runner,website,coordinator:** probe Docker and dependent services at startup for fail-fast misconfiguration detection ([#554](https://github.com/guneet-xyz/easyshell/issues/554)) ([9aa4029](https://github.com/guneet-xyz/easyshell/commit/9aa40293c26b2dbf8c36aedc8bfa114f4234c9fe))
* **website,problems:** improve problem tag spoiler UX and document grep -P portability in wiki ([#542](https://github.com/guneet-xyz/easyshell/issues/542)) ([5777602](https://github.com/guneet-xyz/easyshell/commit/5777602a78744194d8faa87d9ba90930d5b51f33))
* **website:** add earned series completion badges on /profile and /series ([#550](https://github.com/guneet-xyz/easyshell/issues/550)) ([4f7eacd](https://github.com/guneet-xyz/easyshell/commit/4f7eacd3c9b017df98427203a5c480dd8d64e2e3))
* **website:** add funnel telemetry events and /admin/telemetry conversion & lab-friction views ([#552](https://github.com/guneet-xyz/easyshell/issues/552)) ([3f3771f](https://github.com/guneet-xyz/easyshell/commit/3f3771f06ae216d475ff7894ba618ea0a6b278e8))
* **website:** add graceful capacity-reached UX with auto-retry backoff when sandboxes are busy ([#546](https://github.com/guneet-xyz/easyshell/issues/546)) ([9323105](https://github.com/guneet-xyz/easyshell/commit/93231056393cafee367ae829e10a4c46c58609b7))
* **website:** add MDX syntax highlighting across Light, Dark, and Gruvbox themes ([#548](https://github.com/guneet-xyz/easyshell/issues/548)) ([f3cddb9](https://github.com/guneet-xyz/easyshell/commit/f3cddb9e1957d8ead475406da0ea46ac561cbd4e))
* **website:** add recommended prerequisites and related problems on problem pages ([#551](https://github.com/guneet-xyz/easyshell/issues/551)) ([6fccff5](https://github.com/guneet-xyz/easyshell/commit/6fccff53abfd7dcccf6769a4e5c1cee0328c8bfd))
* **website:** overhaul Light theme hierarchy, contrast, Light PTY palette, and fix clipped theme descriptions ([#556](https://github.com/guneet-xyz/easyshell/issues/556)) ([2caada3](https://github.com/guneet-xyz/easyshell/commit/2caada353ff2ba6e06837a31c1bc10ffe67079a6))
* **website:** polish homepage activation with instant live sandbox, Daily Challenge, and Mock Exam entry points ([#543](https://github.com/guneet-xyz/easyshell/issues/543)) ([d491e85](https://github.com/guneet-xyz/easyshell/commit/d491e853f972f50ea2355b10184b2331d67bc322))


### Bug Fixes

* **coordinator,runner:** lock runner deps, bound queue dispatches, add runner client timeouts, and handle OOM as user failure ([#545](https://github.com/guneet-xyz/easyshell/issues/545)) ([99a1eb6](https://github.com/guneet-xyz/easyshell/commit/99a1eb689fa7b90f87ae7844ff0e9677270a5d4a))
* **migrator,coordinator:** replace unlocked npm install with frozen pnpm lockfile ([#553](https://github.com/guneet-xyz/easyshell/issues/553)) ([d3df9fe](https://github.com/guneet-xyz/easyshell/commit/d3df9fe5806feea81d11452779241e51727a61a2))
* **website:** restrict Better Auth avatar URLs and enforce retry queue caps atomically ([#547](https://github.com/guneet-xyz/easyshell/issues/547)) ([db921b1](https://github.com/guneet-xyz/easyshell/commit/db921b1276ab0472f2cfac1c8c9eb08f2cee41b8))

## [0.9.0](https://github.com/guneet-xyz/easyshell/compare/v0.8.0...v0.9.0) (2026-12-14)


### Features

* **problems,website:** consolidate problem tag taxonomy and improve /browse tag filter UX ([#515](https://github.com/guneet-xyz/easyshell/issues/515)) ([ebb77ab](https://github.com/guneet-xyz/easyshell/commit/ebb77ab4c979d74187a5f9f83cd8476aada9ca73))
* **website:** add /series directory page and enhance /series/[slug] navigation ([#518](https://github.com/guneet-xyz/easyshell/issues/518)) ([e0fc325](https://github.com/guneet-xyz/easyshell/commit/e0fc325582bafb2f550c9f83a6f1c1d6e48bbf12))
* **website:** add Gruvbox theme across EasyShell UI and PTY terminal ([#521](https://github.com/guneet-xyz/easyshell/issues/521)) ([5be8d58](https://github.com/guneet-xyz/easyshell/commit/5be8d5816adbff1c55d54e6dee507f8184328032))
* **website:** add live PTY terminal font selector with localStorage persistence ([#531](https://github.com/guneet-xyz/easyshell/issues/531)) ([975c46c](https://github.com/guneet-xyz/easyshell/commit/975c46c5e3761c68432492e05795e44d8d5e7bcd))
* **website:** improve /browse discovery filters, pagination, Quick Jump palette, and problem navigation ([#532](https://github.com/guneet-xyz/easyshell/issues/532)) ([0eed924](https://github.com/guneet-xyz/easyshell/commit/0eed924307b750fa092894a2d025d3f4f6853189))
* **website:** replace /browse series carousel with personalized progress hub and Up Next recommendations ([#522](https://github.com/guneet-xyz/easyshell/issues/522)) ([793a794](https://github.com/guneet-xyz/easyshell/commit/793a7943e7ba9d2e3b4f0183f41bfb8b3c58531f))
* **website:** require explicit confirmation before revealing hints or editorials ([#517](https://github.com/guneet-xyz/easyshell/issues/517)) ([a28762e](https://github.com/guneet-xyz/easyshell/commit/a28762e5d1c9c1aa0c224784f4203c9986fb2ed6))
* **website:** revamp /profile page, add profile editing, and fix /settings bugs ([#519](https://github.com/guneet-xyz/easyshell/issues/519)) ([87ba923](https://github.com/guneet-xyz/easyshell/commit/87ba9239697d8c6f618f5aa09169d51e3dd05682))


### Bug Fixes

* **coordinator,website:** record daily activity on grading completion and eliminate read-path full scans ([#539](https://github.com/guneet-xyz/easyshell/issues/539)) ([feedba3](https://github.com/guneet-xyz/easyshell/commit/feedba37a758a62fe893a6409706f39ca502e9d7))
* **coordinator:** enforce runner ownership on job callbacks and require secret key in production ([#534](https://github.com/guneet-xyz/easyshell/issues/534)) ([e803eee](https://github.com/guneet-xyz/easyshell/commit/e803eeea5698fa817d885dec9c22dd7322fed905))
* **db,website:** add hot-path partial/composite indexes and optimize profile submission queries ([#538](https://github.com/guneet-xyz/easyshell/issues/538)) ([6e6e418](https://github.com/guneet-xyz/easyshell/commit/6e6e4182d789db74c36c8bfc69af5dfa7bd9805a))
* **runner:** bound PTY WebSocket line buffer and enforce backpressure ([#536](https://github.com/guneet-xyz/easyshell/issues/536)) ([0b70ee4](https://github.com/guneet-xyz/easyshell/commit/0b70ee4152453a8db7a71ba11313b0b9a09bc155))
* **website,db:** optimize getUserSubmissions query and add composite index ([#516](https://github.com/guneet-xyz/easyshell/issues/516)) ([1c5a4ac](https://github.com/guneet-xyz/easyshell/commit/1c5a4aca4f411c5408eb07115f47464a61c02359))
* **website:** harden IP rate-limit fail-closed handling and throttle evaluateLiveSession ([#537](https://github.com/guneet-xyz/easyshell/issues/537)) ([e335e05](https://github.com/guneet-xyz/easyshell/commit/e335e05773d337871666d0a96213e62363df38ae))

## [0.8.0](https://github.com/guneet-xyz/easyshell/compare/v0.7.0...v0.8.0) (2026-12-11)


### Features

* **problems,website:** add 5 LFCS Storage labs ([#129](https://github.com/guneet-xyz/easyshell/issues/129)–[#133](https://github.com/guneet-xyz/easyshell/issues/133)) and 5 LFCS domain study guides ([#506](https://github.com/guneet-xyz/easyshell/issues/506)) ([cdeb892](https://github.com/guneet-xyz/easyshell/commit/cdeb892ba6c94793a39369e6e6a77b1ccb9610df))
* **problems:** add 10 LFCS Networking linux-container labs ([#119](https://github.com/guneet-xyz/easyshell/issues/119)–[#128](https://github.com/guneet-xyz/easyshell/issues/128)) ([#505](https://github.com/guneet-xyz/easyshell/issues/505)) ([3059e0d](https://github.com/guneet-xyz/easyshell/commit/3059e0d12e6e7c7855460d14752e6ff91d7aa7ff))
* **problems:** add 10 LFCS Operations & Deployment linux-container labs ([#109](https://github.com/guneet-xyz/easyshell/issues/109)–[#118](https://github.com/guneet-xyz/easyshell/issues/118)) ([#504](https://github.com/guneet-xyz/easyshell/issues/504)) ([2df2780](https://github.com/guneet-xyz/easyshell/commit/2df278003a355b68308d4b27025512f5d0a88e3e))
* **website:** polish problem workspace UI, fix PTY font/resize glitches, and add solve celebration ([#502](https://github.com/guneet-xyz/easyshell/issues/502)) ([a3302c0](https://github.com/guneet-xyz/easyshell/commit/a3302c09ff397662869bec8de0581f3b5dc01f41))

## [0.7.0](https://github.com/guneet-xyz/easyshell/compare/v0.6.2...v0.7.0) (2026-12-11)


### Features

* **website:** add in-app Report a Bug form with category selector that pre-fills GitHub Issue ([#496](https://github.com/guneet-xyz/easyshell/issues/496)) ([bfe2f70](https://github.com/guneet-xyz/easyshell/commit/bfe2f70cfb583a8b299cd6bbe592633ed4ec6712))

## [0.6.2](https://github.com/guneet-xyz/easyshell/compare/v0.6.1...v0.6.2) (2026-12-11)


### Bug Fixes

* **db,website:** simplify Report a Bug to 1-click GitHub Issue with Correlation ID ([#493](https://github.com/guneet-xyz/easyshell/issues/493)) ([02881d8](https://github.com/guneet-xyz/easyshell/commit/02881d8b2e05fb41d225322dbc363d9a8d7d8092))

## [0.6.1](https://github.com/guneet-xyz/easyshell/compare/v0.6.0...v0.6.1) (2026-12-11)


### Bug Fixes

* **entrypoint,problems:** run optional boot.sh at container startup for POSIX ACLs ([#485](https://github.com/guneet-xyz/easyshell/issues/485)) ([7bda0a4](https://github.com/guneet-xyz/easyshell/commit/7bda0a4fcb9d095ecc0409afb19b80a73898b084))

## [0.6.0](https://github.com/guneet-xyz/easyshell/compare/v0.5.0...v0.6.0) (2026-12-11)


### Features

* **db,website:** add free Timed Mock Exam mode (/exams) with domain score reports ([#482](https://github.com/guneet-xyz/easyshell/issues/482)) ([53a61e2](https://github.com/guneet-xyz/easyshell/commit/53a61e2c81877e79e23812164dd194b1c36e94b3))
* **db,website:** add Report a Bug with rrweb replay, telemetry, admin views, and Prometheus /metrics ([#484](https://github.com/guneet-xyz/easyshell/issues/484)) ([75fd132](https://github.com/guneet-xyz/easyshell/commit/75fd1327d9aa588f4391b776dec7bb032e00b9f9))
* **problems:** add 8 LFCS Essential Commands linux-container labs ([#101](https://github.com/guneet-xyz/easyshell/issues/101)–[#108](https://github.com/guneet-xyz/easyshell/issues/108)) ([#481](https://github.com/guneet-xyz/easyshell/issues/481)) ([774fc19](https://github.com/guneet-xyz/easyshell/commit/774fc19f737473ee53141bb22074b9a890d7b62c))
* **problems:** add 9 LFCS Users & Groups linux-container labs ([#92](https://github.com/guneet-xyz/easyshell/issues/92)–[#100](https://github.com/guneet-xyz/easyshell/issues/100)) ([#480](https://github.com/guneet-xyz/easyshell/issues/480)) ([e9cc95d](https://github.com/guneet-xyz/easyshell/commit/e9cc95d604415c0f7ec709543d8383e73924cb2d))

## [0.5.0](https://github.com/guneet-xyz/easyshell/compare/v0.4.0...v0.5.0) (2026-12-11)


### Features

* **problems,website,runner:** default all problems to interactive xterm.js PTY terminal, fix vi FitAddon sizing, and accept linux-container runtime in runner ([#474](https://github.com/guneet-xyz/easyshell/issues/474)) ([2fb27a8](https://github.com/guneet-xyz/easyshell/commit/2fb27a826eecdabd02d19086df3b4919509a2595))

## [0.4.0](https://github.com/guneet-xyz/easyshell/compare/v0.3.0...v0.4.0) (2026-12-11)


### Features

* **problems,coordinator,website:** add linux-container runtime, Ubuntu 24.04 builder, and live_verify tests ([#466](https://github.com/guneet-xyz/easyshell/issues/466)) ([13210c2](https://github.com/guneet-xyz/easyshell/commit/13210c272d7bf03e166e2893801214509ac3704e))
* **problems:** add first 2 LFCS linux-container PTY live_verify labs ([#90](https://github.com/guneet-xyz/easyshell/issues/90), [#91](https://github.com/guneet-xyz/easyshell/issues/91)) ([#472](https://github.com/guneet-xyz/easyshell/issues/472)) ([05d2316](https://github.com/guneet-xyz/easyshell/commit/05d2316836ceeaf3c2449040bb6c6cf977ce006f))
* **runner,coordinator,problems:** pipe live_verify scripts over stdin to prevent container leaks ([#465](https://github.com/guneet-xyz/easyshell/issues/465)) ([c421549](https://github.com/guneet-xyz/easyshell/commit/c4215492c3fdc09d1df1193ec1fc48594ad0d15a))
* **website:** add /tracks and /tracks/lfcs 5-domain certification syllabus UI ([#471](https://github.com/guneet-xyz/easyshell/issues/471)) ([404fe67](https://github.com/guneet-xyz/easyshell/commit/404fe6746a2cd7f0753f4871c88ebcc5cbb809cd))
* **website:** proxy /ws/terminal through standalone server and add Reset Sandbox button ([#468](https://github.com/guneet-xyz/easyshell/issues/468)) ([8de1616](https://github.com/guneet-xyz/easyshell/commit/8de16165032cf2eb9e645d2b3d28ede9b6d5a3c7))

## [0.3.0](https://github.com/guneet-xyz/easyshell/compare/v0.2.3...v0.3.0) (2026-12-10)


### Features

* **coordinator,runner,problems:** add label- and runtime-aware runner routing with resource limits ([#460](https://github.com/guneet-xyz/easyshell/issues/460)) ([23c53c4](https://github.com/guneet-xyz/easyshell/commit/23c53c42afd363b26bd36944aa71b73b0c99d164))
* **entrypoint,runner,coordinator,website:** add PTY xterm.js terminal and live-environment verification grading ([#461](https://github.com/guneet-xyz/easyshell/issues/461)) ([65e79e5](https://github.com/guneet-xyz/easyshell/commit/65e79e56f54d545acb258e149080567ff3fe1a2a))
* **problems,website:** assign orphaned problems, add all 89 editorials, and launch Daily Challenge ([#458](https://github.com/guneet-xyz/easyshell/issues/458)) ([3f8c85a](https://github.com/guneet-xyz/easyshell/commit/3f8c85a2e57d07d987f0ae52ce07bed54a402925))
* **runner,website:** add idle session reaper, runner concurrency cap, and rate limiting ([#456](https://github.com/guneet-xyz/easyshell/issues/456)) ([19773af](https://github.com/guneet-xyz/easyshell/commit/19773af5f5cfce7d14e0bcd62b0378b7b0172c29))
* **website,coordinator:** enable zero-signup anonymous Try Now terminal sessions ([#459](https://github.com/guneet-xyz/easyshell/issues/459)) ([d3104cb](https://github.com/guneet-xyz/easyshell/commit/d3104cb0208919893800dc7aef6682c19f02644e))
* **website:** add production landing page, SEO metadata/sitemap, and cacheable navbar ([#455](https://github.com/guneet-xyz/easyshell/issues/455)) ([a3e3bfc](https://github.com/guneet-xyz/easyshell/commit/a3e3bfc4a8770f65a7bb58a424f9081ae781dd0a))


### Bug Fixes

* **website:** block private testcase leaks in testcase info and terminal sessions ([#453](https://github.com/guneet-xyz/easyshell/issues/453)) ([be19f32](https://github.com/guneet-xyz/easyshell/commit/be19f3261daf0ed2798ffbd0249c061b7f614848))
* **website:** resolve problem workspace, terminal, and submission UX bugs ([#454](https://github.com/guneet-xyz/easyshell/issues/454)) ([57e1b1f](https://github.com/guneet-xyz/easyshell/commit/57e1b1fd651f42500bbee5f31f8fc8004282654a))

## [0.2.3](https://github.com/guneet-xyz/easyshell/compare/v0.2.2...v0.2.3) (2026-12-10)


### Bug Fixes

* **deps:** migrate zod to v4 and update fixture requests pin ([#451](https://github.com/guneet-xyz/easyshell/issues/451)) ([dcfe211](https://github.com/guneet-xyz/easyshell/commit/dcfe211f61de9c91ade54dae44839ba8d3f5f9dd))

## [0.2.2](https://github.com/guneet-xyz/easyshell/compare/v0.2.1...v0.2.2) (2026-12-10)


### Bug Fixes

* **deps:** patch vulnerable direct and transitive dependencies ([#439](https://github.com/guneet-xyz/easyshell/issues/439)) ([dc91050](https://github.com/guneet-xyz/easyshell/commit/dc91050a80190ed6469ab015192099e02adecd75)), closes [#438](https://github.com/guneet-xyz/easyshell/issues/438)

## [0.2.1](https://github.com/guneet-xyz/easyshell/compare/v0.2.0...v0.2.1) (2026-11-14)


### Bug Fixes

* **ci:** move problem images' latest tags in parallel ([#436](https://github.com/guneet-xyz/easyshell/issues/436)) ([e7af2b5](https://github.com/guneet-xyz/easyshell/commit/e7af2b58e6dc645a70e8ad3dbda16a5c1b28950d))

## [0.2.0](https://github.com/guneet-xyz/easyshell/compare/v0.1.1...v0.2.0) (2026-11-14)


### Features

* **problems:** add Archive Janitor series ([#432](https://github.com/guneet-xyz/easyshell/issues/432)) ([b6bc380](https://github.com/guneet-xyz/easyshell/commit/b6bc3803ae5ddabda9a25283341ae46796d8aa4a))
* **problems:** add Copying & Organizing section to File Management ([#426](https://github.com/guneet-xyz/easyshell/issues/426)) ([1493d98](https://github.com/guneet-xyz/easyshell/commit/1493d981cc030d4ab092cc6312e097cfa36f6287))
* **problems:** add Data Wrangling series ([#429](https://github.com/guneet-xyz/easyshell/issues/429)) ([8448b29](https://github.com/guneet-xyz/easyshell/commit/8448b294dc71826f9fd88addebf30f1876d5e7d1))
* **problems:** add Log Detective series ([#431](https://github.com/guneet-xyz/easyshell/issues/431)) ([0bae993](https://github.com/guneet-xyz/easyshell/commit/0bae99376507d6fcf2b6548ac29fec6eac9418a9))
* **problems:** add Secrets & Ciphers series ([#428](https://github.com/guneet-xyz/easyshell/issues/428)) ([467e56f](https://github.com/guneet-xyz/easyshell/commit/467e56f080b82f5c8302e50cddfdb9cccbf9c230))
* **problems:** add shell-basics series ([#427](https://github.com/guneet-xyz/easyshell/issues/427)) ([d851c27](https://github.com/guneet-xyz/easyshell/commit/d851c274f3a5dd066f8f12d012d3ff0f79b011f4))
* **problems:** add Talking to Servers series ([#433](https://github.com/guneet-xyz/easyshell/issues/433)) ([04162c3](https://github.com/guneet-xyz/easyshell/commit/04162c3efe4fc86a6200ad5f7bad7f38a5c486c8))
* **problems:** add Text Surgery series ([#430](https://github.com/guneet-xyz/easyshell/issues/430)) ([9574f53](https://github.com/guneet-xyz/easyshell/commit/9574f53a33d930b2a4e933ce827c87dafef59e23))

## [0.1.1](https://github.com/guneet-xyz/easyshell/compare/v0.1.0...v0.1.1) (2026-11-11)


### Bug Fixes

* **ci:** pass release environment secrets to the problem image publisher ([#350](https://github.com/guneet-xyz/easyshell/issues/350)) ([a2e6c18](https://github.com/guneet-xyz/easyshell/commit/a2e6c18516a6632ba2e7a95b2c78bd0a3429f405))

## 0.1.0 (2026-11-11)


### Features

* **db:** replace Auth.js tables with better-auth schema ([a071075](https://github.com/guneet-xyz/easyshell/commit/a0710756d9404418df58a6c4ef97bef27ce298fc))
* publish problem images to their own easyshell-problems project ([d81280c](https://github.com/guneet-xyz/easyshell/commit/d81280c44c5b1a13238f1977f4996d25403df510))
* **website:** replace next-auth with better-auth and SES magic links ([78c151a](https://github.com/guneet-xyz/easyshell/commit/78c151a1fd255e2eabf9ce3b6094050b6e44eb0a))


### Bug Fixes

* **build:** allow better-sqlite3 native build ([1f94ac5](https://github.com/guneet-xyz/easyshell/commit/1f94ac5f80d188fff4dcfd74378bc926c2a4b45e))
* **coordinator:** a heartbeat brings a stale runner back to active ([357c189](https://github.com/guneet-xyz/easyshell/commit/357c189757291327900c6a52a80e32bf364e7e1b))
* **coordinator:** a heartbeat brings a stale runner back to active ([0e860e5](https://github.com/guneet-xyz/easyshell/commit/0e860e54af31aec1b55b86014672f1f4eac17eeb)), closes [#343](https://github.com/guneet-xyz/easyshell/issues/343)
* **coordinator:** bind the watchdog's stale cutoff as timestamptz ([2061885](https://github.com/guneet-xyz/easyshell/commit/206188553f2dafba51e5678a35c0b4b798ab258d))
* **coordinator:** generate the problem cache in the image build ([5f8d566](https://github.com/guneet-xyz/easyshell/commit/5f8d5661e938f8d919f43c20978e55b331d4fd7b))
* **coordinator:** make submission grading work and stop the claim busy-loop ([af5d5f0](https://github.com/guneet-xyz/easyshell/commit/af5d5f01a4a96fba2b65264f0bb8b3313612f63f))
* **coordinator:** requeue a claimed row on transient errors ([5c6bdaf](https://github.com/guneet-xyz/easyshell/commit/5c6bdafb1d2f42d8c3d19854fea9cd5549a0ae91))
* **db:** register migration 0002 in the drizzle journal ([e103c05](https://github.com/guneet-xyz/easyshell/commit/e103c058d75b72e9aefe156a54d940ccc84b5bd3))
* **deps:** upgrade next to 16.4.5 and patch vulnerable transitive deps ([51791ab](https://github.com/guneet-xyz/easyshell/commit/51791abff52e0a85ccec0278cb36437775f36a2e))
* don't discard starting sessions; oversized output.json is a result ([817acf4](https://github.com/guneet-xyz/easyshell/commit/817acf49dd2e7f1b07f429371670777dfcdee679))
* make main deployable self-hosted: better-auth, SES email, sandbox hardening, grading fixes ([28f4fc9](https://github.com/guneet-xyz/easyshell/commit/28f4fc9dc8b8001812c9481fa0e4b97d0c226155))
* never treat an unreachable engine or runner as a dead session ([d74776a](https://github.com/guneet-xyz/easyshell/commit/d74776a1d345c40c339b222fe1692ab48be5528d))
* raise the user container memory limit to 64 MiB ([f476b7c](https://github.com/guneet-xyz/easyshell/commit/f476b7c384019e3fc35f8802c8dcbe8f1594f882))
* raise the user container memory limit to 64 MiB ([1fcbe10](https://github.com/guneet-xyz/easyshell/commit/1fcbe103a0f3d557c14bdf716433629c09bdc6ed)), closes [#341](https://github.com/guneet-xyz/easyshell/issues/341)
* recover from sessions on dead runners; finish kills sent during start ([23a6c5e](https://github.com/guneet-xyz/easyshell/commit/23a6c5ebc8f23a0e84098c60370e3d912c94cd7c))
* **runner:** bound exec time, written file size and output from user code ([edf43bd](https://github.com/guneet-xyz/easyshell/commit/edf43bde69d620f19626131f7345e9c1b7234287))
* **runner:** disable core dumps in user containers ([711baa7](https://github.com/guneet-xyz/easyshell/commit/711baa7060e0b4a9d225d8ba0bee73e205f71c3c))
* **runner:** harden the sandbox for untrusted user code ([56e8df0](https://github.com/guneet-xyz/easyshell/commit/56e8df01f8e764a7c9faf3e155ecc8c5d4fc61aa))
* **runner:** keep reconciliation away from sessions that are still starting ([be52a3a](https://github.com/guneet-xyz/easyshell/commit/be52a3aa00a512e36528e1a7228a128485097be9))
* **runner:** report a timed-out submission as a failed result, not a retry ([9518def](https://github.com/guneet-xyz/easyshell/commit/9518defb3ec01fdc72259f23bf852177f2cb4462))
* **runner:** ship real runtime modules in the runner image ([1f18829](https://github.com/guneet-xyz/easyshell/commit/1f188299766e36b91ed137f4ba994fe77df8f87f))
* **runner:** stop reconciliation from discarding finished results ([ef005e0](https://github.com/guneet-xyz/easyshell/commit/ef005e0119f2adefced044b2503b44f991acbf81))
* track terminal sessions under one job id on coordinator and runner ([421b80e](https://github.com/guneet-xyz/easyshell/commit/421b80ece904343f36721c903d8e8270af4ccf2e))
* **website:** defer runtime-only setup so the image builds ([83197e5](https://github.com/guneet-xyz/easyshell/commit/83197e5812ed71664a5faeee5470f171449bffd9))
* **website:** enforce per-user caps under concurrent requests ([d5d88de](https://github.com/guneet-xyz/easyshell/commit/d5d88de5941d4735e7719bba84507c2c765993b3))
* **website:** require a verified email for admin access ([3b220ac](https://github.com/guneet-xyz/easyshell/commit/3b220ac94d129d85321e9bed91907e8cae561002))
* **website:** validate sandbox inputs, private submissions, per-user caps ([ddecab8](https://github.com/guneet-xyz/easyshell/commit/ddecab8b21483758692bf40b8354ea2cc713cf68))
