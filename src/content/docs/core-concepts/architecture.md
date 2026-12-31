---
title: "Architecture"
section: "Core Concepts"
order: 1
path: "/docs/core-concepts/architecture"
---

# Architecture

Adhar builds a whole Internal Developer Platform (IDP) from open-source parts with one command, `adhar up`. It runs on a laptop or on any of six providers. This page explains what is inside, how it starts, and how every change reaches the cluster, so you can predict what a running platform will do next.

## How it works

Adhar starts in two phases, like building a house: first you pour the foundation by hand, then the builders follow the plans.

1. **Bootstrap (once).** `adhar up` installs what everything else needs: the network, the GitOps engine and the Git server.
2. **GitOps (always).** **GitOps** means Git is the single source of truth: you change a file, commit it, and the platform makes the cluster match the file. Everything else is delivered this way.

```diagram
ncc-bootstrap
```

Why two phases? GitOps cannot install itself. Argo CD (the GitOps engine) needs a cluster network to run, and the Git server it reads from does not exist yet. So `adhar up` installs just enough for GitOps to take over.

## Design principles

1. **One management cluster is in charge.** It hosts the Git server, the GitOps engine and the Crossplane control plane. It creates everything else, including other clusters.
2. **Bootstrap by hand, then run from Git.** `adhar up` runs a fixed, repeatable bootstrap, then hands over to GitOps for good.
3. **The platform is data, not code.** Packages and environments are ready-made YAML in Git. Turning on a capability is a one-line change.
4. **Standards over frameworks.** Gateway API for routing, OIDC for sign-in, OCI for artefacts, CRDs for APIs, MCP for agent tools. Standard seams make parts replaceable.
5. **Secure by default.** Loosening a rule is the exception.
6. **Everything is observable** without per-component setup.
7. **Laptop and production match.** Kind runs the same controllers, GitOps flow and packages as production. It is smaller, not different.

## The four layers

Each layer depends only on the one below it, and each has its own means of customisation.

```diagram
cc-layer-stack
```

| Layer | What it is | Managed by | You customise with |
|---|---|---|---|
| **L0 — Infrastructure** | Clusters, networks, load balancers, storage | Provider interface + Crossplane | Provider config, Compositions |
| **L1 — Foundation** | Network plugin, Gateway, GitOps engine, Git server, control plane | `AdharPlatform` controller (manifests built into the binary) | `AdharPlatform` spec, HA flags |
| **L2 — Platform Services** | 100+ packages in seven categories | Argo CD ApplicationSet, reading from Gitea | Package on/off switches, values, your own packages |
| **L3 — Developer Experience** | Console, CLI, dashboards, golden-path templates | GitOps packages + CLI releases | Templates, console modules |

### Foundation components

The foundation is ready-made YAML, built into the `adhar` binary and applied with Server-Side Apply. Bootstrap downloads nothing from a chart repository, so a repository that is down cannot break it. The files under `platform/controllers/adharplatform/resources/` pin every component.

| Component | Role |
|---|---|
| **Cilium** | Cluster network plugin (CNI, using eBPF), kube-proxy replacement, Gateway API, Hubble, network policy |
| **Argo CD** | GitOps engine |
| **Gitea** | The Git server inside the cluster: the source of truth |
| **Crossplane** | Self-service infrastructure APIs that teams use in their own namespaces |
| **CloudNativePG** (HA mode only) | Runs Gitea's database as a two-instance PostgreSQL cluster. Without HA mode it arrives later, from the stack |

Cilium is the whole network layer. It connects pods, routes outside traffic in through Gateway API (there is no separate ingress controller), shows traffic flows (Hubble) and enforces network policy. WireGuard encryption is available but **not** turned on by the shipped configuration; see [Security Best Practices](/docs/security/security-best-practices). Nothing can run until Cilium is installed, so it is installed first.

## The AdharPlatform resource

One object drives the foundation. `adhar up` creates it, the controller acts on it, and `adhar get status` reads it. You rarely write it yourself. Its `status` is the platform's own record of how far bootstrap has got.

This is `examples/adharplatform.yaml`, trimmed:

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: AdharPlatform
metadata:
  name: adhar
  namespace: adhar-system
