# Changelog

Shukra 0.2.0 is the current release. This lists what has merged to `main`, newest first. Pushing a `v*` tag publishes a release (see [development](docs/development.md#releasing)).

## Unreleased

- **Container files set AppArmor unconfined.** On an AppArmor host the default profile blocked reading other processes' `fd` and `fdinfo` (0 of 372 readable; 164 unconfined, measured with Shukra's capability set), so libvirt VMs would have shown no tap. Added to the Compose, Quadlet and Kubernetes files. It loosens a container control; `docs/run-modes.md` says so and how to drop it. Not run with `shukrad` or on a KVM host.
- **Run modes: Docker, Podman and Kubernetes files, an env example, and one page.** Only systemd (`deploy/shukra.service`, `deploy/install.sh`) and a bare `Dockerfile` existed. New: `deploy/docker-compose.yml`, `deploy/podman/shukra.container` (Quadlet), `deploy/k8s/shukra.yaml` (a DaemonSet for KVM nodes), `deploy/env.example`, and [docs/run-modes.md](docs/run-modes.md), which says what any mode needs (host PID and network namespaces, the six capabilities, bpffs, UID 0) and what is checked. The container files are drafts: YAML syntax only, not run, no image built. The unit was not changed.
- **Console: `vite` 8.3.2 to 8.4.4 and `source-map-js` 1.2.1 to 1.3.0, so `npm audit` passes again.** The CI "Console tests" step runs `npm audit --audit-level=high`, and new advisories made it fail on `vite` (critical, affects 8.3.0 to 8.3.6) and `source-map-js` (high). `vite` is pinned exactly in `web/package.json`, so the bump is a one-line change there; the lockfile also moves `rolldown` 1.2.12 to 1.5.1 (and its platform bindings), `postcss` 8.5.28 to 8.5.35, `nanoid` 3.3.19 to 3.3.20 and `@oxc-project/types`, which `vite` 8.4 requires. `npm audit` now reports 0 vulnerabilities.
- **Fix: the VMM tripwire's syscall hooks ran on CPU 0 only.** A `syscalls:sys_enter_*` tracepoint runs its programs only on CPUs that have a perf event open for it, and `link.Tracepoint` opens one, on CPU 0. So the open, ptrace, mount, setns, module-load and the other vmm hooks reported only the calls a watched VMM made while on CPU 0: on a 4-CPU CI runner one in four. The CPU probe showed it (counted on CPU 0, missed on 1 to 3, in both rounds), the all-programs sweep showed connect and exec were fine on every CPU, and attaching with an event per CPU made every CPU count and the whole tripwire test pass. Attaching a syscall tracepoint now also opens a perf event on every other online CPU (no program is attached to them; the programs on a tracepoint are shared) and closes them with the link. A CPU that comes online after start-up is not covered until the agent restarts. Other tracepoints are attached as before. This is the fix for the `TestKernelIntegrationVMMTripwires` failures since #117.
- The VMM tripwire integration test's open probe now also lists the process's threads, marks whether each probe's thread existed before it, and runs a per-thread probe: eight opens each on a thread created a moment before (a goroutine locked to its thread, which exits with it), then eight threads kept alive and tried in turn, each line saying `COUNTED` (`root_direct` +1) or `MISSED` (+0). The run on `697e279` showed `open_entered` not moving for any process for opens on one thread, while opens on another thread a few tens of milliseconds later were counted; this separates the thread from the time. Nothing is asserted; test-only.
- The VMM tripwire integration test now makes ten opens of nonexistent paths at growing delays (0 to 500 ms) right after `SetWatched`, and logs for each whether the kernel counted it as made by a watched process (`root_direct` and `submitted` deltas), with the thread id. The run on `e60c8f2` showed the pid present in `vmm_watched` before the first open yet that open not counted as watched, while opens two seconds later were; this shows how long after `SetWatched` opens start being counted. It asserts nothing, and waits a second afterwards so the first subtest has a fresh rate-limit window. Test-only; no product change.
- The VMM tripwire integration test now logs the contents of the kernel's `vmm_watched` map (and whether the test's own tgid is in `vmm_desc`) right after `SetWatched`, and again at a failed wait, together with the counters before the first subtest. The CI failures so far show the open hooks firing but the test process never counted as watched (`not_watched` rises with `open_entered`, `root_direct` does not), and this shows whether the pid is missing from the map, was removed, or went into a different map from the one the attached program reads. Test-only; no product change.
### Diagnostics: count every entry to a VMM syscall hook

- `vmm_stats` gains three counters: `open_entered` and `call_entered` (a syscall hook ran, for any process, counted before anything is checked) and `not_watched` (a hook ran and its caller is not, and does not descend from, a VMM). The last failed CI run showed `root_direct` equal to `fork_recorded` and `submitted` 0, so the open hooks never reached the watched check for the test process; the old counters cannot say whether the kernel did not run the hook or the hook ran and returned early. With these, a red run says which: `open_entered` 0 means the hook never ran, a large `open_entered` with `not_watched` close to it means it ran for everyone but the test process was not recognised. They change nothing the program reports, and cost one more per-CPU counter bump per hooked syscall. A new test (`TestVMMStatNamesMatchTheKernelEnum`) fails if the names Go reads and the C enum fall out of step, which the Linux-only build cannot check.

### Diagnostics: the VMM integration test lists every event when a wait runs out

- `diagnose` in `vmm_integration_bpf_test.go` now prints each event that arrived (time, call, pid, tgid, comm, path), up to the last 120, and the test's own tgid, instead of the last five. It is only for placing the intermittent CI failure; nothing the program does changes.

### Docs: doctor anchors

