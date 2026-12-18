# Run modes

Shukra is one privileged daemon, `shukrad`, per hypervisor. It reads the host's process table, attaches eBPF programs to the host kernel and to the taps of the VMs on that host, and serves the API and console on one port (30970). Every way of running it has to keep that: **the host's PID namespace, the host's network namespace, and a handful of capabilities.** A container that does not have those runs, but sees no VMs.

Back to the [docs index](index.md). The supported install is [systemd](tutorials/03-deploy.md). The container modes are for controlled environments, and were drafted from the code and the unit; read [what is verified](#what-is-verified) first.

| Mode | Files | Status |
|---|---|---|
| systemd | `deploy/shukra.service`, `deploy/install.sh`, [`deploy/env.example`](../deploy/env.example) | supported, tested by `scripts/test-install.sh` (staged, no service touched) |
| Docker | `Dockerfile`, [`deploy/docker-compose.yml`](../deploy/docker-compose.yml) | draft |
| Podman | [`deploy/podman/shukra.container`](../deploy/podman/shukra.container) (Quadlet) | draft |
| Kubernetes | [`deploy/k8s/shukra.yaml`](../deploy/k8s/shukra.yaml) (DaemonSet) | draft |

## What it needs, in any mode

| Need | Why |
|---|---|
| Linux 5.8+ with BTF (`/sys/kernel/btf/vmlinux`); 6.6+ for the tap | `CAP_BPF` exists from 5.8; TCX from 6.6 |
| A `shukrad` built with `-tags shukrabpf` | Without it the daemon serves discovered VMs and reports every program `detached`. `scripts/package.sh` refuses to package one without it |
| Host PID namespace | It scans `/proc` for QEMU and reads `/proc/<pid>/fd` and `fdinfo` for each VM's tap |
| Host network namespace | The taps are in it; the tap program attaches by interface |
| `CAP_BPF`, `CAP_PERFMON`, `CAP_SYS_RESOURCE` | load programs, attach tracepoints and kprobes, read maps |
| `CAP_NET_ADMIN` | load and attach the TCX tap program |
| `CAP_SYS_PTRACE`, `CAP_DAC_READ_SEARCH` | read the tun fds of a QEMU run by another user (libvirt passes taps as fds). Drop both if you run no libvirt VMs |
| A mounted bpffs at `/sys/fs/bpf` | The tap program and isolation are pinned in `/sys/fs/bpf/shukra/tap`, so they survive a restart. Without it, isolation does not survive the daemon (the doctor says so) |
| A writable `/var/lib/shukra` | detections, isolations, recorder snapshot (`-data-dir`) |
| UID 0 | Capabilities are only effective for root here. The image's default user is `nobody` |

The Docker, Podman and Kubernetes files also set the **AppArmor** profile to unconfined. Measured on Ubuntu with the same options (root, the six capabilities above, host PID): under the default profile a container read the `cmdline` of 163 processes but the `fd` link target and `fdinfo` of **none**; unconfined read 164, as host root does. Without that, the tap lookup returns nothing for libvirt VMs and they show no tap, quietly. Unconfined removes a container control from a service that already runs as root with eBPF and ptrace capabilities; if you cannot accept that, drop the setting and expect no tap names for libvirt VMs. Kubernetes needs 1.30+ for the `appArmorProfile` field. The measurement used a stand-in container, not `shukrad`, so the effect on VM discovery is read from the code (`tunTaps` in `internal/identity/qemu.go`), not observed.

They also set the seccomp profile to unconfined, because a runtime's default profile can refuse `bpf()` and `perf_event_open()`. That is a precaution, not something checked; try the default profile and read the doctor if you want it tighter.

Shukra never writes Cilium or other eBPF programs' maps and runs no code in a guest; none of that changes in a container.

## Configuration

Flags are on the command line; secrets are environment variables only (never flags). `deploy/env.example` lists them: `SHUKRA_API_KEY`, `SHUKRA_READONLY_KEY`, `SHUKRA_WEBHOOK_SECRET`, and `SHUKRA_EXTRA_ARGS` (systemd only). Keep the file `0600`, out of git, and out of the image. The container examples pass flags as the command (the image's entrypoint is the binary). Rules are `-watchlist FILE`; the container examples omit it, so mount a file and add the flag if you use rules. The listener is loopback by default; a remote bind needs `-tls-cert`/`-tls-key` or `-allow-insecure-http` behind a proxy, see [Encrypt the API](tutorials/03-deploy.md#encrypt-the-api).

## systemd

Already present. `deploy/install.sh` (also used by the tarball and the `.deb`) installs the binaries, renders `deploy/shukra.service`, writes `/etc/shukra/env` (`0600`, generated key shown once) and prints the next steps. The unit runs as root with the six capabilities above, `NoNewPrivileges`, `ProtectSystem=strict`, `StateDirectory=shukra` and a restricted address-family set. See [Deploy a hypervisor](tutorials/03-deploy.md). Reload rules with `systemctl reload shukra`.

## Docker

```bash
scripts/package.sh                 # on Linux: leaves bin/ and web/dist
docker build -t shukra:local .
cp deploy/env.example deploy/shukra.env && chmod 600 deploy/shukra.env   # edit the key
docker compose -f deploy/docker-compose.yml up -d
```

The compose file sets `user: 0:0`, `pid: host`, `network_mode: host`, `cap_drop: ALL` plus the six capabilities, a read-only root filesystem, a named volume for `/var/lib/shukra` and a shared bind of `/sys/fs/bpf`. The console is on the host's `127.0.0.1:30970`. The `-p` flag does nothing with host networking.

## Podman

Rootful only. Quadlet (Podman 4.4+) turns `deploy/podman/shukra.container` into a systemd unit, so `systemctl` and `journalctl` work as for the native install:

```bash
sudo install -m 644 deploy/podman/shukra.container /etc/containers/systemd/shukra.container
sudo install -d -m 700 /etc/shukra && sudo install -m 600 deploy/env.example /etc/shukra/env
sudo systemctl daemon-reload && sudo systemctl start shukra
```

Without Quadlet, the same options work as `sudo podman run --pid=host --network=host --user 0 --cap-drop ALL --cap-add BPF,PERFMON,SYS_RESOURCE,NET_ADMIN,SYS_PTRACE,DAC_READ_SEARCH --security-opt seccomp=unconfined --env-file /etc/shukra/env ...`, and `podman generate systemd --new --name shukra` makes a unit from it (deprecated in favour of Quadlet).

## Kubernetes

Shukra watches the hypervisor it runs on, so it is a **DaemonSet on the nodes that run QEMU/KVM**, selected by a label. It is not a cluster-wide service, and it does not watch Kubernetes pods. `deploy/k8s/shukra.yaml` is a DaemonSet with `hostPID`, `hostNetwork`, the capabilities above, `hostPath` mounts for `/var/lib/shukra` and `/sys/fs/bpf`, and the key from a Secret you create (the file shows the command; the Secret is not in the manifest). The namespace must allow privileged pods. Open the console with `kubectl port-forward`, since the listener is on the node's loopback.

There are no liveness or readiness probes: the kubelet probes the node address, and the listener is loopback. Use `/healthz` and `/readyz` through the port-forward, or put TLS on a node address and add them. The release publishes an OCI tarball, not a registry image: load it into your registry and set `image:`.

## What is verified

See the CHANGELOG entry for this page. The systemd path is covered by `scripts/test-install.sh`. The Docker, Podman and Kubernetes files were checked for YAML syntax only. They were not run, no image was built from them, and nothing was attached on a Linux host, so treat the mount list, seccomp and namespace settings as a starting point to verify on a test hypervisor. The unit was not run through `systemd-analyze` here.
