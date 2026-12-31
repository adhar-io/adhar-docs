---
title: "Local (Kind)"
section: "Cloud Providers"
order: 2
path: "/docs/providers/local-kind"
---

# Local (Kind)

Run the whole platform on your laptop. **Kind** ("Kubernetes in Docker") runs each Kubernetes node as a container on your machine. It needs no cloud account, credentials or DNS setup, and it costs nothing. It is what a plain `adhar up` uses. Use it to learn Adhar, develop against it, demo it, or run it in CI.

Everything above the cluster is the same code that runs on a cloud: Argo CD, Gitea, Crossplane, the Gateway and SSO. Only the size of the machine differs.

## At a glance

| | |
|---|---|
| **Provider key** | `kind` |
| **Status** | `status:complete` |
| **Model** | Local containers (Kubernetes in Docker) |
| **Credentials** | None |
| **DNS / TLS** | `*.adhar.localtest.me` → `127.0.0.1`; a certificate signed by a local CA that your machine trusts |
| **Cluster name** | `adhar` (kube-context `kind-adhar`) |
| **Packages** | A smaller local set (20 entries), not the full catalogue; `adhar stack list` shows what is on |
| **Time to a working platform** | About 13 minutes |
| **Preflight** | Skipped: no account, quota or permissions to check |
| **Cost** | Free |
| **Best for** | Learning Adhar, development, demos, CI |

## How it works

```diagram
dp-kind-topology
```

Three things run inside your container engine:

1. **One Kind node container** for cluster `adhar`. It is both the control plane and the worker. Kind's own network plugin (kindnet) and kube-proxy are turned off; Cilium replaces both, as on a cloud.
2. **Nine image caches**, one per public registry, next to the node on the engine's `kind` network.
3. **Port mappings.** Port 8443 (HTTPS) and 8080 (HTTP) on your machine forward to the Gateway's node ports 30443 and 30080.

Your browser looks up `console.adhar.localtest.me` in **public DNS**, gets `127.0.0.1`, connects to port 8443 and reaches the Gateway. You add nothing to `/etc/hosts`.

### The image cache

The local packages pull roughly 90 images (about 10 GB), and a new Kind node has none of them. So `adhar up` runs one small `registry:3.0.0` container per public registry as a **pull-through cache**: it fetches an image once and keeps a copy. Each is named `adhar-registry-cache-<host>`, and all share the engine volume `adhar-registry-cache`.

```diagram
npa-kind-image-cache
```

Cached registries: `docker.io`, `quay.io`, `ghcr.io`, `registry.k8s.io`, `xpkg.upbound.io`, `xpkg.crossplane.io`, `reg.kyverno.io`, `docker.gitea.com`, `public.ecr.aws`.

- **First run on a machine:** images come from the internet through the caches, which keep them.
- **Later runs:** images come from local disk. When the internet is reachable, the caches check each tag against its registry again, so `:latest` stays current. Offline, the cached copy is used.
- **Teardown:** `adhar down` stops the caches and keeps the volume. The next `adhar up` restarts them.

### How a local run differs from a cloud run

| | Kind | Cloud |
|---|---|---|
| Packages enabled | A smaller set that fits a laptop | The full production set |
| TLS | Signed by a local CA that your machine trusts | Let's Encrypt wildcard through DNS-01 |
| Ingress | Host ports 8443/8080 mapped to node ports 30443/30080 | A cloud load balancer (Civo compute and custom hosts serve the Gateway from the nodes) |
| Storage | Kind's local-path provisioner (`adhar-block` is an alias of it) | `adhar-local` default, `adhar-block` through CSI |
| Autoscaling | Not applicable | Adds and removes real machines (compute mode) |
| Preflight | Skipped | Credentials, quota, machine-size availability |
| Image cache | One pull-through cache per registry on your machine | Node preparation pre-pulls the Cilium images |

## Before you start

