---
title: "CLI Reference"
section: "Reference"
order: 1
path: "/docs/reference/cli"
---

# CLI Reference

The `adhar` command creates the platform, keeps it up to date, and lets you look at and control everything running on it. This page lists every command group by task. Each group has a short synopsis, the main flags with their defaults, and an example. For the final word on any flag, run `adhar <command> --help`.

> **Note:** The platform's package definitions (the *stack*) are built into the binary, so every command works from any directory. The built-in stack is read-only: to change it, run `adhar stack export <dir>` and set `ADHAR_STACK_DIR` to that directory. See [Installation](/docs/getting-started/installation) for the full lookup order.

## At a glance

| | |
|---|---|
| **Aliases** | `adhar`, `a`, `ad` |
| **Config file** | `-f/--file`, else `./config.yaml`, `~/.adhar/config.yaml`, `~/config.yaml` |
| **Stack** | Built into the binary, in every directory. Override with `-p` (`up`), `--stack-dir` (`stack`, `upgrade`) or `ADHAR_STACK_DIR` |
| **Cluster** | `--kubeconfig`, else `$KUBECONFIG`, else `~/.kube/config` |
| **Machine-readable output** | `-o json` / `-o yaml` on commands that show state |
| **Exit code** | `0` on success, `1` on failure (the error is printed once, to stderr). A few commands that wait for a run return more codes. See [Scripting and exit codes](#scripting-and-exit-codes) |

## Command map

`adhar --help` groups commands by who uses them. This page uses the same groups.

```diagram
npb-cli-map
```

| Group | For | Start with |
|---|---|---|
| [Administer](#administer-platform-lifecycle) | Creating, changing and removing the platform; rules and access | `adhar up` |
| [Operate](#operate-day-2) | Upgrades, clusters, game days, scaling, backups | `adhar upgrade --diff-only` |
| [Observe](#observe-health-logs-metrics-and-traces) | Health, logs, metrics, traces | `adhar get status` |
| [Develop](#develop-build-ship-and-self-serve) | Shipping applications and asking for resources yourself | `adhar application deploy` |
| [Utilities](#utilities) | Tooling | `adhar version` |

## Commands that have a YAML form

Many `create` commands only write a Kubernetes resource for you. If you want the request kept in Git, reviewed and repeatable, write that resource as a YAML file instead. Commit it to your repository so Argo CD applies it, or run `kubectl apply -f <file>.yaml`. The command is the shortcut.

| Command | What it creates or changes | The YAML way |
|---|---|---|
| `stack enable` / `stack disable` | The `enabled: "true"` switch on a package entry in your stack copy | Edit the entry yourself, then `adhar upgrade`. See [Customization](/docs/operations/customization#enable-or-disable-a-package) |
| `config set` | One `globalSettings` value in `config.yaml` | Edit `config.yaml` directly. See [Configuration](/docs/getting-started/configuration) |
| `application deploy --repo` | An `Application` resource | An `Application` file. See [Deploy a Database-Backed Service](/docs/guides/deploy-a-database-backed-service#3-deploy-your-repository) |
| `organisation create` | An `Organisation` resource, its first `Team` (`platform`, in an object named `<org>-platform`) and its default `Project` | The same three files. See [Onboard a Team](/docs/guides/onboard-a-team#step-2--declare-the-team) |
| `team create` | A `Team` resource | A `Team` file. See [Onboard a Team](/docs/guides/onboard-a-team#step-2--declare-the-team) |
| `project create` | A `Project` resource | A `Project` file. See [Onboard a Team](/docs/guides/onboard-a-team#step-4--create-the-teams-project) |
| `database create` | A `Database` resource | A `Database` file. See [Deploy a Database-Backed Service](/docs/guides/deploy-a-database-backed-service#2-request-the-database) |
| `cache create`, `bucket create` | A `Cache` or `Bucket` resource | A `Cache` or `Bucket` file. See [Control Plane](/docs/core-concepts/control-plane#a-cache-and-a-bucket) |
| `repo create` | A `Repository` resource | A `Repository` file. See [Onboard a Team](/docs/guides/onboard-a-team#step-6--give-the-team-its-tools) |
| `release create` | A `Release` resource | A `Release` file. See [Promote Across Environments](/docs/guides/promote-across-environments#step-4--promote-to-prod-with-a-release) |
| `function create` | A `Function` resource | A `Function` file, which also unlocks fields with no flag. See the [Function API reference](/docs/reference/function-api#a-complete-example) |
| `environment create`, `pipeline create`, `policy apply`, `secrets encrypt`, `secrets rotate` | An `Environment`, `Pipeline`, `CompliancePolicy`, `Secret` or `SecretRotation` resource | See [every self-service API](/docs/core-concepts/control-plane#every-self-service-api-the-platform-ships) |

Some things have only a YAML form, and the CLI only runs them:

- **Batch jobs.** A `BatchJob` file lives in the job's repository. `adhar batch` starts and operates its runs. See the [BatchJob API reference](/docs/reference/batch-job-api).
- **Workflows.** Workflow templates, schedules, triggers and `DurableWorkflow` definitions live in Git. `adhar workflow template publish` sends a file there as a pull request, and `adhar workflow` starts and operates the runs. See the [Workflow API reference](/docs/reference/workflow-api).
- **Game days.** A `GameDay` plan is a YAML file. `adhar gameday plan new` writes one from a template, and `adhar gameday` applies and runs it.

## How the CLI finds its config and cluster

Before it does anything, every command looks for two things. Most surprises happen when one of them points somewhere you did not expect.

| It needs | Where it looks, in order | If nothing is found |
|---|---|---|
| A **config file**: which providers and environments exist | `-f/--file`, then `./config.yaml`, `~/.adhar/config.yaml`, `~/config.yaml` | A Kind-only default. That is why a cloud command with no `--file` sees no cloud clusters |
| A **kubeconfig**: which cluster to talk to | `--kubeconfig`, then `$KUBECONFIG`, then `~/.kube/config` | The command cannot reach the platform |

After `adhar up`, the right cluster is usually already selected:

- **Local (Kind).** The context is `kind-adhar`.
- **Cloud.** `adhar up` saves the kubeconfig to `~/.adhar/clusters/<cluster>/kubeconfig` and adds it to your default kubeconfig. The context is `adhar` for the default cluster name, or `adhar-<name>` if you passed `--name`.

Check which cluster you are on, and that the CLI can reach it:

```bash
kubectl config current-context      # kind-adhar locally; adhar (or adhar-<name>) on a cloud
adhar get status                    # works only if the CLI can reach the platform
```

## Global flags

| Flag | Default | Effect |
|---|---|---|
| `-v, --verbose` | `false` | More detailed output |
| `--debug` | `false` | Debug mode |
| `--log-level <level>` | `info` | `debug`, `info`, `warn`, `error` or `fatal` |
| `--kubeconfig <path>` | — | Kubeconfig to use for platform requests |
| `--no-color` | `false` | Turn off colour (so does `NO_COLOR`) |
| `--colored-logs` | `true` | Colour log lines |
| `--theme <auto\|dark\|light>` | `auto` | Colour theme for formatted output |
| `--no-header` / `--no-footer` | `false` | Hide the banner / closing line |

## Administer: platform lifecycle

### `adhar up`

Creates the platform, or brings an existing one up to date. By default it makes a local Kind cluster; with `-f` it builds a cloud environment from your config file.

```text
adhar up [flags]
```

| Flag | Default | Effect |
|---|---|---|
| `-f, --file <path>` | — | Build from a config file (cloud) |
| `--env <name>` | every environment in the file | Build one environment only. Always pass it with `-f` |
| `--name <name>` | `adhar` | Cluster name. `adhar down --name` must match |
| `-d, --dry-run` | `false` | Show what would happen, change nothing |
| `--recreate` | `false` | **Destructive:** delete the existing cluster first |
| `--kube-version <v>` | `v1.37.0` | Kubernetes version, on any provider |
| `--apps-timeout <duration>` | `30m` locally, `45m` on a cloud | How long to wait for the Adhar Console to be Synced, Healthy and serving. `0` exits as soon as the foundation is ready |
| `--host <name>` | `adhar.localtest.me` | Platform host name (local) |
| `--port <n>` | `8443` | HTTPS port on your machine (local). HTTP is `n − 363` (8443 → 8080). If the port is busy, the next free one is used |
| `--extra-ports <map>` | — | Extra ports to open on your machine, for example `22:32222,9090:39090` |
| `--kind-config <path>` | — | Your own Kind configuration file or URL |
| `--ha` | `false` | Run the local foundation in high-availability (HA) mode. Cloud configs use `enableHAMode` instead |
| `--dev-password` | `false` | Set the Argo CD and Gitea admin passwords to `developer` |
| `--in-cluster` | `false` | Install the controller manager, so the platform keeps fixing itself after the CLI exits |
| `--controller-image <image>` | `ghcr.io/adhar-io/adhar:<version>` | Image for that controller manager |
| `-p, --package <dir>` | — | Extra package folders. A platform stack folder here replaces the built-in stack |
| `-e, --package-custom-file <pkg:file>` | — | Files that customise a package, for example `argocd:/tmp/argocd.yaml` |
| `-v, --verbose` | `false` | Detailed logs per stage instead of the short checklist |

```bash
adhar up                                   # local platform on Kind
adhar up -f config.yaml --env dev          # one cloud environment
```

`adhar up` is safe to run again. Without `--recreate`, it picks up from the first step that has not finished.

### `adhar down`

Removes an environment, then its disks (block volumes).

```text
adhar down [flags]
```

| Flag | Default | Effect |
|---|---|---|
| `-f, --file <path>` | — | The config file that describes the environment |
| `--env <name>` | every environment in the file | The environment to remove |
| `--name <name>` | `adhar` | Cluster name; must match `adhar up --name` |
| `-y, --yes` / `--force` | `false` | Do not ask for confirmation |
| `--keep-volumes` | `false` | Keep the cluster's disks and their data. Refused on AKS, which deletes its disks with the cluster |
| `--purge-orphaned-volumes` | `false` | Also delete unattached `pvc-*` disks in the region that carry no other cluster's tag and no install id. Only safe when no other Kubernetes cluster uses that region |
| `--purge-image-cache` | `false` | Also remove the local Kind image-cache containers and volume |

```bash
adhar down                                           # the local Kind platform
adhar down -f config.yaml --env dev                  # one cloud environment, then its disks
```

How disks are handled:

- `adhar up` gives each cluster an install id, and every disk the cluster creates is tagged with it. Once the cluster is gone, `adhar down` lists exactly those disks, asks, deletes them, and checks with the cloud that each one is gone. Running it again finishes anything left over.
- `--yes` never deletes disks you chose to keep before, disks from before install ids existed, or disks of a cluster Adhar never saw deleted. For those, you must type a confirmation in a terminal.
- If a lookup cannot finish, the teardown stops. It never assumes "already gone".
- If the config file cannot be loaded or is not valid, `adhar down` stops before it asks you to confirm, and deletes nothing.
- A `clusterMode: provided` cluster loses nothing.

### `adhar config`

Creates, checks, shows and edits `config.yaml`. `-f/--file` picks the file on every subcommand.

| Command | What it does | Key flags |
|---|---|---|
| `config create` | Create a new file | `-p/--provider` (default `kind`), `-r/--region`, `-n/--name` (output path, default `./config.yaml`), `--force` |
| `config validate [file]` | Check a file for mistakes | — |
| `config view` | Print the configuration as loaded; `config export --resolve` merges templates into each environment | `-o yaml\|json` (default `yaml`) |
| `config get [key]` / `config set [key] [value]` | Read or change a `globalSettings` value | — |
| `config export` | Write out the loaded configuration | `--resolve` (merge templates into each environment), `--format yaml\|json`, `-o/--output <file>` |
| `config list-templates` | List environment templates | — |

```bash
adhar config create --provider gcp --region us-central1 --name config.yaml
adhar config validate config.yaml
adhar config set enableHAMode true         # same as editing globalSettings.enableHAMode in the file
adhar config export --resolve -o resolved.yaml
```

### `adhar stack`

Turns platform packages on and off, and shows their state. Aliases: `platform`, `packages`.

```diagram
npb-stack-change-flow
```

| Command | What it does | Key flags |
|---|---|---|
| `stack list` | Every package: what is declared versus what is running | `--category <name>`, `--enabled`, `--problems` |
| `stack status [package]` | How settled the whole platform is, or one package's state | same as `list` |
| `stack describe <package>` | A package's contract, live state and dependencies | — |
| `stack enable <package>...` | Turn packages on: edits the ApplicationSet and environment config | `-y/--yes` |
| `stack disable <package>...` | Turn packages off; Argo CD then **uninstalls** them | `-y/--yes` |
| `stack export <directory>` | Copy the stack built into this binary to a folder you can edit | — |
| `stack conflicts` | Packages that cannot run together, and any your profile breaks | — |
| `stack sync [package]...` | Ask Argo CD to compare again now, instead of at the next scheduled check | — |
| `stack verify` | Record each package's verification state from live health | `--write` |

Flags for every `stack` command: `--profile local|production` (default: detected from the cluster), `--stack-dir` (default: the built-in stack), `-n/--namespace` (default `adhar-system`), `--json`.

```bash
adhar stack list --problems                # only packages that are not Synced and Healthy
adhar stack enable loki --profile production
```

`stack enable` and `stack disable` only edit files, so they need an editable stack. Each package entry has an `enabled: "true"` or `"false"` switch, and you can edit it yourself instead. Nothing reaches the cluster until you run `adhar upgrade`.

```bash
adhar stack export ./stack             # copy the built-in stack to a folder you can edit
export ADHAR_STACK_DIR=$PWD/stack      # adhar now reads and edits this copy
```

### `adhar controller`

Runs the controller manager. This is what the in-cluster Deployment runs; you rarely call it yourself.

| Flag | Default |
|---|---|
| `--platform-name` | `adhar` |
| `--namespace` | `adhar-system` |
| `--leader-elect` | `true` |
| `--health-probe-bind-address` | `:8081` |
| `--metrics-bind-address` | `0` (off) |
| `--stack-dir` | — |

## Operate: day-2

### `adhar upgrade`

Brings the foundation up to this binary's version, shows what will change in the stack, pushes the stack to Gitea, and syncs again.

```text
adhar upgrade [flags]
adhar upgrade split-planes [--execute] [--name <data-plane>]
```

| Flag | Default | Effect |
|---|---|---|
| `--diff-only` | `false` | Show what would change, change nothing |
| `-y, --yes` | `false` | Apply without asking (for CI) |
| `--skip-foundation` | `false` | Only compare and sync the stack |
| `--stack-dir <dir>` | the built-in stack | The stack folder to compare and push |
| `--name <name>` | `adhar` | The `AdharPlatform` resource. On a cloud cluster it is named after the environment |

```bash
adhar upgrade --diff-only && adhar upgrade --yes
```

`upgrade split-planes` turns one cluster that does both jobs into a separate control plane and data plane. It only prints the plan unless you pass `--execute`; `--name` (default `local`) names the new data plane.

### `adhar cluster`

Creates, resizes, upgrades and inspects provider clusters. Pass `-f/--file` for any cloud cluster.

| Command | What it does | Key flags |
|---|---|---|
| `cluster create [name]` | Create a cluster | `-p/--provider` (default `kind`), `-r/--region`, `--version` (default `v1.37.0`), `--worker-replicas` (default: the provider's, 2 on every cloud), `--control-plane-replicas` (default `1`), `--instance-type`, `--control-plane-instance-type`, `-f/--file` |
| `cluster list` | List clusters | `-f/--file` |
| `cluster status [name]` | Show a cluster's status | `-f/--file` |
| `cluster scale <name>` | Set the number of worker nodes in one node group | `--workers <n>` (required), `--node-group workers\|batch` (default `workers`), `-e/--env`, `-p/--provider` (optional; every configured provider is searched), `-f/--file` |
| `cluster upgrade [name]` | Upgrade Kubernetes | `--version <v>` (required), `-p/--provider`, `-f/--file` |
| `cluster kubeconfig [name]` | Fetch the kubeconfig and add it to yours | `--print-only`, `-o/--output <file>`, `--set-current-context` |
| `cluster oidc [name]` | Make the cluster's API server accept the platform's Keycloak logins | `-p/--provider`, `-f/--file` |
| `cluster debug [name]` / `cluster investigate [name]` | Inspect the machine / its network connections | `-f/--file` on `investigate` |
| `cluster delete [name]` | Delete a cluster | `--force`, `--purge-orphaned-volumes`, `-f/--file` |

```bash
adhar cluster scale adhar --workers 5 --env prod -f config.yaml
adhar cluster scale adhar --node-group batch --workers 2 --env prod -f config.yaml
```

`cluster scale` rebuilds the provider the way `adhar up` built it for that environment: its region, cluster settings and batch pool. So, when a batch pool has lost every node, `--node-group batch` adds nodes of the pool's own machine type. Pass `--env` whenever several environments share one cluster name (with the default `isolation: namespace`, they all use `adhar`). Without it, the CLI falls back to the provider settings alone.

On a cluster whose nodes serve traffic directly, with no load balancer (Civo, and `custom` hosts), `cluster scale` also updates the list of node addresses the platform publishes in DNS. DNS follows within a few minutes.

### `adhar gameday`

Plans, runs and reviews [game days](/docs/core-concepts/workflows#game-days): a planned failure with a stated expectation, run on purpose to see whether the system copes. Aliases: `gamedays`, `gd`.

| Command | What it does | Key flags |
|---|---|---|
| `gameday templates` | List the plan templates and scenarios in the catalogue | — |
| `gameday plan new <template> <name>` | Print a plan as YAML, made from a template. It creates nothing | `--app`, `--env dev\|test\|prod` (default `test`), `--database`, `--batch-job`, `--mode attended\|unattended` |
| `gameday plan apply` | Apply a plan, as you. The platform validates it | `-f/--file` |
| `gameday plan show <plan>` | A plan's validation result, estimate, target namespace and template | — |
| `gameday run <plan>` | Start a run of a plan, as you | `--wait`, `--timeout` (default `4h`), `--allow-failure`, `--out <dir>` |
| `gameday status <run>` | A run's stages, checkpoints, fault verdicts and outcome | — |
| `gameday approve <run>` | Answer a waiting checkpoint: go on, or stop there with `--abort` | `--abort`, `--node`, `--note`, `--token` |
| `gameday abort <run>` | Stop a run. The revert and the report still run | `--reason` |
| `gameday safety [status\|engage\|release]` | Read or set the safety lever. While it is engaged, every game day stops | `--reason` |
| `gameday draft <name>` | Draft a plan from an incident write-up with the platform's model. It writes a file and never runs anything | `--from-incident <file>` (or `-` for stdin), `--app`, `--env` (default `test`), `--incident-id`, `--model` (default `local/default`), `--out <file>`, `--ai-endpoint` |

Flags for every `gameday` command: `-n/--namespace` (the project's home namespace, where its plans live), `-o table|json|yaml`.

```bash
adhar gameday plan new <template> checkout-drill --app checkout --env test > drill.yaml
adhar gameday plan apply -f drill.yaml -n payments
adhar gameday run checkout-drill -n payments --wait
```

With `--wait`, `gameday run` exits non-zero unless the verdict is Passed; `--allow-failure` makes it exit `0` whatever the verdict. Every command is described in the [Workflow API reference](/docs/reference/workflow-api#game-days).

### `adhar scale`

Changes how many copies of a Deployment or StatefulSet run, or adds an autoscaler. Subcommands: `up`, `down`, `auto`, `status`, `optimize`.

Shared flags: `-d/--deployment`, `-r/--replicas`, `-s/--namespace`, `-t/--type` (`deployment`, `statefulset`, `hpa`), `-i/--timeout` (default `5m`). `scale auto` adds `--min` (default `1`), `--max` (default `5`) and `--cpu` (default `80`).

```bash
adhar scale auto -d orders-api --min 2 --max 6 --cpu 70 -s team-payments
```

### `adhar backup` and `adhar restore`

Velero backups, schedules and restores.

| Command | What it does | Key flags |
|---|---|---|
| `backup create [name]` | Make a backup | `--include-namespaces`, `-x/--exclude-namespaces`, `--ttl` (default `720h`), `--storage-location`, `-t/--type full\|selective` (default `full`) |
| `backup list` / `status [name]` / `verify [name]` | Look at backups | `--detailed`, `-l/--limit`, `-s/--sort date\|name` on `list` |
| `backup delete [name]` | Delete backups | `-f/--force`, `-p/--pattern <glob>` |
| `backup schedule create [name]` | Make a backup schedule | `-i/--interval hourly\|daily\|weekly\|monthly` (default `daily`), `-t/--time` (default `02:00`), `--cron` |
| `backup schedule list` / `enable` / `disable` / `delete` | Manage schedules | — |
| `restore full [backup]` | Restore everything | `--from-backup`, `--name`, `--dry-run` |
| `restore selective [backup]` | Restore part of a backup | `--from-backup`, `--include-namespaces`, `--include-resources`, `--selector` |
| `restore database [backup]` | Restore one database namespace | `--from-backup`, `-n/--namespace` (required), `--selector` |
| `restore create` / `list` / `status [name]` / `verify [name]` / `config` | Start and inspect restores | `--from-backup` on `create` |

```bash
adhar backup create pre-upgrade --include-namespaces adhar-system --ttl 168h
adhar restore selective --from-backup pre-upgrade --include-namespaces team-payments
```

Velero is on in the production profile only.

## Observe: health, logs, metrics and traces

### `adhar get`

Shows platform state. Every subcommand takes `-o table|json|yaml`, `-n <namespace>` and `-A`.

| Command | What it shows | Key flags |
|---|---|---|
| `get status` | `AdharPlatform` conditions and package health | `-w/--watch`, `--events`, `--service-details` |
| `get applications` (`apps`) | Your own applications and their environments, not the platform's packages | `-l/--selector`, `--endpoints`, `--workloads`, `--resources` |
| `get all` | An overview of everything | `--detailed`, `--summary` (default) |
| `get secrets` | Platform logins and passwords. By default: Argo CD, Gitea, the Keycloak admin and, on a local (Kind) platform only, the Keycloak test users | `-p/--provider <name>` (`argocd`, `gitea`, `keycloak`, `adhar-console`, `openbao`, `vault`, `postgres`, `redis`, `harbor`, `rustfs`), `-a/--all` |
| `get cluster [name]` | Cluster state | `-d/--detailed` |
| `get environments` (`envs`) | Environment namespaces | `--quotas`, `--policies`, `--resources` |
| `get dataplanes` (`dp`) / `get agents` | Registered data planes / AI agent workloads | — |

```bash
adhar get status --watch                   # live conditions while a sync runs
adhar get secrets -p argocd                # one set of logins
```

The test users (`user1@noreply.com`, `user2@noreply.com`) exist only on the local profile. On any other platform, `get secrets` leaves them out. Sign in as the Keycloak admin and create a real user.

### `adhar health`, `adhar logs`, `adhar events`, `adhar network`

| Command | What it does | Key flags |
|---|---|---|
| `health check` | Run health checks | `--all`, `-c/--component`, `-n/--namespace`, `-t/--timeout` (default `30s`) |
| `health report` | Write a health report | `-f/--format table\|json\|yaml\|html`, `-o/--output <file>` |
| `health history` | Health over time | `-d/--days` (default `30`), `-c/--component` |
| `logs` (`search [query]`, `stream`, `export`) | Platform logs | `-c/--component`, `-n/--namespace`, `-s/--search`, `-l/--lines` (default `100`), `-f/--follow`, `--level`, `--since`, `--until` |
| `events list` | Recent platform events | `--since <duration>`, `--domain` (`platform`, `cluster`, `tenancy`, `delivery`, `ai`, `batch`, `workflow`, `resilience`), `--type`, `--subject`, `--limit` (default `200`), `--bridge <url>`, `-o table\|json` |
| `events tail` / `events topics` | Follow new events / describe the eight topics, one per domain | `--domain`, `--type`, `--subject`, `--bridge <url>` on `tail` |
| `network diagnose` | Network plugin (CNI) status and network resources | `-n/--namespace` |
| `network connectivity` | Whether two services can reach each other | `-f/--from`, `-t/--to`, `-n/--namespace` |
| `network traffic` / `network policy` | Traffic-path status / list or manage NetworkPolicies | `-a/--action apply\|validate\|delete`, `-f/--file` on `policy` |

```bash
adhar health check --all
adhar logs --namespace checkout --search timeout --lines 200
adhar events list --since 1h --domain delivery
adhar network connectivity --from frontend --to orders-api -n team-payments
```

### `adhar metrics` and `adhar traces`

| Command | Subcommands | Key flags |
|---|---|---|
| `metrics` | `list`, `alert`, `dashboard`, `create`, `export` | `-q/--query <promql>` (default `up`), `--prometheus-url`, `--grafana-url` |
| `traces` | `list`, `search`, `analyze`, `export`, `config` | `-e/--service`, `--tags`, `-i/--trace <id>`, `-l/--limit` (default `20`), `--tempo-url`, `--tenant` |

The default `--prometheus-url` and `--tempo-url` point at services that do not exist on an Adhar cluster. Port-forward the service and pass its URL. Tempo is on in the production profile only.

Tempo keeps each organisation's traces apart. Each organisation is a **tenant**, and a query must name one. `--tenant` picks the tenant. It defaults to `$ADHAR_TRACES_TENANT`, else `adhar`, the platform's own organisation. Platform staff can read several tenants at once by joining them with `|`. Traces stored before the split are in the tenant `single-tenant`.

```bash
kubectl -n adhar-system port-forward svc/prometheus-kube-prometheus-prometheus 9090:9090 &
adhar metrics list --query 'up{job="checkout"}' --prometheus-url http://localhost:9090

kubectl -n adhar-system port-forward svc/tempo 3200:3200 &
adhar traces search --service checkout --tags 'http.status_code=500' \
  --tempo-url http://localhost:3200 --tenant acme
```

## Develop: build, ship and self-serve

### `adhar application`

Deploys and manages your applications. Aliases: `apps`, `app`. `-n/--namespace` defaults to `dev`. The exception: when you leave the flag off, `status` and `delete` look in `adhar-system` first, then in `dev`.

| Command | What it does | Key flags |
|---|---|---|
| `application deploy [name]` | Deploy from a template, a repository or a file | `-t/--template`, `-r/--repo`, `-f/--file`, `--path`, `--param key=value`, `--env` (default `dev`), `--project` (default `adhar`), `--dest-namespace`, `--version`, `-w/--wait`, `--timeout` (default `10m`) |
| `application list` | List applications | `-A`, `-l/--selector`, `--show-labels` |
| `application status [name]` | Show an application's status | `-d/--detailed` |
| `application scale [name]` | Change how many copies of the app's Deployment run | `-r/--replicas` |
| `application restart [name]` | Restart that Deployment's pods one by one | — |
| `application bind [name] [service]` | Give that Deployment a backing service's connection Secret, as environment variables (`envFrom`) | `--secret` (default `<service>-app`) |
| `application delete [name]` | Delete an application | `-f/--force` |
| `application templates [template]` | List the golden-path templates, or describe one | — |

```bash
adhar application templates                # what --template accepts
adhar application deploy my-app --template go-web-service --param port=8080 --wait
adhar application deploy my-app --repo https://github.com/org/repo --path manifests --dest-namespace my-team --project default --wait
```

`application deploy` takes exactly one source, and the source decides which flags apply:

| Flag | With `--template` | With `--repo` or `--file` |
|---|---|---|
| `--param key=value` | Sets a template setting. Can be repeated | Not used |
| `--env` | The environment in the generated hostname. Default `dev` | Not used |
| `--project` | The platform Project the application belongs to. Default `adhar`; it must exist | The Argo CD project. It must allow the target namespace; the default `adhar` allows only `adhar`, `dev`, `test` and `prod` |
| `--path` | **Refused** unless the template creates `<path>/envs/`. Leave it off; the template sets its own path | The folder Argo CD deploys |
| `-n/--namespace` | **Ignored**, with a warning. The `Application` is always created in `adhar-system` | The namespace of the `Application`. Default `dev` |
| `--dest-namespace`, `--dest-server` | **Ignored**, with a warning. The project's environments decide where the application runs | Where the workload runs. `--dest-namespace` defaults to `-n` |
| `--version` | **Ignored**, with a warning. The generated app follows `main` | The Git revision to deploy |
| `-w/--wait`, `--timeout` | Wait until the application reports healthy | Same |

A template deploy sets up an application with several environments. The platform makes one Argo CD Application per environment of the project (`<project>-<name>-dev`, `-test`, `-prod`) and a Kargo Warehouse, and serves each environment at `<name>.<environment>.<host>`. A `--repo` deploy makes a single Argo CD Application for the path you name.

**The YAML way:** `--repo` and `--file` both come down to a platform `Application` resource. Write it as a file and commit it, or pass it with `--file`. See [Deploy a Database-Backed Service](/docs/guides/deploy-a-database-backed-service#3-deploy-your-repository).

Templates come from the `adhar/adhar-templates` repository in the platform's Gitea, the same set the Console's Create wizard offers. Template services run as Argo Rollouts, so `scale`, `restart` and `bind`, which act on a Deployment, do not apply to them: change `deploy/` in the repository and push. See [Your First Service](/docs/getting-started/first-service).

### `adhar push`, `adhar routes` and `adhar dev`

| Command | What it does | Key flags |
|---|---|---|
| `push <name>` | Create the Deployment and Service for a service that `app-ci` built | `--git-url` (required), `--subpath`, `--wait` |
| `routes new` | The same, in the `routes` group | `--name` (required), `--git-url` (required), `--subpath`, `--wait` |
| `routes list` / `show` / `test` / `monitor` / `create` | Look at and create Services and their routes | `-n/--name`, `-s/--namespace`, `-p/--port`, `-t/--type` |
| `dev [name]` | Run your local code in a dev namespace and sync it again on every save | `--port` (default `8080`), `--local-port`, `--no-forward`, `--keep`, `--debounce` (default `300ms`), `--image`, `--command`, `-n/--namespace` (default `dev-<name>`) |

```bash
adhar push orders-api --git-url https://github.com/acme/orders --wait
adhar dev orders-api --port 8080
```

`push` and `routes new` run the Tekton `new-service` pipeline. It creates a Deployment and Service that run the image `app-ci` built; it does not build the image. `--wait` waits for the pipeline run, not for the pod. See [Your First Service](/docs/getting-started/first-service#what-adhar-push-does-today). `routes` has the aliases `service`, `svc` and `route`.

### `adhar organisation` and `adhar team`

These commands manage the top two levels of the ownership hierarchy. Each command writes the same resources the Console writes, in `adhar-system`. You need the right to create `organisations` and `teams` there, which platform admins have.

| Command | What it does | Key flags |
|---|---|---|
| `organisation create <name>` | Create an organisation, its first team "Platform Team" (`platform`, in an object named `<name>-platform`) and its default project `<name>` (environments `<name>-dev`, `-test`, `-prod`). This is what the Console's onboarding creates | `--display-name`, `--description`, `--cpu`/`--memory`/`--pods` (the home namespace's quota; defaults `8`, `16Gi`, `50`), `--no-default-project`, `--wait`, `--timeout` (default `10m`) |
| `organisation list` / `status <name>` | List organisations, or show what the control plane has set up for one: namespace, Gitea organisation, Keycloak groups, delivery store, teams and each condition | `-o table\|json\|yaml` |
| `team create <name>` | Create a team in an organisation. The organisation must exist | `--org` (required), `--display-name`, `--description`, `--gitea-permission read\|write\|admin` (default `write`), `--wait`, `--timeout` |
| `team list` / `status <name>` | List teams (one organisation's with `--org`), or show one team: its Keycloak group, Gitea team, batch queues and conditions | `--org` (required for `status`), `-o` |

```bash
adhar organisation create acme --display-name "Acme Corp" --wait
adhar team create payments --org acme --display-name Payments
adhar auth group add-member ws-team-acme.payments alice@example.com
```

What happens after `create`:

- **The control plane sets it up.** `--wait` follows the conditions the Console follows: `CredentialsReady` for an organisation (its Gitea organisation, Harbor project, storage, messaging and delivery credentials), `GiteaTeamReady` for a team, `TenancyReady` for the project. A name the control plane refuses ends the wait at once with its reason.
- **The Console creates the Keycloak groups** (`org-<name>`, `org-<name>-admin`, `ws-team-<org>.<team>`) and lists the organisation within a minute of the control plane accepting it. Nobody is put in them: platform admins administer every organisation, and you add anyone else in the Console (**Settings → Members**, **Settings → Teams**) or with `adhar auth group add-member` once the group exists.
- **A re-run changes nothing that exists.** If the platform or the Console already declares the same organisation or team, the command says so and writes nothing. If a team's usual object name `<org>-<team>` belongs to a different team (`acme` + `x-y` and `acme-x` + `y` both make `acme-x-y`), it uses the same alternative name the Console would.
- **Names are checked first.** A name the control plane would refuse is refused before anything is written: `dev`, `test`, `prod`, `default`, `kube-*` and other system namespaces, a name ending in `-admin`, and the team names `owners`, `members` and `delivery`.

There is no `delete`. Deleting an organisation or team also removes its Keycloak groups and the Console's record, and the Console refuses while other people are still members. Do it in the Console (**Settings → Danger zone** for an organisation, **Settings → Teams** for a team). A deleted organisation's name stays reserved until a platform admin purges what it left behind.

### `adhar project` and `adhar pipeline`

| Command | What it does | Key flags |
|---|---|---|
| `project create` | Create a Project and its namespace | `--name`, `--org`, `--team` (all required), `--tier dev\|test\|prod` (default `dev`), `--cpu` (default `4`), `--memory` (default `8Gi`), `--pods` (default `30`), `--no-repo` |
| `pipeline create` | Create a pipeline | `-n/--name`, `-t/--type build\|deploy\|test\|release\|integration` (both required), `-s/--namespace` (default `default`) |
| `pipeline run` / `status` / `list` | Run and check pipelines | `-n/--name`, `-s/--namespace`, `-i/--timeout` (default `30m`) |
| `pipeline template list` | **Deprecated.** Lists Argo WorkflowTemplates. Use [`adhar workflow`](#adhar-workflow) instead; this alias will be removed | — |

```bash
adhar project create --name payments --org acme --team payments --tier dev
adhar pipeline run --name orders-ci -s payments
```

**The YAML way:** `project create` writes a `Project` resource. To keep it in Git, write the `Project` file yourself. See [Onboard a Team](/docs/guides/onboard-a-team#step-4--create-the-teams-project).

### `adhar repo`

Gives a team a code repository in one request. A *repository* here is three things together:

- the Gitea repository,
- the CI webhook that builds every push,
- the Harbor project the built images go to.

With `--packages` it also gets Nexus package repositories. Aliases: `repos`, `repository`, `repositories`.

| Command | What it does | Key flags |
|---|---|---|
| `repo create <name>` | Ask for a repository | `--team` (its Gitea team gets access), `--project`, `--description`, `--branch` (default `main`), `--public`, `--no-ci`, `--no-images`, `--image-project` (default: the organisation's), `--packages npm,maven2,pypi,raw,docker,nuget,helm`, `--organisation` (only in `adhar-system`) |
| `repo list` / `status <name>` | List requests / show one repository's readiness, clone URL and image repository | — |
| `repo delete <name>` | Delete the request. The Gitea repository, images and packages are **kept** | — |

Flags for every `repo` command: `-n/--namespace` (default `adhar-system`), `-o table|json|yaml`.

```bash
adhar repo create payments-api -n payments --team payments
adhar repo status payments-api -n payments
```

How it behaves:

- **Private by default.** Pass `--public` to let every Gitea user read it.
- **Your organisation's.** In a team's namespace the repository belongs to that namespace's organisation. It is granted to `--team` and to the organisation's delivery bot, which promotes releases. Naming another organisation is refused.
- **Never overwrites.** Each piece is created only if it is missing. An existing repository's content is never touched.

You rarely need this for an application: every `Application` asks for its own repository. Use it for a library, a monorepo, or code that nothing deploys yet.

**The YAML way:** `repo create` writes a `Repository` resource. See [Onboard a Team](/docs/guides/onboard-a-team#step-6--give-the-team-its-tools).

### `adhar release`

Promotes one build of an application into an environment. New builds reach `dev` and `test` on their own; `prod` needs a release. Aliases: `releases`, `rel`.

A release names a **Freight**: the fixed name Kargo gives one set of build outputs. It is a long hash, and never a movable alias. Find it in the Console's Delivery view, or with `kargo get freight --project <project>`.

| Command | What it does | Key flags |
|---|---|---|
| `release create <name>` | Promote a Freight into an environment | `-a/--app`, `--freight` (both required), `-e/--env dev\|test\|prod` (default `prod`), `--reason` (for example the change ticket; recorded on the promotion) |
| `release list` / `status <name>` | List a project's releases / show one release's phase and what it waits on | — |

Flags for every `release` command: `-p/--project` (required unless you pass `-n`), `-n/--namespace` (default: the project's namespace), `-o table|json|yaml`.

```bash
adhar release create checkout-prod-1 --project payments --app checkout --env prod \
  --freight <freight-name> --reason "CHANGE-4821"
adhar release status checkout-prod-1 --project payments
```

A release is one attempt. To promote again, create a new one; do not edit the old one. In a team's namespace, a release can promote only that organisation's projects.

**The YAML way:** `release create` writes a `Release` resource, which can go through a pull request. See [Promote Across Environments](/docs/guides/promote-across-environments#step-4--promote-to-prod-with-a-release).

### `adhar database`, `adhar cache`, `adhar bucket` and `adhar storage`

Use these commands to ask for infrastructure yourself. Watch the namespace defaults: `database` uses `default`, `cache` and `bucket` use the platform namespace (`adhar-system`), and `storage` takes `-s`. Pass your team's namespace every time.

| Command | What it does | Key flags |
|---|---|---|
| `database create` | Ask for a database | `-n/--name`, `--engine` (`postgresql`, `mysql`, `mariadb`, `mongodb`, `redis`), `--version` (required), `--size`, `--instance-class`, `--namespace` |
| `database list` / `status [name]` / `health` / `delete [name]` | Look at and delete databases | `-f/--force` on `delete` |
| `database backup` | Back up (CNPG) | `--method barmanObjectStore\|volumeSnapshot\|plugin` (default `barmanObjectStore`) |
| `database restore` | Restore into a new database cluster | `-b/--backup`, `--target` (default `<name>-restored`), `--size` (default `1Gi`) |
| `database migrate` | Run schema migrations | `-a/--action up\|down\|status` (default `status`), `--path` (default `/migrations`), `--image` (default `migrate/migrate:4`), `--secret` |
| `cache create <name>` | Ask for a Valkey cache (Valkey speaks the Redis protocol, so every Redis client works) | `--replicas` (0–5, default `0`: one instance, no failover), `--nodes` (1–6, default `1`; more than one splits the keys across nodes), `--max-memory` per node (default `256Mi`; at the limit the cache removes keys to make room), `--password` |
| `cache list` / `status <name>` / `connection <name>` / `delete <name>` | Look at caches; `connection` shows where the host, port and URI are stored | — |
| `bucket create <name>` | Ask for an S3 bucket | `--size` (hard limit in whole GiB or TiB, such as `100Gi`), `--versioning`, `--expire-after <days>`, `--public` (anyone inside the cluster can read it), `--keep-data` (default `true`) |
| `bucket list` / `status <name>` / `credentials <name>` / `delete <name>` | Look at buckets; `credentials` shows where the endpoint and keys are stored | — |
| `storage create` / `list` / `snapshot` / `monitor` / `optimize` | Disks (PersistentVolumeClaims) and snapshots | `-n/--name`, `-z/--size`, `-c/--class`, `-s/--namespace` |

`cache` and `bucket` take `-n/--namespace` and `-o table|json|yaml` on every subcommand.

```bash
adhar database create --name orders --engine postgresql --version 16 --size 20Gi --namespace payments
adhar cache create sessions --replicas 2 --max-memory 512Mi --password -n payments
adhar bucket create uploads --size 100Gi --expire-after 30 -n payments
adhar application bind my-app orders -n payments      # give a Deployment the connection Secret
```

Things to know:

- **A cache is always Valkey.** `--engine redis` is refused. For a plain Redis server, use `adhar database create --engine redis`.
- **A team's bucket carries the organisation's name.** In a team's namespace the S3 bucket is called `<organisation>.<name>`, and its keys reach only that organisation's buckets.
- **Set `--size` and `--expire-after`.** A bucket with neither can fill the whole object store.
- **Deleting a bucket keeps its data** unless it was created with `--keep-data=false`.
- **Older requests.** Caches that an older release created as a `Database` show in `adhar database list`. Buckets created as `Storage` show in `adhar storage list`.

**The YAML way:** `database create` writes a `Database` resource, `cache create` a `Cache` and `bucket create` a `Bucket`. To keep the request in Git, write the file instead. See [Deploy a Database-Backed Service](/docs/guides/deploy-a-database-backed-service#2-request-the-database) and [Control Plane](/docs/core-concepts/control-plane#a-cache-and-a-bucket).

`database` has the alias `db`. `cache` has the aliases `valkey` and `redis`; `bucket` has `objectstore`.

### `adhar function`

Runs an existing image as a [Function](/docs/core-concepts/functions) that scales down to zero when idle. Aliases: `fn`, `functions`. It creates no repository, build or promotion. For a function delivered dev → test → prod, create it from a function template in the Console.

| Command | What it does | Key flags |
|---|---|---|
| `function create <name>` | Create a Function | `--image` (required), `--runtime node20\|python312\|go122\|custom` (default `node20`), `--trigger http\|cloudevent\|topic\|bucket\|cron` (default `http`), `--event-source`, `--port` (default `8080`), `--min-scale` (default `0`), `--max-scale` (default `20`), `--target-concurrency` (default `100`), `--timeout` seconds (default `30`) |
| `function list` / `status <name>` / `delete <name>` | Look at and delete functions | — |

`-n/--namespace` defaults to `adhar-system`. Pass an environment namespace such as `dev`, so the function lands in that environment and is protected by its network rules.

```bash
adhar function create echo -n dev --image <image> --min-scale 0 --max-scale 5 --timeout 60
```

**The YAML way:** a `Function` file. Lists of triggers, visibility, hostnames, `env` and Dapr have no flags, so for those, write the YAML and apply it with `kubectl apply`. See the [Function API reference](/docs/reference/function-api#adhar-function).

### `adhar batch`

Runs and operates [batch jobs](/docs/core-concepts/batch). The job itself is defined in a `BatchJob` YAML file; these commands start, watch and repair its runs. Aliases: `batchjob`, `batchjobs`.

| Command | What it does | Key flags |
|---|---|---|
| `batch list` / `describe <job>` | List BatchJobs / show one job's definition, schedule and last runs | `-A/--all-namespaces` on `list` |
| `batch run <job>` | Start a run, named after its identifying parameters. `--smoke` starts the job's smoke run | `-p/--param key=value`, `--wait`, `--follow`, `--smoke`, `--timeout` |
| `batch runs <job>` | List a job's runs | `--status`, `--limit` (default `20`) |
| `batch logs <run>` | Print a run's pod logs | `-f/--follow`, `--role manager\|worker`, `--index` |
| `batch stop <run>` / `resume <run>` / `restart <run>` | Stop at the next chunk boundary / continue from the last saved point / restart a failed run as `<run>-r<n>` | — |
| `batch hold <job>` / `release <job>` | Pause or resume a job's schedule | `--reason` (required on `hold`) |
| `batch backfill <job>` | Run once for each business date in a range, at most 366 dates | `--from`, `--to` (`yyyy-mm-dd`), `--parallel` (default `1`), `-p/--param`, `--wait` |
| `batch history <job>` | The job's `adhar.batch` events (90 days) and the run-summary archive for older runs | `--since`, `--limit` (default `200`), `--archive` (default `true`), `--archive-url` |
| `batch dlq <job>` | Counts of failed items set aside (dead-lettered) per execution; `--replay` processes them again | `--replay`, `--execution`, `--wait`, `--no-events` (count only the runs still on the cluster) |
| `batch recover <run>` / `abandon <run>` | Recover an execution left `STARTED` by a process that died / mark one `ABANDONED` so the same run can start again | `--execution`, `--wait` |
| `batch queues` / `schedules` | Volcano queues / schedules that services report | `--team <org>-<team>` on `queues`; `-A` on `schedules` |

Flags for every `batch` command: `-n/--namespace` (default: the `dev` environment), `--env dev|test|prod`, `--project` (default `adhar`), `-o table|json|yaml`.

```bash
adhar batch run importer --env prod -p businessDate=2026-11-03 --wait --follow
```

With `--wait`, `batch run` exits with the run's exit code. The [BatchJob API reference](/docs/reference/batch-job-api#command-line) covers each command in detail.

### `adhar workflow`

Runs and operates [workflows](/docs/core-concepts/workflows): a set of steps that run in order, can wait for a person to approve, and can be retried. It covers both engines: Argo Workflows, and durable workflows on Temporal. Definitions are kept in Git. This command publishes definitions, starts runs, and watches and acts on those runs. The Console's Workflows area does the same things to the same objects. Aliases: `wf`, `workflows`.

**Runs.**

| Command | What it does | Key flags |
|---|---|---|
| `workflow list` (alias `ls`) | List runs | `-A/--all-namespaces`, `--template`, `--phase`, `--mine`, `--archived`, `--since 7d`, `--limit` (default `200`); for Temporal: `--definition`, `--status`, `--code` |
| `workflow submit` | Start a run from a saved template or schedule | `--from template/NAME\|cluster-template/NAME\|cron/NAME`, `-p/--parameter key=value`, `--wait`, `--watch`, `--timeout`; for Temporal: `--type`, `--task-queue`, `-d/--data`, `--parameters-json` |
| `workflow get <run>` / `watch <run>` / `logs <run>` | Show a run as a tree of steps / follow it to the end / print its step logs | `--timeout` on `watch`; `--node`, `-c/--container main\|wait\|init`, `-f/--follow` on `logs` |
| `workflow approve <run>` / `reject <run>` | Decide a step that waits for approval | `--node`, `--comment` |
| `workflow stop` / `cancel` / `terminate --yes` / `suspend` / `resume` / `delete` | Stop a run (its clean-up steps still run; `cancel` is the same and also works on a durable run) / end it at once / pause / continue / delete it | `--reason` on `cancel` and `terminate` |
| `workflow retry <run>` / `resubmit <run>` | Re-run the failed steps of the same run / start a new run with the same inputs | `--restart-successful`, `--node-field-selector`, `-p`; `--memoized` on `resubmit` |
| `workflow archive list` / `get` / `retry` / `resubmit` | Finished Argo runs kept in the archive | `--since`, `--template`, `--phase`, `--limit` (default `50`) |

`list`, `get`, `watch`, `submit`, `approve`, `reject`, `cancel`, `terminate` and `resubmit` take `--engine argo|temporal`. Without it, the engine comes from the run's name; if the name does not show one, it is Argo. A durable run is named `temporal:NAMESPACE/SCOPE/WORKFLOW-ID`.

**Durable runs only (Temporal).**

| Command | What it does | Key flags |
|---|---|---|
| `workflow history <run>` | The run's event history | `--follow` |
| `workflow query <run> <name>` | Ask the run a query. It changes nothing | — |
| `workflow signal <run> <name>` | Send a signal the definition declares | `-d/--data` (JSON or `@file.json`), `--reason` |
| `workflow reset <run>` | Take the run back to an earlier point | `--to first\|last-completed\|<event id>` (default `last-completed`), `--exclude-signals`, `--reason` |
| `workflow requests list` | The request objects in a namespace (`DurableRun`, `DurableApproval`, `DurableRunAction`) and what became of them | `--pending` |
| `workflow durable list` / `get <name>` | `DurableWorkflow` definitions | — |
| `workflow durable lint` (or `workflow lint`) | Check a `DurableWorkflow` file the way the engine will when it starts. Needs no cluster | `-f/--file` |
| `workflow durable convert` | Rewrite a `WorkflowTemplate` as a `DurableWorkflow`, or back | `-f/--file`, `--to argo\|temporal` |
| `workflow worker list` | The `DurableWorker`s of a namespace, the workflow types they declare and whether anything polls their task queues | — |

**Definitions, schedules and triggers.**

| Command | What it does | Key flags |
|---|---|---|
| `workflow template publish` | Send definitions to their home in Git, as a pull request from you | `-f/--filename` (repeatable; `-` reads stdin), `--home app:ORG/REPO\|project:NAME` (required), `--branch` (default `main`), `--title`, `--description`, `--commit` (commit to the branch, no pull request), `--dry-run` |
| `workflow template history <name>` / `diff <name>` | The commits and open pull requests that change a definition / compare Git with the cluster, or with `--file` | `--home` (required), `--kind template\|cron\|trigger\|durable` (default `template`), `--branch`, `--limit` (default `20`) on `history` |
| `workflow cron list` / `get` / `suspend` / `resume` | Schedules (Argo CronWorkflows). `list` and `get` also read durable schedules with `--engine temporal` | `-A` on `list`; `--engine` on `list` and `get` |
| `workflow cron run-now <cron>` / `cron trigger <id>` | Start one run of an Argo schedule now / start a run of a durable schedule's definition now, as you | `--wait`; `--watch`, `--timeout` on `run-now` |
| `workflow trigger create-webhook <name>` | A webhook that starts a template, and the identity its sender uses | `--template`, `--cluster-template`, `--selector`, `--param name=expression`, `--dry-run` |
| `workflow trigger subscribe <name>` | Start a template when a platform event about this project is published | `--event <type>`, `--subject`, `--template`, `--cluster-template`, `--selector`, `--param`, `--dry-run` |
| `workflow trigger list` / `get` / `token` / `rotate` / `test` / `delete --yes` | Look at triggers / show a webhook's URL and token / replace the token / post a test event / delete | `-A` on `list`; `-d/--data` on `test` |
| `workflow wait` | Wait until a Deployment, StatefulSet, Argo Rollout or Job is healthy. Workflow steps use it | `--kind`, `--name`, `--timeout` (default `10m`) |

`template` has the aliases `templates` and `tpl`; `cron` has `crons`, `schedule` and `schedules`; `trigger` has `triggers`, `binding` and `bindings`. The `template` commands talk to Gitea with your own access token: `--gitea-token`, else `$ADHAR_GITEA_TOKEN`, then `$GITEA_TOKEN`.

Flags for every `workflow` command:

- `-n/--namespace`. Default: the namespace of your kubeconfig context, else `dev`. A run can also be written `NAMESPACE/NAME`.
- `-o table|json|yaml`.
- `--token` and `--console-url`. Most commands act through your kubeconfig, as you. Retry, memoized resubmit, approve, reject, the archive and reads of durable runs go through the Console instead. The Console checks your rights in the run's namespace (and, for an approval, that you are one of its approvers) before it acts. These commands use your `adhar auth login` session; to pass a token yourself, use `--token "$(adhar auth token)"`. `--console-url` defaults to `$ADHAR_CONSOLE_URL`, else it is worked out from where you signed in.

```bash
adhar workflow submit --from template/nightly-report -p env=test --watch
adhar workflow approve release-x7k2p --node approve --comment "LGTM"
adhar workflow retry nightly-report-x7k2p      # failed steps only
adhar workflow template publish -f nightly-report.yaml --home project:payments
```

The Argo Workflows and Temporal packages are on in the production profile and off locally. Every verb, with exit codes and durable-workflow details, is in the [Workflow API reference](/docs/reference/workflow-api#command-line).

### `adhar environment` and `adhar gitops`

| Command | What it does | Key flags |
|---|---|---|
| `environment create [name]` | Create an environment namespace | `-p/--provider`, `-r/--region`, `--tier dev\|test\|prod` (default `dev`) |
| `environment list` / `switch [name]` / `delete [name]` | List, switch to (alias `use`) or delete | `--context` on `switch`; `-f/--force` on `delete` |
| `environment config [name]` | Show or set resource limits (quotas) | `--cpu`, `--memory`, `--pods`, `--network-policy` (default `true`) |
| `environment backup [name]` / `restore [name] [backup]` | Velero backup of one environment | `--ttl` (default `720h`), `--storage-location` |
| `gitops status` | Argo CD application status | `-a/--app`, `-o` |
| `gitops sync [app]` | Sync one application, or all | `-a/--app`, `--prune`, `--revision` |
| `gitops rollback [app]` | Go back to an earlier revision | `-a/--app`, `--revision` (both required) |
| `gitops repo` / `workflow` / `resolve` | List repositories / workflows; fill in `adhar://` references in manifests | `--validate-only` on `resolve` |

```bash
adhar environment create dev --provider digitalocean --region blr1 --tier dev
adhar gitops sync -a orders-api --prune
```

`environment` has the aliases `env` and `envs`. The `gitops` namespace flag `-n` defaults to `adhar-system`.

### `adhar ai`

Asks the platform questions, investigates problems and proposes fixes, through [Adhar AI](/docs/core-concepts/adhar-ai). The CLI holds no provider key: every model call goes to the platform's AI gateway, which holds the key, checks your token and counts your budget. Alias: `adhar agent`. A bare `adhar ai` runs `adhar ai status`.

The AI packages are on in the production profile and off locally. Locally, turn on `openbao`, `adhar-ai` and `agentgateway` with `adhar stack enable`, run `adhar upgrade`, then `adhar ai key set`. Every command that calls a model needs you to be signed in: `adhar auth login <username>`.

**Look at the AI layer.** These read the cluster and call no model.

| Command | What it shows | Flags |
|---|---|---|
| `ai status` (alias `st`) | Each part on its own line: the gateway, the provider key, the agent runtime, the MCP tool servers, the platform models, the primary and secondary model (or the routing summary: where the models run, and where interactive and background requests go), the autonomy ceiling and your sign-in. Ends with the one next step | `--json` |
| `ai tools` (alias `capabilities`) | The tools an `ai agent` run may call, which one writes, and the autonomy it runs at | `--json` |
| `ai autonomy` | The four autonomy levels, which ones this platform allows, and the step and tool-call limits | — |
| `ai budget` | The per-run limits and autonomy ceiling from `adhar-ai-config`, and the token figures stored with the key. The hourly limits the gateway enforces are in its `agentgateway-budget` policy | `--json` |
| `ai key status` (aliases `get`, `show`) | Which provider key slots hold a key, never the key. Then which model answers what, with the reason: the primary, the secondary, the rewrite and rerank model, and the background model, plus a one-line routing summary | `--json` |

**Give it a key.**

| Command | What it does | Flags |
|---|---|---|
| `ai key set` | Stores a provider key in OpenBao (`secret/adhar-ai/llm`) and waits up to two minutes for it to reach the gateway. Asks with echo off, never takes the key as an argument, and keeps any key for another provider | `--provider anthropic\|openai\|openrouter\|openai-compatible\|local\|huggingface` (default `anthropic`), `--model` (default: the provider's), `--endpoint` (for `openai-compatible`, which also needs `--model`), `--from-env` (read `$ADHAR_AI_LLM_API_KEY`, or `$ADHAR_HF_TOKEN` for `huggingface`) |

`--provider local` needs no key. `--provider huggingface` stores the token used to download gated models, at `secret/huggingface`.

**Ask and investigate.**

| Command | What it does | Flags |
|---|---|---|
| `ai ask [question]` (alias `q`) | One question, one answer. Adds a short summary of this cluster. Reads piped input too: `kubectl get events \| adhar ai ask "explain these"`. Calls no tools | `--no-context` (no cluster summary), `--raw` (only the answer, for piping) |
| `ai chat` | A conversation that keeps its history. Inside it: `/model <name>`, `/context`, `/clear`, `/save <file>`, `/exit` (or Ctrl-D). Calls no tools | — |
| `ai agent [task]` (aliases `do`, `investigate`) | An agent: the model calls tools, reads the results and repeats until it can answer. Reads with your kubeconfig; Secret values are hidden. Prints every tool call. At `suggest` and above it may record **one** proposal, which it prints and never pushes | The agent flags below |
| `ai diagnose [app-or-namespace]` (aliases `triage`, `why`) | `ai agent` with the investigation spelled out: unhealthy pods, container states, crash logs, events, the Argo CD application. Ends with the cause, the evidence and the fix. No argument: whatever is not converged | The agent flags below |
| `ai explain <kind/name>` | An agent explains one live object, such as `deployment/adhar-console`, and whether it needs attention | The agent flags below |

The agent flags, on `agent`, `diagnose` and `explain`:

| Flag | Default | Effect |
|---|---|---|
| `--autonomy <level>` | The platform's ceiling | `read-only`, `suggest`, `approve-to-apply` or `scoped`. Only lowers the ceiling; a level above it is an error |
| `--max-steps <n>` | The platform's limit (`12`) | Fewer steps for this run. More than the limit is an error |
| `--mcp` | `false` | Also offer the shared MCP tools from `https://mcp.<host>/mcp`. Known issues: some reads are treated as writes, `gitops_propose_change` is refused, and `catalog_scaffold` runs without a prompt. See [Adhar AI → Limits](/docs/core-concepts/adhar-ai#limits) |
| `--quiet` | `false` | Print only the answer, not the tool calls |
| `--yes` | `false` | Record a proposal without asking first. Without it, a shell that is not a terminal (CI) declines every proposal |

**Shared MCP tools.** Check the federated tool endpoint with no model involved. It sends your signed-in token, so it shows only the servers your group may use: 23 tools for `platform-developer`, 37 for `platform-admin`. Every tool is in the [MCP Servers reference](/docs/reference/mcp-servers).

| Command | What it does | Flags |
|---|---|---|
| `ai mcp list` (aliases `ls`, `tools`) | The tools the endpoint offers you, with a kind and the first sentence of each description. The kind is guessed from the tool's name and is wrong for four tools: `gitops_sync_status`, `provision_list_xrs` and `provision_xr_status` show as writes, `catalog_scaffold` as a read | — |
| `ai mcp call <tool>` | Calls one tool by its full name, such as `cluster_list_pods`, and prints the result. A write tool opens its pull request at once: there is no prompt and no autonomy check | `--arg key=value` (repeatable; a value that parses as JSON is sent as JSON, so `true`, `5` and `[…]` keep their types) |

Both use the `ai` flags below: `--endpoint https://mcp.<host>` to go through the public address instead of a port-forward, `--insecure` for a self-signed certificate, and `--timeout` for the time limit of each request.

**Models.** `adhar ai models` (alias `model`) is the same as `ai models list`. Every field of a `Model` is in the [Model API reference](/docs/reference/model-api#command-line).

| Command | What it does | Flags |
|---|---|---|
| `ai models list` (alias `ls`) | Every model the platform serves (served names, engine, node, readiness, endpoint) and the external one, then the primary and secondary model and the routing summary | `--available` (every built-in model and preset, no cluster needed), `--routes` (how the gateway routes a model name), `--json` |
| `ai models add <name>` | Serves one more model: a built-in or preset by name, or any open model on Hugging Face. Checks the repository, revision, licence, gating and memory first, and pins the revision | `--hf <owner>/<repo>` (vLLM, GPU), `--revision <sha>`, `--gguf <file>` (llama.cpp, CPU), `--gguf-repo`, `--gguf-revision`, `--task chat\|embedding\|rerank` (default `chat`), `--served-name` (repeatable, default `local/<name>`), `--engine auto\|vllm\|llamacpp` (default `auto`), `--gpus <n>`, `--context-length <n>`, `--dry-run` (print the `Model`, create nothing), `--skip-check` (no Hugging Face check, for mirrors) |
| `ai models remove <name>` (aliases `rm`, `delete`) | Stops serving a model added with `models add`. Refuses a model from the catalogue in `config.yaml` | — |

Flags for every `ai` command:

| Flag | Default | Effect |
|---|---|---|
| `-n, --namespace <ns>` | `adhar-system` | Where the AI layer runs. On `diagnose` and `explain` it is also where the agent looks, and on `models add` where the `Model` is created. Because the CLI also looks for the gateway there, `diagnose -n <other-namespace>` fails to reach it unless you add `--endpoint https://ai.<host>` |
| `--model <name>` | The platform's primary model | The model to call, such as `local/fast` or `claude-opus-4-5-20251101`. The gateway routes by this name |
| `--endpoint <url>` | A port-forward to the gateway Service | The gateway's address, such as `https://ai.<host>`. `$ADHAR_AI_ENDPOINT` does the same |
| `--insecure` | `false` | Skip TLS checks, for the local self-signed certificate |
| `--timeout <duration>` | `3m` | Time limit for one model call, or one request of `ai mcp` |
| `--json` | `false` | Machine-readable output, on `status`, `tools`, `budget`, `key status` and `models` |

```bash
adhar ai status                                          # what is installed, keyed and reachable
adhar ai ask "which apps are not healthy, and why?"
adhar ai diagnose keycloak --autonomy read-only          # investigate; propose nothing
adhar ai agent "metabase keeps OOMing: propose a fix" --autonomy suggest
adhar ai mcp call observability_promql --arg 'query=up{job="kubelet"}'
```

The CLI's agent only prints its proposal; it does not open a pull request. The one exception is a shared MCP write tool, offered with `--mcp` or called with `ai mcp call`: that opens a real pull request in Gitea. The Console's **Adhar AI** assistant and the agent runtime are different: they open a pull request in Gitea for each proposal. See [Use Adhar AI](/docs/guides/use-adhar-ai#step-5--let-an-agent-propose-a-fix).

## Administer: identity, policy and governance

| Command | What it does | Key flags |
|---|---|---|
| `auth login [username]` / `logout` / `whoami` | Sign in to Keycloak; show who you are and your groups | `--insecure` (local self-signed certificate only), `--password`, `--issuer`, `--client-id` (default `adhar-cli`) |
| `auth token` | Print the login token on stdout, nothing else | `--show` (masked summary); subcommands `create`, `decode`, `get`, `list`, `renew`, `revoke` |
| `auth user` / `group` / `role` / `session` / `provider` / `mfa` | Manage Keycloak | `--admin-url`, `--admin-token`, `--realm` (default `adhar`) |
| `policy list` / `status` | List Kyverno policies; pass, fail and warn counts per PolicyReport | `-t/--type validating\|imagevalidating\|mutating\|generating\|deleting`, `-d/--detailed`, `-o` on `list` |
| `policy validate [file]` | Check a policy file | `--client` (only parse it; no test against the cluster) |
| `policy apply [file]` | Apply a policy. With `--name`, it writes a `CompliancePolicy` resource that the control plane turns into Kyverno policies. With a file, it applies that Kyverno policy directly | `--name`, `--mode audit\|enforce` (default `audit`), `-n/--namespace`, `--dry-run` |
| `policy export` / `delete <name>` | Export cluster-wide Kyverno policies to YAML / delete one | `-a/--all`, `-d/--dir` (default `./policies`), `--stdout`; `--kind`, `--xr` on `delete` |
| `compliance` (aliases `posture`, `audit`) | How well you meet each control, from the policy reports | `--failures-only`, `--max-evidence` (default `5`) |
| `compliance export` | Save that as an evidence file for auditors | `-o/--output` (default `compliance-report.md`), `--format markdown\|json` |
| `security scan` / `vulnerabilities` / `policies` / `incidents` | Image scan results, single vulnerabilities, Kyverno policies, open incidents | `-s/--severity low\|medium\|high\|critical`, `-n/--namespace`, `--limit` (default `100`) on `vulnerabilities` |
| `secrets list` / `get` / `audit` | Information about secrets; `get` shows only the key names | `--external` on `list`; `-n/--name`, `-s/--namespace`, `--reveal` on `get` |
| `secrets create` / `encrypt` / `rotate` | Create, store or rotate a secret | `--from-literal key=value`; `--provider`, `--schedule`, `--period-days` on `rotate` |
| `cost` (aliases `spend`, `showback`) / `cost breakdown` | Spend per namespace against budgets; CPU versus memory | `--all`, `--prometheus` |
| `fleet list` / `drift` | Registered workload clusters; clusters whose Kubernetes version differs from the hub | `--selector`, `-n/--namespace` |
| `fleet upgrade` | Upgrade Kubernetes across all clusters in waves, starting with a test (canary) group | `--to-version` (required), `--canary` (default `1`), `--batch-size`, `--wave-timeout` (default `20m`), `--rollback-on-failure`, `--dry-run`, `-y/--yes` |
| `webhook list` / `create` / `test` / `monitor` / `security` | Admission webhooks | `-n/--name`, `-s/--namespace`, `--resource` (default `pods`) on `create` |

```bash
adhar auth login alice --insecure          # --insecure only for the local self-signed certificate
adhar policy apply my-policy.yaml --mode audit
adhar compliance export -o posture.md
adhar security vulnerabilities --severity high --limit 20
adhar secrets get -n myapp-config -s payments
adhar fleet upgrade --to-version v1.37.2 --canary 1 --dry-run
```

> **Important:** Kyverno only enforces policies written in its newer CEL form (`policies.kyverno.io/v1`: `ValidatingPolicy`, `MutatingPolicy`, `GeneratingPolicy`, `ImageValidatingPolicy`, `DeletingPolicy`). An old `kyverno.io` `ClusterPolicy` or `Policy` is still accepted, but it enforces **nothing**. `policy apply` warns when you give it one, and `policy export` leaves them out. Rewrite them in the new form.

## Utilities

| Command | What it does |
|---|---|
| `version` (aliases `v`, `ver`) | Print version information; `-s/--short` prints only the number |
| `completion <shell>` | Create a tab-completion script for `bash`, `zsh`, `fish` or `powershell` |
| `help [command]` | Help on any command |

```bash
adhar completion zsh > "${fpath[1]}/_adhar"
```

`adhar --help` also lists `push` and `dev` under Utilities; they are covered under [Develop](#adhar-push-adhar-routes-and-adhar-dev).

## Common workflows

**Set up a cloud environment.**

```bash
adhar config create --provider gcp --region us-central1 --name config.yaml
adhar config validate config.yaml
adhar up -f config.yaml --env prod --dry-run
adhar up -f config.yaml --env prod
adhar get status && adhar get secrets -p argocd
```

**Turn a package on** (with an exported stack in `ADHAR_STACK_DIR`).

```bash
adhar stack conflicts
adhar stack enable loki
adhar upgrade --diff-only
adhar upgrade --yes
adhar stack list --problems          # empty once everything is Synced and Healthy
```

**Ship a service with a database.**

```bash
adhar application templates go-web-service            # check the template accepts withDatabase
adhar application deploy orders-api --template go-web-service --param withDatabase=true
adhar application status orders-api --detailed
```

The template writes the database request into the repository, so every environment gets its own. To connect a `Database` to a Deployment you maintain yourself, see [Deploy a Database-Backed Service](/docs/guides/deploy-a-database-backed-service#alternative-your-own-manifests).

**Investigate an unhealthy platform.**

```bash
adhar get status && adhar stack status
adhar stack list --problems
adhar ai diagnose keycloak
adhar gitops sync -a keycloak
adhar logs --component keycloak --lines 200
```

## Scripting and exit codes

With machine-readable output (`-o json`, `-o yaml` and `adhar auth token`), only the data goes to stdout, with no banner. Messages go to stderr. So this output is safe to pipe into other tools. Errors are printed once, to stderr, and the exit code is `1`.

Commands that wait for something to finish return its outcome:

| Command | Exit codes |
|---|---|
| `batch run --wait` | The run's own exit code |
| `workflow watch`, `workflow submit --wait`, `workflow cron run-now --wait` | `0` succeeded, `1` failed or timed out, `2` error or refused, `4` stopped, cancelled or terminated. `3`: a command that goes through the Console had no sign-in the Console accepts |
| `gameday run --wait` | `0` only when the verdict is Passed (or with `--allow-failure`) |
| `workflow wait` | `0` healthy, `1` can no longer become healthy, `2` still progressing when `--timeout` passed |
| `workflow lint`, `workflow durable convert` | `1` when the file is refused |
| `workflow template diff` | `1` when Git and the cluster differ |

```bash
adhar get status -o json | jq -r '.OverallStatus'
TOKEN=$(adhar auth token) && curl -H "Authorization: Bearer $TOKEN" https://<host>/<path>
adhar get status >/dev/null 2>&1 || echo "platform unhealthy"
```

## Flag traps

| Trap | What happens | Do this instead |
|---|---|---|
| `adhar up -f config.yaml` with no `--env` | **Every** environment in the file is acted on; each `isolation: cluster` environment gets its own cluster | Always pass `--env <name>` with `-f` |
| `adhar stack enable` or `disable` with no editable stack | `the stack built into adhar is read-only` | Run `adhar stack export ./stack` and set `ADHAR_STACK_DIR` |
| `--stack-dir`, `-p` or `ADHAR_STACK_DIR` names the wrong folder | `… is not a platform stack directory (no packages/ inside)` | Fix the path, or unset it to use the built-in stack |
| `adhar get apps` is empty on a new platform | It lists *your* applications, not platform packages | `adhar stack list` for packages |
| `adhar cluster list/status/scale/upgrade` with no `--file` | The default config has no cloud provider, so it says "No clusters found" | Pass `--file config.yaml` |
| `adhar upgrade` cannot find the platform on a cloud cluster | `--name` defaults to `adhar`, but the `AdharPlatform` is named after the environment | `adhar upgrade --name <env>` |
| `-f` means different things | `--file` on `up`, `down`, `cluster`, `config`, `policy`, `application deploy`, `gameday plan apply`, `workflow lint` and `workflow durable`; `--filename` on `workflow template publish`; `--force` on `application delete`, `database delete`, `environment delete` and `backup delete`; `--follow` on `logs`, `batch logs` and `workflow logs`; `--format` on `health report`; `--output` (the output format, which most other commands take as `-o`) on `metrics`, `traces`, `gitops`, `secrets`, `scale`, `storage`, `network`, `pipeline`, `routes` and `webhook` | Write out long flags in scripts |
| `-n` means different things | `--name` on `database`, `secrets`, `storage`, `pipeline`, `routes` and `webhook`; `--namespace` on `application`, `get`, `cache`, `bucket`, `repo`, `release`, `function`, `batch`, `workflow`, `gameday`, `policy` and `ai`. Where `-n` is the name, the namespace flag is `-s` (or `--namespace` on `database`) | Write out `--namespace` |
| `-p` means different things | `--provider` on `get secrets` and `cluster`; `--project` on `release`; `--parameter` on `workflow` and `--param` on `batch`; `--package` on `up` | Write out long flags in scripts |
| `--tier staging` | The `environment config` help lists `staging`, but Project and Environment tiers are `dev`, `test` and `prod` only | Use `dev`, `test` or `prod` |
| `adhar cache create --engine redis` | Refused: a `Cache` is always Valkey | Leave `--engine` off (Valkey speaks the Redis protocol), or `adhar database create --engine redis` |
| `adhar bucket list` or `adhar cache list` misses an older request | Older releases made buckets as `Storage` and caches as `Database` | `adhar storage list`, `adhar database list` |
| `adhar traces` returns nothing for your team | It reads the `adhar` tenant unless told otherwise | `--tenant <organisation>` |
| `adhar metrics` / `adhar traces` return nothing | Their default URLs point at services that do not exist on Adhar | Port-forward and pass `--prometheus-url` / `--tempo-url` |
| `adhar up --ha` with a cloud config | The cloud path reads `enableHAMode` from the config instead | Set `globalSettings.enableHAMode: true` |
| `adhar ai diagnose -n kube-system` says `the AI data plane Service kube-system/adhar-ai-gateway is not there` | `-n` on `ai` commands also says where the AI gateway runs | Add `--endpoint https://ai.<host>`, or name the app instead of the namespace |
| `adhar ai agent --autonomy approve-to-apply` fails with `above the platform ceiling` | `--autonomy` can only lower the ceiling in `adhar-ai-config` | Use a lower level, or raise the ceiling in Git |

## Next steps

- [Quick Start](/docs/getting-started/quick-start): a guided first run
- [Customization](/docs/operations/customization): `stack` and `upgrade` in context
- [Accessing the Platform](/docs/operations/accessing-the-platform): URLs and logins
- [Troubleshooting](/docs/reference/troubleshooting): when a command's output is not what you expect
