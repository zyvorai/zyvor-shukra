# Console

Back to the [README](../README.md).

`shukrad` serves the console on the API port. Sign in with a name and password, or with the API key. Twenty-four pages, and a page for each VM, in the same groups as the navigation:

| Group | Pages |
|---|---|
| Overview | Overview |
| Investigate | Virtual machines, Flight recorder, Live feed, Explain (with an **At** field and an incident-bundle download), Compare (two moments), Incident timeline |
| Diagnostics | KVM, Scheduler, Contention, Right-size, Block, Memory, Health, Programs |
| Network | Host connections (the QEMU process's connects, and the guest's own, with TLS names), Dependency map, Drops |
| Security | Detections, Actions (approve or reject a proposal), Baselines, Egress policy, Users (admins only), Isolate |

See [Console](tutorials/05-console.md).
