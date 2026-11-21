---
title: "Overview"
section: "Getting Started"
order: 1
path: "/docs"
---

# Overview

**Adhar** is a free, open-source platform for building, shipping and running software. You install it with one command, `adhar up`, and get a complete set of tools your teams share: a Git server, a build system, a container registry, sign-on, dashboards and more. It runs on your laptop, on five public clouds, or on your own machines.

The name comes from the Sanskrit **अधार (Adhāra)**, "foundation".

> **Active development.** Adhar changes quickly. Try it somewhere non-critical first, and check the [Roadmap](/docs/reference/roadmap) for what is planned.

## A few words first

You do not need to know Kubernetes to start. These are the words you will see most:

- **Kubernetes** runs your programs on a group of machines and restarts them when they fail. That group of machines is a **cluster**.
- A **container** is a program packed with everything it needs to run. An **image** is the saved, ready-to-run copy of it.
- A **namespace** is like a folder in the cluster: each team's things live in their own folder.
- **GitOps** means Git is the single source of truth: you change a file, commit it, and the platform makes the cluster match the file.
- A **package** is one tool the platform can install, such as Grafana. A **profile** is the list of packages that are turned on.

## At a glance

| | |
|---|---|
| **What it is** | An Internal Developer Platform (IDP): a shared toolset you run yourself |
| **Install** | `adhar up`. One binary carries the whole platform. A cloud install adds a config file |
| **Built on** | Kubernetes, Cilium, Argo CD, Gitea, Crossplane, Keycloak |
| **What it ships** | More than 100 packages. A small set is on locally; most are on in production |
| **Where it runs** | Kind (local), AWS, Azure, GCP, DigitalOcean, Civo, your own hosts |
| **How you change it** | Commit to Git, then run `adhar upgrade` |
| **Licence** | Apache 2.0 throughout. No paid tier, no managed-only features |

## The problem Adhar solves

Growing teams usually pick one of two paths, and both hurt:

| You choose | You get | It costs you |
|---|---|---|
| **Freedom** | Teams ship fast and own their tools | Twelve ways to deploy, services nobody can find, unpatched images, no shared monitoring, audits you cannot answer |
| **Central control** | Consistency and compliance | A ticket queue between an engineer and a database, a slow platform team, teams working around the rules |

Adhar gives you a **paved road** instead: one supported way to build and run a service, with security, compliance and monitoring already built in. It is also the fastest way to ship, so nobody has to be forced onto it.

For example, a developer who needs a PostgreSQL database writes this small file in their own namespace:

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Database                 # "I want a database"
metadata:
  name: orders-db
  namespace: dev               # the team's own folder in the cluster
spec:
  parameters:
    engine: postgresql
    engineVersion: "16"
    storageSize: 20Gi          # how much disk it gets