spec:
  provider: gcp               # kind | aws | azure | gcp | do | civo | custom (config.yaml spells do as digitalocean)
  autoscaling:                # the platform's own node autoscaler
    enabled: true
    minWorkers: 2
    maxWorkers: 10            # the spend limit
  clusterMesh:                # this cluster's identity in a Cilium Cluster Mesh
    name: adhar-mgmt
    id: 1                     # management cluster is 1; data planes take 2 upwards
  buildCustomization:         # written by `adhar up`; do not change later
    protocol: https
    host: platform.example.com
    port: "443"
    clusterName: adhar-prod
    email: admin@example.com
    enableHAMode: true        # e.g. selects Crossplane's install-ha.yaml
    dnsProvider: civo
```

- `adhar up` fills in `provider`. `kind` or an empty value picks the local profile. A provider it does not know becomes `custom`.
- **Do not change `buildCustomization` once the cluster exists.** Every URL, ClusterIssuer and foundation manifest is built from it. The API lets you edit it, but the edit does not rebuild what is already running. To change the host, rebuild the platform.

### Status gates

The status is a checklist of **gates**. Each gate is a check that must pass before the controller moves on, and each also appears as a Kubernetes condition.

| Status field | True when | Condition |
|---|---|---|
| `status.gateway.available` | Gateway API CRDs, Cilium and the Cilium Gateway are up | `GatewayReady` |
| `status.ArgoCD.available` | Argo CD is up | `ArgoCDReady` |
| `status.gitea.available` | Gitea answers its API | `GiteaReady` |
| `status.gitea.repositoriesCreated` | The GitOps repositories are filled | `GitOpsReady` |
| `status.crossplane.available` and `status.crossplane.controlPlaneApplied` | Crossplane is up, and every XRD, Composition and ProviderConfig is applied (both are needed) | `CrossplaneReady` |
| `status.gitOps` | Counts `applicationsTotal` and `applicationsHealthy` as packages come up | None (for information) |
| All gates above except `status.gitOps` | Every gate has passed | `Ready` |

> **Note:** The `ArgoCD` key is capitalised, unlike the others.

```bash
kubectl -n adhar-system get adharplatform adhar -o jsonpath='{.status.crossplane}{"\n"}'
kubectl -n adhar-system get adharplatform adhar \
  -o jsonpath='{range .status.conditions[*]}{.type}={.status}{"\n"}{end}'
