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

> **Note:** The repository keeps the plan in [`docs/ROADMAP.md`](https://github.com/adhar-io/adhar/blob/main/docs/ROADMAP.md) and the work in progress in `docs/OPEN-ITEMS.md`. If this page and the repository disagree, the repository is right.

## How to read a status

| Status | What it means |
|---|---|
| `status:complete` | Built, and run from start to finish on a real cluster |
| `status:in-progress` | The code exists and is tested where possible. It has not run on a real cluster yet, or it still needs hardening |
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
| [**0 — Local excellence**](#phase-0--local-excellence) | T1: laptop | One-command local platform on Kind, packages managed through GitOps, the Crossplane control plane | `status:complete` |
| [**1 — Single-cluster production**](#phase-1--single-cluster-production) | T2: one production cluster | Clusters you run yourself, HA mode, the production entry point, single sign-on, backup and restore, upgrades, adding and removing nodes automatically | `status:complete` |
| [**2 — Multi-cluster platform**](#phase-2--multi-cluster-platform) | T3: a management cluster with workload clusters | Separate control and data planes, workload clusters through GitOps, central monitoring, Cluster Mesh | `status:complete` |
| [**3 — Developer experience & ecosystem**](#phase-3--developer-experience--ecosystem) | T3 | Paved-road CI, previews, supply-chain checks, golden paths, Functions, scorecards, the marketplace, Adhar AI | `status:complete` |
| [**4 — Data & intelligence**](#phase-4--data--intelligence) | T3 | Lakehouse on RustFS S3 Tables, Trino and PyIceberg, table maintenance, MLflow, OpenMetadata | `status:complete` |
| [**5 — Enterprise readiness & scale**](#phase-5--enterprise-readiness--scale) | T3 | Fleet upgrades, quotas and vcluster self-service, cost control, compliance export, IdP federation, isolation, air-gap | `status:in-progress` |

> **Warning:** Two things are left out on purpose. Know them before you plan.
>
> - **SPIFFE/SPIRE workload identity is not delivered.** It is deprecated upstream.
> - **HA control planes** (several masters) come after Phase 1, not in it. See [Production](/docs/operations/production) for what HA mode covers.

### Phase 0 — Local excellence

`status:complete` The foundation everyone tries first: `adhar up` on a laptop.

| Capability | Status | What it covers |
|---|---|---|
| Deterministic bootstrap | `status:complete` | Kind cluster → Gateway API → Cilium → Gateway → Argo CD → Gitea, always in that order |
| GitOps package model | `status:complete` | The whole catalogue set up as packages, with a chosen local core turned on |
| Crossplane control plane | `status:complete` | XRDs and Compositions packaged and installed with the platform |
| Automated releases | `status:complete` | GoReleaser and GitHub Actions publish binaries, GHCR images and the Homebrew formula |
| Status conditions | `status:complete` | `AdharPlatform` reports ArgoCDReady, GatewayReady, GiteaReady, CrossplaneReady, GitOpsReady and Ready |
| Package health view | `status:complete` | `adhar get status` shows every package's Argo CD health and sync, with a summary |
| End-to-end bootstrap test | `status:complete` | `make e2e` runs `adhar up` → checks → `adhar down` on every push |

### Phase 1 — Single-cluster production

`status:complete` One cluster becomes a production platform you can rely on (T2).

| Capability | Status | What it covers |
|---|---|---|
| Self-managed clusters (kubeadm) | `status:complete` | Plain Ubuntu machines set up with kubeadm over SSH, using one shared process for every raw-compute provider |
| Managed Kubernetes | `status:complete` | `clusterMode: managed` lets the cloud run the control plane with its own service |
| In-cluster controllers | `status:complete` | `adhar controller` runs as a Deployment with leader election and health probes |
| HA mode | `status:complete` | `enableHAMode` runs several copies of Argo CD, Redis, Gitea's and Keycloak's databases and Crossplane, with PDBs |
| Production edge | `status:complete` | A LoadBalancer Gateway, a wildcard certificate over DNS-01, and external-dns publishing every route |
| SSO by default | `status:complete` | One Keycloak (OIDC) login in front of Argo CD, Gitea, Grafana, the Console, Kargo and every other platform UI |
| Shared platform services | `status:complete` | Applications share one Kafka, RustFS, CNPG, Valkey and OpenSearch instead of each bringing its own |
| Backup and restore | `status:complete` | Velero schedules and CNPG WAL archiving into the platform object store, with a restore drill |
| Node autoscaling | `status:complete` | A built-in controller adds and removes workers within a range, respecting PDBs |
| `adhar upgrade` | `status:complete` | Updates the foundation, compares the package stack with Git, and pushes when you confirm |
| HA control planes (multi-master) | `status:planned` | A load-balanced control plane with stacked etcd |

### Phase 2 — Multi-cluster platform

`status:complete` The management cluster runs a fleet of clusters (T3).

| Capability | Status | What it covers |
|---|---|---|
| Control-plane / data-plane separation | `status:complete` | The `DataPlane` API in `vcluster` and `adopt` modes; `adhar get dataplanes` lists the fleet |
| Workload clusters through GitOps | `status:complete` | A `Cluster` XR creates a managed cluster and registers it with Argo CD automatically |
| Thin workload profile | `status:complete` | Kyverno, its policies, Alloy, External Secrets and metrics-server are installed on every registered cluster |
| Hub-and-spoke observability | `status:complete` | Every cluster sends labelled metrics, logs and traces to the hub's Mimir, Loki and Tempo |
| Cilium Cluster Mesh | `status:complete` | Connected Adhar clusters with shared services; connected clusters must share a VPC |
| Environment promotion | `status:complete` | Kargo promotes to staging automatically and to production on approval; every promotion is a Git commit |
| Cluster reconstructability SLO | `status:complete` | A monthly drill measures how long a rebuilt cluster takes to be Ready, against a one-hour target |
| `DataPlane` in `composite` mode | `status:in-progress` | The `Cluster` XR it writes works; the controller that drives it from start to finish has not been run yet |
| Karmada placement | `status:in-progress` | Every cluster registers as a Karmada member; placement rules in the environments repo are still to come |

### Phase 3 — Developer experience & ecosystem

`status:complete` From a platform to a product.

| Capability | Status | What it covers |
|---|---|---|
| Paved-road CI | `status:complete` | Tekton `app-ci`: webhook → build → scan → cosign sign → Harbor → write back to Git |
| Preview environments | `status:complete` | Every pull request labelled `preview` gets its own namespace, image and hostname, removed when it closes |
| Supply-chain policies | `status:complete` | Signature checks, no `:latest` and an allowed-registry list, as matching Audit and Enforce packs |
| Platform auth CLI | `status:complete` | `adhar auth login/logout/token/whoami`; Keycloak groups map to Kubernetes RBAC |
| Both bring-up profiles | `status:complete` | Kind gets the local development core; cloud and on-prem get the full catalogue |
| Golden paths | `status:complete` | Service, frontend, data-pipeline and ML starters, created from the Console and ending as a signed, running workload |
| Functions | `status:complete` | The `Function` API on Knative: HTTP, cron, CloudEvent and Dapr topic triggers, five templates, Kargo delivery |
| [Batch jobs](/docs/core-concepts/batch) | `status:complete` | The `BatchJob` API for Spring Batch: scheduled and on-demand runs, holds, restarts and backfill; the Spring Batch templates; `adhar batch`; the Console page, alerts and policies |
| Batch chains and deadlines | `status:complete` | `dependsOn` chains keyed on the business date, `sla.finishBy` forecasts and alerts, the smoke-run check in test, Argo Workflows steps, and `adhar.batch` events with `adhar batch history` |
| In-service batch jobs | `status:complete` | adhar-kit's Quartz engine: schedules under a minute and business-hours schedules inside a service, run exactly once across replicas |
| Batch calendars, retention and repair | `status:complete` | Business calendars for schedules, dependencies and backfills; JobRepository clean-up; control totals and safe restarts after a code change; `adhar batch recover`, `abandon` and `dlq --replay` |
| Volcano batch scheduling | `status:complete` | Queues, gang scheduling and partitioned jobs, with the partitioned template. On in the production profile, off locally |
| Batch at scale | `status:complete` | Batch node pools on AWS, Azure, GCP, DigitalOcean and Civo, sized by hand with `adhar cluster scale`; a job's `bucket` with the organisation's own key; and the run-summary archive behind `adhar batch history` |
| Batch remote chunking and lineage | `status:planned` | The `BatchJob` accepts `mode: chunked` and `lineage`, and says on the job that the kit does not run them yet: chunked runs exit `2` and no lineage is sent |
| [Team workflows](/docs/core-concepts/workflows) | `status:in-progress` | Teams run Argo Workflows in their own namespaces as `adhar-workflow`, with the `adhar-steps` and `adhar-batch-steps` catalogue, `adhar workflow`, and the Console's Overview, Catalog, Runs, History and Engine tabs. Built; still to run end to end on a real cluster |
| Workflow builder | `status:in-progress` | The Console's drag-and-drop designer for Argo Workflows: palette, inspector, YAML panel, alignment, tidy, keyboard control, private drafts and test runs in dev. Built; still to run end to end on a real cluster |
| [Durable workflows](/docs/core-concepts/workflows#durable-workflows-on-temporal) | `status:in-progress` | Temporal beside Argo: the `temporal` package, `TemporalNamespace` and `DurableWorker`, the per-namespace interpreter, `DurableWorkflow`, `DurableRun`, `DurableApproval` and `DurableRunAction`, step Jobs with `adhar-step`, and `adhar workflow lint`. Off by default in both profiles |
| Durable workflows in the Console and CLI | `status:planned` | Durable runs, history, approvals and signals in the Console; drawing a `DurableWorkflow` on the designer's canvas; `adhar workflow` commands for durable runs |
| Durable schedules and the Temporal kit | `status:planned` | Schedules for durable workflows, the kit's Temporal module, and a `springboot-temporal-worker` template |
| Workflow publishing | `status:planned` | Publish a workflow from the designer to Git as a pull request, and the Argo Schedules and Triggers tabs |
| Scorecards | `status:complete` | Every service graded 0–100 from live signals, shown in the Console |
| Package marketplace | `status:complete` | Every package has a checked contract; the Console turns packages on and off |
| Tenant isolation | `status:complete` | Each team gets its own namespace, RBAC and a default-deny rule for incoming traffic |
| Policy packs | `status:complete` | Optional CIS- and SOC2-style Kyverno profiles, in Audit mode |
| [Adhar AI](/docs/core-concepts/adhar-ai) | `status:complete` | An agent runtime with specialist agents and event-driven helpers, 37 MCP tools across eight areas, four autonomy levels with the ceiling kept in Git, changes made only by opening Gitea pull requests, the Console assistant and `adhar ai`. Every model call is traced in Langfuse |
| AI gateway | `status:complete` | agentgateway: one OpenAI-compatible endpoint and one MCP endpoint, with a token check on every call, group rules, prompt masking, budgets per kind of caller, routing by model name and traces |
| Grounding | `status:complete` | A Qdrant search index and a Neo4j knowledge graph over the docs, the platform's repositories, the tools and the live cluster, refreshed every 30 minutes. The nightly re-index Job cannot embed new content with the current `adhar-ai` image; the runtime's own refresh does |
| AI agent workloads (`AgentWorkload`) | `status:complete` | An agent you build gets its own namespace, gateway identity, allowed models and tools, network limits and budget alerts. See the [Adhar AI API reference](/docs/reference/ai-api#agentworkload) |
| PR review and cluster checks | `status:complete` | PR-Agent reviews every Gitea pull request; k8sgpt explains broken objects every ten minutes. Both call models through the AI gateway under their own identity and budget |
| AI reads and budgets per person | `status:planned` | Today the runtime reads with one shared read-only account, and budgets count per kind of caller per gateway replica. Reads as the asking person, and budgets per person, need token exchange and a rate-limit service |
| [Self-hosted models](/docs/core-concepts/models) | `status:complete` | The platform serves its own open models by default on a cloud: a `Model` object, a checked catalogue with presets, pinned weights downloaded once, llama.cpp on CPUs, an OpenAI-compatible Service, and each name routed through the AI gateway, so prompts and data never leave the platform. The optional `llm-d` router still answers other `local/*` names |
| Models node pool | `status:complete` | A `models` node group on AWS, Azure, GCP, DigitalOcean and Civo, chosen from the account's GPU quota, checked against the catalogue before anything is built, and kept at its size by the node autoscaler |
| Model monitoring | `status:complete` | Per-model alerts, fleet alerts, the Model Serving dashboard and gateway traces in Langfuse |
| GPU model serving | `status:in-progress` | vLLM on a GPU models node, with the NVIDIA driver, the device plugin and the GPU machine choice. Built; still to run on GPU machines |
| Team models | `status:in-progress` | A `Model` in a team's namespace serves on its own Service. No team role grants `models` yet, and the Hugging Face token Secret exists only in `adhar-system` |
| Kubernetes API server OIDC | `status:in-progress` | Works on Kind; on cloud clusters it is a later step you apply once Keycloak is running |
| API server OIDC at provisioning (`oidcAuth`) | `status:blocked` | The API server cannot trust a Keycloak that is not running yet, so `oidcAuth: "true"` in `clusterConfig` is rejected. Use the later step |
| GPU inference (`vllm-gpu`) | `status:in-progress` | Needs a run on real GPU nodes |
| Function `bucket` triggers | `status:planned` | The API accepts them today but reports them as unsupported |
| Durable CloudEvent delivery for Functions | `status:planned` | Today's broker keeps events in memory, so events on their way are lost on a restart |

### Phase 4 — Data & intelligence

`status:complete` The lakehouse and machine-learning layer on top of the platform. RustFS is the main S3 store; MinIO is off in every profile and lakeFS is removed.

| Capability | Status | What it covers |
|---|---|---|
| RustFS with S3 Tables | `status:complete` | An Iceberg REST catalog inside the object store, so there is no separate catalog service to run |
| One catalog, two engines | `status:complete` | Trino and PyIceberg read and write the **same** Iceberg tables |
| Data golden path | `status:complete` | The Dagster starter writes to the lakehouse with dbt-trino models |
| Table maintenance | `status:complete` | A nightly job runs maintenance on every table |
| ML workflow | `status:complete` | MLflow tracks runs and registers models, with files stored in RustFS |
| Governance | `status:complete` | OpenMetadata reads the lakehouse through Trino every day |
| GPU node pools in `Cluster` | `status:in-progress` | Built, but not run on GPU machines yet |

### Phase 5 — Enterprise readiness & scale

`status:in-progress` Features that large organisations need. Most of the unfinished work is here.

| Capability | Status | What is still missing |
|---|---|---|
| Chaos engineering (LitmusChaos) | `status:complete` | — |
| Delivery chain (CI → canary → promotion) | `status:complete` | — |
| Fleet upgrades (`adhar fleet`) | `status:in-progress` | A run against a real fleet of several clusters |
| Multi-tenancy hardening (quotas + vcluster) | `status:in-progress` | A vcluster created through the composition, and the quota webhook tested against a real over-allocation |
| Cost governance | `status:in-progress` | Per-team cost reports in the Console and a budgets UI. The cost rules themselves work |
| Compliance evidence (`adhar compliance export`) | `status:in-progress` | A scheduled export to object storage, and mapping findings to CIS/SOC2 control ids |
| Identity federation | `status:in-progress` | SCIM-style group sync, and federation against a real identity provider |
| Hostile-tenant isolation (Kamaji) | `status:planned` | The Kamaji operator ships as a package; hosted tenant control planes with their own node pools are not built |
| Air-gapped installation | `status:planned` | An image bundle, a private Sigstore and an offline chart pipeline, as an install mode |

## Providers

Every raw-compute provider uses one shared kubeadm process: node prep, join, drain, scale plan, cloud-controller-manager and CSI. A provider is complete only after a real bring-up on that cloud.

| Provider | Status | Notes |
|---|---|---|
| Kind (local) | `status:complete` | `make e2e` runs a full `adhar up` → checks → `adhar down` cycle on every push |
| DigitalOcean | `status:complete` | Droplets with kubeadm, and DOKS through a `Cluster` |
| GCP | `status:complete` | GCE with kubeadm, a real load balancer, node autoscaling and clean teardown |
| AWS | `status:in-progress` | Built; config validation and `--dry-run` pass. Not yet brought up on this cloud |
| Azure | `status:in-progress` | Built; config validation and `--dry-run` pass. Not yet brought up on this cloud |
| Civo | `status:in-progress` | Built; config validation and `--dry-run` pass. Not yet brought up on this cloud |
| Custom / on-prem | `status:in-progress` | The same kubeadm process over SSH, on machines you own. Not yet brought up from start to finish |

An in-progress provider runs the same code as the complete ones. Still, treat your first run on that cloud as a first bring-up. Check the configuration and the plan first; this creates nothing:

```bash
adhar config create --provider aws --region us-east-1 --name aws.yaml
adhar config validate aws.yaml
adhar up -f aws.yaml --env dev --dry-run      # checks the config and prints the plan
```

See [Providers Overview](/docs/providers/overview) for what each provider needs.

## Try the in-progress pieces

Most in-progress items can be used today. Each has a safe first step.

```bash
# Fleet upgrades: plan the upgrade waves without changing anything
adhar fleet list
adhar fleet drift
adhar fleet upgrade --to-version v1.37.2 --canary 1 --dry-run

# Compliance evidence: the file for auditors, from PolicyReports
adhar compliance --failures-only
adhar compliance export -o posture.md

# Cost governance: spend per namespace, from the recording rules
adhar cost
adhar cost breakdown
```

> **Note:** `--rollback-on-failure` is off by default. Add it to a real `adhar fleet upgrade` run.

**Identity federation** is set up with a labelled ConfigMap. The Keycloak config Job turns any ConfigMap labelled `adhar.io/keycloak-idp=true` into an identity provider in the realm. The shipped examples (Okta, Entra, SAML) are turned off.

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
| A cloud provider fails on first use | It is still in progress | Treat it as a first bring-up; start with `--dry-run` and read the provider page |
| You planned around HA control planes | HA mode covers platform components, not control planes with several masters | Use `clusterMode: managed` if you need an HA control plane run by the provider |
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
