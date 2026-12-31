---
title: "Installation"
section: "Getting Started"
order: 2
path: "/docs/getting-started/installation"
---

# Installation

This page gets your computer ready for Adhar. You check that your machine is big enough, install the tools Adhar uses, and install the `adhar` program itself. At the end, one command shows that everything is in place.

```diagram
nst-journey-install
```

> **You are here: page 1 of 4.**
> **What you do:** check your machine, install a container engine and the `adhar` CLI, and check that the CLI finds your tools.
> **What you need:** a macOS, Linux or Windows computer where you can install software.
> **What comes next:** [Quick Start](/docs/getting-started/quick-start) starts a full platform on your laptop.

## Which path is for me?

| You want to | Read these sections | Then go to |
|---|---|---|
| **Try Adhar on your laptop** (most people) | [Prerequisites](#prerequisites) → [Install the CLI](#install-the-cli) → [Verify the install](#verify-the-install) | [Quick Start](/docs/getting-started/quick-start) |
| **Run Adhar in your cloud account** | [Install the CLI](#install-the-cli) → [Verify the install](#verify-the-install) → [Set up a cloud platform](#set-up-a-cloud-platform) | [Configuration](/docs/getting-started/configuration) |
| **Change Adhar itself** | [Prerequisites](#prerequisites) → [From source](#from-source) → [Where the platform stack comes from](#where-the-platform-stack-comes-from) | [Quick Start](/docs/getting-started/quick-start) |

Not sure? Start with the laptop. It is free, it needs no cloud account, and it runs the same platform a cloud install runs, only smaller.

```diagram
nst-install-paths
```

## What you are installing

**The `adhar` program is the only Adhar part you install.** It is one file. It creates the cluster, installs the basic parts, fills the cluster's Git server and then hands over to GitOps. You install it once and use it from any folder.

A few words you will see on these pages:

- A **container** is a program packed with everything it needs to run. A **container engine** (Docker, Podman and others) is the program that runs containers.
- **Kubernetes** runs programs on a group of machines and restarts them when they fail. That group is a **cluster**. Each machine in it is a **node**.
- **Kind** ("Kubernetes in Docker") makes a small cluster where each node is a container. Adhar uses it on your laptop.
- The **stack** is the platform's list of tools and their settings. It is built into the `adhar` program, so one CLI version always installs the same platform, from any folder.
- **GitOps** means Git is the single source of truth: you change a file, commit it, and the platform makes the cluster match the file.
- Your **`PATH`** is the list of folders your terminal searches when you type a command. A program "on your `PATH`" runs by its name alone.

Here is everything that ends up on your computer for a local platform:

```diagram
ds-on-your-computer
```

## Prerequisites

This table lists everything you need. The sections after it explain each item: what it is, why you need it, how to install it and how to check it.

| You need | Needed for | How to check |
|---|---|---|
| [A container engine](#container-engine), running | A local platform | `docker info` (or `podman info`) prints server details |
| [24 GB RAM, 12 CPU cores, 100 GB free disk](#memory-cpu-and-disk), given to the engine | A local platform | `docker info \| grep -E 'CPUs\|Total Memory'` |
| [`kubectl` v1.24 or newer](#kubectl) | The **Check** steps on these pages | `kubectl version --client` |
| [`git`](#git) | Changing your app in [Your First Service](/docs/getting-started/first-service) | `git --version` |
| [The `kind` CLI](#kind-cli) | `adhar down` on a local platform | `kind version` |
| [Optional tools](#optional-tools): Homebrew, `jq`, `dig`, `cosign`, your cloud's CLI | Easier installs, scripts and checks | `brew --version`, `jq --version` |
| Go 1.26.5 or newer, and `make` | [Building from source](#from-source) only | `go version` |
| A cloud account, credentials and a DNS zone | A cloud platform only. No container engine needed | See [Set up a cloud platform](#set-up-a-cloud-platform) |

### Operating systems

| System | Processor | Ways to install | Local platform |
|---|---|---|---|
| **macOS**, Apple silicon (M-series) | `arm64` | Homebrew, install script, archive, source | Yes, with Docker Desktop, Podman or another engine |
| **macOS**, Intel | `amd64` | Homebrew, install script, archive, source | Yes, as above |
| **Linux** | `amd64` or `arm64` | Homebrew, install script, archive, source | Yes, with Docker Engine, Podman or another engine |
| **Windows** | `amd64` only | Release archive (`.zip`), source | Through a container engine on Windows |
| **Windows**, inside WSL 2 | `amd64` | The Linux methods | Through a container engine reachable from WSL |

**WSL 2** (Windows Subsystem for Linux) runs a real Linux system inside Windows. Inside it, you are on Linux, so follow the Linux instructions on this page. There is no Windows build for `arm64` processors.

### Container engine

**What it is:** the program that runs containers.
**Why you need it:** locally, Kind runs each Kubernetes node **as a container**. The engine also runs the image caches. `adhar down` removes both again. A cloud install does not need an engine.

Any one of these works:

| Engine | Good for | How to install |
|---|---|---|
| **Docker Desktop** | macOS and Windows, the easiest choice | Download it from docker.com and start it |
| **Docker Engine** | Linux | Your distribution's packages, or Docker's install guide. Add yourself to the `docker` group so you do not need `sudo` |
| **Podman** | macOS, Linux, Windows; no background service on Linux | `brew install podman` on macOS, your package manager on Linux |
| **nerdctl** | containerd users | Its own install guide, or Rancher Desktop with containerd |
| **Finch** | macOS users who like AWS tooling | Its own installer |

The engine must be a recent release: Docker 20.10 or newer, or Podman 4 or newer.

On macOS and Windows, Podman runs inside a small virtual machine (a "machine"). Create it once with enough room, then start it:

```bash
podman machine init --cpus 12 --memory 24576   # 12 CPUs, 24 GB of memory
podman machine start
```

**Rootless Podman** (Podman run as a normal user, without root) works. It needs `/etc/subuid` and `/etc/subgid` entries for your user, and cgroups v2 with delegation turned on. A rootless user may not be allowed to use port `8443`. If so, use `adhar up --port 9443` instead of changing system limits.

**How Adhar picks the engine.** It follows the same rule as Kind:

1. If `KIND_EXPERIMENTAL_PROVIDER` is set, that engine is used, even if it is not running. You get a clear error instead of a silent switch.
2. Otherwise, Adhar uses the first engine that is installed **and running**, in the order `docker`, `podman`, `nerdctl`, `finch`, `nerdctl.lima`.

The engine that creates the cluster also removes it. If you have two engines, choose one and keep it:

```bash
export KIND_EXPERIMENTAL_PROVIDER=podman   # always use Podman, in this shell
```

**Check:** ask the engine for its details. This works only if the engine is running:

```bash
docker info      # or: podman info
```

It prints server details, not `Cannot connect to the Docker daemon`. `docker --version` alone proves nothing: it answers even when the engine is stopped.

### Memory, CPU and disk

The local platform runs 20 packages on one node. It needs room.

| Resource | Minimum | Why |
|---|---|---|
| RAM | 24 GB | The local profile plus your own apps |
| CPU | 12 cores | Installing, then keeping everything in sync |
| Disk | 100 GB free | Images, the image cache and the platform's volumes |

**The engine has its own limit, separate from your machine's.** A 32 GB laptop can still give the engine only 2 GB. Set the engine's limit like this:

| Engine | Where to set memory and CPU |
|---|---|
| Docker Desktop | Settings → Resources. Apply and restart |
| Podman on macOS or Windows | When you create the machine: `podman machine init --cpus 12 --memory 24576`. To change it later: `podman machine stop`, then `podman machine set --cpus 12 --memory 24576`, then `podman machine start` |
| Docker Engine or Podman on Linux | No limit to set. Containers use the machine's own memory and CPU |

**Check:** this shows what the engine can really use.

```bash
docker info | grep -E 'CPUs|Total Memory'
```

```terminal
$ docker info | grep -E 'CPUs|Total Memory'
 CPUs: 12
 Total Memory: 23.43GiB
```

Your numbers will differ. `Total Memory` must be about 24 GiB or more (a 24 GB setting shows as a little less), and `CPUs` must be 12 or more.

> **Warning:** Too little engine memory is the most common reason pods get stuck `Pending`. The Docker Desktop default is well below 24 GB.

### kubectl

**What it is:** the standard tool for looking inside a Kubernetes cluster.
**Why you need it:** the **Check** steps on these pages use it. `adhar` does not need it to install. It talks to Kubernetes itself.

```bash
brew install kubectl          # macOS or Linux with Homebrew
```

On Linux without Homebrew, or on Windows, follow the install guide on kubernetes.io. Docker Desktop also ships a `kubectl`.

**Check:** `kubectl version --client` prints `Client Version: v1.24` or newer.

### git

**What it is:** the version-control tool.
**Why you need it:** in [Your First Service](/docs/getting-started/first-service) you clone your app's repository, change it and push.

```bash
brew install git              # macOS or Linux with Homebrew
xcode-select --install        # macOS: Apple's developer tools include git
sudo apt-get install git      # Debian or Ubuntu
```

**Check:** `git --version` prints a version.

### Kind CLI

**What it is:** Kind's own command-line program.
**Why you need it:** `adhar up` does not need it, because Adhar creates the cluster through Kind's library. But a local `adhar down` asks the `kind` program which clusters exist and deletes the cluster with it. Without it, `adhar down` stops with `kind command not found in PATH`.

```bash
brew install kind             # macOS or Linux with Homebrew
```

Without Homebrew, download the program from Kind's quick-start page and put it on your `PATH`.

**Check:** `kind version` prints a version.

### Optional tools

None of these is required. Each one makes a task easier.

| Tool | What it is | What it helps with | Install |
|---|---|---|---|
| **Homebrew** | A package manager for macOS and Linux | The easiest way to install and upgrade `adhar` | brew.sh |
| **`jq`** | A small JSON tool | Reading `-o json` output in scripts | `brew install jq` |
| **`dig`** | A DNS lookup tool | Checking that `*.adhar.localtest.me` and your cloud zone resolve | Built into macOS; `dnsutils` or `bind-utils` on Linux |
| **`cosign`** | A signature checker | [Checking a download](#check-a-download) is a genuine Adhar release | `brew install cosign` |
| **Helm** | A Kubernetes package tool | Nothing Adhar needs. `adhar version` reports it for information only | `brew install helm` |
| **Your cloud's CLI** | `doctl`, `aws`, `gcloud`, `az` or `civo` | The cloud **Check** steps below | The provider's guide |

## Install the CLI

Pick one method. All of them except the source build install the same released program.

```diagram
ds-install-methods
```

| Method | Systems | Use it when |
|---|---|---|
| [Homebrew](#homebrew) | macOS (Apple silicon, Intel), Linux (`amd64`, `arm64`) | You want the easy route and easy upgrades |
| [Install script](#install-script) | macOS, Linux, WSL | You do not use Homebrew |
| [Release archive](#release-archive) | macOS, Linux, Windows (`amd64`) | You want to unpack it yourself, or you are on Windows |
| [From source](#from-source) | Anywhere Go runs | You need unreleased code, or you are changing Adhar |

Each GitHub release also publishes a container image, `ghcr.io/adhar-io/adhar:<version>`. It is not a way to install the CLI on your computer. It is the image the platform's long-running controller uses inside the cluster (`adhar up --in-cluster`, and every cloud platform).

### Homebrew

The formula lives in the `adhar-io/homebrew-tap` **tap**. A tap is an extra list of programs Homebrew can install. Every stable release is published there; pre-releases are not. Homebrew downloads the ready-built archive for your machine.

```bash
brew install adhar-io/tap/adhar        # same as: brew tap adhar-io/tap && brew install adhar
brew trust --tap adhar-io/tap          # only if you set HOMEBREW_REQUIRE_TAP_TRUST
```

**Check:** confirm that the program came from the right tap. Another tap with a program of the same name would install the wrong thing.

```bash
brew info adhar-io/tap/adhar   # shows the tap and the install path
which adhar                    # /opt/homebrew/bin/adhar on Apple silicon, /usr/local/bin/adhar on Intel
```

Homebrew installs only the program. Set up [shell completion](#shell-completion) yourself.

### Install script

The script does four things:

1. Asks GitHub for the latest stable release.
2. Works out your system (`darwin` or `linux`) and processor (`amd64` or `arm64`).
3. Downloads the matching `.tar.gz` archive and unpacks it.
4. Moves `adhar` into `/usr/local/bin` and runs `adhar version`.

It uses `sudo` only if that folder is not writable. Set `INSTALL_DIR` to install somewhere else. It needs `curl`, `tar` and `bash`. It does not run on Windows outside WSL.

```bash
curl -fsSL https://raw.githubusercontent.com/adhar-io/adhar/main/scripts/install.sh | bash
```

To install into a folder you own, with no `sudo`:

```bash
mkdir -p "$HOME/.local/bin"
curl -fsSL https://raw.githubusercontent.com/adhar-io/adhar/main/scripts/install.sh | INSTALL_DIR="$HOME/.local/bin" bash
```

Make sure that folder is on your `PATH`. For zsh, add `export PATH="$HOME/.local/bin:$PATH"` to `~/.zshrc`. For bash, add it to `~/.bashrc`.

Prefer to read a script before you run it? Download it first:

```bash
curl -fsSLO https://raw.githubusercontent.com/adhar-io/adhar/main/scripts/install.sh
less install.sh               # read it
bash install.sh
```

**What you see:** `Downloading adhar <version> (<os>/<arch>)`, a progress bar, `Installing adhar to <folder>`, then the `adhar version` panel.

**Check:** the last line reads `Successfully installed Adhar CLI!`.

### Release archive

Every release on [the releases page](https://github.com/adhar-io/adhar/releases) has one archive per system, named `adhar-<version>-<os>-<arch>`. `<version>` is the release number without the leading `v`.

| Your system | File to download |
|---|---|
| macOS, Apple silicon | `adhar-<version>-darwin-arm64.tar.gz` |
| macOS, Intel | `adhar-<version>-darwin-amd64.tar.gz` |
| Linux, `x86_64` | `adhar-<version>-linux-amd64.tar.gz` |
| Linux, `aarch64` | `adhar-<version>-linux-arm64.tar.gz` |
| Windows | `adhar-<version>-windows-amd64.zip` |

Each archive holds the `adhar` program (`adhar.exe` on Windows), the README, the licence and the docs. Not sure which processor you have? `uname -m` prints `arm64` or `aarch64` for `arm64`, and `x86_64` for `amd64`.

**On macOS or Linux:**

```bash
tar xzf adhar-<version>-darwin-arm64.tar.gz      # unpack
sudo install -m 0755 adhar /usr/local/bin/adhar  # copy onto your PATH, executable
```

> **Tip:** On macOS, a file downloaded **with a browser** is marked "quarantined". The first run may then say the developer cannot be verified. Remove the mark with `xattr -d com.apple.quarantine /usr/local/bin/adhar`. Files fetched with `curl`, Homebrew or the install script are not marked.

**On Windows (PowerShell):**

```powershell
Expand-Archive adhar-<version>-windows-amd64.zip -DestinationPath $HOME\adhar
[Environment]::SetEnvironmentVariable("Path", $env:Path + ";$HOME\adhar", "User")
```

The second line adds the folder to your `PATH` for good. Open a new terminal afterwards.

**Check:** `adhar version` runs in a new terminal.

#### Check a download

Each release also has `checksums.txt`. It lists a SHA-256 **checksum** for every archive. A checksum is a fingerprint of a file: if one byte changes, the fingerprint changes. Download `checksums.txt` next to your archive, then compare:

```bash
grep adhar-<version>-darwin-arm64.tar.gz checksums.txt | shasum -a 256 -c    # macOS
grep adhar-<version>-linux-amd64.tar.gz checksums.txt | sha256sum -c         # Linux
```

**Check:** the line ends in `OK`.

On Windows, `Get-FileHash adhar-<version>-windows-amd64.zip -Algorithm SHA256` prints the fingerprint. Compare it with the line in `checksums.txt`.

To go one step further, check that `checksums.txt` itself was signed by Adhar's release pipeline. Download `checksums.txt.sig` and `checksums.txt.pem` from the same release, then run:

```bash
cosign verify-blob checksums.txt \
  --signature checksums.txt.sig --certificate checksums.txt.pem \
  --certificate-identity-regexp 'https://github.com/adhar-io/adhar/.*' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

**Check:** cosign prints `Verified OK`. Because the checksum file covers every archive, a signed checksum file plus a matching checksum proves your archive is genuine.

### From source

Build from source when you want code that is not released yet, or when you are changing Adhar itself. You need `git`, `make` and Go 1.26.5 or newer. A running container engine is optional but useful (see below).

```bash
git clone https://github.com/adhar-io/adhar.git
cd adhar
make build          # builds ./adhar
```

`make build` does more than compile. In order, it:

1. Generates the Kubernetes definitions and code the program needs.
2. Packs the platform stack from your working tree into the program.
3. Formats and checks the code.
4. Builds the control-plane package. It uses the `crossplane` CLI if you have it, and a plain archive if you do not.
5. Builds the `adhar` program in the repository folder.
6. **Warms the image cache.** If Docker answers, it pulls the networking (Cilium) images ahead of time, so your first `adhar up` starts faster. Set `ADHAR_SKIP_PRELOAD=1` to skip this.

Two things differ from a released program:

- The program stays in the repository folder, **not** on your `PATH`. Every command in these docs becomes `./adhar up`, `./adhar get status`, and so on. To put it on your `PATH`, copy it: `sudo install -m 0755 adhar /usr/local/bin/adhar`. Or build straight there: `make build OUT_FILE=$HOME/.local/bin/adhar`.
- **The program uses the stack it was built with, even inside the checkout.** `make build` packs in your working tree, so rebuild after you edit a package. To use the tree without rebuilding, name it: `--stack-dir platform/stack` (or `export ADHAR_STACK_DIR=$PWD/platform/stack`).

**Check:** `./adhar version` prints `Git Commit:` with the commit you built and `Build Date:` with today's date.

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

Your values will differ. `OS/Arch` must match your machine: `darwin/arm64` on Apple silicon, `darwin/amd64` on an Intel Mac, and so on. **System Information** marks four tools `● Available` or `✖ Not found`:

| Row | What it means | If it says `✖ Not found` |
|---|---|---|
| Container engine | Named after the engine found: Docker, Podman, nerdctl or Finch | Install an engine. A local platform cannot start without one |
| Kind | The `kind` CLI | `adhar up` still works. Install it before you run `adhar down` |
| Kubectl | The `kubectl` client version | Install it to run the **Check** steps |
| Helm | Information only. The basic parts are built into the binary | Nothing to do |

> **Warning:** `● Available` does not mean the engine is running. The row only runs the engine's `--version`, which works even when it is stopped. Use `docker info` (or `podman info`) to check it is running.

Two more ways to look at the program:

```bash
adhar version --short    # only the version, for scripts
adhar --help             # every command, grouped as Develop, Observe, Operate, Administer and Utilities
```

Every command has its own help, for example `adhar up --help`. The [CLI reference](/docs/reference/cli) lists them all.

**Check:** the engine row reads `● Available`, and `docker info` succeeds. You are ready for [Quick Start](/docs/getting-started/quick-start).

## Shell completion

**Shell completion** lets you press Tab to finish a command or flag name: type `adhar st` and Tab gives `adhar stack`. `adhar completion` writes the script for bash, zsh, fish and PowerShell.

> **Warning:** Always add `--no-header --no-footer`. Without them, `adhar` prints its banner and footer around the script, and your shell fails to load it.

| Shell | Add this line to | Line |
|---|---|---|
| **zsh** (macOS default) | `~/.zshrc`, after `compinit` | `source <(adhar completion zsh --no-header --no-footer)` |
| **bash** | `~/.bashrc` | `source <(adhar completion bash --no-header --no-footer)` |
| **fish** | Run once, no file to edit | `adhar completion fish --no-header --no-footer > ~/.config/fish/completions/adhar.fish` |
| **PowerShell** | Your `$PROFILE` file | `adhar completion powershell --no-header --no-footer \| Out-String \| Invoke-Expression` |

Notes:

- **zsh:** if completion is not turned on yet, add `autoload -Uz compinit && compinit` above the line.
- **bash:** needs the `bash-completion` package (`brew install bash-completion@2` on macOS; your package manager on Linux).
- Add `--no-descriptions` to drop the short help text next to each suggestion.

**Check:** open a new terminal, type `adhar sta` and press Tab. It completes to `adhar stack`.

## Set up a local platform

A local platform needs no config file and nothing beyond the prerequisites above. Run `adhar up` from any folder. With no `--file` and no `--env`, Adhar uses Kind. [Quick Start](/docs/getting-started/quick-start) walks through the run, the health checks, the consoles and the passwords.

## Set up a cloud platform

A cloud install needs a prepared account and a `config.yaml`. This section prepares the account. [Configuration](/docs/getting-started/configuration) then writes the file, builds the cluster and checks it. Do the steps in order: each one depends on the one before it.

```diagram
nst-cloud-prep
```

You run `adhar` on your own computer, and it builds the cluster in the cloud. Your computer needs the `adhar` CLI, `kubectl` and network access to the cloud. It does **not** need a container engine. In `managed` mode the cluster's kubeconfig calls your cloud's own sign-in helper, so EKS also needs the `aws` CLI and GKE needs `gke-gcloud-auth-plugin` on your `PATH`.

The examples use DigitalOcean, region `sgp1` and the domain `platform.example.com`, the same as on the Configuration page.

### What each cloud needs

The provider pages cover each cloud's permissions, machine sizes, cost and pitfalls. This table is the summary:

| Provider | Account | Credentials | DNS zone | Quota to check |
|---|---|---|---|---|
| [AWS](/docs/providers/aws) | An account that passes the [permission checks](/docs/providers/aws#provisioning-permissions) | [Access keys](/docs/providers/aws#access-keys). DNS-01 needs **static** keys | A [Route 53 zone](/docs/providers/aws#route-53-zone) | [EC2 vCPU](/docs/providers/aws#vcpu-quota) |
| [GCP](/docs/providers/gcp) | A project with billing and the [APIs](/docs/providers/gcp#apis) turned on | A [service account](/docs/providers/gcp#service-account) key file | A [Cloud DNS zone](/docs/providers/gcp#dns-zone) | [Regional and global CPUs, disk](/docs/providers/gcp#quotas) |
| [Azure](/docs/providers/azure) | A subscription with the [resource providers](/docs/providers/azure#resource-providers) registered | A [service principal](/docs/providers/azure#dns-zone-and-service-principal) | An [Azure DNS zone](/docs/providers/azure#dns-zone-and-service-principal) | [Regional and VM-family vCPUs](/docs/providers/azure#vcpu-quota) |
| [DigitalOcean](/docs/providers/digitalocean) | An account | An [API token](/docs/providers/digitalocean#api-token) | A [DigitalOcean domain](/docs/providers/digitalocean#dns-zone) | Droplet limit, in the control panel |
| [Civo](/docs/providers/civo) | An account | An [API token](/docs/providers/civo#api-token) | A [Civo DNS zone](/docs/providers/civo#dns-zone) | [Instances, CPU, RAM, disk, volumes](/docs/providers/civo#quota) |
| [Custom / on-prem](/docs/providers/custom) | Your own [hosts](/docs/providers/custom#hosts), reachable over SSH | SSH access to the hosts | Your [DNS and TLS](/docs/providers/custom#dns-and-tls) setup | Not checked. Size the [hosts](/docs/providers/custom#sizing) yourself |

### 1. Export credentials

The CLI needs permission to create machines in your account. Keep that permission out of `config.yaml`, so the file is safe to commit. Set `useEnvironment: true` on the provider and export its variables, or use the alternative:

| Provider | Environment variables | Alternative |
|---|---|---|
| **DigitalOcean** | `DIGITALOCEAN_TOKEN` (or `DIGITALOCEAN_ACCESS_TOKEN`) | — |
| **Civo** | `CIVO_TOKEN` | — |
| **AWS** | `AWS_ACCESS_KEY_ID` + `AWS_SECRET_ACCESS_KEY` (`AWS_REGION`) | `AWS_PROFILE`, or an instance role found by the AWS SDK's default credential chain |
| **GCP** | `GOOGLE_APPLICATION_CREDENTIALS`, the path to a key file | `useApplicationDefault` / `useComputeMetadata` |
| **Azure** | `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` | `useManagedIdentity: true` |

The provider block in `config.yaml` then only says where to look. [Configuration](/docs/getting-started/configuration) explains the whole file:

```yaml
providers:
  digitalocean:
    type: digitalocean       # which cloud
    region: sgp1             # which data centre
    primary: true            # the default provider for every environment
    useEnvironment: true     # read DIGITALOCEAN_TOKEN from the shell; no secret in the file
```

```bash
export DIGITALOCEAN_TOKEN="<your-token>"   # in this shell only; not in a profile file
```

Use the alternative where you can. A long-lived key saved in a shell profile is the credential most likely to leak.

> **Note:** If edge DNS runs on GCP (an empty `dnsProvider` on a GCP environment counts), cert-manager needs a service-account key to prove you own the domain. Give it as a key file or an inline `serviceAccountKey`, even if the cluster itself uses metadata credentials.

**Check:** `doctl account get` (or your cloud's version of it, such as `aws sts get-caller-identity`, `gcloud auth list` or `az account show`) shows the account you mean.

### 2. Delegate a DNS zone

Every platform URL is `<app>.<defaultHost>`, for example `console.platform.example.com`. To get real TLS certificates, the platform proves it owns that zone with a DNS-01 challenge (ACME, the protocol behind Let's Encrypt). **The zone must exist and be delegated to the cloud before you install**, because certificates are issued during install. The platform does not create the zone for you.

*Delegated* means your domain registrar sends questions about that zone to the cloud's nameservers. You set this up once, at your registrar, by adding `NS` records that name the cloud's nameservers.

```bash
doctl compute domain list              # the zone exists at the provider
dig NS platform.example.com +short     # and public DNS agrees it is delegated there
```

**Check:** `dig` returns the cloud's nameservers. If it returns your registrar's, the change has not spread yet. Wait before you go on.

### 3. Check quota

A **quota** is the most your cloud account may use at once: machines, CPUs, volumes, load balancers. A new account allows far fewer than the production profile needs. On AWS, Azure, GCP and Civo, `adhar up` checks quota first and names what is short. DigitalOcean has no such check, and `--dry-run` never checks quota.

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

## Upgrade the CLI

Use the same method you installed with:

| You installed with | Upgrade with |
|---|---|
| Homebrew | `brew update && brew upgrade adhar-io/tap/adhar` |
| Install script | Run the script again. It always fetches the latest stable release |
| Release archive | Download the new archive and replace the program |
| Source | `git pull`, then `make build` |

**Check:** `adhar version --short` prints the new version.

**Upgrading the CLI does not change a running platform.** The new program carries a new stack. To move a running platform onto it, preview with `adhar upgrade --diff-only`, then run `adhar upgrade`. See [Upgrade the Platform](/docs/guides/upgrade-the-platform).

## Uninstall the CLI

Tear the platform down **first**. The CLI cleans up the platform's containers, volumes, network and cloud machines, so tear down while you still have it:

```bash
adhar down --purge-image-cache          # the local platform and its cached images
```

For a cloud platform, run `adhar down -f config.yaml --env <env>` for each environment ([Configuration](/docs/getting-started/configuration) covers it).

Then remove the program the way you installed it:

| You installed with | Remove with |
|---|---|
| Homebrew | `brew uninstall adhar && brew untap adhar-io/tap` (untap is optional) |
| Install script or archive | `sudo rm /usr/local/bin/adhar` (or the `INSTALL_DIR` you chose) |
| Source | Delete the repository folder |

Adhar also keeps a few files of its own. Delete them if you want a clean machine:

| Folder | What is in it | Safe to delete? |
|---|---|---|
| `~/Library/Caches/adhar` (macOS), `~/.cache/adhar` (Linux), `%LocalAppData%\adhar` (Windows) | One unpacked copy of the built-in stack | Yes, always. It is rebuilt when missing |
| `~/.adhar` | Cloud kubeconfigs, SSH keys, install records and `adhar auth` sign-in details | Only after every cloud platform is torn down. `adhar down` uses these records to find what to delete |

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `adhar: command not found` | The install folder is not on your `PATH` | Add it and open a new terminal, or run the script again with `INSTALL_DIR` set to a folder on your `PATH` |
| `Permission denied` when you run `adhar` | The file is not marked executable | `chmod +x <path>/adhar`, or copy it with `sudo install -m 0755` |
| macOS says the developer cannot be verified | The archive was downloaded with a browser | `xattr -d com.apple.quarantine <path>/adhar` |
| `Bad CPU type in executable` or `exec format error` | You installed the archive for the other processor | Check `uname -m` and download the matching archive |
| `Could not determine the latest adhar release` | The script could not reach the GitHub API | Check your network or proxy, or use a [release archive](#release-archive) |
| Engine shows `✖ Not found` | The engine's CLI is not installed, or not on your `PATH` | Install the engine, then run `adhar version` again |
| `adhar up` fails at once | The engine is not running | Start Docker Desktop, or run `podman machine start`. Check with `docker info` (or `podman info`) |
| `permission denied … docker.sock` on Linux | Your user is not in the `docker` group | `sudo usermod -aG docker $USER`, then sign out and back in |
| The wrong engine is picked on a machine with two | The first running engine wins | `export KIND_EXPERIMENTAL_PROVIDER=podman`, then check with `adhar version` |
| `kind command not found in PATH` from `adhar down` | The `kind` CLI is missing | Install it ([Kind CLI](#kind-cli)) and run `adhar down` again |
| `… is not a platform stack directory (no packages/ inside)` | `--stack-dir`, `-p` or `ADHAR_STACK_DIR` points at a folder that is not a stack | Fix the path, or unset it to use the built-in stack. `adhar stack export <dir>` writes a valid one |
| Rootless Podman cannot use port `8443` | The system does not let a normal user take that port | Use another port, for example `adhar up --port 9443` (HTTP is the port minus 363, here `9080`) |
| Pods stay `Pending`, node short of memory | The engine's memory limit is too low | Raise it to 24 GB or more and run `adhar up` again. It carries on where it stopped |
| `*.adhar.localtest.me` does not resolve | No DNS access, or DNS-rebinding protection | `localtest.me` points to `127.0.0.1` in public DNS. Allow it, or use a DNS server that does not block that answer. Check with `dig +short console.adhar.localtest.me` |
| Shell completion prints `command not found: ADHAR` | The script was loaded with the banner | Add `--no-header --no-footer`, as in [Shell completion](#shell-completion) |

[Troubleshooting](/docs/reference/troubleshooting) covers more problems, in the platform itself.

## What's next

Your machine is ready. **Next: [Quick Start](/docs/getting-started/quick-start)** starts a full platform on your laptop with one command and shows you around.

- Going to the cloud instead? Prepare the account [above](#set-up-a-cloud-platform), then read [Configuration](/docs/getting-started/configuration).
- [Local (Kind)](/docs/providers/local-kind): engine details, the image cache, and trusting the platform CA.
- [Cloud Providers](/docs/providers/overview): credentials, quotas and DNS for each cloud.