```

## The reconcile loop

To **reconcile** means to compare what should exist with what does exist, and fix the difference. The `AdharPlatform` controller walks the same gates on every pass. It skips every gate that has already passed and works on the first one that has not. So `adhar up` is **safe to re-run**: if a run stops halfway, the next one carries on from the first unfinished gate.

```diagram
ds-reconcile-loop
```

Each pass, from top to bottom:

1. **Read the resource.** Read `adhar-system/adhar`. A controller started without its own host settings (the in-cluster manager) takes `spec.buildCustomization` from the resource.
2. **Stop early when done.** If the controller runs inside the CLI, and the platform and Crossplane's control plane are already in place, it only waits for Applications to be `Synced` and `Healthy`, then exits.
3. **Install the foundation.** If Argo CD, the Gateway or Gitea is missing, install in this order: Gateway API CRDs → Cilium → Cilium Gateway → (CNPG in HA mode) → Argo CD → Gitea. Crossplane is deliberately **not** in this step.
4. **Start Crossplane early.** Apply Crossplane's core manifest, without waiting on it, so its images download while the repositories fill.
5. **Apply the platform stack.** This happens only when the controller has a stack to apply, that is, inside the CLI. Fill the GitOps repositories once (`repositoriesCreated` remembers this). Then apply Argo CD's repository credentials and the ApplicationSets on **every** pass, so a lost ApplicationSet comes back on the next run. The profile's ApplicationSet is created only when it is missing: once it exists, Argo CD keeps it equal to the copy in the `adhar/packages` repository.
6. **Install Crossplane.** Install core, wait for it, then apply the control plane in a strict order (see [Control Plane](/docs/core-concepts/control-plane#install-order)). This runs *after* the ApplicationSets, so a slow or broken Crossplane never stops packages from deploying.
7. **Try again or exit.** Until `controlPlaneApplied` is true, try again every 15 seconds. After a failure, record the reason on the status and try again in 5 seconds. In watch mode, keep nudging Applications stuck on a comparison error. From the CLI, exit once everything is up.

### Where the controller runs

The same controller code runs in two places:

| When | Where it runs | What it does |
|---|---|---|
| During `adhar up` | Inside the `adhar` CLI process | Uses the platform stack built into the binary and runs the full loop. Exits when everything is up, or when `--apps-timeout` runs out (default `30m` locally, `45m` on a cloud). Argo CD keeps working on packages after it exits |
| After `adhar up` | An in-cluster controller manager (a Deployment running `adhar controller`, with leader election) | Keeps the foundation of a running platform healthy. It has no stack, so it skips step 5 |

On a cloud or on-prem provider, the CLI always installs the in-cluster manager. On Kind, it does so only with `adhar up --in-cluster`; otherwise, re-run `adhar up` to fix the foundation.

The in-cluster manager never applies the stack, so stack changes reach the cluster through `adhar upgrade`. `adhar upgrade` also leaves the manager's own image alone. When you move to a new release, point the `adhar-controller-manager` Deployment at the matching image yourself, as [Upgrade the Platform](/docs/guides/upgrade-the-platform) shows.

## The GitOps write path

After bootstrap, **Git is the only way to change the platform**. Every change is a commit.

```diagram
ncc-gitops-path
```

The controller creates three repositories in the in-cluster Gitea, in the `adhar` organisation:

| Repository | What is in it | Read by |
|---|---|---|
| `adhar/packages` | One folder per package: ready-made manifests, `values.yaml`, marketplace contract. Also the profile's ApplicationSet, as `applicationset.yaml`. Filled from the stack | The ApplicationSets |
| `adhar/environments` | Settings per environment (`local`, `dev`, `test`, `prod`). The `local` and `prod` files mirror the two ApplicationSets. Filled from the stack | Kargo, the Console and `adhar stack` (the ApplicationSets keep their own lists) |
| `adhar/adhar-templates` | Golden-path service templates: a pull mirror of `github.com/adhar-io/adhar-templates` | CLI `--template` and the Console's create wizard |

To change the platform, change the stack and run `adhar upgrade`. It re-applies the foundation, shows what changed in the stack, pushes the stack to Gitea and re-applies the ApplicationSet. If you edit an Argo CD-managed object directly on the cluster, Argo CD puts it back (self-heal).

## The package model

The catalogue has **100+ packages**. Each is one entry in an Argo CD **ApplicationSet**: a list that Argo CD turns into one Application per entry. The controller picks the ApplicationSet file by provider:

| Provider | File | Turns on |
|---|---|---|
| Kind, or none set | `adhar-appset-local.yaml` | A chosen core set. One node cannot run the full catalogue |
| Any cloud or on-prem | `adhar-appset-production.yaml` | Most of the catalogue. Each entry that is off says why, inline |

Every package is listed in both files. Apart from a few template details, and a smaller local variant of a few packages (a different `manifestPath`), only the `enabled` flag differs. `adhar stack list --enabled` prints what your profile turns on.

Two more ApplicationSets are always applied:

- a **workload** set (`adhar-appset-workload.yaml`), which creates nothing until workload clusters join
- a **services** set (`adhar-services-appset.yaml`), which picks up any Gitea repository that has a `.adhar/app.yaml`

### An ApplicationSet entry

Each package is one list entry. The selector lets through only entries whose `enabled` label is `"true"`:

```yaml
apiVersion: argoproj.io/v1alpha1
kind: ApplicationSet
metadata:
  name: helm-charts-production          # helm-charts-local for the local profile
  namespace: adhar-system
spec:
  generators:
    - list:
        elements:
          - name: "keycloak"
            enabled: "true"             # the on/off switch: a string, not a boolean
            namespace: "adhar-system"   # every platform package installs here
            category: "security"
            manifestPath: "security/keycloak/manifests"
      selector:
        matchLabels:
          enabled: "true"
  goTemplate: true
  template:
    metadata:
      name: "{{ .name }}"
      labels:
        adhar.io/package-name: "{{ .name }}"
        adhar.io/category: "{{ .category }}"
    spec:
      project: default
      destination:
        namespace: "{{ .namespace }}"
        server: https://kubernetes.default.svc
      sources:
        - path: "{{ .manifestPath }}"
          repoURL: http://gitea-http.adhar-system.svc.cluster.local:3000/adhar/packages
          targetRevision: main
      syncPolicy:
        automated:
          prune: true                   # turning a package off uninstalls it
          selfHeal: true                # hand edits are put back
        syncOptions:
          - ServerSideApply=true
          - SkipDryRunOnMissingResource=true
