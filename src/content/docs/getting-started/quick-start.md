---
title: "Quick Start"
section: "Getting Started"
order: 3
path: "/docs/getting-started/quick-start"
---

# Quick Start

This page gets a full Adhar platform running on your laptop. You install one program, run one command, then sign in and look around. At the end you make your first change to the platform.

You do not need to install Kubernetes or clone anything. Every command here works from any folder.

Read the Getting Started pages in this order:

| Page | Use it for |
|---|---|
| **Quick Start** (this page) | A running platform on your laptop |
| [Your First Service](/docs/getting-started/first-service) | Your first application, from a template to `dev`, `test` and `prod` |
| [Installation](/docs/getting-started/installation) | Every install method, sizing, and preparing a cloud account |
| [Configuration](/docs/getting-started/configuration) | The `config.yaml` file a cloud platform needs |

## At a glance

| | |
|---|---|
| **Command** | `adhar up` |
| **What you get** | A local Kubernetes cluster named `adhar` (made with Kind), running the *local profile*: the packages turned on for laptops. `adhar stack list --enabled` lists them |
| **Ports** | `8443` (HTTPS) and `8080` (HTTP). If a port is taken, `adhar up` picks the next free one |
| **URLs** | `https://<service>.adhar.localtest.me:8443` |
| **Remove it** | `adhar down` |

## Before you start

