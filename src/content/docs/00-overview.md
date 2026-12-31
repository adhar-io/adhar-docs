---
title: "Overview"
section: "Getting Started"
order: 1
path: "/docs"
---

# Overview

**Adhar is a complete software platform you install with one command.** It gives your team everything it needs to build, ship and run software: a Git server, builds, a container registry, deployments, sign-on, monitoring, project tracking, design tools and more. All of it is open source, already connected, and runs in your own cloud or on your laptop.

The name comes from the Sanskrit **अधार (Adhāra)**, "foundation".

> **Note:** Adhar releases often. The [Roadmap](/docs/reference/roadmap) lists every capability with its status, and what is planned next.

## Why teams choose Adhar

Every software company ends up needing the same things: somewhere to keep code, a way to build and deploy it, logins, dashboards, alerts, a task tracker, a design tool. Usually you buy each one as a separate service, then spend months wiring them together. Adhar gives you all of them at once, already wired.

```diagram
nst-sprawl-vs-platform
```

| | What it means for you |
|---|---|
| **Skip the platform project** | Big companies spend months designing how code is built, deployed, secured and monitored. Adhar ships that design ready to use. A small team gets the same foundation on day one, without hiring a platform team first |
| **Stop paying for twenty tools** | Code hosting, CI, a registry, issue tracking, design, monitoring, on-call, sign-on, secrets, analytics: Adhar includes an open-source tool for each. No per-seat fees and no stack of monthly invoices |
| **Everything already connected** | One login works for every tool. Every app is built, scanned, signed and deployed the same way. Every tool reports into the same dashboards. You do not write glue code |
| **You own it** | Apache 2.0, no paid tier and no locked features. It runs in your cloud account, so your code and data stay with you. Hosted [Adhar Cloud](/pricing) is the same platform, and you can move between the two |

### Who gets the most out of it

- **Startups** that want production-grade engineering from the first commit, without spending money or months on infrastructure.
- **Small and mid-sized companies** that pay for a growing pile of SaaS tools and are tired of the bills, the separate logins and the gaps between them.
- **Larger organisations** that want one standard way to build and run software across many teams.

## Replace the tool sprawl

Each row is a job most teams pay a separate service for. Adhar ships an open-source tool for it, connected to the rest of the platform: it signs in with your company login, deploys through Git, and shows up in the same monitoring.

**On by default** means the tool is turned on in the production profile, which cloud installs use. **Opt-in** tools are in the catalogue and turn on with one line. See [Platform Services](/docs/core-concepts/platform-services) for how.

### Build and ship

| You need | Usually a paid service such as | In Adhar | Default |
|---|---|---|---|
| Code hosting | GitHub, GitLab | **Gitea** | Always on |
| Builds (CI) | GitHub Actions, CircleCI | **Tekton** with Cloud Native Buildpacks | On by default |
| Container registry | Docker Hub, a cloud registry | **Harbor** | On by default |
| Security scanning | Snyk | **Trivy**, with **Kyverno** policies | On by default |
| Deployments and promotion | A hosted CD service | **Argo CD**, **Kargo** and **Argo Rollouts** | On by default |
| Cloud dev environments | GitHub Codespaces | **Coder** | On by default |
| AI pull-request review | A hosted AI review bot | **PR-Agent**: describes, reviews and suggests improvements on every Gitea pull request | On by default |
| API gateway | Kong, Apigee | **Apache APISIX**: one address for your APIs, with sign-in on each route | On by default |
| Workflows, approvals and runbooks | A hosted workflow engine | **Argo Workflows**; **Temporal** for long-running, durable workflows | On by default |

### Plan and design

| You need | Usually a paid service such as | In Adhar | Default |
|---|---|---|---|
| Issue and project tracking | Jira, Linear | **Plane** | On by default |
| Design and prototyping | Figma | **Penpot** | On by default |
| Headless CMS | Contentful | **Strapi** | On by default |
| Translations | Lokalise, Crowdin | **Tolgee** | On by default |
| Spreadsheet-style database | Airtable | **Baserow** | Opt-in |
| Workflow automation | Zapier | **n8n** | Opt-in |
| Internal tools | Retool | **ToolJet** | Opt-in |

### Run and observe

| You need | Usually a paid service such as | In Adhar | Default |
|---|---|---|---|
| Monitoring, logs and traces | Datadog, New Relic | **Prometheus**, **Grafana**, **Loki**, **Tempo**, **Mimir** | On by default |
| AI call tracing and cost | A hosted LLM observability service | **Langfuse**: every model call, its tokens, cost and time | On by default |
| On-call and incident alerts | PagerDuty, Opsgenie | **Grafana OnCall** | On by default |
| Company sign-on | Okta, Auth0 | **Keycloak** | On by default |
| Secrets management | A hosted secrets vault | **OpenBao**, with **External Secrets** | On by default |
| Product analytics and feature flags | Mixpanel, LaunchDarkly | **PostHog** | On by default |
| Backups | A backup service | **Velero** | On by default |