```

The real file adds three things:

- **An `ignoreDifferences` list** for fields that other controllers and webhooks add after Argo CD applies an object. Without it, packages would flip between `Synced` and `OutOfSync`.
- **A retry policy with no limit** and a short wait between tries.
- **The in-cluster Gitea as the source**, not GitHub. Argo CD always applies what the platform's own Git server holds.

See [Platform Services](/docs/core-concepts/platform-services) for the catalogue and [Customization](/docs/operations/customization) for how to change it.

### One namespace

A **namespace** is like a folder in the cluster. Every platform package installs into one folder, **`adhar-system`**, alongside the foundation and Crossplane. Your applications get their own namespaces. One shared folder is easy to read, but packages must follow two rules:

- **Rename objects that clash**, or make the two packages exclusive (for example `vault` ↔ `openbao`). `platform/stack/packages/CONFLICTS.md` lists known clashes.
- **Set `enableServiceLinks: false`** on components that read settings from environment variables. Otherwise Kubernetes adds service-link variables that a component can mistake for its own settings.

## What teams create: composite resources

Operators change the platform through the stack. Teams change *their* part through **composite resources**: request objects in the team's namespace, which Crossplane turns into the real resources. It is like handing in a form: you fill in what you need, and the platform does the work. `Application`, `Database`, `Project` and the other [Control Plane](/docs/core-concepts/control-plane) APIs all work this way.

This `Application` (from `examples/application.yaml`) asks the platform to deploy a repository. `adhar application deploy --repo …` creates the same object:

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Application
metadata:
  name: payments-api
  namespace: team-payments
spec:
  crossplane:
    compositionSelector:
      matchLabels:
        provider: local              # selects application-local-argocd
  parameters:
    displayName: Payments API
    project: default
    source:                          # where your deploy manifests live
      repoURL: https://gitea.cloud.adhar.io/adhar/payments-api.git
      path: deploy
      targetRevision: main
    destination:
      namespace: team-payments       # where they run
```

Crossplane turns it into an Argo CD `Application` in `adhar-system`. Because that is a different namespace, Crossplane wraps the Argo CD object in a provider-kubernetes `Object` and labels it with the source namespace, so the platform can trace it back. From there, the same GitOps loop that delivers platform packages delivers your app.

> **Note:** Argo CD also has a kind called `Application`. Use the full name on the command line: `kubectl get applications.platform.adhar.io -A`.

Long-running work follows the same rule. Runbooks, approvals and game days run on Argo Workflows; work that must wait for days or survive restarts can run on Temporal. Both engines are on in the production profile and off locally. See [Workflows](/docs/core-concepts/workflows).

## Tenants: organisations, teams and projects

A **tenant** is a customer of the platform whose code and data must stay apart from everyone else's. In Adhar, the tenant is the **organisation**. Three request objects build the hierarchy. `Organisation` and `Team` requests live in `adhar-system`, where the Console creates them:

| Object | What it gives the tenant |
|---|---|
| `Organisation` | A home namespace with a quota and default-deny ingress, a Gitea organisation, a private Harbor project, an object-store identity for buckets named `<org>.*`, a message-queue vhost, and a `ClusterSecretStore` named `tenant-<org>` that serves only the organisation's namespaces |
| `Team` | Keycloak group `ws-team-<org>.<team>` and a matching Gitea team |
| `Project` | Namespaces per environment, RBAC for its team, an Argo CD AppProject and a Kargo project |

The organisation is carried everywhere as the namespace label `adhar.io/organisation`, which only the platform writes. Everything else reads it from there:

