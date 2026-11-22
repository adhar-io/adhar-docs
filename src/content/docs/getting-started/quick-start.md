---
title: "Quick Start"
section: "Getting Started"
order: 3
path: "/docs/getting-started/quick-start"
---

# Quick Start

This page starts a full Adhar platform on your laptop with one command. Then it shows you around: the addresses, how to sign in, and what each console is for. At the end you make your first change to the platform, the GitOps way, and learn how to stop and remove it.

You do not install Kubernetes or clone anything. Every command here works from any folder.

```diagram
nst-journey-quick-start
```

> **You are here: page 2 of 4.**
> **What you do:** run `adhar up`, check the platform is healthy, open the consoles, sign in, turn on one extra package, and learn to stop and remove the platform.
> **What you need:** the `adhar` CLI and a running container engine with 8 GB of memory, as set up in [Installation](/docs/getting-started/installation).
> **What comes next:** [Your First Service](/docs/getting-started/first-service) puts your own app on this platform.

## At a glance

| | |
|---|---|
| **Command** | `adhar up` |
| **What you get** | A local Kubernetes cluster named `adhar` (made with Kind), running the *local profile*: 23 packages turned on for laptops, including Kargo, Argo Rollouts, cert-manager, Harbor and Nexus |
| **Where the platform comes from** | The stack built into the `adhar` program. A `./platform/stack` folder is never picked up by itself |
| **Ports** | `8443` (HTTPS) and `8080` (HTTP). If a port is taken, `adhar up` picks the next free one |
| **Addresses** | `https://<service>.adhar.localtest.me:8443` |
| **Passwords** | `adhar get secrets` |
| **Health** | `adhar get status` |
| **Remove it** | `adhar down` |

A **profile** is a named set of packages. The *local* profile is the part of the full catalogue that fits on one laptop. The *production* profile, used in the cloud, turns on more.

## Before you start

Run these two checks. If either fails, fix it in [Installation](/docs/getting-started/installation) first.

```bash
adhar version    # the container-engine row reads ● Available
docker info      # or: podman info. Must print server details, not an error
```