| You need | Check |
|---|---|
| A container engine: Docker 20.10+, Podman 4+, nerdctl, or Finch | `adhar version` shows the engine as `● Available` |
| `kubectl` on your PATH | `kubectl version --client` |
| 12 CPUs and 24 GB of memory given to the container engine | Your engine's resource settings (Docker Desktop, or the Podman machine) |
| 100 GB of free disk for images, the cache volume and platform volumes | `docker system df` (or your engine's equivalent) |
| DNS that returns `127.0.0.1` answers (no rebinding protection dropping them) | `dig +short console.adhar.localtest.me` → `127.0.0.1` |
| The `adhar` CLI: `brew install adhar-io/tap/adhar`, the install script, or `make build` from a clone | `adhar version` prints a version |

### Container engine

Adhar follows Kind's rule: the engine that **creates** the cluster is the one that manages it.

1. If `KIND_EXPERIMENTAL_PROVIDER` is set, it wins, even if that engine is not answering. You get a clear error instead of a quiet switch to another engine.
2. Otherwise Adhar uses the first engine that is installed and answering, in this order: `docker`, `podman`, `nerdctl`, `finch`, `nerdctl.lima`.

```bash
adhar version                              # shows the engine in use
export KIND_EXPERIMENTAL_PROVIDER=podman   # force one
```

That engine is used for everything: creating nodes, running the image cache, and removing leftover containers and the `kind` network on teardown.

### Podman

On macOS and Windows, give the Podman VM enough room **before** the first run:

```bash
podman machine init --cpus 12 --memory 24576
podman machine start
```

Rootless Podman works. It needs `/etc/subuid` and `/etc/subgid` entries for your user, and cgroups v2 with delegation turned on. If a rootless user may not use port 8443, run `adhar up --port 9443` instead of loosening system limits.

## Write config.yaml

You don't need a config file locally. Write one only to keep Kind next to cloud providers in the same file:

```yaml
environments:
  dev:
    provider: kind            # use the local Kind provider
    type: non-production      # `production` or `non-production`

providers:
  kind:
    type: kind                # the provider code to use
    region: local             # a label; Kind has no regions
    primary: false            # a cloud provider in the same file keeps `primary`
    config:
      kindPath: kind          # only needed when the `kind` binary
      kubectlPath: kubectl    # or `kubectl` is not on your PATH
```

Adhar reads only those two tool paths from the `config:` block. `isolation` does nothing locally: a Kind cluster is always one cluster.

## Deploy

Create the cluster and install the platform:

```bash
adhar up
```

`adhar up` shows a live checklist of nine stages. The CLI runs stages 1–3. The `AdharPlatform` controller inside the cluster runs stages 4–9:

```terminal
$ adhar up

  Provisioning Adhar platform
  ✓  Kind cluster
  ✓  Platform CRDs
  ✓  Networking
  ✓  Cilium & Gateway
  ✓  ArgoCD
  ✓  Gitea
  ✓  GitOps repos
  ✓  Crossplane
  ⠋  GitOps sync - platform stack  9/20 apps Synced + Healthy
```

A spinner marks the running stage, `✓` a finished one, `○` one still waiting, and `✖` a failure. The last stage counts apps as Argo CD brings them to Synced + Healthy. `--apps-timeout` (default 30m locally) sets how long the CLI waits; Argo CD keeps going after the CLI returns.

Useful flags:

| Flag | Effect |
|---|---|
| `--port 9443` | Use a different HTTPS port on your machine (HTTP becomes 9080) |
| `--recreate` | Delete the existing node and rebuild (destroys it) |
| `--dry-run` | Preview only |
| `--verbose` | Stream the bootstrap controller logs instead of the checklist |

## Check it works

```bash
kubectl config current-context        # kind-adhar
kubectl get nodes                     # one node, Ready
adhar get status                      # platform conditions + per-package health
adhar get apps                        # ArgoCD sync / health per application
```

## Sign in

Every service is a subdomain of `adhar.localtest.me` on the port you chose:

```text
https://console.adhar.localtest.me:8443
https://argocd.adhar.localtest.me:8443
https://gitea.adhar.localtest.me:8443
```

Get the platform passwords:

```bash
adhar get secrets
```

Kind is the only place with ready-made **test users**: `user1@noreply.com` (in `platform-admin`) and `user2@noreply.com` (in `platform-developer`). Sign in with the full email address; `user1` alone fails with "Invalid username or password". A cloud platform has no test users.

### The local certificate

You cannot prove you own `localtest.me`, so Let's Encrypt cannot issue a certificate for it. Instead, `adhar up` signs the platform certificate with a local **certificate authority (CA)** and makes your machine trust that CA. Every platform URL then opens without a browser warning.

- **Where the CA comes from.** If you use [mkcert](https://github.com/FiloSottile/mkcert), its CA is reused. Otherwise Adhar creates one in `~/.adhar/ca` on the first run. Adhar's own CA can only sign for `localtest.me`, `localhost` and your configured host, so it cannot be used for any other site.
- **How it is trusted.** The CA is trusted once per machine, for your user only, with no `sudo`. macOS shows one confirmation dialog and adds it to the login keychain. Linux adds it to the Chrome and Firefox certificate stores, which needs `certutil` (package `libnss3-tools` or `nss-tools`). Windows uses the current user's Root store. A non-interactive run, such as CI, skips this step.
- **An older cluster.** The certificate is chosen when the cluster is created. A cluster made before this change keeps its self-signed certificate until you run `adhar up --recreate`.
- **Opting out.** `ADHAR_LOCAL_TLS=self-signed adhar up` keeps the old self-signed certificate.

The CA's private key never leaves your machine.

## Scale, upgrade and tear down

### Scale

A Kind cluster is one node. There are no workers to add and no autoscaler. Capacity is whatever your container engine allows.

The local package set exists because the full catalogue does not fit on one Kind node: it needs far more volumes and memory than a laptop has. The local set still covers what a new service needs end to end: CI (Tekton, buildpacks, Harbor), Nexus and the kit libraries for Java and Node builds, and promotion (Kargo, Argo Rollouts, cert-manager). Heavier services stay wired but off: Kafka, Dapr, Knative, the Loki/Tempo/Mimir pipelines and preview environments.

You can turn on extra packages locally, but that is the usual reason a Kind cluster never settles. Check `kubectl top nodes` before and after, and see [Customization](/docs/operations/customization).

### Upgrade

Upgrade the platform in place, on the `kind-adhar` context:

```bash
adhar upgrade --diff-only   # show what would change; change nothing
adhar upgrade               # update the foundation, then sync the stack
```

For a clean rebuild instead, run `adhar up --recreate`. It deletes the node. The image cache survives, so images come from local disk.

### Tear down

```bash
adhar down                       # remove the Kind node and Adhar state; keep the image cache
adhar down --purge-image-cache   # also remove the cache containers and volume
adhar down --force               # skip the confirmation prompt
```

> **Check:** `kind get clusters` no longer lists `adhar`, and `docker ps -a --filter name=adhar-registry-cache` shows the caches stopped (or gone with `--purge-image-cache`).

> **Note:** `adhar down` with no `--file` only looks at Kind. To tear down a cloud environment, pass `--file config.yaml --env <name>`.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `adhar up` fails using port 8443 | Another program holds it, or rootless Podman may not use it | `adhar up --port 9443` (HTTP becomes 9080) |
| `adhar version` shows the engine `✖ Not found` | Docker or the Podman machine is not answering | Start Docker Desktop, or `podman machine start` |
| `KIND_EXPERIMENTAL_PROVIDER` names an engine that is not running | The setting always wins, so you get an error, not a switch | Unset it, or start that engine |
| `*.adhar.localtest.me` does not resolve | No DNS access, or DNS-rebinding protection dropping `127.0.0.1` answers | Allow the resolver, or use one that returns loopback answers |
| Browser warns about the certificate | The cluster was created before local CA signing, or you declined the trust confirmation | `adhar up --recreate`, and confirm the dialog (see [The local certificate](#the-local-certificate)) |
| Apps never reach Healthy; the node is maxed out | The engine has too little CPU or memory, or extra packages are on beyond the local set | Give the engine 12 CPUs and 24 GB, turn the extra packages off again, or move to a cloud provider |
| Every run pulls all images again | `--purge-image-cache` was used, or the cache volume was removed | Leave the cache volume in place between runs |

## Next steps

- [Quick Start](/docs/getting-started/quick-start): the guided first run on this provider
- [Your First Service](/docs/getting-started/first-service): deploy something onto it
- [Providers Overview](/docs/providers/overview): the provider model, and picking a cloud
- [DigitalOcean](/docs/providers/digitalocean): move off your laptop