- **Names belong to one organisation.** A `Project`, `Environment` or `Organisation` refuses a namespace that another organisation already holds. System names such as `adhar-system` and `kube-system` are refused outright.
- **A project waits for its owners.** Until its `Organisation` and `Team` exist and agree, a `Project` reports `TenancyReady=False` with reason `OrganisationNotFound` or `TeamNotFound`.
- **Telemetry is split by organisation.** Metrics, logs and traces are stored per organisation in Mimir, Loki and Tempo, and each organisation gets its own Grafana organisation. See [Observability](/docs/operations/observability#tenancy-who-sees-which-data).
- **Quotas are per team.** The `adhar-tenant-quotas` package (production profile) caps a team's total use, keyed `<org>.<team>`.

The platform itself is the organisation `adhar`. It owns `adhar-system`, the `dev`, `test` and `prod` namespaces that `adhar up` creates, and every namespace with no organisation label. [Onboard a Team](/docs/guides/onboard-a-team) walks through creating all three objects.

## Control plane and data plane

The **control plane** runs the platform's own services. A **data plane** runs your application workloads. In the target design, each stays on its own clusters. This is a mode you turn on, not the default: a fresh platform is one cluster doing both jobs.

```diagram
ncc-planes
```

- `adhar upgrade split-planes` separates the two roles in small steps you can undo.
- The Kyverno policy that enforces the split ships in `adhar-policy-packs`, which is off by default.
- The **`DataPlane` API** (`platform.adhar.io/v1alpha1`) manages a workload cluster: it creates the cluster, registers it with Argo CD, installs the agents and joins it to the mesh. It reports progress through the conditions `InfraReady`, `Registered`, `AgentsReady`, `MeshJoined`, `FleetJoined` and `Ready`.

### Three topologies

Moving from one shape to the next is a configuration change, not a redesign.

| Topology | Shape | When you get it |
|---|---|---|
| **T1 — Local** | One Kind cluster. The controller runs in the CLI and exits when done. Chosen local core. TLS certificate signed by a local CA that `adhar up` makes your machine trust | Default on Kind |
| **T2 — Single-cluster production** | One cloud cluster runs the platform and your apps. HA mode. The in-cluster controller keeps the foundation healthy | Default on cloud providers |
| **T3 — Management + workload clusters** | One control plane manages a fleet of data planes | You turn it on |

To match production on a laptop, `adhar upgrade split-planes` can create a local data plane as a vcluster (a virtual cluster inside the host cluster) on the same Kind node. Apps then live in the vcluster, and platform services stay on the host. Growing to T3 means *adding* real data planes, not changing the design.

## Controllers

A **controller** is a program that watches one kind of object and keeps the cluster matching it. Adhar's own objects have these controllers:

| Controller | Job |
|---|---|
| **AdharPlatform** | Foundation, GitOps setup, ApplicationSets, Crossplane install, health |
| **GitRepository** | Git repositories on Gitea, GitHub, GitLab and Bitbucket |
| **CustomPackage** | Delivers user and team workloads as Argo CD Applications through Gitea |
| **DataPlane** | Creates, registers and governs workload clusters |
| **Node autoscaler** | Watches Pods and Nodes and keeps the worker count between `minWorkers` and `maxWorkers` |
| **Batch observer** | Watches Jobs, Pods and `BatchJob` requests. Publishes batch run events and handles `dependsOn` and the `finishBy` deadline. Runs only in the in-cluster manager, never in the CLI |

Crossplane handles everything else (databases, buckets, projects, applications) through the XRDs: the API definitions on the control plane.

## Day-2 operations

"Day 2" is everything after install: backup, upgrade, scaling, cost and removal. A capability is not done until these work. The control plane ships these scheduled Crossplane Operations:

- a daily Velero backup
- a weekly secret-rotation nudge
- a record of ConfigMap changes (drift)
- nightly lakehouse maintenance
- a monthly rebuild drill, measured against a one-hour rebuild target

Schedules are in [Control Plane](/docs/core-concepts/control-plane#day-2-operations); runbooks are in [Production](/docs/operations/production).

## Extend the platform

The platform is data, so most changes are file edits:

| To | Do this |
|---|---|
| Turn a package on or off | `adhar stack enable <pkg>` (it flips the `enabled` line for you), then `adhar upgrade` |
| Change a package's settings | Edit `values.yaml`, re-render, commit, then `adhar upgrade` |
| Add your own package | Add a folder with a marketplace contract, or deliver it as a `CustomPackage` |
| Add a self-service API | Write an XRD and a Composition on the [Control Plane](/docs/core-concepts/control-plane#extend-it-add-a-self-service-api) |
| Add a cloud provider | Implement the provider interface |

Full walkthroughs are in [Customization](/docs/operations/customization).

## The eight pillars

Every change to Adhar is checked against eight pillars. A change that breaks one needs an ADR (architecture decision record) that explains why.

1. One command, whole platform.
2. Git is the only write path.
3. Self-service with guardrails.
4. Local–production parity is sacred.
5. Secure by default, not by add-on.
6. Observable by construction.
7. Day-2 is designed, not discovered.
8. 100% open source, no lock-in.

## Next steps

- [Control Plane](/docs/core-concepts/control-plane) — the Crossplane self-service APIs in depth
- [Platform Services](/docs/core-concepts/platform-services) — the package catalogue and how to change it
- [The 6 D's Framework](/docs/core-concepts/ds-framework) — the delivery lifecycle the platform supports
- [Run a Multi-Cluster Fleet](/docs/guides/run-a-fleet) — the T3 topology in practice
