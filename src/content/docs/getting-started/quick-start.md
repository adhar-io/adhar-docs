---
title: "Quick Start"
section: "Getting Started"
order: 3
path: "/docs/getting-started/quick-start"
---

# Quick Start

This page starts a full Adhar platform on your laptop with one command. Then it shows you around: the addresses, how to sign in, and what each console is for. At the end you make your first change to the platform, the GitOps way.

You do not install Kubernetes or clone anything. Every command here works from any folder.

```diagram
nst-journey-quick-start
```

> **You are here: page 2 of 4.**
> **What you do:** run `adhar up`, check the platform is healthy, open the consoles, sign in, and turn on one extra package.
> **What you need:** the `adhar` CLI and a running container engine with 8 GB of memory, as set up in [Installation](/docs/getting-started/installation).
> **What comes next:** [Your First Service](/docs/getting-started/first-service) puts your own app on this platform.

## At a glance

| | |
|---|---|
| **Command** | `adhar up` |
| **What you get** | A local Kubernetes cluster named `adhar` (made with Kind), running the *local profile*: 23 packages turned on for laptops, including Kargo, Argo Rollouts, cert-manager, Harbor and Nexus |
| **Ports** | `8443` (HTTPS) and `8080` (HTTP). If a port is taken, `adhar up` picks the next free one |
| **Addresses** | `https://<service>.adhar.localtest.me:8443` |
| **Remove it** | `adhar down` |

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

**What you see:** a nine-stage checklist under the heading *Provisioning Adhar platform*. Each stage gets a tick when it is done:

```diagram
nst-up-stages
```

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

**Behind the scenes:** the CLI runs the first three stages itself. From stage four on, the `AdharPlatform` controller takes over. (A **controller** is a program that keeps checking the cluster and fixes anything that does not match what you asked for.) Locally, it runs inside the `adhar up` process. The basic parts (Cilium, the Gateway, Argo CD, Gitea, Crossplane) are built into the binary, so no chart downloads are needed; container images are still downloaded, through local caches, so later runs read them from disk. At stage 7 the CLI copies the platform stack into Gitea. From then on, **Git is the source of truth**: Argo CD installs every package from it, and puts back anything you change by hand.