- The link checker no longer drops `<name>` from a heading inside a code span, so the two `#program-name-and-programs-detached` links in the doctor reference resolve (they match GitHub's anchor).

### Diagnostics: kernel-side counters for the VMM tripwire program

- `bpf/vmm.bpf.c` keeps eight per-CPU counters in a new `vmm_stats` map: calls found directly or through the parent walk, calls refused by the rate limit, ring-buffer reserve failures, opens reported with an empty path, and descendants recorded or not written to `vmm_desc`. They change nothing the program does. `TestKernelIntegrationVMMTripwires` logs them when it finishes and when a wait runs out, so the intermittent failure on the CI runner can be placed. They are not exposed anywhere else.

### Docs: README and console pages brought up to 0.2.0

- The README says 0.2.0 is the release, lists accounts under What's new and tags the new console and Netlink events 0.2.0. The console reference and tutorial list all 24 pages and say how to sign in with a name and password (the tutorial still said there was no username).

### Docs: first sign-in

- **The deploy tutorial has a First sign-in section.** It says there is no default username or password, where the admin key is (`/etc/shukra/env`, or `~/.shukra/api-key` after a source deploy), that the console is on loopback port 30970 (an SSH tunnel reaches it), and how to make the first admin. The README links to it.
- **The installer says what to do next.** `deploy/install.sh` (and so the source deploy and the tarball) and the `.deb`'s post-install step end with the console address and port, that there is no default login, where the admin key is, the `shukractl user add` command for the first admin, and the checks to run. `scripts/test-install.sh` checks it. Getting started links to the same section.

## 0.2.0

Notes: [v0.2.0](docs/releases/v0.2.0.md).

### Tests: the VMM tripwire test says what it saw when it fails

- `TestKernelIntegrationVMMTripwires` now logs the kernel, the vmm program's state and, when a wait for an event runs out, how many events arrived, of which kinds, the last few, and how many the reader dropped. It has failed intermittently on the CI runners without saying why. No change to the programs or to what the test checks.

### CI: always use the newest Go patch release

- The workflows asked for `1.27.x` and took whatever Go the runner image had cached (1.27.4), which carries GO-2026-7052 in the standard library's HTTP/2 client and failed `govulncheck`. They now set `check-latest: true`, so CI and release builds use the current 1.27 patch (1.27.5 fixes it).

### Console: two layout fixes

- **The Overview no longer scrolls sideways.** The soft glow behind the page heading drifts past the right edge of the window, which let the page scroll about 80 to 130 px to the side. The page now clips it.
- **The "New edges only" checkbox on the Map page sits beside its label.** It had picked up the text-field style and landed above the label.

### Daemon and console: user accounts

- **People sign in with a name and password; keys stay for tools.** Run the daemon with `-data-dir`, create the first admin with the admin key (`shukractl user add <name> --role admin`), then add people from the console's Users page or `shukractl user`. Roles are admin and read-only. There is no default account or password. Passwords use PBKDF2-HMAC-SHA256, failed sign-ins are rate limited, sessions last 12 hours (2 idle), and removing a user or changing a role or password ends their sessions at once. See [docs/users.md](docs/users.md).
### Console: user accounts

- **Sign in with a username and a password.** When the daemon has accounts, the sign-in screen asks for a username and password, with a quiet link to use an API token instead (and back). If there are no accounts yet it shows the token form and says how to create the first admin with `shukractl user add`. A rejected sign-in shows the daemon's own words, and too many tries says how long to wait.
- **"Need help signing in?"** A short fold-out under the form explains that there is no default admin password, where the daemon's API key comes from, and how to create the first admin. Sample-data builds show their published sample sign-in instead.
- **An account menu** replaces the bare sign-out icon. It shows who is signed in and their role, offers Change password (people only, not API keys) and Sign out, works with the keyboard, and Escape closes it. Sign out now also ends the session at the daemon.
- **A Users page for admins**, under Security (press g then y). List accounts with role, created, created by and last sign-in. Add a user, change a role, reset a password, or remove an account after a confirm step in the page. You cannot demote, remove or reset yourself there. Read-only callers see a plain "Admins only" notice and no menu entry.
- **When a session ends** you land on the sign-in screen with "Your session ended. Sign in again."

### Console: a new sign-in screen

- **A single centred sign-in, apple.com style.** One headline, a soft glow behind the mark, and a rounded API token field with a round arrow button inside it. The label floats up when you type. A rejected token is shown under the field and announced to screen readers, and the arrow stays off until there is something to send. Builds that show sample data say so here, and the screen says plainly that the token stays in the tab's memory and is never stored. Light and dark follow your theme, and the glow stops moving if you prefer reduced motion.
### Docs: a new README and landing page

- **The README and the GitHub Pages site are rewritten** in the same large-type, apple.com style as the console: one headline, three numbers, and a section per console page with fresh screenshots (light and dark). The site is dark by default, like the console, with a light toggle, and its content rises as you scroll unless you prefer reduced motion. The facts, requirements, limits, licence, price and support text are unchanged.

### Console: connection filters

- **A filter bar on the Connections page.** Chips for verdict (allowed, dropped, and would be blocked when a VM is in audit), direction (from the guest, to the guest), protocol and VM, next to the search box. A chip appears only when at least one event has that value, with a count. Values in one group are alternatives, and the groups and the search all have to hold. The page says how many events match and has a Clear filters button.
- **The filter is in the URL.** Copy the address to share a filtered view; it survives a reload.
- **Click a row for every field of that event.** A side panel lists each field the daemon sent for it. Escape closes it.
### Console: isolation preview

- **A read-only preview on the Isolate page.** Before you confirm, it lists the destinations the chosen VM talked to recently, split into "Would be cut" (not in the management allow list) and "Would keep working" (covered by it), grouped by address with event counts, ports and DNS or TLS names. It also says what isolation does to packets (every IPv4 and IPv6 packet is judged by the address on its other end; ARP and IPv6 neighbour discovery always pass; other protocols are dropped), shows the VM's tap and what happens when the daemon stops. It reads `/api/v1/security`, `/api/v1/events?vm=` and `/api/v1/vms` only, sends nothing, and leaves the confirm step and the disabled controls as they were.
- The preview is built from recent events, not a live packet capture, so a destination not seen recently is not listed. Events from host processes and the VMM's own connects are left out because isolation does not judge them. Matching is exact for IPv4, IPv6 and IPv4-mapped IPv6; a malformed address or prefix is treated as not covered.
### Console: compare two moments

- **A Compare page.** Pick a VM and two moments, A (default: an hour ago) and B (default: now), and see the numbers that moved most, ranked, each with its A value, B value, the change and a plain sentence. Reach it from Investigate, the search box, or `g` then `x`.
- **Only what the daemon stored.** Both moments come from `/api/v1/incident?at=`, which builds a verdict from stored snapshots (every 5 minutes, kept only when the daemon runs with a data directory, up to a 6 hour look-back). A moment with no stored data says so and nothing is compared. A number the verdict does not name at one moment shows as "new" or "gone", never as zero, because the daemon names it only above its own reporting level.
- **What is compared.** Preemption time, count and share, block p99 and requests, run-queue and KVM exit p99, retransmits and tap drops (read from the verdict's evidence lines), recorder events by kind, and detections. Changes rank by size relative to A; very small values are ignored, and the sentences are in `web/src/compare.ts` with tests.
### Console: dependency map

- **A Dependency map page** (Network menu, or `g` then `w`). Each VM is a node on the left, each network or site it reaches is a node on the right, and each observed connection is a curve between them. A thicker line means more often (log scale, so one busy edge does not flatten the rest). The layout is fixed by the data, so the same events draw the same picture on every refresh.
- **Grouped so it stays readable.** Addresses group by network (/24 for IPv4, /64 for IPv6), the same way baselines learn them; when the guest asked for a name (DNS or TLS server name) the edge goes to the site instead. At most 12 destination groups are drawn, new and dropped ones first, and the rest fold into one "+N more" node. Click a VM to focus it, or tick "New edges only".
- **New and dropped edges are marked in words.** NEW means the destination is not in that VM's learned baseline (only when the daemon has a baseline with something learned for it; otherwise nothing is called new). DROP means isolation dropped a connect attempt. Packets dropped on a VM's tap are a per-VM total, so they are shown on the VM and not on an edge.
- **The VMM is never shown as the guest.** Solid lines are the guest's own connections, seen on its tap with `guest_attributed` true. Dashed lines are the QEMU process's own connects, labelled as the VMM's, and they are never compared with the baseline.
- **A table of every edge** sits under the graph, for screen readers and for copying.
### Console: incident timeline

- **A new Incident timeline page** (Investigate group, `g t`). One lane per VM on a shared time axis, with a window picker (last 15 min, 1 h, 6 h, 24 h); choosing a smaller window is the zoom. A VM with nothing in the window keeps its lane and says so.
- **Every mark has a shape and a word**, so colour is never the only signal: detections (with their severity), OOM kills, reclaim stalls, isolations, releases, response actions, egress policy changes, baseline forgets and TCP retransmits. Marks that would overlap fold into one with a count. Choosing a mark shows the evidence behind it, with links to the VM page and the Flight recorder.
- **Built only from what the daemon returns:** the event log, detections, isolations, actions, the recorder, egress policy and the memory trace. Records with no usable time are counted and left out. The page says what it cannot show: policy keeps only the latest change per VM, packet drops have no time, and an OOM kill that is only a counter in the memory trace is named but not drawn.

### Console: pressure and who-hurt-whom

- **A pressure strip on every VM.** Three readings from numbers the daemon already measures: CPU wait (the share of the time its vCPUs wanted a host CPU and waited), I/O queue (the worst p99 time a block request waited) and memory (host reclaim stalls of the VMM process, or an OOM kill). Each has the measured value, a bar and a word (calm, some pressure, severe pressure), so colour is never the only signal. The strip is on each card of the Virtual machines page and on the VM page. A VM the daemon has not measured says "not measured" and shows no number. The cut-offs are rules of thumb (CPU wait 1% and 5%, I/O and memory 1 ms and 10 ms) and are written on the VM page.
- **A who-hurt-whom grid on the Contention page.** Rows are the VMs that lost CPU, columns are the VMs that took it, then the VM's own threads and host tasks. A darker cell is a bigger share of that row's lost CPU, each row adds up to 100%, and a VM name opens its page.

### Console: accessibility and polish

- The Overview gauge now sits beside a short note on how many programs are attached.
- The glow behind page headers fades out smoothly instead of ending in a hard edge.
- The appearance switch works with the arrow keys, Home and End, and only the chosen option is a tab stop.
- The search box and the shortcuts list keep keyboard focus inside them, and the search box announces how many results match.
- The Health banner, the Live feed state and status messages are announced to screen readers; the kind filters report whether they are on.
- Secondary and tertiary text, links and status labels are darker in the light theme and lighter in the dark theme, so all text meets 4.5:1 contrast.
- On narrow screens the menus fit the screen and scroll, long values wrap, and the shortcuts list no longer clips.

### Console: Health, Live feed and Baselines

The daemon already served `/api/v1/doctor`, `/api/v1/stream`, `/api/v1/baseline` and `/api/v1/export`, and the console used none of them. It does now.

- **Health.** The daemon's own checks, worst first, each with what is wrong and how to fix it, a banner for the worst status, a "Copy report" button for a ticket, and a "Download export" button. A status dot in the header shows the same worst status from any page.
- **Live feed.** Events as they are recorded, with pause (a count of what arrived meanwhile), search, a VM filter and kind chips. It reads the stream itself because a browser `EventSource` cannot send the API token, resumes from the last event it saw, and reconnects with a growing delay.
- **Baselines.** What each VM normally does: its learning state in words, what it has learned by kind, alerts today and suppressed. "Forget this baseline" is a two-step confirmation and says what happens next. A daemon with baselines off says so and how to turn them on.
- Shortcuts `g h`, `g l` and `g u`, and all three pages in the search palette.

### Console: smaller type and motion

- **Smaller, denser text.** Body 14px, card titles 18px, page titles about 26 to 38px, tighter cards and tables. The sizes are variables at the end of `styles.css`.
- **An orbit on the Overview.** The host as a ring, and each VM it watches as a dot orbiting it, named in a legend below. It is drawn from the live VM list, not a stock picture.
- **Graphics from real numbers.** Overview counts up to its values, and a ring gauge shows eBPF programs attached out of the total. A VM page shows its threads as one bar split by role.
- **Motion.** Cards rise in one after another, hover lifts, a slow glow drifts behind headers, and high-severity badges pulse. All of it stops under the OS reduced-motion setting.

### Console redesign

- **A new Shukra mark.** A ring that watches from outside around the workload it sees, as `web/public/shukra-mark.svg`; it replaces the borrowed Zyvor Z in the console header, the sign-in page, the tab icon and `site/favicon.svg`.
- **Dark is the default, with Light and System.** The header has a three-way appearance switch. System follows the OS and changes live when the OS does. The choice is applied before the first paint, so a reload no longer flashes the wrong theme.
- **Search and shortcuts.** Cmd/Ctrl+K or `/` opens a palette that finds pages, VMs and actions. `g` then a letter jumps to a page, `t` cycles the theme, `?` lists every shortcut. Shortcuts stay quiet while you type in a field.
- **A page per VM.** `#page=vm&name=...` gathers one VM's identity and threads, KVM, scheduler, block and host-memory numbers, the Explain findings, its detections and the last minute of the flight recorder, each linking to the full page. The Virtual machines cards open it.
- **Polish.** Visible focus rings, reduced-motion support, tabular numbers, a tighter Overview header and a scrolling header on a phone.

### Host network control-plane events

- **Link, address, route and neighbor changes are events.** The daemon listens to the kernel's routing Netlink groups and records `netlink_link`, `netlink_address`, `netlink_route`, `netlink_neighbor` and `netlink_error`, each `attribution: "host-netlink"`. A change on a VM's own tap names that VM; a host interface does not, and goes to the `_host` recorder. Naming the VM does not mean the guest made the change (`guest_attributed` stays false). They share the host-network share of the event list with `tcp_connect`. See [Netlink control-plane events](docs/netlink.md).
- **A change that can cut a VM off is a detection, with nothing to configure.** `tap-link-deleted`, `tap-link-down` and `tap-master-changed` are high; `tap-mtu-changed` and `tap-address-removed` are medium; they fire only for an interface the scan names as a VM tap. `default-route-removed` (high) and `neighbor-failed` (medium) fire for any interface. `netlink-overrun` (high) is a lost Netlink message. The first observation of a tap is not reported as an MTU or master change. A host interface going down is recorded and is not a detection. The detection keeps `host-netlink`. `-netlink-events=false` stops the events and these detections.
- **Link notifications still refresh tap discovery**, debounced by 50 ms, including when `-netlink-events=false` has turned the events off. The socket accepts kernel messages only (sender PID zero), uses a 1 MiB receive buffer, and reports `ENOBUFS` as `netlink_error`.
- Checked on the reference hypervisor (Linux 6.8): the classifier tests pass. A dummy interface that no VM owns produced `neighbor-failed` and, from a route in table 220, `default-route-removed`, both `host-netlink` and not guest-attributed. It did not raise a tap detection, and it did not change the host's real default route. The ten VMs and eight programs stayed attached.

## 0.1.0

### Guest traffic is TCX on Linux 6.6 and newer

- **There is no classic tc datapath.** The tap program attaches with TCX only. A kernel older than 6.6 keeps the host probes and reports `tap` detached (`TCX needs Linux 6.6 or newer`). That is a failed attach, not a supported mode. `shukractl doctor` says the same thing. See [guest traffic](docs/tap.md) and [v0.1.0](docs/releases/v0.1.0.md).
- **A new tap is attached from netlink**, then its saved egress policy is written before the daemon reports that tap as covered. The two-second scan remains the backstop. An enforcing VM with a live tap and no program raises `tap-uncovered`. `-quarantine-uncovered` is off by default.
- **The container command is the listen address.** The image entrypoint is `shukrad`. The default command listens on `127.0.0.1:30970`, so `docker run -p` does not publish the API until that command is replaced, with TLS or with `-allow-insecure-http` behind a TLS proxy. systemd on the hypervisor is still the install. See [Deploy a hypervisor](docs/tutorials/03-deploy.md#container).

### Release hardening

- **The unit listens on loopback.** Plain HTTP on any other address is refused unless `-allow-insecure-http` is set. `-no-auth` off loopback is refused even then. The console login is the API token only.
- **An audit write that fails after an isolation is visible.** The action is `executed_audit_degraded`, `shukra_audit_persist_failures_total` counts it, and `doctor` fails. Action lines and incident bundles are fsynced, including the parent directory.
- **Mutating calls record who asked** as a hashed key id (`admin:` or `readonly:` and six hex characters), plus an optional client label, the source address, the request id, the role and the operation. The key itself is not stored.
- **CI** runs the race detector, `go vet`, `staticcheck`, `govulncheck` at `v1.8.0`, short fuzz targets, coverage as an artifact, `npm audit`, and an arm64 job. Release artifacts can include a CycloneDX SBOM and, when `COSIGN_PRIVATE_KEY` is set, cosign signatures. `scripts/verify-release.sh` checks a downloaded directory.

### Memory pressure and block queue time

- **Direct reclaim and OOM kills are measured on the host.** The `mem` program times `mm_vmscan_direct_reclaim` in the VMM process and records `oom/mark_victim`. `shukractl trace memory` and `shukra_reclaim_*` / `shukra_oom_kills_total` are that. It is not the guest's own memory.
- **Block queue time is separate from device time.** `block_rq_insert` to `block_rq_issue` is queue time (`queueReadP99Ns`, `shukra_block_queue_seconds`). `block_rq_issue` to `block_rq_complete` is service time (the latency histogram). A completion with a non-zero status counts in `readErrors` / `writeErrors`.

### Build and tooling

- **Go 1.27.** `go.mod` and the three workflows build with Go 1.27 (from 1.25). No source change was needed; `go vet`, `go test ./...`, the linux builds and the tagged BPF type-check are clean.
- **Console dev tooling:** `vite` 7.3.5 and `vitest` 4.1.11, which clear every open Dependabot alert (all were in dev tooling, none in the built console or the Go binaries); `npm audit` reports none.
- **The live-guest test makes a real QEMU trip the wire.** It asks the disposable guest's own QEMU, over its own QMP socket, to open `/etc/shadow` (a read-only file node, removed straight after) and requires a critical `vmm-sensitive-open` detection naming that VM and attributed to the VMM, not the guest. Run on the reference hypervisor: 58 of 58 checks.

### Documentation refresh

- Every guide was re-checked against the code and rewritten where it had drifted: seven programs and 31 attach points (the architecture and README still said six), the persistence table for every file under `-data-dir`, the trust boundaries (what a guest or a taken-over VMM controls and how each table is bounded), a complete API and metrics reference, every `shukractl` command with real output, all 20 `doctor` checks with the condition that fires each, and the exceptions to "no payloads" named wherever it is claimed.
- **The product brochure is 22 pages** (from 16) and the social card says seven programs. New pages: what it costs (measured), which sites a VM talks to (DNS and TLS names), watching the VMM, where a VM may connect (egress policy), acting on a detection safely, and who can do what. Every count and claim has a row in the claims table, recounted from the code: 7 programs, 31 attach points, 16 console pages, 37 routes (8 that change state), 21 `shukractl` commands, 545 Go test functions, 56 console tests. `capture.sh` works again (the console keeps its token in memory, so it signs in through the form).
- Two new tutorials: [an egress policy, from learning to enforcing](docs/tutorials/10-egress-policy.md) and [watching the VMM itself](docs/tutorials/11-vmm-tripwires.md).

### Egress policy: which networks a VM may connect to

- **`shukractl policy`** turns a VM's learned baseline into a list of networks it may start connections to, tries it in **audit** mode (nothing is dropped; what would be is counted and reported), and only then **enforces** it. `learn` proposes a list and shows how it differs from what the VM has; `apply` puts a VM under one; `confirm` keeps an enforcing policy; `remove` lifts one. `GET /api/v1/policy`, `.../proposal`, and admin-only `apply`, `confirm` and `remove`. See [egress policy](docs/egress-policy.md).
- **Built so a wrong policy cannot quietly cut a VM off.** Audit needs nothing; enforcing needs the management allow list (which no policy can take away), a `-data-dir`, and either `--confirm <duration>`, after which the VM goes back to what it had unless a person confirms, or `--permanent`. The record is saved before the kernel is changed, a change that fails is put back, the kernel keeps enforcing without the daemon (a crash, a restart and a graceful stop all leave an enforcing tap enforcing), an unconfirmed policy reverts even if the daemon was down when its time ran out, and a tap enforcing a policy nobody recorded is an orphan that the doctor flags and `policy remove` puts right.
- **It judges what the guest starts, not what it answers:** a TCP SYN, and a UDP datagram that is not multicast and not an answer to one that came in. A server keeps working under enforcement; ICMP, established connections, multicast and broadcast are not judged.
- A connection outside a policy is a `guest_connect` or `guest_flow` with `policy: "audit"` or `"enforce"`, a low `egress-policy-audit` or medium `egress-policy-blocked` detection, and counters on `/metrics` (`shukra_egress_*`). Drops are Shukra's own, so the drops accounting does not blame someone else for them. Applying, confirming, reverting and removing raise `policy-*` detections.
- **The kernel side is one new pair of maps for the lists, one for counters and one flow table; the mode is the second byte of `tap_policy`'s value, which always had seven spare, so no existing map changed.** With no policy on a tap the program does one extra read and compare per packet: about 7 to 10 ns (a data segment 76 to 78 ns before, 86 to 87 ns after) on the reference host.
- **`scripts/test-tap-progrun.sh`** checks every rule of the policy packet by packet on a real kernel, with `BPF_PROG_TEST_RUN` on a private copy of the program (no namespace, veth or VM, safe on a production host); CI runs it first. Section 15 of the rig covers the daemon: audit, enforce, the floor, a server still working, the timer, `kill -9`, a lost record, and isolation together with a policy. The live-guest test puts an audit policy on a real KVM guest and takes it off again.
### VMM tripwires

- **A new `vmm` program** watches every QEMU process, and what it started (at any depth: descent is recorded at fork, so a shell that backgrounds a job and exits has not shaken it off), for the files it opens (`vmm_file_open`) and the calls a VMM never makes (`vmm_syscall`): `ptrace`, `process_vm_writev` and `readv`, `mount`, `unshare`, `setns`, `init_module`, `finit_module`, `kexec_load` and `kexec_file_load`. A steady-state VMM does none of them (ten QEMU processes made none in thirty seconds on the reference host), so any one is a detection, with nothing to configure: `vmm-sensitive-open` (critical), `vmm-syscall` (critical or high by call) and `vmm-flood` (a VMM that reports more than 300 calls a second). See [VMM tripwires](docs/vmm-tripwires.md).
- **What is sensitive is decided in the daemon, so it can change without a new program.** A built-in list (`/etc/shadow`, sudoers, ssh keys, `/proc/*/mem`, `/proc/kcore`, the docker and containerd sockets, `/etc/shukra` and `/var/lib/shukra`, k3s server files) and a `vmm:` section of the rules file to add `paths`, `ignore` some (a VM image under a directory the list names), narrow `syscalls`, set `severity` or drop the `defaults`. A path is cleaned before it is judged (`/etc/../etc//shadow`), and a relative one is resolved from `/proc` while the process is still there.
- **It is a tripwire and not a sandbox**, and the guide says where it stops: the path is read when the call starts, a symlink is not followed, a process that has exited leaves a relative path as given, a process already running before its VMM was seen is found only through three parents, and a VMM that does none of these is not seen.
- **Cost, measured on the reference host:** about 183 ns per open (the tracepoints fire for every process, so each first finds out whether the caller is a VMM or descends from one), plus a fork and an exit hook that keep the record of descent, 0.161% of one core in all at about 8,100 hits a second, inside the 0.2% the design allowed. It scales with the host's open rate: about 2% of a core at 100,000 a second. `shukrad -vmm-tripwires=false` does not load the program.
- The kernel program was mutation-checked (fifteen breakages of the C, each caught by `TestKernelIntegrationVMMTripwires`, which loads the real program and runs in CI and safely on a production host), and section 16 of the rig and the live-guest test cover the daemon and a real QEMU.

### The daemon's own cost on a busy host

Found by profiling the daemon on a production hypervisor (12 cores, 10 VMs, a k3s and Cilium node): it was using about **55% of a core** and 155 MB, nearly all of it garbage collection. It now uses **5 to 9% of a core** and about 88 MB, with the same output.

- **The flight recorder is a real ring.** Once a VM's ring was full, every event copied all 4096 events into a new slice, over a megabyte of pointers for the garbage collector to scan, per event. Adding an event to a full ring now allocates nothing (a test asserts it). Order, the time window, snapshots and the nil-when-empty contract are unchanged.
- **Scheduler counters of threads no VM owns are summed as they are read.** The sched maps hold every thread that has run on the host (about 64,000 on that node), and each 2-second refresh allocated a `Counters` for each of them only for `aggregate.group` to add them into the `_host` row. They are now added into one slot as they are read. A test feeds the same readings through both paths and checks that the scheduler rows and per-thread rows the API serves are identical.
- **The large maps are read in batches**, one system call for up to 2048 entries instead of two per entry (over 200,000 system calls per refresh on that node). A kernel or map that cannot batch falls back to the old walk.
- **`scripts/bench-tap.sh`** measures what the tap program costs per packet on the kernel it runs on, using `BPF_PROG_TEST_RUN` on a private copy that has its own maps and is attached to nothing, so it is safe on a production host. It takes two objects to show what a change costs. The measured cost of TLS server names is in [docs/tap.md](docs/tap.md#what-it-costs).

### TLS server names

- **`guest_tls` events:** the server name (SNI) in the TLS ClientHello a guest sends, seen on its tap, with the protocols it offered (`alpn`), the highest version (`tls_version`), a JA3 fingerprint (only when the whole hello was seen), `ech` when Encrypted Client Hello is in use, and `tls_truncated` when the hello did not fit the copy. IPv4 and IPv6. One event per connection, with its own budget of 100 a second per tap, so a guest cannot flood the ring or starve the connect events. It names a site even when DNS was not used, and a guest that reaches a resolver over HTTPS is still seen going there. See [TLS server names](docs/tap.md#tls-server-names).
- The tap program copies up to 1504 bytes of a TCP payload only when it starts a handshake record that carries a ClientHello (checked on several bytes, so encrypted data is not taken for one), and the daemon decodes it and throws the bytes away. `shukrad -tls-events=false` makes the program read no TCP payload at all; the switch is a pinned map that the daemon sets on every start. The README, SECURITY and architecture no longer say "no payloads" without naming this exception.
- **`tls:` rules** in the rules file (suffix, exact or contains, like `dns:`), which do not judge each other's names; learned baselines count a server name as the site it names; `shukractl watch` shows `sni=`; the console's Connections page has a table of them, searchable by name, protocol and fingerprint.
- New pinned maps `tap_tls` and `tls_cfg` and unpinned `tls_flows` and `tls_rate`; no existing map changed. A tap program from before this change still runs and just has no TLS names.

### API and CLI fixes found by auditing the docs against the code

- **Empty lists are `[]` in every API answer.** `isolations`, `detections`, the sched `threads`, the `security` board's `detections` and `allowList`, and the export's `vms`, `programs`, `kvm`, `sched`, `block`, `net` and `events` came back `null` when empty, against the rule the rest of the API keeps. A test now asks every route with nothing known and again with one silent VM, and fails on any `null`. `shukractl rules check --json` does the same for `ports`, `execAllow` and `thresholds`.
- **`shukractl recorder` and `security` escape the VM name** (and the recorder's window). A name with a space, `&` or `#` used to make a request the daemon refused with 400 or asked for a different VM.
- **`shukractl actions --all`** no longer says an action "releases itself at 0001-01-01" when it never had a release timer, and **`shukractl watch`** no longer prints `dst=<nil>` for an event that has no destination (every VMM tripwire event).
- **`shukractl doctor`** no longer tells an operator who turned a program off (`-vmm-tripwires=false`) to rebuild with BPF; it says it was turned off on purpose and which flag to remove.

### Responses: acting on a detection, safely

- A `responses:` section in the rules file lets a detection propose isolating a VM, which a person approves (`shukractl approve`, the Actions page), or, with `mode: enforce` and named rules only, do it on its own. Guardrails apply to every response: `never_isolate`, isolate must be enabled, an hourly cap on automatic isolations, a per-VM cooldown, proposal expiry and a timed `release_after` that survives a restart. `dry_run` tries one out and changes nothing. Off unless configured. See [responses](docs/responses.md).
- Every decision is an action with the incident bundle it was made on, recorded in `actions.jsonl` and announced as an `action-*` detection (so a webhook can page whoever must approve).
- `shukractl actions`, `approve`, `reject`; `GET /api/v1/actions`, approve and reject (admin key only) and `.../incident`; `shukra_actions*` series; a `responses` doctor check; an Actions page.

### Brochure refresh

- The product brochure is now **16 pages**. New pages cover the right-sizing advisor (what `shukractl advise` reads, the lower-bound and "neither" caveats, Intel-only exit names, advice and never an action) and learned baselines (the learning period, the three kinds of first sighting, how they are bounded against a guest, and forgetting). The hypervisor page gains a table of the **measured costs** that the docs publish (`drops`, `sched`), and the "what it reads" page says what a guest can and cannot do to a baseline.
- Numbers brought up to date with `main`: 14 console pages, 28 routes (three that change state), 17 `shukractl` commands, 366 Go tests and 45 console tests. The claims table has the new rows.
- The Right-size page is in the console screenshots (`capture.sh` now shoots it). README: the at-a-glance line and the brochure row.

### Learned baselines

- A `baselines:` section in the rules file turns on learning what is normal for each VM: the networks it talks to (/24, /64), the sites it looks up (registrable names) and the networks that connect in. After a per-VM learning period (24h by default, from the first time the VM is seen) the first sighting of anything new is reported once as `new-destination`, `new-dns-suffix` or `new-inbound-peer`, guest-attributed. Off unless the section is present. See [learned baselines](docs/baselines.md).
- Bounded against a guest: fixed-size sets, a daily cap on alerts per VM with a single `baseline-cap` detection, aging of unseen items.
- `shukractl baseline [<vm>] [--items] [--forget]`, `GET /api/v1/baseline`, `POST /api/v1/baseline/forget` (admin only, recorded as a detection), `shukra_baseline_*` series, a `baselines` doctor check, and `baselines.json` under `-data-dir`.

### Right-sizing advisor

- `shukractl advise` and `GET /api/v1/advice`: per VM the share of the window its vCPUs were halted, busy and preempted, and advice with evidence and confidence: `overprovisioned` (with a size that leaves twice the headroom it used), `starved` (reduce what it competes with before adding vCPUs), `nearly_idle`, `no_change`, `not_enough_data` and `idle_unavailable`. Idleness is halt time (a lower bound) and only named on Intel hosts; elsewhere nothing about over-provisioning is claimed.
- A **Right-size** page in the console.

### Product brochure, and a social image that can be regenerated

- **A 14-page product brochure** (`docs/sales/brochure/`, PDF and source): what Shukra is and where its programs attach, a slow VM followed from the first symptom (Explain, who took the CPU, a past time, lost traffic and isolation), what it reads and never does, the console, rules and state, deploy and testing, and a buying checklist. Built by `build.py` (standard library plus headless Chrome) with a claims-to-source table, so a number that is not in a source file does not ship.
- The console fixtures (`web/src/fixtures.ts`) now describe a host where all six programs are attached, with tap handshake outcomes, kernel drops, guest events, contention pairs, an isolation and four Explain findings, so the screenshots in the brochure and README show the product working. Fixture mode is still not live data, and every screenshot is captioned as such. `capture.sh` re-shoots the pages.
- **The social image is generated.** `docs/social/build-social-card.sh` renders `shukra-social-card.html` to a real 1600x900 PNG and writes `docs/shukra-social.png` and `web/public/og.png`, which stay byte-identical. The old file was a JPEG with a `.png` name and no source.
- README: badges, an at-a-glance line, a screenshot strip and a link to the brochure; the API table now lists `recorder`, `detections`, `security` and `export`.

### Noisy-neighbour map

- `shukractl trace contention` and `GET /api/v1/trace/contention`: who took whose vCPU time across VMs, how much of each VM's preemption one other VM accounts for, the VM's own threads and host tasks, and what each culprit VM was doing over the same window. A **Contention** page in the console.
- New Explain cause `noisy_neighbour` when one other VM accounts for at least half of a VM's preempted time. `cpu_preempted` stays beside it.
- No new Prometheus series: `shukra_sched_vcpu_preempted_by_seconds_total{by="vm:<name>"}` already carries the pairs.

### Explain a past time, and incident bundles

- With `-data-dir` the daemon stores a coarse snapshot every 5 minutes (`snapshots.jsonl`, read on demand, bounded by size). `shukractl explain <vm> --at TIME|-3h [--window 15m]` answers "why *was* it slow then" from the two snapshots around that time, says how coarse that is, and says why when nothing is stored (`no_history`) instead of guessing.
- `shukractl incident <vm> [--at ...] [--out FILE]` and `GET /api/v1/incident`: one bundle for a ticket (verdict, the window's detections, recorder events, isolate requests, allow list, programs). It holds nothing from the daemon's configuration except the allow list, and `--out` writes it with mode 0600.
- The Explain page has an **At** field and a **Download incident bundle** button.
- Fixed: a live Explain with no recorder events returned `"events": null` instead of `[]`.

### Events: a share for each kind

- The daemon's 2048-event list is no longer one oldest-first queue. Each kind of event has a share that a flood of another kind cannot take (guest 512, host network 512, and 256 each for notable, process, latency and other), so a guest's DNS name or an inbound connect is no longer evicted within minutes by a k3s node's connects or slow-block samples. A kind may still use every slot while nothing else wants them. See [architecture](docs/architecture.md#state-windows-and-history).

### Console: filtering the connection tables

- Host connections, guest connections and DNS names are newest first, show 50 rows with the total (`Host connections (247)`) and a "show 50 more" button, and can be narrowed by VM (or "host processes (no VM)") and by a search on address, port, name or kind. An empty result says whether it is the filter or nothing has happened.

### Console text and defaults

- The VM field on Explain, Flight recorder and Isolate opens on the first VM the daemon actually knows and suggests the others, instead of a fixture name (`payment-prod-03`) that does not exist on the host.
- The sign-in page names the daemon you are talking to, not `127.0.0.1:30970`.
- Text that had fallen behind the product: the Overview said network events stay on the QEMU process "until tap/TCX ships" and that guest tap flows are not measured; the Host connections banner said tap attribution is not attached; the Isolate page said isolate "would only record an audit row". The Overview now says a guest is not measured only when it has fetched the programs and the tap is off.
- Table titles no longer say "Ns" for durations that are shown with a unit (1.2 ms); the Scheduler and VMs heroes mention preemption and FluxVM.

### vCPU preemption: who took the CPU

- **The `sched` program now records preemption:** when a QEMU thread leaves a CPU while still runnable, who took the CPU is remembered, and the wait is charged when the thread runs again. Reported for vCPU threads only, by VM (`vm:<name>`) or host command name. See [vCPU preemption](docs/signals.md#vcpu-preemption).
- `trace sched` (`vcpuPreemptedNs`, `vcpuPreemptions`, `topPreemptors`), the Scheduler page, `shukra_sched_vcpu_preempted_seconds_total` and `shukra_sched_vcpu_preempted_by_seconds_total`.
- New Explain cause `cpu_preempted` (200 ms and 5% of the time the vCPUs wanted to run; 20% is high confidence), with the top preemptors as evidence.
- New threshold metric `vcpu_preempted_ms_per_sec`.
- The Explain `missing` list now says the guest's own steal counter is not read, and that the host's view is.
- Checked on a real 6.8 kernel with a test that pins two CPU-bound threads to one CPU (the victim is charged about half the run and the taker is named; a sleeping control is not charged; the test fails without the runnable check). Cost: about 490 ns per context switch with no VM watched, about 615 ns with ten watched, against about 435 ns before.

### FluxVM guests

- **All four backends are VMs.** QEMU, Cloud Hypervisor, Firecracker and `fluxvm-hypervisor` are named from `{state_dir}/vms.json` (`state_dir` in `/etc/fluxvm.toml`, otherwise `/var/lib/fluxvm`) and joined by pid. `runtime` is `fluxvm`. A QEMU pid already found is updated, not duplicated. Libvirt and plain QEMU that are not in the store are unchanged. See [FluxVM](docs/tap.md#fluxvm).
- **The default per-VM netns is traced.** Guest frames are attached on the host veth `vh` plus the first 8 hex digits of the VM id, not on `tap<8hex>` inside `eph-<8hex>`. Ingress is from the guest. NAT is POSTROUTING, so the event still shows the guest address. If FluxVM wrote `/run/fluxvm/ebpf/vms/<id>/iface`, that name is used instead (direct mode). A host-bridge tap keeps `tap_name`.
- **Host attribution stays `qemu-process`** for every backend. That string means the VMM's socket, not the guest.
- `cloud-hypervisor`, `firecracker`, `fluxvm-hypervisor` and `jailer` are allowed execs, so a boot is not an unexpected-exec detection. Kernel comm is 15 characters.
- User-mode NAT still has no host interface. `shukractl doctor` names it. The live guest script still boots with `"netns": false` on a shared bridge; the netns mapping is covered by the identity tests.

### Guest DNS names

- **`guest_dns` events:** the name a guest asked for in a plain DNS query over UDP port 53, with its type, IPv4 and IPv6. The tap program only recognises a query and copies its question; the daemon decodes it (lower-cased, sanitised, cut at 253 bytes). A repeat of a name and type is announced once a minute, at most 200 per tap per second on their own budget. See [DNS names](docs/tap.md#dns-names).
- **`dns:` detection rules** matching a name by `suffix`, `exact` or `contains`.
- **`shukrad -dns-events=false`** makes the program not read DNS at all. The switch is a pinned map that the daemon sets on every start.
- `shukractl watch` prints the name, and the console's Connections page lists the names a guest looked up.
- Not seen: answers, queries over TCP, DNS over TLS or HTTPS, a second question, compressed names.

### Drops and handshakes (#7, #8)

- **New `drops` program** (Linux 5.17+): what the kernel dropped on each VM tap, by the kernel's own reason and the function that freed the packet. Shukra's isolation drops are subtracted, so another program dropping a VM's traffic (a dataplane, Cilium, a `tc` filter) is named, and a guest that is not reading its NIC shows as `FULL_RING`. It reads the tracepoint record by field name, so it survives the layout change in Linux 6.9. See [Where packets die](docs/drops.md).
- **TCP handshake outcomes on the tap:** every outbound attempt is exactly one of accepted, refused, never answered or blocked, with retransmits and the handshake time (a histogram). The same for connections made *to* the guest.
- **`guest_inbound` events**, and `dir: out|in|any` on port rules. The default stays `out`, so existing rules mean what they did.
- New threshold metrics: `guest_drops_per_sec`, `guest_connect_refused_per_sec`, `guest_connect_timeouts_per_sec`, `guest_inbound_per_sec`.
- New Explain causes `guest_traffic_dropped`, `guest_not_reading_nic` and `guest_connects_failing`; new doctor checks `vm-drops-not-shukra`, `vm-nic-not-consumed` and `vm-connects-failing`.
- `GET /api/v1/trace/drops`, `shukractl trace drops`, a Drops page in the console, and the series `shukra_tap_kernel_drops_total`, `shukra_tap_connect_outcomes_total`, `shukra_tap_connect_attempts_total` and `shukra_tap_handshake_seconds`.
- Shukra's own drop count and the kernel's are both counted from when the daemon started, so isolation from before a restart no longer hides another program's drops.
- The tap program gained new pinned maps (`tap_outcomes`, `tap_handshake_hist`, `tap_timeouts`). No existing pinned map changed layout, so an upgrade keeps isolation in force.

### Live guest test and CI (#2, #5, #6)

- `scripts/test-live-guest.sh` boots two disposable guests with fluxvm, checks attributed events, packet counts equal to the kernel's, guests reaching each other, handshake outcomes and drops, and cleans up. The `Live guest (fluxvm)` workflow runs it on a runner with `/dev/kvm` and waits for the device to become writable.
- Empty lists are `[]`, never `null`, on every endpoint.
- `scripts/deploy-remote.sh` waits for the daemon to answer before it prints status.

### Foundations (#1, #3)

- **Durable isolation.** The tap program's links and maps are pinned in the bpf filesystem, so a crash, `kill -9`, restart or stop leaves an isolated VM isolated. `shukrad -detach-all` lifts it deliberately.
- **Guest UDP:** one event per new flow, none for multicast, IPv4 and IPv6, with `proto` on port rules.
- **`shukractl doctor`** and `GET /api/v1/doctor`: what needs attention, worst first, each with a fix. It names a VM whose tap it cannot see (user-mode networking, or a tap in another network namespace).
- **Windowed Explain:** the last minute by default, `--window` up to five minutes, or the lifetime.
- Detections, isolations and the flight recorder survive a restart with `-data-dir`.

### Documentation, third pass

- New: [investigate after the fact](docs/tutorials/09-after-the-fact.md), a walkthrough of `explain --at`, `trace contention` and `incident` with real output from a hypervisor and what each cannot tell you.
- Updated for what merged since the last pass: the console tests (what they pin and why), a checklist for a new view (API route, CLI, console page), a pull-request policy (one feature each, based on `main`, never stacked, with the reason), the `no_history`, `unknown_vm` and `not_measured` causes in tutorial 4, `snapshots.jsonl` in tutorials 1 and 3, the event-list shares in `signals.md`, and the README's endpoint table.

### Documentation (#4 and the passes since)

- New: [API reference](docs/api.md), [architecture](docs/architecture.md), [testing](docs/testing.md), [development](docs/development.md), [Where packets die](docs/drops.md) and tutorial 08, [Find out why traffic is lost](docs/tutorials/08-lost-traffic.md).
- Rewritten: the README and [SECURITY](SECURITY.md); updated: signals, attribution, tap, shukractl and tutorials 01 to 06.
- New: [doctor](docs/doctor.md), every check with its status, when it fires and what to do; the "Extending what is there" checklists and the kernel-verifier lessons in [development](docs/development.md); [testing](docs/testing.md) now covers the kernel preemption test, how to compare a program's cost before and after, and what the live guest test asserts.
- Updated for DNS names, vCPU preemption and FluxVM: architecture (the DNS ring and its switch, the pinned and unpinned tap maps, the preemption tables), tap, SECURITY (the FluxVM files that are read, and that host process names now appear in the API), tutorials 01 to 06 (the `-dns-events` flag, the tap program's pins, other daemon options in `SHUKRA_EXTRA_ARGS`, the console pages, the recorder's kinds).
- Fixed stale text in the product itself: `shukractl` help still described `trace list` without `drops` and `vms` as QEMU-only, and three console navigation blurbs said enforcement "is not attached in this build" and detections were "userspace only".
- Corrected: the exit codes of `isolate` and `release` (0 even when refused: read `applied`), and the claim about KVM coverage (verified on Intel x86 hardware, not AMD or arm64).