No `adhar` yet? On macOS or Linux with Homebrew, this installs it. Every other method is in [Install the CLI](/docs/getting-started/installation#install-the-cli).

```bash
brew install adhar-io/tap/adhar
```

**Check:** both commands succeed, and the engine has at least 8 GB of memory ([how to check](/docs/getting-started/installation#memory-cpu-and-disk)).

## 1. Start the platform

**What it does:** creates a Kubernetes cluster inside your container engine and installs the whole local platform on it.
**Why:** everything else on these pages runs on this platform.

```bash
adhar up
```

There is no config file to write. With no `--file` and no `--env`, `adhar up` builds a local Kind cluster.

**What you see:** a nine-stage checklist under the heading *Provisioning Adhar platform*. Each stage gets a tick when it is done:

```diagram
nst-up-stages
```

### What each stage does

| # | Stage | Who runs it | What happens, in plain words |
|---|---|---|---|
| 1 | **Kind cluster** | The CLI | Creates one container, `adhar-control-plane`, that acts as a Kubernetes node. Maps ports `8443`/`8080` on your machine into it. Starts the image caches |
| 2 | **Platform CRDs** | The CLI | Teaches Kubernetes Adhar's own object types, such as `AdharPlatform`. A **CRD** (custom resource definition) adds a new kind of object to Kubernetes |
| 3 | **Networking** | The CLI | Makes `*.adhar.localtest.me` resolve inside the cluster too (a CoreDNS rewrite), and creates the platform's self-signed TLS certificate |
| 4 | **Cilium & Gateway** | The controller | Installs Cilium (the cluster network) and the Gateway, the front door that receives every browser request |
| 5 | **ArgoCD** | The controller | Installs Argo CD, the tool that keeps the cluster matching Git |
| 6 | **Gitea** | The controller | Installs Gitea, the Git server inside the cluster |
| 7 | **GitOps repos** | The controller | Copies the stack (packages, environments, templates) into Gitea. **From here on, Git is the source of truth** |
| 8 | **Crossplane** | The controller | Installs Crossplane, which builds databases, buckets and other resources when you ask for them in YAML |
| 9 | **GitOps sync** | Argo CD | Installs every package of the local profile from Gitea, and waits until the Adhar Console is serving |

A **controller** is a program that keeps checking the cluster and fixes anything that does not match what you asked for. From stage 4 on, the `AdharPlatform` controller does the work. Locally, it runs inside the `adhar up` process.

The basic parts (Cilium, the Gateway, Argo CD, Gitea, Crossplane) are built into the binary, so no chart downloads are needed. Container images are still downloaded, through the local image caches, so later runs read them from disk.

### The ready panel

When the run finishes, it prints this panel:

```terminal
$ adhar up
  …
  ✓  Platform ready

  ╭───────────────────────────────────────────────────────╮
  │  Console    https://console.adhar.localtest.me:8443   │
  │  ArgoCD     https://argocd.adhar.localtest.me:8443    │
  │  Gitea      https://gitea.adhar.localtest.me:8443     │
  │  Keycloak   https://keycloak.adhar.localtest.me:8443  │
  │  Grafana    https://grafana.adhar.localtest.me:8443   │
  │  Headlamp   https://headlamp.adhar.localtest.me:8443  │
  │  Hubble     https://hubble.adhar.localtest.me:8443    │
  ╰───────────────────────────────────────────────────────╯

  Next Steps:
  → Run adhar get secrets to view service credentials
  → Run adhar get status to check platform health
  → Run adhar down to tear the local cluster down
```

**When `adhar up` finishes.** It finishes as soon as the Adhar Console is Synced, Healthy and serving. The other packages keep starting in the background, so the last stage may read `n/m ready — ArgoCD continues in the background`. That is normal.

**When it gives up.** If the console is not serving before `--apps-timeout` runs out (default `15m` locally, `45m` on a cloud), you see `adhar up did not complete: …`. Nothing is broken. Argo CD keeps working in the background. Run `adhar up` again to keep waiting.

`adhar up` also points `kubectl` at the new cluster: its kube-context is `kind-adhar`.

**Check:** the run ends with the `✓  Platform ready` panel above, and `kubectl config current-context` prints `kind-adhar`.

### Options worth knowing

Most people never need a flag. These are the ones that matter locally:

| Command | What it does |
|---|---|
| `adhar up --dry-run` | Show what would happen. Create nothing |
| `adhar up --verbose` | Show full logs for each stage instead of the checklist |
| `adhar up --port 9443` | Use another HTTPS port. HTTP is the port minus 363, here `9080`. If the port is taken, the next free one is used |
| `adhar up --dev-password` | Set the Argo CD and Gitea admin passwords to `developer` |
| `adhar up --apps-timeout 25m` | Wait longer for the console. Useful on a slow network or a small machine |
| `adhar up --in-cluster` | Also install the controller manager, which keeps the platform in shape after the CLI exits. Cloud platforms always have it |
| `adhar up --ha` | Run the basic parts with extra copies (HA, high availability). Heavier, closer to production |
| `adhar up --kube-version v1.36.0` | Pick a Kubernetes version. The default is the platform's own (`v1.37.0`) |
| `adhar up --recreate` | **Deletes everything.** Removes the cluster and builds it again from scratch |
| `adhar up` (again) | **Safe.** Picks up an interrupted run from the stage it stopped at |

These are for special set-ups:

| Command | What it does |
|---|---|
| `adhar up -p <dir>` | Use the stack in `<dir>` instead of the built-in one (same as `ADHAR_STACK_DIR=<dir>`) |
| `adhar up -e argocd:<file>.yaml` | Customise one basic part with your own YAML. Accepts `argocd`, `gitea` and `gateway` |
| `adhar up --extra-ports 22:32222` | Map more ports from your machine into the node (`<host>:<node>`, comma-separated) |
| `adhar up --kind-config <file>` | Use your own Kind configuration file (a path or URL) |
| `adhar up --registry-config` | Pass your registry sign-in file into the node, so private images can be pulled. With no value it uses the first of `$XDG_RUNTIME_DIR/containers/auth.json` and `$HOME/.docker/config.json` |
| `adhar up --host <name>` | Serve the platform under another domain instead of `adhar.localtest.me`. The name must resolve to `127.0.0.1` |
| `adhar up --no-exit` | Keep the controller running in the CLI after the first sync. Cannot be combined with `--in-cluster` |

`-f`, `--env` and `--name` are for cloud platforms. Locally, the cluster is always named `adhar`. [Configuration](/docs/getting-started/configuration) covers the cloud flags. `adhar up --help` lists every flag.

### Preview with `--dry-run`

`adhar up --dry-run` prints a preview like this and changes nothing:

```terminal
$ adhar up --dry-run
  ▸ Dry Run - Local Development Preview
  ┌─────────────────────────────────────────────┐
  │ Environment: adhar                          │
  │ Provider:    kind                           │
  │ Region:      local                          │
  │ Type:        non-production                 │
  └─────────────────────────────────────────────┘

  Platform Configuration:
  Host:        adhar.localtest.me
  Protocol:    https
  Port:        8443
  Path Routing: true
  …
  ┌─────────────────────────────────────────┐
  │ No changes will be made in dry-run mode │
  └─────────────────────────────────────────┘
```

### Why running `adhar up` again is safe

- **No duplicates.** Each object is applied with Server-Side Apply, so a second run takes over the existing objects instead of copying them.
- **Finished stages are skipped.** Each stage has a status flag. Done stages are skipped; the next one runs.
- **Your data stays.** Without `--recreate`, the existing cluster is reused, with its repositories, data and apps.
- **No false success.** A run cannot report success while the repositories are empty or the console is not serving.

So if a run stops for any reason (Ctrl-C, your laptop sleeps, a timeout), run `adhar up` again.

## 2. Check it is healthy

**What it does:** asks the platform how each part is doing.
**Why:** `adhar up` returns before every package has finished starting. These commands tell you when it has.

```bash
adhar get status              # overall health, core services, each package
adhar stack status            # how far the packages have got, as counts
adhar stack list --problems   # only the packages that are not Synced and Healthy yet
```

**What you see:** `adhar get status` opens with the **Overall Status** (`● Healthy`, `▲ Degraded` or `✖ Critical`) and a health score out of 100. Right after the first run it often looks like this:

```terminal
$ adhar get status
  ▣ Platform Status Overview
  ╭────────────────────────────────────────────────────────────────────────────────╮
  │ ⎔ Overall Status: ▲ Degraded                                                   │
  │ ● Health Score: 90/100                                                         │
  │ ◌ Platform Uptime: 1m                                                          │
  │ ▸ Last Updated: 15:18:42 +08                                                   │
  ╰────────────────────────────────────────────────────────────────────────────────╯
  …
```

`▲ Degraded` at this point is normal: databases are starting and images are downloading. Run the command again later.

Below that come these sections:

| Section | What it tells you |
|---|---|
| **Core Services** | Argo CD, Gitea, the Cilium Gateway, Cilium and Crossplane: status and ready copies |
| **Cluster Resources** | Nodes, pods, namespaces, volumes |
| **Platform Conditions** | The five foundation checks (below) |
| **Platform Packages** | Counts of Healthy, Progressing and Degraded packages, then one row per package with its health and sync state |
| **Access URLs** | Every address the platform serves right now |

When the foundation is up, **Platform Conditions** looks like this:

```terminal
$ adhar get status
  …
  ▣ Platform Conditions
  ╭────────────────────────────────────────────────────────────────────────────╮
  │ CONDITION        STATUS  REASON         MESSAGE                            │
  │ ──────────────────────────────────────────────────────────────────         │
  │ ArgoCDReady      ✓ True  Ready                                             │
  │ CrossplaneReady  ✓ True  Ready                                             │
  │ GatewayReady     ✓ True  Ready                                             │
  │ GitOpsReady      ✓ True  Ready                                             │
  │ GiteaReady       ✓ True  Ready                                             │
  │ Ready            ✓ True  PlatformReady  All platform components are ready  │
  ╰────────────────────────────────────────────────────────────────────────────╯
```

**Behind the scenes:** each condition is a flag the controller sets on the `AdharPlatform` object when that part works. The overall `Ready` condition is true only when all five are. The packages above the foundation are Argo CD **Applications** (one Application per package), and their health comes from Argo CD.

More ways to look:

| Command | What it shows |
|---|---|
| `adhar get status --watch` | The same view, updated as things change |
| `adhar get status --events` | Recent cluster events too, useful when something is stuck |
| `adhar get status -o json \| jq -r '.OverallStatus'` | Just the overall status, for scripts |
| `adhar stack list --enabled` | The 23 packages of the local profile and the state of each |
| `adhar stack status <package>` | One package in detail |
| `kubectl get nodes` | The one node, `adhar-control-plane`, should be `Ready` |
| `kubectl top nodes` | How much CPU and memory the node uses |

`adhar get apps` lists *your* applications, not the platform's packages. It stays empty until [Your First Service](/docs/getting-started/first-service).

**Check:** the five conditions `GatewayReady`, `ArgoCDReady`, `GiteaReady`, `CrossplaneReady` and `GitOpsReady` are `True`, and `adhar stack list --problems` gets shorter each time you run it.

## 3. Tour what you got

Here is what is now running on your laptop:

```diagram
nst-what-you-got
```

### The 23 packages

A **package** is one tool the platform installs, with its settings. These are the 23 the local profile turns on:

| Area | Packages | What they do for you |
|---|---|---|
| Portal | `adhar-console` | The developer portal: catalogue, templates, Marketplace |
| Sign-on and secrets | `keycloak`, `external-secrets` | One sign-in for every tool; secrets copied in from a vault |
| Build | `tekton`, `buildpack`, `adhar-supply-chain`, `adhar-supply-chain-kyverno`, `adhar-libraries` | Build your code into a signed container image, with no Dockerfile; build the shared Java and npm libraries |
| Store | `harbor`, `nexus`, `rustfs` | Container images; Maven, npm and PyPI packages; S3 object storage |
| Ship | `kargo`, `argo-rollout`, `cert-manager` | Move builds from `dev` to `test` to `prod`; release step by step; issue certificates |
| Data | `cnpg`, `valkey` | PostgreSQL databases and Redis-compatible caches on request |
| Run | `keda`, `adhar-batch` | Scale apps on events; run batch jobs |
| Rules | `kyverno` | Policies that check every object you create |
| Watch | `kube-prometheus`, `metrics-server`, `headlamp` | Metrics, dashboards and alerts; `kubectl top`; a web view of the cluster |
| Laptop fit | `adhar-local-budget` | Lowers CPU requests so everything fits on one node |

The rest of the catalogue is wired in but off locally. Step 6 shows how to turn one on.

### The addresses

Every web tool has its own address under `adhar.localtest.me`. That name always points to your own machine (`127.0.0.1`), so you do not edit `/etc/hosts`. If `adhar up` picked another port, use it instead of `8443`.

```diagram
nst-local-access
```

| Tool | Address | What it is for | Try this |
|---|---|---|---|
| **Adhar Console** | `https://console.adhar.localtest.me:8443` | The developer portal: catalogue, templates, Marketplace | Open *Create* and look at the templates you use in Your First Service |
| **Argo CD** | `https://argocd.adhar.localtest.me:8443` | Every package, and whether it matches Git | See one tile per package; green means Synced and Healthy |
| **Gitea** | `https://gitea.adhar.localtest.me:8443` | The platform's Git server, the source of truth | Open the `adhar` organisation and see the stack repositories |
| **Keycloak** | `https://keycloak.adhar.localtest.me:8443` | Sign-on for every other tool | Look at the realm `adhar` and its users |
| **Grafana** | `https://grafana.adhar.localtest.me:8443` | Metrics and dashboards | Open a Kubernetes dashboard and see your node's CPU and memory |
| **Headlamp** | `https://headlamp.adhar.localtest.me:8443` | An easy-to-read view of the cluster | Browse namespaces and pods without `kubectl` |
| **Harbor** | `https://harbor.adhar.localtest.me:8443` | Stores container images, signed and scanned | Empty now; your app's image lands in `library/` |
| **Kargo** | `https://kargo.adhar.localtest.me:8443` | Moves builds from `dev` to `test` to `prod` | Empty now; you use it in Your First Service |
| **Nexus** | `https://nexus.adhar.localtest.me:8443` | Stores Maven, npm and PyPI packages (Harbor holds images) | Browse the repositories the libraries are published to |
| **Tekton** | `https://tekton.adhar.localtest.me:8443` | The build pipelines and their logs | Empty until your first build |
| **Argo Rollouts** | `https://argo-rollout.adhar.localtest.me:8443` | Step-by-step releases (canary, blue-green) | Empty until an app uses a Rollout |
| **Prometheus** | `https://prometheus.adhar.localtest.me:8443` | The raw metrics behind Grafana | Type `up` and run the query |
| **RustFS** | `https://rustfs.adhar.localtest.me:8443` | The S3 object store | See the buckets the platform made |

The ready panel always prints the same list of addresses, including Hubble, which is off locally. An address works only if its package is turned on, Healthy, and publishes a route (an `HTTPRoute`).

**Check:** list the addresses your platform really serves. The quotes matter in zsh, the default shell on macOS.

```bash
kubectl get httproute -A -o 'custom-columns=NAME:.metadata.name,HOST:.spec.hostnames[*]'
```

```terminal
$ kubectl get httproute -A -o 'custom-columns=NAME:.metadata.name,HOST:.spec.hostnames[*]'
NAME                      HOST
argo-rollouts-dashboard   argo-rollout.adhar.localtest.me
argocd-server             argocd.adhar.localtest.me
console                   console.adhar.localtest.me
gitea-server              gitea.adhar.localtest.me
grafana                   grafana.adhar.localtest.me,localhost
harbor                    harbor.adhar.localtest.me
headlamp                  headlamp.adhar.localtest.me
kargo-api                 kargo.adhar.localtest.me
keycloak                  keycloak.adhar.localtest.me
nexus                     nexus.adhar.localtest.me
prometheus                prometheus.adhar.localtest.me
rustfs                    rustfs.adhar.localtest.me
tekton-dashboard          tekton.adhar.localtest.me
```

### The certificate warning

The local certificate is self-signed: the platform made it itself, and no public authority vouches for it. So your browser warns you the first time. You can accept the warning, or trust the platform's certificate authority (CA) once, so the warning goes away:

```bash
kubectl -n default get secret adhar-cert -o jsonpath='{.data.ca\.crt}' | base64 -d > adhar-ca.crt

# macOS:
sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain adhar-ca.crt

# Debian or Ubuntu:
sudo cp adhar-ca.crt /usr/local/share/ca-certificates/adhar-ca.crt && sudo update-ca-certificates
```

Restart the browser afterwards. Firefox keeps its own list: import `adhar-ca.crt` under Settings → Privacy & Security → Certificates. [Local (Kind)](/docs/providers/local-kind) has more.

## 4. Sign in

**What it does:** reads the platform's passwords from the cluster for you.
**Why:** every password is generated when the platform starts, so each laptop has its own.

```bash
adhar get secrets                 # every password the CLI knows about
adhar get secrets -p argocd       # only Argo CD
adhar get secrets -p keycloak     # the admin and the test users
```

**What you see:** a table of logins. Passwords are shown in full on your screen:

```terminal
$ adhar get secrets
  ╭──────────────────────────────────────────────────────────────────╮
  │ SERVICE                       USERNAME           PASSWORD        │
  │ ───────────────────────────────────────────────────────────────  │
  │ ⛨ ArgoCD                      admin              <password>      │
  │ ⛨ Gitea                       gitea_admin        <password>      │
  │ ⛨ Keycloak (admin)            adhar-admin        <password>      │
  │ ⛨ Keycloak user1 (admin)      user1@noreply.com  <password>      │
  │ ⛨ Keycloak user2 (developer)  user2@noreply.com  <password>      │
  ╰──────────────────────────────────────────────────────────────────╯
```

**How signing in works.** **Keycloak** is the platform's sign-on service. Every tool sends you to it, and it sends you back once you are in. It remembers you, so after one sign-in the other tools open without asking again:

```diagram
ds-sign-in-once
```

Which login to use where:

| To sign in to | Use |
|---|---|
| The Console, Grafana, Headlamp, Harbor, Kargo and the other tools | **Keycloak sign-on** as `user1@noreply.com` (a platform admin) or `user2@noreply.com` (a developer). **The username is the full email address**, not `user1` |
| Argo CD | Its local account `admin`, or Keycloak sign-on |
| Gitea | Its local account `gitea_admin`, or Keycloak sign-on |
| The Keycloak admin console itself | `adhar-admin` |

All the tools use the same Keycloak realm (`adhar`). A **realm** is Keycloak's word for one set of users and settings.

`adhar get secrets` options:

| Option | What it does |
|---|---|
| `-p <name>` | Only one tool's logins. Accepts `argocd`, `gitea`, `keycloak`, `adhar-console`, `openbao`, `vault`, `postgres`, `redis`, `harbor` and `rustfs`, plus any package that labels its password Secret for the CLI |
| `-a` | Also show system secrets |
| `-o json` or `-o yaml` | Machine-readable output, for scripts |

> **Warning:** Gitea's first-day login is `gitea_admin` / `r8sA8CPHD9!bt6d`, and it is public. Change it before anyone else can reach the platform. The production profile turns on `adhar-credential-rotation`, which changes the Gitea and Argo CD first-day passwords. It is off locally, so these logins keep working.

**Check:** sign in to the Console as `user1@noreply.com`. Then open Grafana: it opens without asking again. Sign in to Argo CD as `admin` with the password from `adhar get secrets -p argocd`, and see the list of the platform's packages.

## 5. Know what to look at

You now have three places to check what the platform is doing. You use all three in the next page:

| To see | Look at |
|---|---|
| Is the platform healthy? | `adhar get status` |
| Is each package installed and matching Git? | Argo CD, or `adhar stack list` |
| What is running in a namespace? | Headlamp, or `kubectl get pods -n <namespace>` |

A **namespace** is like a folder in the cluster: each team's or environment's things live in their own folder. The platform keeps its own tools in `adhar-system`. Your apps go in `dev`, `test` and `prod`.

## 6. Change the platform the GitOps way

**What it does:** turns on one more package, Loki (log collection).
**Why:** this is how every platform change works. You do not run `kubectl apply`. You change the stack files, preview the change, and send it to the cluster's Git server. Argo CD does the rest.

```diagram
nst-change-loop
```

### Make an editable copy, once

The stack built into the CLI is read-only. If you try to change it directly, the CLI tells you what to do:

```terminal
$ adhar stack enable loki
Error: the stack built into adhar is read-only, so there is nothing to enable here.

  Write an editable copy and work on that:

    adhar stack export ./stack
    export ADHAR_STACK_DIR=$PWD/stack        # every adhar command now uses it
    adhar stack enable <package>
    adhar upgrade
```

So copy the stack into a new, empty folder and point the CLI at the copy:

```bash
adhar stack export ./stack             # copy the built-in stack
export ADHAR_STACK_DIR=$PWD/stack      # adhar now reads and edits this copy
```

`ADHAR_STACK_DIR` lasts only for this terminal. Add the `export` line to your shell profile, or set it again in each new terminal. Keep the copy in your own Git repository so you have a history of every change.

### Turn Loki on

A package is turned on by one line, `enabled: "true"`, in two files of your copy. The local profile's **ApplicationSet** (`adhar-appset-local.yaml`, the file Argo CD reads to create one Application per package) and its environment config (`environments/local/config.yaml`) must agree. In both, change Loki's entry:

```yaml
- name: "loki"
  enabled: "true"                              # was "false": turn the package on
  namespace: "adhar-system"                    # where it runs
  category: "observability"                    # how the catalogue groups it
  manifestPath: "observability/loki-stack/manifests"   # where its files are
```

`adhar stack enable` makes exactly this edit in both files for you, and checks it is allowed. It is the shortcut, and the safer way:

```bash
adhar stack list                 # every package, and whether it is on
adhar stack conflicts            # packages that must never both be on
adhar stack enable loki          # turn Loki on in the stack files
```

Nothing is committed or pushed yet. Turning a package on locally also turns it on in production, because the local profile must stay a part of production.

### Preview, then apply

```bash
adhar upgrade --diff-only        # show exactly what would change; change nothing
adhar upgrade                    # confirm, push the stack to Gitea, let Argo CD sync
```

`adhar upgrade` asks you to confirm. Add `-y` to skip the question in scripts.

**Behind the scenes:** `adhar upgrade` pushes your copy of the stack to Gitea. Argo CD sees the change, creates the new package's Application and installs it. To turn Loki off again, run `adhar stack disable loki`, then `adhar upgrade`.

You can also turn packages on in the Console's Marketplace, without a copy. It writes to the platform's Git repository for you.

**Check:** `adhar stack status loki` shows `Synced` and `Healthy`.

> **Warning:** A laptop cannot run the whole catalogue. Run `kubectl top nodes` before you turn on anything heavy. [Customization](/docs/operations/customization) covers chart values, your own packages and keeping the stack in your own Git repository.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `adhar up` fails at once | The container engine is not running | Run `docker info`. Start the engine and try again. More: [Installation](/docs/getting-started/installation#troubleshooting) |
| `adhar up did not complete: adhar-console is …` | The console was not ready in time | Run `adhar up` again, or add `--apps-timeout 25m`. `adhar stack list --problems` shows what is still starting |
| `bootstrap did not complete … re-run adhar up to resume` | The run was cut short | Run `adhar up` again. It carries on from where it stopped |
| The run stopped part-way | Ctrl-C, sleep or a timeout | Run `adhar up` again. It carries on from where it stopped |
| `Port(s) … are already in use` | Something else holds the ports, and no free port was near | Stop the other program, or pick a port: `adhar up --port 9443` |
| Argo CD is up but shows no applications | The GitOps stage never finished | Run `adhar up` again |
| An address shows nothing | The package is off, not `Healthy`, or has no `HTTPRoute` | Run `adhar stack status <package>` |
| The address does not resolve | Your DNS blocks answers that point to `127.0.0.1` | Check `dig +short console.adhar.localtest.me` prints `127.0.0.1`. Use a DNS server that allows it |
| `zsh: no matches found` on a `kubectl … custom-columns` command | zsh reads `[*]` as a file pattern | Put the `-o` value in single quotes, as in step 3 |
| Browser certificate warning | The local certificate is self-signed | Normal locally. [Trust the platform CA](#the-certificate-warning) |
| `Invalid username or password` in Keycloak | You typed `user1` | The username is the email: `user1@noreply.com` |
| Pods stuck `Pending` | The engine has too little memory | Give the engine more memory, or `adhar stack disable <package>` then `adhar upgrade` |
| `the stack built into adhar is read-only` | `adhar stack enable` needs a copy | `adhar stack export ./stack` and set `ADHAR_STACK_DIR`, as in step 6 |
| `… is not empty; export the stack into a new directory` | `adhar stack export` only writes into an empty folder | Pick a new folder |
| `adhar upgrade` would push an old stack | Your copy was exported by an older CLI | Export again with the current CLI and merge your changes in |
| `kind command not found in PATH` from `adhar down` | The `kind` CLI is missing | Install it ([Kind CLI](/docs/getting-started/installation#kind-cli)) |
| Everything is stuck | — | `adhar up --recreate`. This deletes everything and starts over |

[Troubleshooting](/docs/reference/troubleshooting) has more.

## Clean up

Keep the platform running if you go on to [Your First Service](/docs/getting-started/first-service). Here is how to pause it, remove it, or start fresh.

### Pause and resume

The whole platform lives in one container, `adhar-control-plane`. To free your machine's memory for a while, stop it, or quit your container engine:

```bash
docker stop adhar-control-plane     # or: podman stop adhar-control-plane
```

To resume, start the engine and the container again, then check the platform:

```bash
docker start adhar-control-plane    # only if docker ps does not already list it
adhar get status
```

Give the pods a little while to start. If something stays unhealthy, run `adhar up`: it reuses the cluster and repairs what is missing.

### Remove the platform

`adhar down` deletes the local cluster. It asks no question locally, so be sure first.

```bash
adhar down                        # remove the cluster; keep the image cache
adhar down --purge-image-cache    # also remove the cached images
adhar down --verbose              # show each step as it runs
```

It removes the Kind cluster, stops the image caches and removes the `kind` network and leftover kubeconfig files. Here is what goes and what stays:

```diagram
ds-down-removes-keeps
```

The next `adhar up` reads images from the kept cache. You can rebuild the platform from the binary alone, plus your stack copy if you changed it. Anything you changed only inside the cluster (data, or commits pushed straight to its Gitea) is lost.

`--purge-image-cache` makes the next `adhar up` download every image from the internet again. Use it to free disk space for good.

The other `adhar down` flags (`-f`, `--env`, `--keep-volumes`, `--purge-orphaned-volumes`, `--yes`) are for cloud platforms. [Configuration](/docs/getting-started/configuration) covers them.

**Check:** `docker ps` no longer lists `adhar-control-plane`.

### Start fresh

To throw the platform away and build a new one in one step:

```bash
adhar up --recreate               # delete the cluster, then build it again
```

## What's next

You have a running platform and you know your way around it. **Next: [Your First Service](/docs/getting-started/first-service)** builds a Java Spring Boot app, `orders`, from a template, and takes it from your first commit through `dev` and `test` to `prod`.

- [Configuration](/docs/getting-started/configuration): the `config.yaml` file, for when you move off the laptop.
- [Accessing the Platform](/docs/operations/accessing-the-platform): addresses, sign-in and certificates in depth.
- [Architecture](/docs/core-concepts/architecture): how the parts fit together.