`adhar up` finishes as soon as the Adhar Console is Synced, Healthy and serving. The other packages keep starting in the background, so the last stage may read `n/m ready — ArgoCD continues in the background`. If the console is not serving before `--apps-timeout` (default `15m`) runs out, you see `adhar up did not complete`. Run `adhar up` again to keep waiting. It is safe: see [Why running `adhar up` again is safe](#why-running-adhar-up-again-is-safe).

**Check:** the run ends with the `✓  Platform ready` panel above.

### Useful variants

| Command | What it does |
|---|---|
| `adhar up --dry-run` | Show what would happen. Create nothing |
| `adhar up --port 9443` | Use another HTTPS port. HTTP is the port minus 363, here `9080` |
| `adhar up --verbose` | Show full logs for each stage |
| `adhar up --kube-version v1.36.0` | Pick a Kubernetes version (default `v1.37.0`) |
| `adhar up --dev-password` | Set the Argo CD and Gitea admin passwords to `developer` |
| `adhar up --ha` | Run the basic parts with extra copies (HA). Heavier, closer to production |
| `adhar up --in-cluster` | Also install the controller manager, which keeps the platform in shape after the CLI exits. Cloud platforms always have it |
| `adhar up --apps-timeout 25m` | Wait longer for the console |
| `adhar up --recreate` | **Deletes everything.** Removes the cluster and builds it again from scratch |
| `adhar up` (again) | **Safe.** Picks up an interrupted run from the stage it stopped at |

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

## 2. Check it is healthy

**What it does:** asks the platform how each part is doing.
**Why:** `adhar up` returns before every package has finished starting. These commands tell you when it has.

```bash
adhar get status              # overall health, core services, each package
adhar stack status            # how far the packages have got
adhar stack list --problems   # only the packages that are not Synced and Healthy yet
```

**What you see:** `adhar get status` prints an **Overall Status** of `● Healthy`, `▲ Degraded` or `✖ Critical`, with a score out of 100. Further down is a **Platform Conditions** table:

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

**Behind the scenes:** the five conditions are the foundation. Each one is a flag the controller sets on the `AdharPlatform` object when that part works. The packages above the foundation are Argo CD *Applications*, and their health comes from Argo CD.

> **Note:** Right after the first run, the Overall Status often shows `▲ Degraded` while databases start and images download. That is normal. The `--problems` list gets shorter as packages finish.

For scripts, use `adhar get status -o json | jq -r '.OverallStatus'`.

`adhar stack list --enabled` lists the 23 packages of the local profile and the state of each. `adhar get apps` lists *your* applications, not the platform's packages. It stays empty until [Your First Service](/docs/getting-started/first-service).

**Check:** the five conditions `GatewayReady`, `ArgoCDReady`, `GiteaReady`, `CrossplaneReady` and `GitOpsReady` are `True`. The overall `Ready` condition is true only when all five are.

## 3. Tour what you got

Here is what is now running on your laptop:

```diagram
nst-what-you-got
```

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
| **Nexus** | `https://nexus.adhar.localtest.me:8443` | Stores Maven, npm and PyPI packages (Harbor holds images) | Nothing to do yet |

The certificate is self-signed, so your browser warns you the first time. Accept the warning, or trust the platform CA as shown in [Local (Kind)](/docs/providers/local-kind).

The ready panel always prints the same list of addresses, including Hubble, which is off locally. An address works only if its package is turned on and publishes a route (an `HTTPRoute`).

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

The list also shows the Argo Rollouts, Prometheus, RustFS and Tekton dashboards.

## 4. Sign in

**What it does:** reads the platform's passwords from the cluster for you.
**Why:** every password is generated when the platform starts, so each laptop has its own.

```bash
adhar get secrets                 # every password the CLI knows about
adhar get secrets -p argocd       # only Argo CD
adhar get secrets -p keycloak     # the admin and the test users
```

**What you see:** a table of logins (passwords are shown in full on your screen):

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

Which login to use where:

| To sign in to | Use |
|---|---|
| The Console, Grafana, Headlamp, Harbor, Kargo and the other tools | **Keycloak sign-on** as `user1@noreply.com` (a platform admin) or `user2@noreply.com` (a developer). The username is the full email address |
| Argo CD | Its local account `admin`, or Keycloak sign-on |
| Gitea | Its local account `gitea_admin`, or Keycloak sign-on |
| The Keycloak admin console itself | `adhar-admin` |

All the tools use the same Keycloak realm (`adhar`), so one sign-in covers them all.

`-p` accepts `argocd`, `gitea`, `keycloak`, `adhar-console`, `openbao`, `vault`, `postgres`, `redis`, `harbor` and `rustfs`, plus any package that labels its password Secret for the CLI.

> **Warning:** Gitea's first-day login is `gitea_admin` / `r8sA8CPHD9!bt6d`, and it is public. Change it before anyone else can reach the platform. The production profile turns on `adhar-credential-rotation`, which changes the Gitea and Argo CD first-day passwords. It is off locally, so these logins keep working.

**Check:** sign in to the Console as `user1@noreply.com`, and to Argo CD as `admin` with the password from `adhar get secrets -p argocd`. In Argo CD you see a list of the platform's packages.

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

So, once, copy the stack into a new, empty folder and point the CLI at the copy:

```bash
adhar stack export ./stack             # copy the built-in stack
export ADHAR_STACK_DIR=$PWD/stack      # adhar now reads and edits this copy
```

After that, the loop is always the same:

```bash
adhar stack list                 # every package, and whether it is on
adhar stack conflicts            # packages that must never both be on
adhar stack enable loki          # turn Loki on in the stack files
adhar upgrade --diff-only        # preview exactly what would change
adhar upgrade                    # confirm, push to Gitea, let Argo CD sync
```

**Behind the scenes:** `adhar stack enable` edits two YAML files in your copy (the profile's ApplicationSet file and its environment config) and stops. Nothing is committed or pushed until `adhar upgrade`. `adhar upgrade` pushes the stack to Gitea, and Argo CD creates the new package's Application and installs it. Turning a package on locally also turns it on in production, because the local profile must stay a subset of production.

You can also turn packages on in the Console's Marketplace, without a copy. It writes to the platform's Git repository for you.

**Check:** `adhar stack status loki` shows `Synced` and `Healthy`.

> **Warning:** A laptop cannot run the whole catalogue. Run `kubectl top nodes` before you turn on anything heavy. [Customization](/docs/operations/customization) covers chart values, your own packages and keeping the stack in your own Git repository.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `adhar up` fails at once | The container engine is not running | Run `docker info`. Start the engine and try again. More: [Installation](/docs/getting-started/installation#troubleshooting) |
| `adhar up did not complete: adhar-console is …` | The console was not ready in time | Run `adhar up` again, or add `--apps-timeout 25m`. `adhar stack list --problems` shows what is still starting |
| The run stopped part-way | Ctrl-C, sleep or a timeout | Run `adhar up` again. It carries on from where it stopped |
| Argo CD is up but shows no applications | The GitOps stage never finished | Run `adhar up` again |
| An address shows nothing | The package is off, not `Healthy`, or has no `HTTPRoute` | Run `adhar stack status <package>` |
| `zsh: no matches found` on a `kubectl … custom-columns` command | zsh reads `[*]` as a file pattern | Put the `-o` value in single quotes, as in step 3 |
| Browser certificate warning | The local certificate is self-signed | Normal locally. Trust the platform CA, see [Local (Kind)](/docs/providers/local-kind) |
| `Invalid username or password` in Keycloak | You typed `user1` | The username is the email: `user1@noreply.com` |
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

Keep the platform running if you go on to [Your First Service](/docs/getting-started/first-service). When you are done with it:

```bash
adhar down                        # remove the cluster; keep the image cache
adhar down --purge-image-cache    # also remove the cached images
```

The next `adhar up` reads images from the kept cache. You can rebuild the platform from the binary alone, plus your stack copy if you changed it. Anything you changed only inside the cluster (data, or commits pushed straight to its Gitea) is lost.

**Check:** `docker ps` no longer lists `adhar-control-plane`.

## What's next

You have a running platform and you know your way around it. **Next: [Your First Service](/docs/getting-started/first-service)** puts the app `hello` on it and moves it from `dev` to `test` to `prod`.

- [Configuration](/docs/getting-started/configuration): the `config.yaml` file, for when you move off the laptop.
- [Architecture](/docs/core-concepts/architecture): how the parts fit together.
