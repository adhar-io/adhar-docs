---
title: "Roadmap"
section: "Reference"
order: 5
path: "/docs/reference/roadmap"
---

```status-summary
Roadmap
```

This page shows what Adhar can do today and what is still being built. Every capability is listed under its phase with a status. Use it to check whether a feature is ready for you, and how to try the ones that are not finished.

**This page shows direction, not a promise.** The order of work follows what the community needs.

> **Note:** The repository keeps the plan in [`docs/ROADMAP.md`](https://github.com/adhar-io/adhar/blob/main/docs/ROADMAP.md). If this page and the repository disagree, the repository is right.

## How to read a status

| Status | What it means |
|---|---|
| `status:complete` | Built, and run from start to finish on a real cluster |
| `status:in-progress` | The code exists and is tested where possible. It has not run on a real cluster yet, or it is off by default and still needs hardening |
| `status:blocked` | Built, but waiting on a decision or on something outside the project |
| `status:planned` | Designed, not built yet |

An item becomes complete only when both of these are true:

- **It has run on a real cluster.** Merging the code is not enough. One run on any supported provider is enough; it does not have to be repeated on every cloud.
- **The feature itself was used**: a pipeline that publishes, a query that returns data. An Argo CD Application showing `Healthy` or `Synced` does not count.

A phase is complete when its core scope is complete. Things added to a finished phase later appear in its table with their own status.

## Phases

Each phase builds on the setup of the one before. Every feature first works small, on a laptop, before it scales up.

```diagram
do-roadmap-phases
```

| Phase | Topology | Focus | Status |
|---|---|---|---|
| [**0 — Local excellence**](#phase-0--local-excellence) | T1: laptop | One-command local platform on Kind, a fixed bootstrap order, the stack built into the binary, fast repeat runs | `status:complete` |
| [**1 — Single-cluster production**](#phase-1--single-cluster-production) | T2: one production cluster | Clusters you run yourself and managed Kubernetes on every cloud, single sign-on and trusted TLS, node autoscaling, upgrades, backup and restore | `status:complete` |
| [**2 — Multi-cluster platform**](#phase-2--multi-cluster-platform) | T3: a management cluster with workload clusters | Separate control and data planes, the `DataPlane` API, workload clusters through GitOps, Karmada, Cluster Mesh, central monitoring | `status:complete` |
| [**3 — Developer experience & ecosystem**](#phase-3--developer-experience--ecosystem) | T3 | The Console, golden paths, paved-road CI with signing, progressive delivery, previews, scorecards, Functions | `status:complete` |
| [**4 — Data & intelligence**](#phase-4--data--intelligence) | T3 | The lakehouse and self-service data services, Adhar AI and self-hosted models, batch, workflows on Argo and Temporal, game days, the event bus | `status:complete` |
| [**5 — Enterprise readiness & scale**](#phase-5--enterprise-readiness--scale) | T3 | The tenancy hierarchy, per-organisation credentials and telemetry, secrets, policy, runtime security, cost control, compliance reporting | `status:in-progress` |

> **Warning:** Two things are left out on purpose. Know them before you plan.
>
> - **SPIFFE/SPIRE workload identity is not delivered.** It is deprecated upstream.
> - **HA control planes** (several masters) are not built yet for clusters Adhar creates with kubeadm: they have one control-plane node. See [Production](/docs/operations/production) for what HA mode covers.

### Phase 0 — Local excellence

`status:complete` The foundation everyone tries first: `adhar up` on a laptop.

| Capability | Status | What it covers |
|---|---|---|
| One-command local platform | `status:complete` | `adhar up` on Kind. `make e2e` runs `adhar up` → checks → `adhar down` |
| Deterministic bootstrap | `status:complete` | Gateway API → Cilium → Gateway → Argo CD → Gitea → Crossplane, always in that order, from manifests built into the binary |
| Resumable GitOps seeding | `status:complete` | Running `adhar up` again picks up where it stopped. A missing ApplicationSet is created again |
| Stack built into the binary | `status:complete` | No clone needed. `adhar stack export` copies the stack out; `--stack-dir` or `ADHAR_STACK_DIR` points at your copy |
| Fast repeat bring-ups | `status:complete` | Local pull-through registry caches, and Git content seeded from your machine |
| Local delivery chain | `status:complete` | Tekton, buildpacks, Harbor, Nexus, Kargo and Argo Rollouts are on locally |
| Health surfaces | `status:complete` | `AdharPlatform` conditions, `adhar get status` and `adhar stack status` |

### Phase 1 — Single-cluster production

`status:complete` One cluster becomes a production platform you can rely on (T2).

| Capability | Status | What it covers |
|---|---|---|
| Self-managed clusters (kubeadm) | `status:complete` | AWS, Azure, GCP, DigitalOcean and Civo machines set up with kubeadm, with the full production profile, node autoscaling and a clean `adhar down` |
| Managed Kubernetes | `status:complete` | `clusterMode: managed` on EKS, AKS, GKE and DOKS: `adhar up`, trusted TLS, Keycloak single sign-on and Harbor pulls; `adhar down` removes the cluster, disks and IPs. It leaves DNS records behind until the next `adhar up` |
| Install onto an existing cluster | `status:in-progress` | `clusterMode: provided`. Built and tested; still to run on a real cluster |
| Bring your own hosts | `status:in-progress` | The `custom` provider: kubeadm over SSH on machines you own. Still to run from start to finish |
| Identity, SSO and edge TLS | `status:complete` | One Keycloak login across the platform's apps, cert-manager certificates, external-dns records, and an oauth2-proxy session per app |
| Node autoscaling | `status:complete` | A built-in controller adds and removes workers through each provider |
| Upgrades | `status:complete` | `adhar upgrade` updates the foundation, shows the stack changes for review, and pushes when you confirm |
| Backup and restore | `status:complete` | Velero with `adhar backup` and `adhar restore`, and CNPG database backups to RustFS |
| API server OIDC at provisioning (`oidcAuth`) | `status:blocked` | The API server cannot trust a Keycloak that is not running yet, so `oidcAuth: "true"` in `clusterConfig` is rejected. Run `adhar cluster oidc` once Keycloak is up |
| HA control planes (multi-master) | `status:in-progress` | Three control planes behind an API load balancer in `compute` mode, asked for with `enableHAMode`. Built, not yet run end to end; one control plane stays the default. See [Highly available control plane](/docs/providers/overview#highly-available-control-plane) |

### Phase 2 — Multi-cluster platform

`status:complete` The management cluster runs a fleet of clusters (T3).

| Capability | Status | What it covers |
|---|---|---|
| Control-plane / data-plane separation | `status:complete` | The control plane and the clusters that run workloads are separate. `adhar upgrade split-planes` moves an existing cluster to this layout |
| `DataPlane` in `vcluster` and `adopt` modes | `status:complete` | Runs in the management cluster, so it works the same on every provider. `adhar get dataplanes` lists the fleet |
| `DataPlane` in `composite` mode | `status:complete` | Builds the cloud's cluster, registers it with Argo CD and Karmada, and places the workload profile; deleting it removes all of that. An EKS plane is built but still to run from start to finish |
| Workload clusters through GitOps | `status:complete` | A `Cluster` XR creates a managed cluster and registers it with Argo CD automatically, with the thin workload profile |
| Cilium Cluster Mesh | `status:complete` | Connected Adhar clusters with shared services |
| Multi-cluster control plane (Karmada) | `status:complete` | On in production. A plane joins the fleet, Karmada places and withdraws workloads on it, and `adhar fleet list` and `adhar fleet drift` report it |
| Shared observability hub | `status:complete` | Data planes run collectors; the control plane hosts Mimir, Loki and Tempo |

### Phase 3 — Developer experience & ecosystem

`status:complete` From a platform to a product.

| Capability | Status | What it covers |
|---|---|---|
| Developer portal | `status:complete` | The Adhar Console: catalog, Marketplace, cloud shell, and the batch and workflow views |
| Golden-path templates | `status:complete` | The `adhar/adhar-templates` repository: web services, single-page apps, functions, batch jobs, a Temporal worker and an agent service |
| Scaffolding from the CLI and the Console | `status:complete` | `adhar application templates` and `adhar application deploy --template` use the same renderer as the Console |
| Paved-road CI with signing | `status:complete` | Tekton `app-ci`: build → scans → sign → attest → verify → write back to Git |
| Progressive delivery and promotion | `status:complete` | Kargo and Argo Rollouts; `adhar release create` |
| Preview environments | `status:complete` | On in production. A pull request labelled `preview` is built, signed and served at `<repo>-pr-<n>.<domain>` with no manual step. Closing it removes the preview within a minute |
| Scorecards | `status:complete` | Every service graded from live signals, fed by k6 and Litmus |
| Cloud development environments | `status:complete` | Coder, on in production |
| Inner loop | `status:complete` | `adhar dev` and `adhar push` |
| [Functions](/docs/core-concepts/functions) | `status:complete` | The `Function` API on Knative; `adhar function` |

### Phase 4 — Data & intelligence

`status:complete` The data, AI and orchestration layer on top of the platform.

| Capability | Status | What it covers |
|---|---|---|
| Object store and lakehouse | `status:complete` | RustFS (S3 and an Iceberg REST catalog) with Trino, on in production |
| Self-service data services | `status:complete` | The `Database`, `Cache`, `Bucket`, `Table`, `Topic`, `Queue`, `Search`, `Vector`, `GraphDatabase` and `NoSqlDatabase` APIs |
| Data pipelines and BI | `status:complete` | Airbyte, Dagster and Metabase, on in production |
| ML tooling | `status:in-progress` | MLflow, Kubeflow, JupyterHub and OpenMetadata are wired, and off in every profile. Turn them on yourself |
| [Adhar AI](/docs/core-concepts/adhar-ai) and the AI gateway | `status:complete` | agentgateway, the agent runtime, k8sgpt and PR-Agent, on in production |
| [Self-hosted models](/docs/core-concepts/models) | `status:complete` | `Model` objects served by llama.cpp on CPUs or vLLM on GPUs. `adhar ai models add` serves any open Hugging Face model |
| Distributed and bare inference | `status:in-progress` | The `llm-d` and `vllm` packages are built and off by default |
| GPU and microVM isolation | `status:in-progress` | The `gpu-operator` and `kata-containers` packages are built, and off until a GPU or bare-metal pool exists |
| [Batch jobs](/docs/core-concepts/batch) | `status:complete` | The `BatchJob` API, `adhar batch`, and Volcano scheduling on in production. A few batch items are still open; see [Next](#next) |
| [Workflows on Argo](/docs/core-concepts/workflows) | `status:complete` | Team workflows, the step catalogue, triggers and `adhar workflow`. Still open: team CLI access to the Argo server, and memoization per tenant. The newer parts are listed under [Status of each part](/docs/core-concepts/workflows#status-of-each-part) |
| [Durable workflows on Temporal](/docs/core-concepts/workflows#durable-workflows-on-temporal) | `status:complete` | Temporal beside Argo, on in production, with durable commands in `adhar workflow`, durable schedules, the kit's Temporal module and a Temporal worker template. Step Jobs wait for a signed platform image. Nexus, a payload codec, Airbyte on Temporal and wait-for-event are declined |
| Game days | `status:complete` | `adhar gameday`: plans, guardrails, the safety lever and the report. Step runs wait for a signed platform image |
| Event bus | `status:complete` | CloudEvents on Kafka; `adhar events` |

### Phase 5 — Enterprise readiness & scale

`status:in-progress` Features that large organisations need. One item is still in progress.

| Capability | Status | What it covers |
|---|---|---|
| Tenancy hierarchy | `status:complete` | The `Organisation`, `Team`, `Project`, `Environment`, `Application` and `Release` APIs |
| Per-organisation credentials | `status:complete` | Each organisation gets its own Gitea bot, Harbor robot, RustFS user, RabbitMQ vhost, Kafka user and Dapr state store |
| Tenant route isolation | `status:complete` | A policy stops a tenant from claiming another tenant's hostname. On in production |
| Open sign-up with invitations | `status:complete` | People sign up themselves and join an organisation by invitation |
| [Observability tenancy](/docs/operations/observability) | `status:complete` | One tenant per organisation across Mimir, Loki and Tempo, so an organisation reads only its own metrics, logs and traces |
| Secrets backend | `status:complete` | OpenBao with External Secrets, in production |
| Policy | `status:complete` | Kyverno with CEL policy types only. The audit and enforce supply-chain packs are on in production |
| Runtime security and scanning | `status:complete` | Falco, Tetragon and Trivy, on in production |
| Credential rotation | `status:complete` | A weekly rotation of platform credentials |
| Cost controls | `status:complete` | OpenCost, the cost-governance rules and `adhar cost` |
| Compliance reporting | `status:in-progress` | `adhar compliance` and the CIS and SOC 2 policy packs are built, and off by default |

## Next

The work that comes next, in order:

1. **Release the fixes** found while running the platform on each cloud, then a signed platform image so game-day and Temporal step runs can start.
2. **Providers.** A real run of `clusterMode: provided`; a scale-up and scale-down on Civo; and a run of the Civo `Cluster` composition.
3. **HA control planes** for kubeadm clusters: a load balancer and stacked etcd.
4. **Batch and workflow open items.** The remaining batch items, team CLI access to the Argo server, and memoization per tenant.
5. **`DataPlane` in `composite` mode on EKS.** The plane's identity must be set up with AWS credentials.

## Providers

Every raw-compute provider uses one shared kubeadm process: node prep, join, drain, scale plan, cloud-controller-manager and CSI. A provider is complete only after a real bring-up on that cloud.

| Provider | Status | Notes |
|---|---|---|
| Kind (local) | `status:complete` | `make e2e` runs a full `adhar up` → checks → `adhar down` cycle |
| DigitalOcean | `status:complete` | Droplets with kubeadm, or managed DOKS. DOKS needs DigitalOcean's HA control plane, which is the default |
| GCP | `status:complete` | GCE with kubeadm, or managed GKE |
| AWS | `status:complete` | EC2 with kubeadm, or managed EKS |
| Azure | `status:complete` | VMs with kubeadm, or managed AKS. A kubeadm control plane needs 4 or more vCPUs for the full profile |
| Civo | `status:complete` | Instances with kubeadm only. Civo's managed k3s is refused before anything is built: its control plane is too small for the platform. Civo publishes no prices, so `adhar cost` reads OpenCost |
| Custom / on-prem | `status:in-progress` | The same kubeadm process over SSH, on machines you own. Not yet brought up from start to finish |
| Existing cluster (`clusterMode: provided`) | `status:in-progress` | Installs the platform onto a cluster you already have. Not yet run on a real cluster |

An in-progress provider runs the same code as the complete ones. Still, treat your first run as a first bring-up. Check the configuration and the plan first; this creates nothing:

```bash
adhar config create --provider custom --name custom.yaml
adhar config validate custom.yaml
adhar up -f custom.yaml --env dev --dry-run      # checks the config and prints the plan
```

See [Providers Overview](/docs/providers/overview) for what each provider needs.

## Try the in-progress pieces

Most in-progress items are packages that are built and off by default. Turn one on in an editable copy of the stack, then upgrade:

```bash
adhar stack list                                # every package, declared versus running
adhar stack describe mlflow                     # what a package needs before you turn it on
adhar stack enable mlflow && adhar upgrade      # ML tooling
adhar stack enable adhar-policy-packs && adhar upgrade   # the CIS and SOC 2 policy packs

# Compliance reporting: the file for auditors, from PolicyReports
adhar compliance --failures-only
adhar compliance export -o posture.md
```

`adhar stack enable` needs an editable stack. See [Customization](/docs/operations/customization#enable-or-disable-a-package).

## Check what your build has

The roadmap describes the project. Your platform is one build of it. These commands show what is installed and healthy on yours:

```bash
adhar version                       # the release you are running
adhar stack list                    # every package, declared versus running
adhar stack status                  # how settled the platform is
adhar get dataplanes                # Phase 2: registered workload clusters
adhar ai status                     # Phase 3: which parts of the AI layer are installed and have a key
```

## Commitments that shape the roadmap

The project holds itself to these rules.

- **No breaking changes without an ADR** (an Architecture Decision Record) and a written way to migrate.
- **Laptop and production match.** Nothing lands in a bigger setup unless it can also run, scaled down, on a laptop.
- **Every feature ships with docs.** A feature is not done until it is documented.
- **APIs move up carefully.** An API moves from `v1alpha1` to `v1beta1` only once its controllers run in-cluster and are covered by end-to-end tests.
- **Provider support is proven, not assumed.** A provider is complete only after a bring-up on that cloud.
- **Local engines are tested together.** The end-to-end bootstrap test runs on Docker *and* Podman on every push. Only the Docker run can fail the build; the Podman run is reported but allowed to fail.
- **A green Application is not a working feature.** An item is checked where its data is read, with a query that must return the data.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| A feature from this page is missing on your cluster | It is off in your profile, or your build is older than the feature | `adhar stack list`, then `adhar stack enable <pkg>` and `adhar upgrade` |
| `custom` hosts or `clusterMode: provided` fail on first use | They are still in progress | Treat it as a first bring-up; start with `--dry-run` and read the provider page |
| You planned around HA control planes | HA mode covers platform components. A kubeadm cluster has one control-plane node | Use `clusterMode: managed` if you need an HA control plane run by the provider |
| You expected pods to prove their identity to each other | SPIFFE/SPIRE is left out on purpose | Use network policy plus application-level mTLS |
| This page and the repository disagree | This page is a summary | Trust the repository |

## Get involved

Adhar is open source (Apache 2.0). The roadmap responds faster to real stories of people using Adhar than to feature requests, so the most useful thing you can bring is a use case.

- **[GitHub Issues](https://github.com/adhar-io/adhar/issues)**: bugs and feature requests. Give an existing issue a thumbs-up, or open one with the `roadmap` label.
- **[GitHub Discussions](https://github.com/adhar-io/adhar/discussions)**: ideas and design conversations.
- **Architecture Decision Records**: propose a design as an ADR in `docs/adr/` in the repository.
- **[Slack](https://join.slack.com/t/adhar-io/shared_invite/zt-4e93jrspf-HpEo6FRHwi1LA05TEJUCVg)**: chat with the community.

## Next steps

- [Providers Overview](/docs/providers/overview): what each provider needs and supports.
- [Architecture](/docs/core-concepts/architecture): the design the roadmap is building toward.
- [Production](/docs/operations/production): what is ready to run today.