You need a container engine (Docker, Podman, nerdctl or Finch). It must be running, and it must have at least 8 GB of memory, 4 CPUs and 20 GB of free disk. [Installation](/docs/getting-started/installation#prerequisites) shows how to give the engine enough memory.

A **container engine** runs programs in isolated boxes called containers. Adhar runs a whole Kubernetes cluster inside one container, so nothing is installed on your machine directly.

## 1. Install the CLI

Install the `adhar` command with Homebrew:

```bash
brew install adhar-io/tap/adhar
```

No Homebrew, or on Windows? See [Install the CLI](/docs/getting-started/installation#install-the-cli).

**Check:** the engine is running and the CLI can see it.

```bash
docker info >/dev/null && echo "engine responding"   # or: podman info
adhar version                                         # the container-engine row reads ● Available
```

## 2. Start the platform

This one command creates the cluster and installs everything:

```bash
adhar up
```

You see a nine-stage checklist under the heading *Provisioning Adhar platform*:

```diagram
nst-up-stages
```

What happens, in short:

- The CLI runs the first three stages. From stage four on, the `AdharPlatform` controller takes over. (A **controller** is a program that keeps checking the cluster and fixes anything that does not match what you asked for.) Locally, it runs inside the `adhar up` process.
- The basic parts (Cilium, the Gateway, Argo CD, Gitea, Crossplane) are built into the binary, so no chart downloads are needed. Container images are still downloaded.
- Images go through local caches: one small registry container per upstream registry. Later runs read images from disk.
- After stage 7, **Git is the source of truth.** If you edit a managed object by hand, Argo CD puts it back. To change the platform, change Git ([step 6](#6-change-the-platform-the-gitops-way)).

`adhar up` finishes as soon as the Adhar Console is Synced, Healthy and serving. The other packages keep starting in the background, so the last stage may read `n/m ready — ArgoCD continues in the background`. If the console is not serving before `--apps-timeout` (default `15m`) runs out, you see `adhar up did not complete`. Run `adhar up` again to keep waiting.

**Check:** the run ends with a `✓  Platform ready` panel. It lists the console URLs and three next steps: `adhar get secrets`, `adhar get status` and `adhar down`.

### Useful variants

| Command | What it does |
|---|---|
| `adhar up --port 9443` | Use another HTTPS port. HTTP is the port minus 363, here `9080` |
| `adhar up --verbose` | Show full logs for each stage |
| `adhar up --dry-run` | Show what would happen. Create nothing |
| `adhar up --kube-version v1.36.0` | Pick a Kubernetes version (default `v1.37.0`) |
| `adhar up --dev-password` | Set the Argo CD and Gitea admin passwords to `developer` |
| `adhar up --ha` | Run the basic parts with extra copies (HA). Heavier, closer to production |
| `adhar up --in-cluster` | Also install the controller manager, which keeps the platform in shape after the CLI exits. Cloud platforms always have it |
| `adhar up --apps-timeout 25m` | Wait longer for the console |
| `adhar up --recreate` | **Deletes everything.** Removes the cluster and builds it again from scratch |
| `adhar up` (again) | **Safe.** Picks up an interrupted run from the stage it stopped at |

## 3. Check it is healthy

These commands show how the platform is doing:

```bash
adhar get status              # overall health, core services, each package
adhar stack status            # how far the packages have got
adhar stack list --problems   # only the packages that are not Synced and Healthy yet
```

`adhar get status` prints an **Overall Status** of `● Healthy`, `▲ Degraded` or `✖ Critical`, with a score out of 100. For scripts, use `adhar get status -o json | jq -r '.OverallStatus'`.

**Check:** the five conditions `GatewayReady`, `ArgoCDReady`, `GiteaReady`, `CrossplaneReady` and `GitOpsReady` are true. The overall `Ready` condition is true only when all five are.

> **Note:** Right after the first run, some packages show `Progressing` or `Degraded` while databases start and images download. That is normal. The `--problems` list gets shorter as they finish.

`adhar get apps` lists *your* applications, not the platform's packages. It stays empty until [Your First Service](/docs/getting-started/first-service).

## 4. Open the consoles

Every service has its own address under `adhar.localtest.me`. That name always points to your own machine (`127.0.0.1`), so you do not edit `/etc/hosts`. If `adhar up` picked another port, use it instead of `8443`.

```diagram
nst-local-access
```

| Service | URL | What it is for |
|---|---|---|
| **Adhar Console** | `https://console.adhar.localtest.me:8443` | The developer portal: catalogue, templates, Marketplace |
| **Argo CD** | `https://argocd.adhar.localtest.me:8443` | Every package, and whether it matches Git |
| **Gitea** | `https://gitea.adhar.localtest.me:8443` | The platform's Git server, the source of truth |
| **Keycloak** | `https://keycloak.adhar.localtest.me:8443` | Sign-on for every other service |
| **Grafana** | `https://grafana.adhar.localtest.me:8443` | Metrics and dashboards |
| **Headlamp** | `https://headlamp.adhar.localtest.me:8443` | An easy-to-read view of the cluster |
| **Harbor** | `https://harbor.adhar.localtest.me:8443` | Stores container images, signed and scanned |
| **Kargo** | `https://kargo.adhar.localtest.me:8443` | Moves builds from `dev` to `test` to `prod` |
| **Nexus** | `https://nexus.adhar.localtest.me:8443` | Stores Maven, npm and PyPI packages (Harbor holds images) |

All of them use the same Keycloak realm (`adhar`), so one sign-in covers them all. The certificate is self-signed: accept the browser warning, or trust the platform CA as shown in [Local (Kind)](/docs/providers/local-kind).

The ready panel always prints the same list of URLs, including Hubble, which is off locally. A URL works only if its package is turned on and publishes a route (an `HTTPRoute`).

**Check:** list the addresses your platform really serves.

```bash
kubectl get httproute -A -o custom-columns=NAME:.metadata.name,HOST:.spec.hostnames[*]
```

## 5. Get the passwords

The CLI reads the platform's passwords for you:

```bash
adhar get secrets                 # every password the CLI knows about
adhar get secrets -p argocd       # only ArgoCD (user: admin)
adhar get secrets -p keycloak     # the admin and the test users
```

`-p` accepts `argocd`, `gitea`, `keycloak`, `adhar-console`, `openbao`, `vault`, `postgres`, `redis`, `harbor` and `rustfs`, plus any package that labels its password Secret for the CLI.

**Check:** sign in to Argo CD as `admin` with the password from `adhar get secrets -p argocd`. You see a list of the platform's packages.

> **Warning:** Gitea's first-day login is `gitea_admin` / `r8sA8CPHD9!bt6d`, and it is public. Change it before anyone else can reach the platform. The production profile turns on `adhar-credential-rotation`, which changes the Gitea and Argo CD first-day passwords. It is off locally, so these logins keep working.

## 6. Change the platform the GitOps way

You do not turn on a package with `kubectl apply`. You change the stack files, then send them to the cluster.

```diagram
nst-change-loop
```

The stack built into the CLI is read-only. Once, copy it into a new, empty folder and tell the CLI to use the copy:

```bash
adhar stack export ./stack             # copy the built-in stack
export ADHAR_STACK_DIR=$PWD/stack      # adhar now reads and edits this copy
```

After that, the loop is always the same. For example, to add log collection with Loki:

```bash
adhar stack list                 # every package, and whether it is on
adhar stack conflicts            # packages that must never both be on
adhar stack enable loki          # turn Loki on in the stack files
adhar upgrade --diff-only        # preview exactly what would change
adhar upgrade                    # confirm, push to Gitea, let ArgoCD sync
```

`adhar stack enable` edits two YAML files in your copy (the profile's ApplicationSet file and its environment config) and stops. Nothing is committed or pushed until `adhar upgrade`. Turning a package on locally also turns it on in production, because the local profile must stay a subset of production. You can also turn packages on in the Console's Marketplace, without a copy.

**Check:** `adhar stack status loki` shows `Synced` and `Healthy`.

> **Warning:** A laptop cannot run the whole catalogue. Run `kubectl top nodes` before you turn on anything heavy. [Customization](/docs/operations/customization) covers chart values, your own packages and keeping the stack in your own Git repository.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `adhar up` fails at once | The container engine is not running | Run `docker info`. Start the engine and try again. More: [Installation](/docs/getting-started/installation#troubleshooting) |
| `adhar up did not complete: adhar-console is …` | The console was not ready in time | Run `adhar up` again, or add `--apps-timeout 25m`. `adhar stack list --problems` shows what is still starting |
| The run stopped part-way | Ctrl-C, sleep or a timeout | Run `adhar up` again. It carries on from where it stopped |
| Argo CD is up but shows no applications | The GitOps stage never finished | Run `adhar up` again |
| A URL shows nothing | The package is off, not `Healthy`, or has no `HTTPRoute` | Run `adhar stack status <package>` |
| Browser certificate warning | The local certificate is self-signed | Normal locally. Trust the platform CA, see [Local (Kind)](/docs/providers/local-kind) |
| Pods stuck `Pending` | The engine has too little memory | Give the engine more memory, or `adhar stack disable <package>` then `adhar upgrade` |
| `the stack built into adhar is read-only` | `adhar stack enable` needs a copy | `adhar stack export ./stack` and set `ADHAR_STACK_DIR`, as in step 6 |
| `… is not empty; export the stack into a new directory` | `adhar stack export` only writes into an empty folder | Pick a new folder |
| Everything is stuck | — | `adhar up --recreate`. This deletes everything and starts over |

[Troubleshooting](/docs/reference/troubleshooting) has more.

### Why running `adhar up` again is safe

- **No duplicates.** Each object is applied with Server-Side Apply, so a second run takes over the existing objects instead of copying them.
- **Finished stages are skipped.** Each stage has a status flag. Done stages are skipped; the next one runs.
- **Your data stays.** Without `--recreate`, the existing cluster is reused, with its repositories, data and apps.
- **No false success.** A run cannot report success while the repositories are empty or the console is not serving.

## Clean up

```bash
adhar down                        # remove the cluster; keep the image cache
adhar down --purge-image-cache    # also remove the cached images
```

The next `adhar up` reads images from the kept cache. You can rebuild the platform from the binary alone, plus your stack copy if you changed it. Anything you changed only inside the cluster (data, or commits pushed straight to its Gitea) is lost.

## Next steps

- **[Your First Service](/docs/getting-started/first-service)**: put an application on the platform and move it from `dev` to `prod`
- **[Installation](/docs/getting-started/installation)**: other install methods, engine sizing, and preparing a cloud account
- **[Configuration](/docs/getting-started/configuration)**: the `config.yaml` file, for when you move off the laptop
- **[Architecture](/docs/core-concepts/architecture)**: how the parts fit together
