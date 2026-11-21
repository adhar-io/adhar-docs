---
title: "Installation"
section: "Getting Started"
order: 2
path: "/docs/getting-started/installation"
---

# Installation

This page lists what Adhar needs and every way to install it. It also shows how to prepare a laptop or a cloud account. If you just want a running platform on your laptop, follow [Quick Start](/docs/getting-started/quick-start) and come back here only if a check fails.

**The `adhar` program is the only thing you install.** It creates the cluster, installs the basic parts, fills the Git server and hands over to GitOps. The platform's definitions (together called the *stack*) are built into the program. So one CLI version always installs the same platform, from any folder.

```diagram
nst-install-paths
```

## Prerequisites

| You need | For | Notes |
|---|---|---|
| A container engine | A local platform | Docker, Podman, nerdctl or Finch, running |
| 8 GB RAM, 4 CPU cores, 20 GB free disk | A local platform | Given to the engine, not only to the machine |
| kubectl v1.24 or newer | Looking at the platform | Not needed to install. The CLI talks to Kubernetes itself |
| Go 1.26.5 or newer | Building from source only | Released binaries need nothing |
| A cloud account, credentials and a DNS zone | A cloud platform | See [Set up a cloud platform](#set-up-a-cloud-platform). No container engine needed |

### Container engine

Locally, Adhar uses Kind, which runs each Kubernetes machine (a *node*) **as a container**. The engine runs that node and the image caches, and removes both when you tear down. Adhar picks the engine the same way Kind does:

1. If `KIND_EXPERIMENTAL_PROVIDER` is set, that engine is used, even if it is not running. You get a clear error instead of a silent switch.
2. Otherwise, Adhar uses the first engine that is installed **and running**, in the order `docker`, `podman`, `nerdctl`, `finch`, `nerdctl.lima`.

```bash
docker info                                # must succeed; `docker --version` alone proves nothing
export KIND_EXPERIMENTAL_PROVIDER=podman   # optional: force one engine
```

**Check:** `docker info` (or `podman info`) prints server details, not `Cannot connect to the Docker daemon`.

### Memory, CPU and disk

| Resource | Minimum | Comfortable | Why |
|---|---|---|---|
| RAM | 8 GB | 16 GB | The local profile plus your own apps |
| CPU | 4 cores | 6–8 cores | Installing, then keeping everything in sync |
| Disk | 20 GB free | 40 GB+ | Images, volumes and the image cache |

> **Warning:** Give the memory to the engine, not only to the machine. On Docker Desktop, set it under Settings → Resources; the default is well below 8 GB. On Podman, set it on the VM: `podman machine init --cpus 6 --memory 12288` is a good minimum. Too little engine memory is the most common reason pods get stuck `Pending`.

### How a local install fits together

```diagram
local-topology
```

The image caches are ordinary containers on the `kind` network, one per upstream registry. `docker ps` shows them next to the node. `adhar down` stops them but keeps their shared volume, so the next install reads images from disk. `adhar down --purge-image-cache` removes the containers and the volume.

## Install the CLI

Pick one method. All of them install the same released binary, except the source build.

| Method | Platforms | Use it when |
|---|---|---|
| [Homebrew](#homebrew) | macOS (Apple silicon, Intel), Linux (`amd64`, `arm64`) | You want the easy route and easy upgrades |
| [Install script](#install-script) | macOS, Linux | You do not use Homebrew |
| [Release archive](#release-archive) | macOS, Linux, Windows (`amd64`) | You want to unpack it yourself, or you are on Windows |
| [From source](#from-source) | Anywhere Go runs | You need unreleased code, or you are changing Adhar |

### Homebrew

The formula is in the `adhar-io/homebrew-tap` tap. Every stable release is published there; pre-releases are not. It downloads the ready-built archive for your machine.

```bash
brew install adhar-io/tap/adhar        # same as: brew tap adhar-io/tap && brew install adhar
brew trust --tap adhar-io/tap          # only if you set HOMEBREW_REQUIRE_TAP_TRUST
```

**Check:** the binary came from the right tap. Another tap with the same name would install the wrong program.

```bash
brew info adhar-io/tap/adhar   # the tap and install path
which adhar                    # /opt/homebrew/bin/adhar on Apple silicon
```

### Install script

The script finds the latest stable release, downloads the archive for your system, and installs it to `/usr/local/bin`. It uses `sudo` only if that folder is not writable. Set `INSTALL_DIR` to install somewhere else.

```bash
curl -fsSL https://raw.githubusercontent.com/adhar-io/adhar/main/scripts/install.sh | bash

# into a folder on your PATH that you own, no sudo:
curl -fsSL https://raw.githubusercontent.com/adhar-io/adhar/main/scripts/install.sh | INSTALL_DIR="$HOME/.local/bin" bash
```

**Check:** the script runs `adhar version`, then prints `Successfully installed Adhar CLI!`.

### Release archive

Download and unpack an archive from [the releases page](https://github.com/adhar-io/adhar/releases). There is a `.tar.gz` for Linux and macOS (`amd64` and `arm64`) and a `.zip` for Windows (`amd64`). On Windows, this is the only method.

**Check:** `adhar version` runs in a new terminal.

### From source

This needs Go 1.26.5 or newer. It builds exactly what is in your checkout, stack included:

```bash
git clone https://github.com/adhar-io/adhar.git
cd adhar
make build          # builds ./adhar and warms the local image cache
```

Two things differ from a released binary:

- The binary stays in the repository folder, **not** on your `PATH`. Every command in these docs becomes `./adhar up`, `./adhar get status`, and so on.
- **The binary uses the stack it was built with, even inside the checkout.** `make build` packs in your working tree, so rebuild after you edit a package. To use the tree without rebuilding, name it: `--stack-dir platform/stack` (or `export ADHAR_STACK_DIR=$PWD/platform/stack`).

**Check:** `./adhar version` prints the commit you built.

## Verify the install

`adhar version` prints build details, then checks your tools. Run it before `adhar up`.

```terminal
$ adhar version

╭──────────────────────────────────────────────────╮
│                                                  │
│   Version: <version>                             │
│   Git Commit: e0e2af9                            │
│   Build Date: 2026-10-21T04:50:56Z               │
│   Go Version: go1.27.1                           │
│   OS/Arch: darwin/arm64                          │
│                                                  │
╰──────────────────────────────────────────────────╯

System Information:
  Docker: ● Available Docker version 29.7.2, build a7dcaa6
  Kind: ● Available kind version 0.31.0
  Kubectl: ● Available Client Version: v1.27.4
  Helm: ● Available v3.13.1+g3547a4b
```

Your values will differ. **System Information** marks four tools `● Available` or `✖ Not found`:

| Row | What it means |
|---|---|
| Container engine | Named after the engine found: Docker, Podman, nerdctl or Finch. Its CLI must be installed |
| Kind | Information only. Adhar creates the node through Kind's library, not this program |
| Kubectl | The client version. Needed to look at the cluster, not to install |
| Helm | Information only. The basic parts are built into the binary |

> **Warning:** `● Available` does not mean the engine is running. The row only runs the engine's `--version`, which works even when it is stopped. Use `docker info` (or `podman info`) to check it is running.

`adhar version --short` prints only the version, for scripts. `adhar --help` lists every command, in the groups Develop, Observe, Operate, Administer and Utilities.

## Set up a local platform

A local platform needs no config file and nothing beyond the prerequisites above. Run `adhar up` from any folder. With no `--file` and no `--env`, Adhar uses Kind. [Quick Start](/docs/getting-started/quick-start) walks through the run, the health checks, the consoles and the passwords.

## Set up a cloud platform

A cloud install needs a `config.yaml` and a prepared account. Do the steps in order: each one is needed for the next.

```diagram
nst-cloud-prep
```

The examples use DigitalOcean. The provider pages cover each cloud's permissions, machine sizes, cost and pitfalls: [AWS](/docs/providers/aws), [GCP](/docs/providers/gcp), [Azure](/docs/providers/azure), [DigitalOcean](/docs/providers/digitalocean), [Civo](/docs/providers/civo), [Custom / on-prem](/docs/providers/custom).

### 1. Export credentials

Keep credentials out of `config.yaml`, so the file is safe to commit. Set `useEnvironment: true` on the provider and export its variables, or use the alternative:

| Provider | Environment variables | Alternative |
|---|---|---|
| **DigitalOcean** | `DIGITALOCEAN_TOKEN` (or `DIGITALOCEAN_ACCESS_TOKEN`) | — |
| **Civo** | `CIVO_TOKEN` | — |
| **AWS** | `AWS_ACCESS_KEY_ID` + `AWS_SECRET_ACCESS_KEY` (`AWS_REGION`) | `AWS_PROFILE`, or an instance role found by the AWS SDK's default credential chain |
| **GCP** | `GOOGLE_APPLICATION_CREDENTIALS`, the path to a key file | `useApplicationDefault` / `useComputeMetadata` |
| **Azure** | `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` | `useManagedIdentity: true` |

Use the alternative where you can. A long-lived key saved in a shell profile is the credential most likely to leak.

> **Note:** If edge DNS runs on GCP (an empty `dnsProvider` on a GCP environment counts), cert-manager needs a service-account key to prove you own the domain. Give it as a key file or an inline `serviceAccountKey`, even if the cluster itself uses metadata credentials.

**Check:** `doctl account get` (or your cloud's version of it) shows the account you mean.

### 2. Delegate a DNS zone

Every platform URL is `<app>.<defaultHost>`. To get real TLS certificates, the platform proves it owns that zone with a DNS-01 challenge (ACME, the protocol behind Let's Encrypt). **The zone must exist and be delegated to the cloud before you install**, because certificates are issued during install. The platform does not create the zone for you.

```bash
doctl compute domain list          # the zone exists at the provider
dig NS do.example.com +short       # and public DNS agrees it is delegated there
```

**Check:** `dig` returns the cloud's nameservers. If it returns your registrar's, the change has not spread yet. Wait before you go on.

### 3. Check quota

A new cloud account allows far fewer machines, CPUs, volumes and load balancers than the production profile needs. On AWS, Azure, GCP and Civo, `adhar up` checks quota first and names what is short. DigitalOcean has no such check, and `--dry-run` never checks quota.

**Check:** the limits in the provider console cover the machines your config asks for, plus room for the autoscaler's `maxWorkers`.

### 4. Write `config.yaml` and install

`config.yaml` describes the **cluster**: where it runs, how big it starts and how big it may grow. What gets installed on it comes from the stack, not from this file. Start from [A minimal cloud config](/docs/getting-started/configuration#a-minimal-cloud-config), or let the CLI write a starting file for you:

```bash
adhar config create --provider digitalocean --region sgp1     # writes ./config.yaml
```

Then fill in the keys a cloud needs (see [From a file to a cluster](/docs/getting-started/configuration#from-a-file-to-a-cluster)), check the file, preview, and install:

```bash
adhar config validate config.yaml               # is the file correct?
adhar up -f config.yaml --env dev --dry-run     # what would be built?
adhar up -f config.yaml --env dev               # build it
```

The checklist looks like the local one, but the first three stages are cloud stages: **Preflight**, **Cloud cluster** and **Kubeconfig & TLS**. On a cloud, `adhar up` waits up to `45m` for the console unless you pass `--apps-timeout`, because production has many more packages. Packages keep starting after the CLI returns, while the autoscaler adds machines.

**Check:** the run ends with the `✓  Platform ready` panel, and `kubectl config current-context` reads `adhar` (or `adhar-<name>` if you passed `--name`).

### 5. Verify DNS and TLS

These commands check that the platform's address works from the internet:

```bash
adhar get status
kubectl get gateway -n adhar-system              # note the LoadBalancer ADDRESS
dig +short console.do.example.com                # must point to that address
curl -sI https://console.do.example.com | head -1
```

**Check:** the console address points to the Gateway's address and answers over HTTPS with a trusted certificate. DNS records and the wildcard certificate are created during install. If an address works but still shows the self-signed certificate, the real certificate is not issued yet.

### 6. Tear down

Pass the config file to tear down a cloud environment. Without `--file`, `adhar down` only looks at Kind.

```bash
adhar down -f config.yaml --env dev
```

`--purge-orphaned-volumes` also deletes unattached `pvc-*` volumes in the region that carry no other cluster's tag. Use it only when no other Kubernetes cluster runs in that region. `--keep-volumes` keeps the cluster's disks and their data instead.

**Check:** the provider console shows no load balancers or volumes left behind. Ones created by your apps (not by Adhar) are the most likely to survive and keep costing money.

## Where the platform stack comes from

You need this only if you plan to change what the platform installs.

Each command that needs the stack uses the first source that matches:

| Order | Source | When it applies |
|---|---|---|
| 1 | `--stack-dir <dir>` (on `adhar stack` and `adhar upgrade`), or `-p <dir>` (on `adhar up`) | You named a folder on the command line |
| 2 | `ADHAR_STACK_DIR` | You set it in your shell |
| 3 | **The stack built into the binary** | Everything else. This is the normal case, in every folder, the Adhar repository included |

A folder you name must be a real stack. If it is not, the command stops. It never quietly falls back to another stack.

**The built-in stack is read-only.** To change it, copy it into a new folder and point the CLI at the copy. [Quick Start, step 6](/docs/getting-started/quick-start#6-change-the-platform-the-gitops-way) shows the edit-and-apply loop.

```bash
adhar stack export ./stack             # every package, environment and ApplicationSet
export ADHAR_STACK_DIR=$PWD/stack      # every adhar command in this shell now uses it
```

> **Warning:** A copy belongs to the CLI version that wrote it. After you upgrade the CLI, export again (or merge the new export into your repository) before you run `adhar upgrade`. Otherwise you push the older stack.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `adhar: command not found` | The install folder is not on your `PATH` | Add it and open a new terminal, or run the script again with `INSTALL_DIR` set to a folder on your `PATH` |
| Engine shows `✖ Not found` | The engine's CLI is not installed, or not on your `PATH` | Install the engine, then run `adhar version` again |
| `adhar up` fails at once | The engine is not running | Start Docker Desktop, or run `podman machine start`. Check with `docker info` (or `podman info`) |
| The wrong engine is picked on a machine with two | The first running engine wins | `export KIND_EXPERIMENTAL_PROVIDER=podman`, then check with `adhar version` |
| `… is not a platform stack directory (no packages/ inside)` | `--stack-dir`, `-p` or `ADHAR_STACK_DIR` points at a folder that is not a stack | Fix the path, or unset it to use the built-in stack. `adhar stack export <dir>` writes a valid one |
| Rootless Podman cannot use port `8443` | The system does not let a normal user take that port | Use another port, for example `adhar up --port 9443` (HTTP is the port minus 363, here `9080`) |
| Pods stay `Pending`, node short of memory | The engine's memory limit is too low | Raise it to 8 GB or more and run `adhar up` again. It carries on where it stopped |
| `*.adhar.localtest.me` does not resolve | No DNS access, or DNS-rebinding protection | `localtest.me` points to `127.0.0.1` in public DNS. Allow it, or use a DNS server that does not block that answer |

## Upgrade and uninstall

To upgrade the CLI, use the same method you installed with:

```bash
brew update && brew upgrade adhar
# or run the install script again; it always fetches the latest stable release
```

Upgrading the CLI does **not** change a running platform. The new binary carries the new stack. To move a running platform onto it, preview with `adhar upgrade --diff-only`, then run `adhar upgrade`. See [Upgrade the Platform](/docs/guides/upgrade-the-platform).

To remove everything, tear the platform down first, so the CLI can clean up its containers, volumes and network:

```bash
adhar down --purge-image-cache                    # the local platform and its cached images
brew uninstall adhar && brew untap adhar-io/tap   # untap is optional
```

The CLI keeps one unpacked copy of its built-in stack in your user cache folder (`~/Library/Caches/adhar/stack` on macOS, `~/.cache/adhar/stack` on Linux). It is rebuilt whenever it is missing or out of date, so it is safe to delete.

## Next steps

- **[Quick Start](/docs/getting-started/quick-start)**: `adhar up`, the consoles, passwords and your first change
- **[Configuration](/docs/getting-started/configuration)**: the `config.yaml` a cloud install needs, part by part
- **[Local (Kind)](/docs/providers/local-kind)**: engine details, the image cache, and trusting the platform CA
- **[Cloud Providers](/docs/providers/overview)**: credentials, quotas and DNS for each cloud
