<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/social/shukra-banner-dark.png">
  <img src="docs/social/shukra-banner-light.png" width="840" alt="Shukra: every VM, from outside. eBPF runtime intelligence and security for KVM.">
</picture>

[![CI](https://github.com/zyvorai/zyvor-shukra/actions/workflows/ci.yml/badge.svg)](https://github.com/zyvorai/zyvor-shukra/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/zyvorai/zyvor-shukra?label=release&color=0071e3)](https://github.com/zyvorai/zyvor-shukra/releases)
[![License: Zyvor Production Licence v2.0](https://img.shields.io/badge/license-Zyvor_Production_Licence_v2.0-0071e3)](LICENSE)

[Quickstart](#quickstart) &nbsp;·&nbsp; [Documentation](docs/index.md) &nbsp;·&nbsp; [Site](https://zyvorai.github.io/zyvor-shukra/) &nbsp;·&nbsp; [Changelog](CHANGELOG.md)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/img/overview-dark.jpg">
  <img src="site/img/overview-light.jpg" alt="The Shukra console overview: an orbit graphic, program health and three virtual machines.">
</picture>

<sub>The console with sample data (fixture mode), not a live host.</sub>

<a id="quick-start"></a>
<a id="requirements"></a>

## Quickstart

Go 1.27+, and Node 22 for the console.

```bash
git clone https://github.com/zyvorai/zyvor-shukra.git
cd zyvor-shukra
make build
make web
./bin/shukrad -listen 127.0.0.1:30970 -web web/dist
```

Then, in a second terminal:

```bash
SHUKRA_API_KEY=shukra ./bin/shukractl status
```

If `SHUKRA_API_KEY` is unset, the daemon uses the well-known dev token `shukra` and says so on stderr. Open `http://127.0.0.1:30970` and sign in with that token. On a Mac, or any host without BTF, programs stay detached. To [attach traces](docs/tutorials/02-attach-traces.md) you need Linux, clang, bpftool and kernel BTF; guest traffic, egress policy and isolation need Linux 6.6+ (TCX). Every [kernel requirement](docs/architecture.md#kernel-requirements) is listed.

<a id="deploy-a-hypervisor"></a>
<a id="operator-loop"></a>

**On a hypervisor,** Shukra is a systemd unit, because eBPF has to run where the VMs run. There is no default username or password: [First sign-in](docs/tutorials/03-deploy.md#first-sign-in) says where the key is and how to make the first admin. See [Deploy a hypervisor](docs/tutorials/03-deploy.md) and [Getting started](docs/getting-started.md).

<a id="what-it-answers"></a>
<a id="features"></a>

## What you get

| The question | Ask |
|---|---|
| **Why is this VM slow?** | `shukractl explain <vm>`: ranked host-side causes over the last minute, with evidence and a list of what Shukra cannot see. [Features](docs/features.md) |
| **Why was it slow hours ago?** | `shukractl explain <vm> --at -3h`, and `shukractl incident` writes a bundle for the ticket. [After the fact](docs/tutorials/09-after-the-fact.md) |
| **Which VM is the noisy neighbour?** | Who took whose CPU across VMs, plus right-sizing advice that never resizes anything. [Contention](docs/signals.md#vcpu-preemption) |
| **Did the connection get an answer?** | The VM's own tap: connects, DNS names, TLS server names, handshake outcomes and kernel drop reasons. [Lost traffic](docs/tutorials/08-lost-traffic.md) |
| **Is the VMM doing something it should not?** | Tripwires on every QEMU process for files it should never open and calls it should never make. [VMM tripwires](docs/vmm-tripwires.md) |
| **Can I cut a VM off?** | `shukractl isolate <vm>` on approval, and egress policy that audits before it enforces. [Guest traffic and isolation](docs/tap.md#isolate) |
| **Is Shukra itself set up safely?** | `shukractl doctor`: exposure, what is attached and what it cannot see, each with a fix. [Doctor](docs/doctor.md) |

All the questions, with what to run: [What it answers](docs/what-it-answers.md).

<a id="what-it-does-not-do"></a>

## Limits

Read this before you trust it with anything.

- **Host TCP is QEMU's, not the guest's.** Only events seen on a VM's tap are attributed to the guest.
- **No agent, and no application data, with these exceptions.** Shukra reads four things beyond headers, and each has a switch: the name in a plain DNS query over UDP port 53 (`-dns-events=false`), the first segment of a TLS ClientHello (`-tls-events=false`), the names of the files a QEMU process opens, never their contents (`-vmm-tripwires=false`), and process names (`comm`).
- **Isolation needs an allow list and Linux 6.6+.** Without `-isolate-allow` it is refused.
- **Nothing acts unless you turn it on.** Responses, egress policy and baselines are off until you configure or apply them.

The full list, with every caveat: [What it does not do](docs/what-it-does-not-do.md).

<a id="architecture"></a>

## How it works

![eBPF on the hypervisor, guests untouched: eight programs feed the shukrad daemon, which serves the console and the shukractl CLI.](docs/ux/readme-how-it-works.jpg)

`shukrad` attaches the traces, joins them to the QEMU process and serves the API and console. `shukractl` talks to the API only and never loads BPF. See [architecture](docs/architecture.md), [at a glance](docs/architecture-at-a-glance.md) and <a id="the-programs"></a>[the programs](docs/programs.md).

<a id="documentation"></a>

## Documentation

| Topic | Pages |
|---|---|
| Start | [Run it locally](docs/tutorials/01-run-locally.md) · [Deploy](docs/tutorials/03-deploy.md) · [Tutorials](docs/tutorials/README.md) · [All docs](docs/index.md) |
| Operate | [shukractl](docs/shukractl.md) · [API](docs/api.md) · <a id="console"></a>[Console](docs/console.md) · <a id="detection-rules"></a>[Detection rules](docs/detection-rules.md) · <a id="monitor-the-daemon"></a><a id="daemon-flags"></a><a id="keep-state-across-restarts"></a>[Monitoring and flags](docs/monitoring.md) |
| Evaluate | [Security](SECURITY.md) · <a id="what-it-costs"></a>[What it costs to run](docs/cost.md) · [Brochure (PDF)](docs/sales/brochure/Zyvor-Shukra-Product-Brochure.pdf) · [Why Shukra and the stack](docs/features.md#why-shukra) |
| Develop | <a id="development"></a><a id="continuous-integration"></a><a id="fixture-mode"></a><a id="brochure-and-social-image"></a>[Build and test](docs/build-and-test.md) · [Development](docs/development.md) |

## Maturity

[CHANGELOG.md](CHANGELOG.md) lists what has merged to `main` since the latest release. Responses, egress policy and baselines are off until you configure or apply them, guest traffic and isolation need Linux 6.6+ (TCX), and every limit is listed in [What it does not do](docs/what-it-does-not-do.md).

## Support

Under the [Free Use Addendum](FREE-USE-ADDENDUM.md), evaluation is free for 60 days on any number of nodes (no production use), and use on up to 3 nodes for your own internal operations, production included, is free; beyond that a paid Order is needed. If it helps you, you can donate any amount you like: <https://rzp.io/rzp/utwdYh3>. A donation is voluntary and supports development and maintenance. It is not a purchase: it buys no support, SLA, features, priority or license, and it is not tax-deductible (Zyvor AI Labs Private Limited is a company, not a charity). Support contracts are separate: [sales@zyvor.dev](mailto:sales@zyvor.dev).

## License

**Free, with no order** ([Shukra Free Use Addendum](FREE-USE-ADDENDUM.md)): evaluate on any number of nodes for 60 days (no production use), or run up to 3 nodes, production included. This applies where other text here says a paid order is needed.

Shukra is source-available under the **[Zyvor Production Licence v2.0](LICENSE)** (SPDX `LicenseRef-Zyvor-Production-2.0`; see [NOTICE](NOTICE)). Under the [Free Use Addendum](FREE-USE-ADDENDUM.md), evaluation is free for 60 days on any number of nodes (no production use), and use on up to 3 nodes for your own internal operations, production included, is free; beyond that a paid Order is needed. Copyright 2026 Zyvor.

**Price:** INR 25,499 per node per year incl. 18% GST in India; US$257 per node per year excl. tax elsewhere. Buy: [zyvor.dev/buy](https://zyvor.dev/buy). Orders of USD 5,000 or more and quotes are invoiced in USD through Skydo.

**Zyvor Enterprise** adds what production teams ask for: supported releases, deployment and upgrade guidance, priority incident triage, a named technical contact and 24x7 critical intake. Plans and terms: [docs/SUBSCRIPTION-MODEL.md](docs/SUBSCRIPTION-MODEL.md) · [Pricing](https://zyvor.dev/pricing?utm_source=github&utm_medium=shukra&utm_campaign=readme_license) · [sales@zyvor.dev](mailto:sales@zyvor.dev).

What Shukra reads, what it can do, and what a hostile guest can do to it: [SECURITY.md](SECURITY.md).
