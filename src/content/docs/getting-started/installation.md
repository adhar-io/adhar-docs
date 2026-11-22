---
title: "Installation"
section: "Getting Started"
order: 2
path: "/docs/getting-started/installation"
---

# Installation

This page gets your computer ready for Adhar. You check that your machine is big enough, install a container engine if you need one, and install the `adhar` program. At the end, one command shows that everything is in place.

```diagram
nst-journey-install
```

> **You are here: page 1 of 4.**
> **What you do:** check your machine, install the `adhar` CLI, and check that it finds your tools.
> **What you need:** a macOS, Linux or Windows computer where you can install software.
> **What comes next:** [Quick Start](/docs/getting-started/quick-start) starts a full platform on your laptop.

## Which path is for me?

| You want to | Read these sections | Then go to |
|---|---|---|
| **Try Adhar on your laptop** (most people) | [Prerequisites](#prerequisites) → [Install the CLI](#install-the-cli) → [Verify the install](#verify-the-install) | [Quick Start](/docs/getting-started/quick-start) |
| **Run Adhar in your cloud account** | [Install the CLI](#install-the-cli) → [Verify the install](#verify-the-install) → [Set up a cloud platform](#set-up-a-cloud-platform) | [Configuration](/docs/getting-started/configuration) |
| **Change Adhar itself** | [From source](#from-source) → [Where the platform stack comes from](#where-the-platform-stack-comes-from) | [Quick Start](/docs/getting-started/quick-start) |

Not sure? Start with the laptop. It is free, it needs no cloud account, and it runs the same platform a cloud install runs, only smaller.

```diagram
nst-install-paths
```

## What you are installing

**The `adhar` program is the only thing you install.** It is one file. It creates the cluster, installs the basic parts, fills the Git server and hands over to GitOps.

A few words you will see on these pages:

- A **container** is a program packed with everything it needs to run. A **container engine** (Docker, Podman and others) is the program that runs containers.
- **Kubernetes** runs programs on a group of machines and restarts them when they fail. That group is a **cluster**. Each machine in it is a **node**.
- **Kind** ("Kubernetes in Docker") makes a small cluster where each node is a container. Adhar uses it on your laptop.
- The **stack** is the platform's list of tools and their settings. It is built into the `adhar` program, so one CLI version always installs the same platform, from any folder.

## Prerequisites

| You need | What it is | Needed for | How to check |
|---|---|---|---|
| A container engine | Runs containers. Adhar runs the whole local cluster inside one | A local platform | `docker info` (or `podman info`) succeeds |
| 8 GB RAM, 4 CPU cores, 20 GB free disk | Room for the platform | A local platform | Given to the **engine**, not only to the machine. See [Memory, CPU and disk](#memory-cpu-and-disk) |
| `kubectl` v1.24 or newer | The standard tool for looking inside a Kubernetes cluster | The **Check** steps on these pages | `kubectl version --client` |
| `git` | Version control | Changing your app in [Your First Service](/docs/getting-started/first-service) | `git --version` |
| Homebrew (optional) | A package manager for macOS and Linux | The easiest install | `brew --version` |
| Go 1.26.5 or newer | The Go compiler | Building from source only | `go version` |
| A cloud account, credentials and a DNS zone | Somewhere to build a real cluster | A cloud platform only | See [Set up a cloud platform](#set-up-a-cloud-platform). No container engine needed |

`kubectl` is not needed to install. The CLI talks to Kubernetes itself. You use `kubectl` to look around and to run the checks.

### Container engine

Locally, Kind runs each Kubernetes node **as a container**. The engine runs that node and the image caches, and removes both when you tear down.

If you have no engine yet, install one: Docker Desktop, Podman, nerdctl or Finch all work. On macOS and Windows, Podman runs inside a small virtual machine: create it with `podman machine init` and start it with `podman machine start`.

Adhar picks the engine the same way Kind does:

1. If `KIND_EXPERIMENTAL_PROVIDER` is set, that engine is used, even if it is not running. You get a clear error instead of a silent switch.
2. Otherwise, Adhar uses the first engine that is installed **and running**, in the order `docker`, `podman`, `nerdctl`, `finch`, `nerdctl.lima`.

This command asks the engine for its details. It only works if the engine is running:

```bash
docker info                                # or: podman info
export KIND_EXPERIMENTAL_PROVIDER=podman   # optional: force one engine
```

`docker --version` alone proves nothing. It answers even when the engine is stopped.

**Check:** `docker info` (or `podman info`) prints server details, not `Cannot connect to the Docker daemon`.

### Memory, CPU and disk

| Resource | Minimum | Comfortable | Why |
|---|---|---|---|
| RAM | 8 GB | 16 GB | The local profile plus your own apps |
| CPU | 4 cores | 6–8 cores | Installing, then keeping everything in sync |
| Disk | 20 GB free | 40 GB+ | Images, volumes and the image cache |

The engine has its own limit, separate from your machine's. On Docker Desktop, set it under Settings → Resources. On Podman, set it when you create the machine:

```bash
podman machine init --cpus 6 --memory 12288   # 6 CPUs, 12 GB: a good minimum
```

This shows what the engine can really use:

```bash
docker info | grep -E 'CPUs|Total Memory'
```

```terminal
$ docker info | grep -E 'CPUs|Total Memory'
 CPUs: 11
 Total Memory: 23.19GiB
```

Your numbers will differ.

> **Warning:** Too little engine memory is the most common reason pods get stuck `Pending`. The Docker Desktop default is well below 8 GB.

**Check:** `Total Memory` is 8 GiB or more, and `CPUs` is 4 or more.

### How a local install fits together

```diagram
local-topology
```

The image caches are ordinary containers on the `kind` network, one per upstream registry. `docker ps` shows them next to the node. `adhar down` stops them but keeps their shared volume, so the next install reads images from disk. `adhar down --purge-image-cache` removes the containers and the volume.

## Install the CLI

Pick one method. All of them install the same released program, except the source build.

| Method | Platforms | Use it when |
|---|---|---|
| [Homebrew](#homebrew) | macOS (Apple silicon, Intel), Linux (`amd64`, `arm64`) | You want the easy route and easy upgrades |
| [Install script](#install-script) | macOS, Linux | You do not use Homebrew |
| [Release archive](#release-archive) | macOS, Linux, Windows (`amd64`) | You want to unpack it yourself, or you are on Windows |
| [From source](#from-source) | Anywhere Go runs | You need unreleased code, or you are changing Adhar |

### Homebrew

The formula is in the `adhar-io/homebrew-tap` tap (a tap is an extra list of programs Homebrew can install). Every stable release is published there; pre-releases are not. It downloads the ready-built archive for your machine.

```bash
brew install adhar-io/tap/adhar        # same as: brew tap adhar-io/tap && brew install adhar
brew trust --tap adhar-io/tap          # only if you set HOMEBREW_REQUIRE_TAP_TRUST
```

**Check:** the program came from the right tap. Another tap with the same name would install the wrong program.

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

You see `Downloading adhar <version> (<os>/<arch>)`, then `Installing adhar to <folder>`, then the output of `adhar version`.

**Check:** the last line reads `Successfully installed Adhar CLI!`.

### Release archive

Download an archive from [the releases page](https://github.com/adhar-io/adhar/releases). Each is named `adhar-<version>-<os>-<arch>`: a `.tar.gz` for Linux and macOS (`amd64` and `arm64`) and a `.zip` for Windows (`amd64`). On Windows, this is the only method.

On macOS or Linux, unpack it and move the program onto your `PATH`:

```bash
tar xzf adhar-<version>-darwin-arm64.tar.gz
sudo mv adhar /usr/local/bin/
```

On Windows, unzip it and put `adhar.exe` in a folder that is on your `PATH`.

**Check:** `adhar version` runs in a new terminal.

### From source

This needs Go 1.26.5 or newer. It builds exactly what is in your checkout, stack included:

```bash
git clone https://github.com/adhar-io/adhar.git
cd adhar
make build          # builds ./adhar and warms the local image cache
```

Two things differ from a released program:

- The program stays in the repository folder, **not** on your `PATH`. Every command in these docs becomes `./adhar up`, `./adhar get status`, and so on.
- **The program uses the stack it was built with, even inside the checkout.** `make build` packs in your working tree, so rebuild after you edit a package. To use the tree without rebuilding, name it: `--stack-dir platform/stack` (or `export ADHAR_STACK_DIR=$PWD/platform/stack`).

**Check:** `./adhar version` prints the commit you built.

## Verify the install

`adhar version` prints build details, then looks for the tools Adhar uses. Run it before `adhar up`.

```terminal
$ adhar version

  ╭──────────────────────────────────────────────────╮
  │                                                  │
  │   Version: <version>                             │
  │   Git Commit: <commit>                           │
  │   Build Date: <date>                             │
  │   Go Version: go1.27.1                           │
  │   OS/Arch: darwin/arm64                          │
  │                                                  │
  ╰──────────────────────────────────────────────────╯

  System Information:
    Docker: ● Available Docker version 29.9.2, build a82e528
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

**Check:** the engine row reads `● Available`, and `docker info` succeeds. You are ready for [Quick Start](/docs/getting-started/quick-start).

## Set up a local platform

A local platform needs no config file and nothing beyond the prerequisites above. Run `adhar up` from any folder. With no `--file` and no `--env`, Adhar uses Kind. [Quick Start](/docs/getting-started/quick-start) walks through the run, the health checks, the consoles and the passwords.

## Set up a cloud platform

A cloud install needs a prepared account and a `config.yaml`. This section prepares the account. [Configuration](/docs/getting-started/configuration) then writes the file, builds the cluster and checks it. Do the steps in order: each one is needed for the next.

```diagram
nst-cloud-prep
```

The examples use DigitalOcean, region `sgp1` and the domain `platform.example.com`, the same as on the Configuration page. The provider pages cover each cloud's permissions, machine sizes, cost and pitfalls: [AWS](/docs/providers/aws), [GCP](/docs/providers/gcp), [Azure](/docs/providers/azure), [DigitalOcean](/docs/providers/digitalocean), [Civo](/docs/providers/civo), [Custom / on-prem](/docs/providers/custom).

### 1. Export credentials

The CLI needs permission to create machines in your account. Keep that permission out of `config.yaml`, so the file is safe to commit. Set `useEnvironment: true` on the provider and export its variables, or use the alternative:

| Provider | Environment variables | Alternative |
|---|---|---|
| **DigitalOcean** | `DIGITALOCEAN_TOKEN` (or `DIGITALOCEAN_ACCESS_TOKEN`) | — |
| **Civo** | `CIVO_TOKEN` | — |
| **AWS** | `AWS_ACCESS_KEY_ID` + `AWS_SECRET_ACCESS_KEY` (`AWS_REGION`) | `AWS_PROFILE`, or an instance role found by the AWS SDK's default credential chain |
| **GCP** | `GOOGLE_APPLICATION_CREDENTIALS`, the path to a key file | `useApplicationDefault` / `useComputeMetadata` |
| **Azure** | `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` | `useManagedIdentity: true` |

```bash
export DIGITALOCEAN_TOKEN="<your-token>"   # in this shell only; not in a profile file
```

Use the alternative where you can. A long-lived key saved in a shell profile is the credential most likely to leak.

> **Note:** If edge DNS runs on GCP (an empty `dnsProvider` on a GCP environment counts), cert-manager needs a service-account key to prove you own the domain. Give it as a key file or an inline `serviceAccountKey`, even if the cluster itself uses metadata credentials.

**Check:** `doctl account get` (or your cloud's version of it) shows the account you mean.

### 2. Delegate a DNS zone

Every platform URL is `<app>.<defaultHost>`, for example `console.platform.example.com`. To get real TLS certificates, the platform proves it owns that zone with a DNS-01 challenge (ACME, the protocol behind Let's Encrypt). **The zone must exist and be delegated to the cloud before you install**, because certificates are issued during install. The platform does not create the zone for you.

*Delegated* means your domain registrar sends questions about that zone to the cloud's nameservers.

```bash
doctl compute domain list              # the zone exists at the provider
dig NS platform.example.com +short     # and public DNS agrees it is delegated there
```

**Check:** `dig` returns the cloud's nameservers. If it returns your registrar's, the change has not spread yet. Wait before you go on.

### 3. Check quota

A new cloud account allows far fewer machines, CPUs, volumes and load balancers than the production profile needs. On AWS, Azure, GCP and Civo, `adhar up` checks quota first and names what is short. DigitalOcean has no such check, and `--dry-run` never checks quota.

**Check:** the limits in the provider console cover the machines your config asks for, plus room for the autoscaler's `maxWorkers`.

### 4. Write `config.yaml` and build

Your account is ready. [Configuration](/docs/getting-started/configuration) explains every line of `config.yaml`, then walks through checking it, previewing it, building the cluster, checking DNS and TLS, and tearing it down.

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

Upgrading the CLI does **not** change a running platform. The new program carries the new stack. To move a running platform onto it, preview with `adhar upgrade --diff-only`, then run `adhar upgrade`. See [Upgrade the Platform](/docs/guides/upgrade-the-platform).

To remove everything, tear the platform down first, so the CLI can clean up its containers, volumes and network:

```bash
adhar down --purge-image-cache                    # the local platform and its cached images
brew uninstall adhar && brew untap adhar-io/tap   # untap is optional
```

The CLI keeps one unpacked copy of its built-in stack in your user cache folder (`~/Library/Caches/adhar/stack` on macOS, `~/.cache/adhar/stack` on Linux). It is rebuilt whenever it is missing or out of date, so it is safe to delete.

## What's next

Your machine is ready. **Next: [Quick Start](/docs/getting-started/quick-start)** starts a full platform on your laptop with one command and shows you around.

- Going to the cloud instead? Prepare the account [above](#set-up-a-cloud-platform), then read [Configuration](/docs/getting-started/configuration).
- [Local (Kind)](/docs/providers/local-kind): engine details, the image cache, and trusting the platform CA.
- [Cloud Providers](/docs/providers/overview): credentials, quotas and DNS for each cloud.