### Data and AI

| You need | Usually a paid service such as | In Adhar | Default |
|---|---|---|---|
| Databases and caches | A managed database service | **CloudNativePG** (PostgreSQL), **Valkey** | On by default |
| Object storage | Amazon S3 | **RustFS**, S3-compatible | On by default |
| Data pipelines (ELT) | Fivetran | **Airbyte** | On by default |
| Data warehouse | Snowflake | **Trino** on an Iceberg lakehouse | On by default |
| Business dashboards | Looker, Tableau | **Metabase** | On by default |
| Event streaming | A managed Kafka service | **Kafka** (Strimzi) | On by default |
| Large language models | A hosted model API | **Your own models**: open models served inside your cluster, on CPUs (llama.cpp) or GPUs (vLLM). See [Self-Hosted Models](/docs/core-concepts/models) | On by default on a cloud; off locally |
| AI assistant and agents | A hosted AI copilot or AI SRE tool | **Adhar AI**: ask about your platform, diagnose a failing app, and get fixes as pull requests, all through one governed AI gateway. See [Adhar AI](/docs/core-concepts/adhar-ai) | On by default |

The [Integrations](/integrations) page lists all 100+ packages, searchable.

> **Note:** Open source means no licence fees. It does not mean no cost. The tools run on your own cloud machines, so you pay for the compute and storage they use. Turn off what you do not need with one line in Git.

## How Adhar is different

Container platforms such as **Red Hat OpenShift** and **Cloud Foundry** (Pivotal Cloud Foundry, now VMware Tanzu) are mainly about *running* apps: they give you a reliable place to deploy containers. Portal-style developer platforms, such as a self-built **Backstage** or a hosted portal, are mainly a *front page* over tools that you still have to choose, buy and connect.

Adhar starts earlier, at how software is **designed and built**. It gives your team the whole path from an idea to production, and the building blocks your architecture is made of.

| | OpenShift | Cloud Foundry (PCF / Tanzu) | Portal-style IDPs | **Adhar** |
|---|---|---|---|---|
| **What it mainly is** | An enterprise Kubernetes distribution | A platform-as-a-service: you push code, it runs it | A developer portal and catalogue | A complete, integrated developer platform |
| **Where the work starts** | At deployment | At `cf push` | At the catalogue | At the idea: planning, design, code, delivery, operations |
| **Starting a new service** | Bring your own code and pipeline | Bring your own code; buildpacks build it | Templates, if you write them | Ready-made [templates](/examples) that produce a working, tested, deployable service |
| **Application code** | Not covered | Not covered | Not covered | [Adhar Kit](/adhar-kit) libraries for logging, metrics, tracing, security, resilience, batch and more |
| **Architecture building blocks** | Operators you install and wire per team | A service marketplace (brokers) | Whatever your tools offer | One API for each: `Database`, `Cache`, `Bucket`, `Queue`, `Topic`, `BatchJob`, `Function`, `Application`, `Project` |
| **How you change things** | Console, CLI or Git, your choice | Mostly imperative: `cf push`, `cf bind-service` | Through the tools behind the portal | Git only: every change is a reviewed commit, and the platform applies it |
| **Planning and design tools** | Not included | Not included | Linked, if you have them | Included: Plane for issues, Penpot for design |
| **Kubernetes underneath** | Its own distribution | Hidden from developers | Whatever you run | Plain upstream Kubernetes on any cloud or your laptop, fully visible |
| **Licence** | Commercial subscription | Commercial (open-source core) | Varies | Apache 2.0, no paid tier |

### What that means for developers

- **A new service is a working service from the first commit.** A template gives you code, tests, deploy files, a build pipeline, monitoring and a database if you ask for one. You change the business logic, not the plumbing.
- **The libraries match the platform.** Adhar Kit already speaks the platform's logging, metrics, tracing and sign-on, so your code and the platform agree without extra setup.
- **The same workflow everywhere.** You run the same platform on your laptop as in production, so "it worked on my machine" means it works.

### What that means for architects

- **Your architecture is a set of small YAML files.** A service, its database, its cache, its queue and its batch jobs are each one declarative object in Git. Reviewing a design change is reviewing a pull request.
- **Standards are built into the building blocks.** Every `Database` gets backups, every image is signed and scanned, every app gets the same sign-on and telemetry. Teams get the standard by using the platform, not by reading a guide.
- **No lock-in at any layer.** Every tool is open source and can be swapped or turned off. The cloud underneath can change without changing your apps.

