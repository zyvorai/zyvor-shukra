<div align="center">

<img src="web/public/shukra-mark.svg" width="72" height="72" alt="">

# Shukra

### Every VM, from outside.

**No agent in the guest.**

eBPF-powered runtime intelligence and security for KVM. Shukra watches every QEMU/KVM workload from the hypervisor, and says what it knows, how it knows it, and what it cannot see.

[**Get started**](#quickstart) &nbsp;·&nbsp; [Tutorials](docs/tutorials/README.md) &nbsp;·&nbsp; [API](docs/api.md) &nbsp;·&nbsp; [All docs](docs/index.md) &nbsp;·&nbsp; [Changelog](CHANGELOG.md) &nbsp;·&nbsp; [Brochure (PDF)](docs/sales/brochure/Zyvor-Shukra-Product-Brochure.pdf)

<br>

<picture>
  <source media="(prefers-color-scheme: light)" srcset="site/img/overview-light.jpg">
  <img src="site/img/overview-dark.jpg" alt="The Shukra console overview: an orbit graphic, program health and the three virtual machines.">
</picture>

<sub>The console, with sample data (fixture mode). Illustrative, not a live host.</sub>

<br>

<table>
<tr>
<td align="center" width="33%"><h2>8</h2>eBPF programs</td>
<td align="center" width="33%"><h2>35</h2>kernel attach points</td>
<td align="center" width="33%"><h2>0</h2>agents in the guest</td>
</tr>
</table>

[![CI](https://img.shields.io/github/actions/workflow/status/zyvorai/zyvor-shukra/ci.yml?branch=main&style=flat-square&labelColor=1d1d1f&label=CI)](https://github.com/zyvorai/zyvor-shukra/actions/workflows/ci.yml)
[![License: Zyvor Production Licence v2.0](https://img.shields.io/badge/License-Zyvor_Production_Licence_v2.0-1d1d1f.svg?style=flat-square)](LICENSE)
[![Go 1.27+](https://img.shields.io/badge/go-1.27%2B-0071e3?style=flat-square&labelColor=1d1d1f)](#requirements)
[![Linux 6.6+ for the tap](https://img.shields.io/badge/linux-6.6%2B%20for%20the%20tap-0071e3?style=flat-square&labelColor=1d1d1f)](#requirements)
[![x86_64 and arm64](https://img.shields.io/badge/arch-x86__64%20%C2%B7%20arm64-0071e3?style=flat-square&labelColor=1d1d1f)](#requirements)

</div>

---

## Observe. Protect. Explain.

<table>
<tr>
<td valign="top" width="33%">

**Explain**

Why is this VM slow? Ranked host-side causes over the last minute, each with its evidence and a list of what Shukra cannot see. And why *was* it slow at 03:12? Ask for a past time.

</td>
<td valign="top" width="33%">

**Observe**

Who took whose CPU, what a guest connects to on its own tap, where packets died, and what a QEMU process opened. All from the hypervisor.

</td>
<td valign="top" width="33%">

**Protect**

Learn what a VM may connect to, audit it, then enforce. Isolate a VM on approval. Nothing acts unless you turn it on.

</td>
</tr>
</table>

---

## See it

<table>
<tr>
<td width="50%"><picture>
  <source media="(prefers-color-scheme: light)" srcset="site/img/explain-light.jpg">
  <img src="site/img/explain-dark.jpg" alt="The Explain page: ranked host-side causes for a slow virtual machine, each with its evidence.">
</picture><br><sub><b>Explain.</b> Ranked causes, with evidence.</sub></td>
<td width="50%"><picture>
  <source media="(prefers-color-scheme: light)" srcset="site/img/contention-light.jpg">
  <img src="site/img/contention-dark.jpg" alt="The Contention page: a grid of which virtual machine took how much of whose CPU.">
</picture><br><sub><b>Contention.</b> Who took whose CPU.</sub></td>
</tr>
<tr>
<td width="50%"><picture>
  <source media="(prefers-color-scheme: light)" srcset="site/img/timeline-light.jpg">
  <img src="site/img/timeline-dark.jpg" alt="The incident timeline: one lane per virtual machine with marks for detections, OOM kills and retransmits.">
</picture><br><sub><b>Timeline.</b> What happened, and when.</sub></td>
<td width="50%"><picture>
  <source media="(prefers-color-scheme: light)" srcset="site/img/map-light.jpg">
  <img src="site/img/map-dark.jpg" alt="The dependency map: virtual machines on the left, the networks they reach on the right, with new and dropped connections marked.">
</picture><br><sub><b>Map.</b> Who connects to what. Dashed lines are the QEMU process's own connects, never the guest's.</sub></td>
</tr>
</table>

<sub>Every screenshot is the console in fixture mode (`web/src/fixtures.ts`), not a live host. The [brochure](docs/sales/brochure/Zyvor-Shukra-Product-Brochure.pdf) walks a slow VM, a noisy neighbour, a past incident and lost traffic from start to finish. Prefer the web? [The Shukra site](https://zyvorai.github.io/zyvor-shukra/).</sub>

---

## What's new

| | |
|---|---|
| **People sign in with a name and a password** (0.2.0) | Run the daemon with `-data-dir`, create the first admin with `shukractl user add <name> --role admin`, and add people from the console's Users page. Two roles, admin and read-only; the API keys stay for tools. There is no default account or password ([First sign-in](docs/tutorials/03-deploy.md#first-sign-in), [Users](docs/users.md)). |
| **A new console** (0.2.0) | Dark by default, with light and system themes, a command palette (⌘K) and keyboard shortcuts. A page per VM with a pressure strip (CPU wait, I/O queue, memory), a who-hurt-whom CPU grid, an incident timeline, a dependency map, a Compare page for two moments, a read-only isolation preview, and filters on the Connections page. |
| **Host network control-plane events** (0.2.0) | Link, address, route and neighbor changes from Netlink become events; a change that can cut a VM off (tap deleted or down, default route removed) is a detection with nothing to configure. |
| **Egress policy** (0.1.0) | `shukractl policy` learns which networks a VM connects to, audits the list first, and enforces only with a management allow list and a confirm timer or `--permanent`. |
| **VMM tripwires** (0.1.0) | The `vmm` program flags a QEMU process, or anything it started, opening sensitive files or making calls a VMM never makes. |
| **TLS server names** (0.1.0) | `guest_tls` events: the SNI, ALPN, version and JA3 of each ClientHello a guest sends, seen on its tap; `-tls-events=false` turns it off. |
| **Memory pressure and block queue time** (0.1.0) | Direct reclaim stalls and OOM kills of the VMM process; block queue time measured separately from device service time. |
| **A lighter daemon** (0.1.0) | On a 12-core, 10-VM production node: from about 55% of a core and 155 MB to 5 to 9% and about 88 MB, with the same output. |

Full history: [CHANGELOG.md](CHANGELOG.md).

---

## Why Shukra

| When this happens… | Shukra gives you… |
|---|---|
| A VM is slow and the guest's own tools see nothing wrong | `shukractl explain <vm>`: ranked host-side causes over the last minute, with evidence and a list of what Shukra cannot see |
| It *was* slow at 03:12, and nobody was looking | `explain --at` for a past time, and `shukractl incident` writes a bundle for the ticket |
| One VM is eating its neighbours' CPU | vCPU preemption and contention: who took whose CPU, plus right-sizing advice that never resizes anything |
| A connection fails and you can't log into the guest | The VM's own tap: connects, DNS names, TLS server names, what became of each handshake, and kernel drop reasons |
| A compromised VMM is your worst case | VMM tripwires on every QEMU process with nothing to configure, and `shukractl isolate` on approval |
| Installing agents in customer VMs is not an option | No agent in the guest: everything is traced on the hypervisor and joined to the QEMU process |

---

## What Shukra does

The daemon attaches kernel traces, joins them to the QEMU process, and gives an operator a console and a CLI that say what they know, how they know it, and what they cannot see.

- **Explain.** Ranks the host-side causes of a slow VM, answers for a past time, and writes an incident bundle for a ticket. [Features](docs/features.md) · [After the fact](docs/tutorials/09-after-the-fact.md)
- **Noisy neighbours and right-sizing.** Says who took whose CPU across VMs, and advises whether each VM is the right size. Advice is for a person; it never resizes anything. [Contention](docs/signals.md#vcpu-preemption) · [Right-sizing](docs/signals.md#right-sizing)
- **Guest traffic.** Sees what a guest sends on its own tap: connects, DNS query names, the server name in each TLS ClientHello, and what became of every TCP handshake. [Guest traffic and isolation](docs/tap.md)
- **Where packets die.** Counts what the kernel dropped on each VM tap, by the kernel's own reason, and records host link, address, route and neighbor changes. [Drops](docs/drops.md) · [Netlink](docs/netlink.md)
- **VMM tripwires.** Watches every QEMU process, and what it started, for files it should never open and calls it should never make. Nothing to configure. [VMM tripwires](docs/vmm-tripwires.md)
- **Guarded response.** Learns what a VM may connect to and audits it before it enforces, isolates a VM on approval, and audits Shukra itself with `shukractl doctor`. [Egress policy](docs/egress-policy.md) · [Responses](docs/responses.md) · [Doctor](docs/doctor.md)

---

<a id="architecture"></a>

## How it fits together

![eBPF on the hypervisor, guests untouched](docs/ux/readme-how-it-works.jpg)

```text
┌──────────────────── hypervisor ────────────────────┐
│  VMM processes                 (guests untouched)  │
│      ▲ tap or host veth vh*                        │
│  kvm / sched / block / net / drops / vmm / tap     │  eBPF, CO-RE, maps + small rings
│              │                                     │
│           shukrad                                  │  identity, sampler, rules, responses, state, API
│         :30970 API                                 │
└──────────────┬─────────────────────────────────────┘
               │ bearer
       ┌───────┴────────┐
   shukractl         console
```

How identity, the tap program, history windows and detection fit together is in [architecture](docs/architecture.md); the short version is in [Architecture at a glance](docs/architecture-at-a-glance.md).

| | |
|---|---|
| Daemon | `shukrad`: privileged, attaches traces, serves the API and console |
| CLI | `shukractl`: talks to the API only, never loads BPF |
| Console | `http://<hypervisor>:30970` |
| Module | `github.com/zyvorai/shukra` |
| License | [Zyvor Production Licence v2.0](LICENSE) (30-day trial on request; production and any other use needs a paid Order) |

---

<a id="quick-start"></a>

## Quickstart

Go 1.27+ and Node 22 for the console.

```bash
make build
make web
./bin/shukrad -listen 127.0.0.1:30970 -web web/dist
./bin/shukractl status
```

If `SHUKRA_API_KEY` is unset, the daemon uses the dev token `shukra` and says so on stderr. Open `http://127.0.0.1:30970` and sign in with that token. On a Mac, or any host without BTF, programs stay detached; VM discovery from `/proc` still works. To attach traces you need Linux, clang, bpftool and kernel BTF: see [Attach traces](docs/tutorials/02-attach-traces.md).

Shukra is a systemd unit on the hypervisor, not a Helm chart: eBPF has to run where the VMs run. Deploy with `./scripts/deploy-remote.sh 10.0.1.5 sus`; there is no default username or password, and [First sign-in](docs/tutorials/03-deploy.md#first-sign-in) says where the key is and how to make the first admin. The walkthrough, the operator loop, rules and flags are in [Getting started](docs/getting-started.md).

## Requirements

| To get | You need |
|---|---|
| The daemon, CLI and API | Go 1.27+ to build (or a release tarball or `.deb`). Runs anywhere; programs are detached without BPF |
| The console | Node 22 to build it |
| `kvm`, `sched`, `block`, `net`, `vmm` | Linux with kernel BTF (`/sys/kernel/btf/vmlinux`), and `CAP_BPF` (5.8+) |
| `drops` | Linux 5.17+ (a drop reason on `kfree_skb`) |
| `tap`, guest traffic, egress policy and isolation | Linux 6.6+ (TCX), and `CAP_NET_ADMIN` |
| libvirt VMs' taps | `CAP_SYS_PTRACE` and `CAP_DAC_READ_SEARCH` |
| Building the programs | Linux with `clang` and `bpftool` |

A program the kernel cannot support reports itself `detached` with the reason, and the others still run. See [architecture](docs/architecture.md#kernel-requirements).

---

<a id="what-it-answers"></a>

## What it answers

| The question | Ask | Guide |
|---|---|---|
| Why is this VM slow right now? | `shukractl explain <vm>`: ranked host-side causes over the last minute, with evidence and a list of what Shukra cannot see | [Tutorial 4](docs/tutorials/04-shukractl.md) |
| Why *was* it slow at 03:12, hours ago? | `shukractl explain <vm> --at 2026-09-20T03:12:00Z`, and `shukractl incident <vm> --at -3h --out bundle.json` | [Tutorial 9](docs/tutorials/09-after-the-fact.md) |
| Which VM is the noisy neighbour? | `trace contention`, and `explain` (`noisy_neighbour`, `cpu_preempted`) | [Signals](docs/signals.md#vcpu-preemption) |
| Did the connection get an answer? | `trace tap`: accepted, refused, never answered or blocked, with the handshake time | [Lost traffic](docs/tutorials/08-lost-traffic.md) |
| Can I cut a compromised VM off without touching it? | `shukractl isolate <vm>` | [Guest traffic and isolation](docs/tap.md#isolate) |
| Is Shukra itself set up safely? | `shukractl doctor`: exposure, what is attached, what it cannot see, each with a fix | [Doctor](docs/doctor.md) |

All fifteen questions, with what to run for each: [What it answers](docs/what-it-answers.md).

<a id="what-it-does-not-do"></a>

## What it does not do

Read this before you trust it with anything.

- **Host TCP is QEMU's, not the guest's.** `tcp_v4_connect` and `tcp_v6_connect` events are `attribution: "qemu-process"` and `guest_attributed: false`. Only events seen on a VM's tap are `guest_attributed: true`. See [attribution](docs/attribution.md).
- **No agent, and no application data, with these exceptions.** Shukra never runs inside a guest and never reads what a guest says to the world. It reads four things beyond headers, and each has a switch: the name in a plain DNS query over UDP port 53 (`-dns-events=false`), the first segment of a TLS ClientHello (`-tls-events=false`), the names of the files a QEMU process opens, never their contents (`-vmm-tripwires=false`), and process names (`comm`).
- **Isolation is real, and conditional.** It really drops the VM's tap traffic, but only with an explicit management allow list (`-isolate-allow`), and only on Linux 6.6 or newer (TCX). Without an allow list it is refused.
- **Nothing acts unless you turn it on.** Responses, egress policy and baselines are off until you configure or apply them. A response can only isolate a VM, and by default it only proposes.
- **A VM Shukra cannot see says so.** User-mode networking has no tap, and `shukractl doctor` names it. **Percentiles can read up to 2x high**, because they come from log2 buckets.

The full list, with every caveat and what is not built yet: [What it does not do](docs/what-it-does-not-do.md).

## Go deeper

- <a id="the-programs"></a>**The programs:** eight programs and their 35 attach points, and what each records — [docs/programs.md](docs/programs.md).
- <a id="features"></a>**Features:** every capability in one page — [docs/features.md](docs/features.md).
- <a id="deploy-a-hypervisor"></a><a id="operator-loop"></a>**Deploy and the operator loop:** [docs/getting-started.md](docs/getting-started.md).
- <a id="detection-rules"></a>**Detection rules:** one YAML file, validated with `shukractl rules check` — [docs/detection-rules.md](docs/detection-rules.md).
- <a id="console"></a>**Console:** the pages and how they are grouped — [docs/console.md](docs/console.md).
- <a id="monitor-the-daemon"></a><a id="daemon-flags"></a><a id="keep-state-across-restarts"></a>**Monitoring, daemon flags and state:** [docs/monitoring.md](docs/monitoring.md).
- <a id="what-it-costs"></a>**What it costs:** measured figures with their sources — [docs/cost.md](docs/cost.md).
- <a id="development"></a><a id="continuous-integration"></a><a id="fixture-mode"></a><a id="brochure-and-social-image"></a>**Development:** `make` targets, which tests are safe on a live hypervisor (never `make test-tap` on one already running Shukra), CI, fixture mode and the brochure — [docs/build-and-test.md](docs/build-and-test.md) and [docs/development.md](docs/development.md).

<a id="documentation"></a>

## Documentation

| Start here | |
|---|---|
| [Run it locally](docs/tutorials/01-run-locally.md) | Build, token, console, fixture mode |
| [Deploy a hypervisor](docs/tutorials/03-deploy.md) | `deploy-remote.sh`, systemd, capabilities, TLS, packages |
| [Operator CLI](docs/tutorials/04-shukractl.md) | status, traces, explain, recorder, isolate |
| [Detection rules](docs/tutorials/06-watchlist.md) | Destinations, ports, thresholds, suppression |
| [API](docs/api.md) · [shukractl](docs/shukractl.md) | Every route, parameter and field; commands and exit codes |
| [Guest traffic and isolation](docs/tap.md) | The tap program, handshakes, DNS and TLS names, isolate, durability, FluxVM |
| [Security](SECURITY.md) | What it reads, what it can do, what a hostile guest can do to it |
| [Product brochure](docs/sales/brochure/Zyvor-Shukra-Product-Brochure.pdf) | Twenty-two pages for a buyer, with a [source and claims table](docs/sales/brochure/README.md) |

Every tutorial and reference page is listed in [docs/index.md](docs/index.md).

---

## Maturity

Shukra **0.2.0** is tagged; [CHANGELOG.md](CHANGELOG.md) lists what has merged to `main` since, and [docs/releases/v0.2.0.md](docs/releases/v0.2.0.md) describes the release ([0.1.0](docs/releases/v0.1.0.md) before it). Responses, egress policy and baselines are off until you configure or apply them, guest traffic and isolation need Linux 6.6+ (TCX), and every limit is listed in [What it does not do](docs/what-it-does-not-do.md).

---

## Part of the Zyvor stack

| Product | Role next to Shukra |
|---|---|
| **Shukra** | eBPF runtime intelligence and security for KVM hypervisors, no agent in the guest |
| **[FluxVM](https://github.com/zyvorai/zyvor-fluxvm)** | Shukra names FluxVM guests (QEMU, Cloud Hypervisor, Firecracker) from FluxVM's `vms.json` and traces their traffic on the host veth ([FluxVM](docs/tap.md#fluxvm)) |
| **[GuestKit](https://github.com/zyvorai/zyvor-guestkit)** | Pairs with Shukra when you do want to look inside a guest: in-guest agent and offline inspection |
| **[Netra](https://github.com/zyvorai/zyvor-netra)** | Pairs with Shukra for CNI-independent eBPF network observability on Kubernetes nodes |

→ [zyvor.dev](https://zyvor.dev)

---

## Support

A 30-day trial is available on request from sales@zyvor.dev (a paid evaluation Order at no charge); production and any other use needs a paid Order under the Zyvor Production Licence v2.0. If it helps you, you can donate any amount you like: <https://rzp.io/rzp/utwdYh3>. A donation is voluntary and supports development and maintenance. It is not a purchase: it buys no support, SLA, features, priority or license, and it is not tax-deductible (Zyvor AI Labs Private Limited is a company, not a charity). Support contracts are separate: [sales@zyvor.dev](mailto:sales@zyvor.dev).

---

## License

**Free, with no order** ([Shukra Free Use Addendum](FREE-USE-ADDENDUM.md)): evaluate on any number of nodes for 60 days (no production use), or run up to 3 nodes, production included. This applies where other text here says a paid order is needed.

Shukra is source-available under the **[Zyvor Production Licence v2.0](LICENSE)** (SPDX `LicenseRef-Zyvor-Production-2.0`; see [NOTICE](NOTICE)). A 30-day trial is available on request from [sales@zyvor.dev](mailto:sales@zyvor.dev) (a paid evaluation Order at no charge); production and any other use needs a paid Order under the Zyvor Production Licence v2.0 ([zyvor.dev/buy](https://zyvor.dev/buy)). Copyright 2026 Zyvor.

**Price:** INR 25,499 per node per year incl. 18% GST in India; US$257 per node per year excl. tax elsewhere. Buy: [zyvor.dev/buy](https://zyvor.dev/buy). Orders of USD 5,000 or more and quotes are invoiced in USD through Skydo.

**Zyvor Enterprise** adds what production teams ask for: supported releases, deployment and upgrade guidance, priority incident triage, a named technical contact and 24x7 critical intake. Plans and terms: [docs/SUBSCRIPTION-MODEL.md](docs/SUBSCRIPTION-MODEL.md) · [Pricing](https://zyvor.dev/pricing?utm_source=github&utm_medium=shukra&utm_campaign=readme_license) · [sales@zyvor.dev](mailto:sales@zyvor.dev).

What Shukra reads, what it can do, and what a hostile guest can do to it: [SECURITY.md](SECURITY.md).

---

<div align="center">

### See inside every VM without touching one

[![Book a demo](https://img.shields.io/badge/Book_a_demo-0071e3?style=for-the-badge)](https://zyvor.dev/schedule?utm_source=github&utm_medium=shukra&utm_campaign=readme_footer)
[![30-day PoC](https://img.shields.io/badge/Start_a_30--day_PoC-000000?style=for-the-badge)](https://zyvor.dev/poc?utm_source=github&utm_medium=shukra&utm_campaign=readme_footer)
[![Pricing](https://img.shields.io/badge/Pricing-1d1d1f?style=for-the-badge)](https://zyvor.dev/pricing?utm_source=github&utm_medium=shukra&utm_campaign=readme_footer)
[![Contact sales](https://img.shields.io/badge/Contact_sales-ff9f0a?style=for-the-badge)](mailto:sales@zyvor.dev?subject=Shukra)
[![Star on GitHub](https://img.shields.io/github/stars/zyvorai/zyvor-shukra?style=for-the-badge&logo=github&label=Star&color=2997ff)](https://github.com/zyvorai/zyvor-shukra)

</div>