```

The platform creates the database and puts its connection details in a Secret next to it. No ticket, no waiting.

```diagram
nst-self-service
```

[Your First Service](/docs/getting-started/first-service#give-your-app-a-backing-service) shows the full version of this file.

## How it works

`adhar up` builds the platform in two stages.

```diagram
nst-bootstrap-handoff
```

1. **Bootstrap.** The CLI installs a small foundation, in order: **Cilium** (networking and the Gateway, the front door for web traffic), **Argo CD** (the tool that keeps the cluster in line with Git) and **Gitea** (a Git server inside the cluster). It then fills Gitea with the platform's definitions, called the *stack*. The stack is built into the `adhar` binary.
2. **GitOps.** Argo CD reads that repository and installs every package that is turned on. **Crossplane** lets developers ask for databases, caches and buckets as small Kubernetes files, like the one above.

From then on, the platform looks after itself. A push to Gitea starts a sync straight away. Argo CD also compares the cluster with Git every two minutes.

### The write path

Every change reaches the cluster the same way, and you check it the same way:

```diagram
write-path
```

### The layer stack

```diagram
layer-stack
```

### Three rules that always hold

1. **Git is the only way to change things.** If you edit a managed object by hand with `kubectl edit`, Argo CD puts it back. So the cluster always matches the repository.
2. **Each layer depends only on the one below it.** You can change the cloud (L0) without touching packages (L2). You can turn on a package without touching the foundation (L1).
3. **Local and production are the same platform, in different sizes.** Your laptop runs the same controllers and the same GitOps flow as a cloud cluster. The *local profile* just turns on fewer packages.

[Architecture](/docs/core-concepts/architecture) covers the full design.

## What you get

Everything below is on in the *production profile*, which cloud installs use. The last column shows what the *local profile* turns on. You can turn on more locally with `adhar stack enable` if your machine has the memory. `adhar stack list --enabled` shows what is on now.

| Capability | What ships | On locally? |
|---|---|---|
| **GitOps delivery** | Argo CD and Gitea, with Git as the single source of truth | Yes |
| **Self-service infrastructure** | Crossplane: ask for databases, caches, buckets and clusters as Kubernetes files | Yes. CloudNativePG, Valkey and RustFS serve local requests |
| **Sign-on** | Keycloak (OIDC): one login for every service and for the Kubernetes API | Yes |
| **Secrets** | External Secrets Operator and OpenBao, a Vault-compatible store. Secret values never go in Git | External Secrets only |
| **Monitoring** | Prometheus and Grafana (metrics), Loki (logs), Tempo (traces), Mimir (long-term metrics), Hubble (network flows) | Prometheus and Grafana only |
| **Promotion** | Kargo moves each signed image from `dev` to `test` to `prod`; Argo Rollouts rolls it out | Yes |
| **Secure supply chain** | Tekton and buildpacks build, Cosign signs, Harbor stores, Kyverno blocks unsigned Harbor `library/*` images | Yes. The wider policy packs are production-only |
| **Developer portal** | Adhar Console (built on Backstage): catalogue, templates, cloud shell, production-readiness scorecards | Yes, without scorecards |
| **Backup and rotation** | Daily and weekly Velero backups, and rotation of the first-day passwords | No |

Each package comes already connected to sign-on, the Gateway, policy and monitoring. That wiring is the product.

## Who it is for

| If you are | What changes for you |
|---|---|
| **An application developer** | You start from a *golden path* (a ready-made template for a new service), run `adhar dev` against the real platform, and open a pull request. The platform builds it and takes it to production |
| **A platform engineer** | The package list, its policies and its self-service APIs are files you review in Git. There is no custom internal tool to maintain |
| **An SRE or operator** | One monitoring stack, one sign-on, one promotion path. Production adds backups and password rotation |
| **A technical leader** | A complete platform you can stand up with one `adhar up`, on a laptop or your own cloud, under Apache 2.0 |

You can run Adhar two ways:

- **Self-hosted.** Adhar runs on your own clusters and cloud account. You keep your infrastructure and your data.
- **[Adhar Cloud](/pricing).** The same open-source platform, run for you. You can move between the two at any time.

## Where to go next

Pick the path that matches why you are here. Read each path in order.

| You want to | Read, in order |
|---|---|
| **Try Adhar** | [Quick Start](/docs/getting-started/quick-start) → [Installation](/docs/getting-started/installation) → [Architecture](/docs/core-concepts/architecture) → [Roadmap](/docs/reference/roadmap) |
| **Ship a service** | [Quick Start](/docs/getting-started/quick-start) → [Your First Service](/docs/getting-started/first-service) → [Control Plane](/docs/core-concepts/control-plane) → [Accessing the Platform](/docs/operations/accessing-the-platform) |
| **Run the platform** | [Architecture](/docs/core-concepts/architecture) → [Platform Services](/docs/core-concepts/platform-services) → [Customization](/docs/operations/customization) → [Cloud Providers](/docs/providers/overview) |
| **Run it in production** | [Production](/docs/operations/production) → [Observability](/docs/operations/observability) → [Security Best Practices](/docs/security/security-best-practices) → [Troubleshooting](/docs/reference/troubleshooting) |

### Task guides

Each guide walks through one task from start to finish, with a check after every step.

1. [Deploy a Database-Backed Service](/docs/guides/deploy-a-database-backed-service): a template, a `Database`, and connecting the two
2. [Promote Across Environments](/docs/guides/promote-across-environments): build once, then move the same image forward
3. [Onboard a Team](/docs/guides/onboard-a-team): Keycloak groups, access rights and quotas
4. [Manage Secrets End to End](/docs/guides/manage-secrets): OpenBao, External Secrets, rotation
5. [Backup and Restore](/docs/guides/backup-and-restore): Velero, CloudNativePG, a practice restore
6. [Run a Multi-Cluster Fleet](/docs/guides/run-a-fleet): a control cluster, workload clusters, Cluster Mesh
7. [Upgrade the Platform](/docs/guides/upgrade-the-platform): preview, apply, roll back
8. [Preview Environments per Pull Request](/docs/guides/preview-environments): one namespace per pull request
9. [Deploy a Function](/docs/guides/deploy-a-function): a function that scales to zero when idle
10. [Deploy a Batch Job](/docs/guides/deploy-a-batch-job): a scheduled Spring Batch job with a deadline and a test run

### Background and reference

- [The 6 D's Framework](/docs/core-concepts/ds-framework): the lifecycle model the platform is organised around
- [Integrations & Ecosystem](/integrations): every tool Adhar builds on, searchable
- [CLI Reference](/docs/reference/cli): every `adhar` command

## Getting help

- **Slack**: [join the community](https://join.slack.com/t/adhar-io/shared_invite/zt-4e93jrspf-HpEo6FRHwi1LA05TEJUCVg)
- **GitHub**: [issues](https://github.com/adhar-io/adhar/issues) · [discussions](https://github.com/adhar-io/adhar/discussions)