> **When another tool may fit better:** if you already run OpenShift or Cloud Foundry at scale and only need a place to run containers, Adhar's main value is everything around the runtime. If you want only a developer portal over tools you already own, a portal alone may be enough. Adhar fits best when you want the whole path, from idea to production, in one integrated platform.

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
| **How you change it** | Through Git. For the platform, edit the stack and run `adhar upgrade`, which pushes it. For your apps, push to their repository |
| **Licence** | Apache 2.0 throughout. No paid tier, no managed-only features |

## Self-service, without tickets

Adhar gives your team a **paved road**: one supported way to build and run a service, with security, compliance and monitoring already built in. It is also the fastest way to ship, so nobody has to be forced onto it.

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

From then on, the platform looks after itself. A push to Gitea starts a sync straight away, whether it comes from you pushing an app's repository or from `adhar upgrade` pushing a change to the stack. Argo CD also compares the cluster with Git every two minutes.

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

1. **Git is the only way to change things.** If you edit a managed object by hand with `kubectl edit`, Argo CD puts it back, so the cluster always matches the repository.
2. **Each layer depends only on the one below it.** You can change the cloud (L0) without touching packages (L2). You can turn on a package without touching the foundation (L1).
3. **Local and production are the same platform, in different sizes.** Your laptop runs the same controllers and the same GitOps flow as a cloud cluster. The *local profile* just turns on fewer packages.

[Architecture](/docs/core-concepts/architecture) covers the full design.

## What the platform does for every app

Everything below is on in the *production profile*, which cloud installs use. The last column shows what the *local profile* turns on. You can turn on more locally with `adhar stack enable` if your machine has the memory. `adhar stack list --enabled` shows what is on now.

| Capability | What ships | On locally? |
|---|---|---|
| **GitOps delivery** | Argo CD and Gitea, with Git as the single source of truth | Yes |
| **Self-service infrastructure** | Crossplane: ask for databases, caches, buckets, repositories and clusters as Kubernetes files | Yes. CloudNativePG and RustFS serve local requests. Valkey is off locally; turn it on to serve a `Cache` request |
| **Tenancy** | Organisations, teams and projects. Each organisation gets its own Git organisation, registry project, buckets and secret store, and its own slice of metrics, logs and traces | Yes, without per-team quotas or the per-organisation telemetry split |
| **Sign-on** | Keycloak (OIDC): one login for every service and for the Kubernetes API | Yes |
| **Secrets** | External Secrets Operator and OpenBao, a Vault-compatible store. Secret values never go in Git | External Secrets only |
| **Monitoring** | Prometheus and Grafana (metrics), Loki (logs), Tempo (traces), Mimir (long-term metrics), Hubble (network flows) | Prometheus and Grafana only |
| **Promotion** | Kargo moves each signed image from `dev` to `test` to `prod`; Argo Rollouts rolls it out | Yes |
| **Secure supply chain** | Tekton and buildpacks build, Cosign signs, Harbor stores, Kyverno blocks unsigned Harbor `library/*` images | Yes. The wider policy packs are production-only |
| **Workflows** | Argo Workflows for step-by-step jobs, approvals and game days. Temporal for durable workflows that can wait for days or months. See [Workflows](/docs/core-concepts/workflows) | No |
| **Adhar AI** | An assistant in the Console and the `adhar ai` command. Both read the real cluster, find why something is broken and propose the fix as a pull request that a person merges. One AI gateway signs in every call, hides secrets, keeps budgets and records a trace. Answers come from the platform's own models, or a provider key you add. See [Adhar AI](/docs/core-concepts/adhar-ai) | No |
| **Developer portal** | Adhar Console: catalogue, templates, cloud shell, production-readiness scorecards | Yes, without scorecards |
| **Backup and rotation** | Daily and weekly Velero backups, and rotation of the first-day passwords | No |

Each package comes already connected to sign-on, the Gateway, policy and monitoring. That wiring is the product.

## Who it is for

| If you are | What changes for you |
|---|---|
| **A startup or small company** | On day one you get the engineering platform that big companies build over years, with no licence fees and no platform team to hire first |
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
11. [Build a Workflow](/docs/guides/build-a-workflow): a durable workflow with a step that waits for a person to approve
12. [Host a Model](/docs/guides/host-a-model): run an open model on your own platform and call it through the AI gateway
13. [Use Adhar AI](/docs/guides/use-adhar-ai): ask questions, diagnose a failing app, and let an agent propose a fix as a pull request

### Background and reference

- [The 6 D's Framework](/docs/core-concepts/ds-framework): the lifecycle model the platform is organised around
- [Integrations & Ecosystem](/integrations): every tool Adhar builds on, searchable
- [CLI Reference](/docs/reference/cli): every `adhar` command

## Getting help

- **Slack**: [join the community](https://join.slack.com/t/adhar-io/shared_invite/zt-4e93jrspf-HpEo6FRHwi1LA05TEJUCVg)
- **GitHub**: [issues](https://github.com/adhar-io/adhar/issues) · [discussions](https://github.com/adhar-io/adhar/discussions)
