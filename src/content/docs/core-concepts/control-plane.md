---
title: "Control Plane"
section: "Core Concepts"
order: 2
path: "/docs/core-concepts/control-plane"
---

# Control Plane

The control plane lets a team get a database, a cache, a bucket or a cluster by writing a small YAML file instead of filing a ticket. It is built on **Crossplane**, a tool that adds new kinds of objects to Kubernetes and builds the real resources behind them. This page shows how to request each service, where its credentials land, and (for operators) how the pieces fit and how to add your own API.

## Your first request

This file asks for a PostgreSQL database in the `team-payments` namespace:

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Database
metadata:
  name: payments-db
  namespace: team-payments     # your team's namespace
spec:
  parameters:
    engine: postgresql         # what kind of database
    engineVersion: "16"        # required; the cloud versions use it
```

Commit it next to your app's manifests and Argo CD applies it, or apply it directly with `kubectl apply -f payments-db.yaml`. With no selector, you get the safe default: a CloudNativePG cluster inside your own cluster, which needs no cloud account.

**Check:** `kubectl get databases.platform.adhar.io -n team-payments` shows `READY True`.

## How it works

The control plane works like ordering from a menu. You say *what* you want; the kitchen decides *how* to make it.

```diagram
ncc-self-service
```

1. You create a small request object, a **composite resource**, in your own namespace. Kubernetes RBAC decides who may do this.
2. Crossplane builds the real infrastructure behind it. On a laptop, that is an operator inside the cluster. In production, it is a managed cloud service.
3. Crossplane keeps checking, so the infrastructure always matches the request.

Why this helps:

- **Same request, any cloud.** The `Database` API is the same on Kind, AWS, GCP and Azure. A label on the request picks the implementation, so your manifest does not change when the platform moves.
- **Normal Kubernetes rules apply.** A request is a namespaced object. RBAC decides who may create a `Database`, the namespace's `ResourceQuota` limits how much they may request, and the audit log records who did it. There is no extra permission system.
- **One object for every tool.** `adhar database create`, the Adhar Console and `kubectl apply` all create the **same** object.

## The building blocks

You need six Crossplane terms to follow the rest of the page:

| Term | What it is | Where it lives in the repo |
|---|---|---|
| **XRD** (CompositeResourceDefinition) | The contract: the API's name, the fields you may set, and its default implementation. Like the menu | `platform/controlplane/configuration/xrd/*.xrd.yaml` |
| **XR** (composite resource) | What you create: one request, such as `Database/payments-db`. Like your order | Your team namespace |
| **Composition** | One recipe for an XRD, labelled so a request can pick it | `configuration/compositions/<domain>/*.yaml` |
| **Composition function** | One step in a Composition's recipe that writes out resources (Go templates, KCL, Python) | `configuration/functions/functions.yaml` |
| **Composed resource** | What a Composition makes: a normal Kubernetes object (a CNPG `Cluster`, a `Secret`) or a **managed resource** (MR), which a provider turns into a cloud API call | The XR's namespace |
| **ClusterProviderConfig** | Cluster-wide credentials a provider uses for every MR | `configuration/providers/` |

One XRD can have several Compositions, one per provider or engine. The labels on your request choose between them. **This is how Adhar does multi-cloud:** the same manifest becomes RDS, Cloud SQL or a local CloudNativePG cluster, depending on the labels.

```diagram
ds-composition-fanout
```

### Kinds are named after the thing

Every self-service kind is in `platform.adhar.io/v1alpha1` and is named for what you get: `Database`, `Bucket`, `Application`, **not** `CompositeDatabase`. The old `Composite*` names are **rejected**, not kept as aliases. If a manifest uses one, change its `kind`. For `CompositeApplication`, `adhar application deploy --file` tells you to make this change; other old kinds fail with `no matches for kind`.

Some of these short names also exist in other API groups:

| Adhar kind | Also a kind in |
|---|---|
| `Secret`, `Service` | Core Kubernetes |
| `Cluster`, `Database` | CloudNativePG |
| `Application` | Argo CD |
| `Project` | Kargo |
| `Release` | provider-helm |
| `Restore` | Velero |

Nothing breaks, because the groups differ. But `kubectl get databases` may not show what you meant. **Use the full name whenever it matters:**

```bash
kubectl get databases.platform.adhar.io -n team-payments     # your request
kubectl get databases.postgresql.cnpg.io -n team-payments    # CNPG's databases inside the cluster
kubectl explain databases.platform.adhar.io.spec.parameters  # every field you can set
```

## A worked request: PostgreSQL for a team

This walk-through requests a database on the local platform from [Quick Start](/docs/getting-started/quick-start) and follows the request down to the objects it makes. On a cloud, change one label and the same steps make RDS or Cloud SQL.

You need:

- a running platform whose `AdharPlatform` reports `CrossplaneReady` (see [Debugging and verification](#debugging-and-verification))
- `kubectl` pointed at it, with rights to create namespaces
- the `adhar` CLI, if you want to try the CLI shortcut

### 1. Have a namespace to request into

Requests live in a namespace, so the team needs one first. Normally a `Project` creates it, with quotas and RBAC. For an experiment, a plain namespace is enough. Put this at the top of the file in step 2, followed by a `---` line, or run `kubectl create namespace team-payments`:

```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: team-payments
```

### 2. Apply the request

Save this trimmed copy of `examples/database.yaml` as `payments-db.yaml`:

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Database
metadata:
  name: payments-db
  namespace: team-payments
spec:
  crossplane:                       # Crossplane's own section of every request
    compositionSelector:
      matchLabels:
        provider: local             # aws | gcp on a cloud — nothing else changes
        engine: postgresql
  parameters:
    engine: postgresql
    engineVersion: "16"             # used by the cloud versions; CNPG picks its own image
    storageSize: 20Gi
    replicas: 1                     # read copies beside the main one → 2 CNPG instances
    databaseName: payments
    credentials:
      masterUsername: payments
    additionalDatabases:            # a second database in the same cluster is much cheaper
      - name: payments_audit
    backupSchedule: "0 30 1 * * *"  # SIX fields — the first is SECONDS
    deletionPolicy: Orphan          # used by the cloud versions (see below)
```

Commit it with your app's manifests, or apply it directly:

```bash
kubectl apply -f payments-db.yaml
```

The CLI makes the same object. On `adhar database`, `-n` means `--name`, not namespace, and `--version` is required:

```bash
adhar database create --name payments-db --engine postgresql --version 16 \
  --size 20Gi --namespace team-payments
```

The CLI takes the `provider` label from the `ADHAR_PROVIDER` environment variable, which defaults to `local`. On a cloud platform, `ADHAR_PROVIDER=aws adhar database create …` turns the same request into RDS.

### 3. Watch it build

Crossplane checks the request against the XRD, matches the labels to `database-local-cnpg`, runs its recipe and creates the results in `team-payments`:

```diagram
ds-composed-tree
```

Check each layer:

```bash
# your request: SYNCED and READY, and which Composition was chosen
kubectl get databases.platform.adhar.io -n team-payments
kubectl describe databases.platform.adhar.io payments-db -n team-payments

# what it built
kubectl get clusters.postgresql.cnpg.io,scheduledbackups.postgresql.cnpg.io \
  -n team-payments
kubectl get databases.postgresql.cnpg.io -n team-payments

# the CLI's view
adhar database status payments-db --namespace team-payments
```

**Check:** the request shows `READY True`, and the CNPG `Cluster` reports healthy instances. If not, read the `describe` output. Its events name the chosen Composition and list any part that is not ready by its `composition-resource-name` (`db-cluster`, `db-scheduled-backup`, …).

## A cache and a bucket

The same pattern works for other services. These are trimmed from `examples/cache.yaml` and `examples/bucket.yaml`. Neither needs a selector, because each has one implementation, used on every provider.

A **cache** is fast, temporary key-value storage. This gives your team its own Valkey (a Redis-compatible server):

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Cache
metadata:
  name: payments-cache
  namespace: team-payments
spec:
  parameters:
    engine: valkey          # the only engine; clients use the Redis protocol
    replicas: 1             # copies per node; 0 means one instance, no failover
    password: true          # the operator generates one into Secret payments-cache
    maxMemory: 512Mi        # at the limit the cache evicts keys instead of being killed
    environment: dev        # dev | test | prod
```

`adhar cache create payments-cache -n team-payments` makes the same `Cache` object. For a cache shared with other teams, use the platform's `adhar-cache` with a key prefix instead.

A **bucket** is a folder in the S3 object store (RustFS) for files such as uploads or reports:

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Bucket
metadata:
  name: payments-invoices
  namespace: team-payments
spec:
  parameters:
    versioning: true                # keep old copies when a file is overwritten
    quotaGB: 50                     # hard size limit
    expireAfterDays: 365            # delete files a year after they are written
```

> **Warning:** Set `quotaGB` and `expireAfterDays`. A bucket with neither can grow until the store's disk is full, and that takes down the **whole** object store, not just your bucket.

Three things to know about buckets:

- **The name carries the organisation.** In a team's namespace, the S3 bucket is `<organisation>.<name>`, here `acme.payments-invoices` if the namespace belongs to `acme`. If you set `bucketName` yourself, it must start with `<organisation>.`, or the request fails.
- **The keys reach only your organisation's buckets.** A team bucket's Secret points at the organisation's own object-store identity, not the store's root login. Only a bucket in `adhar-system` uses the root login.
- **Deleting the request keeps the data.** `deletionPolicy` defaults to `Orphan` for buckets, unlike every other kind. Set it to `Delete` to remove the bucket and its files with the request.

`adhar bucket create payments-invoices -n team-payments` makes the same `Bucket`. A bucket that an older release made with that command is a `Storage` object instead; `adhar storage list` shows it.

## Connection Secrets

Your app needs a host, a port and a password to connect. Each Composition writes these into a Kubernetes `Secret`, and **the Secret's name differs by service**:

| Request | Secret | Written by | Keys |
|---|---|---|---|
| `Database`, local PostgreSQL | `<name>-app` | The CNPG operator, from the composed `Cluster` | CNPG's standard set, including `uri`, `host`, `port`, `username`, `password` |
| `Database`, local Valkey or Redis | `<name>-app` | The Composition, as a composed `Secret` | `uri`, `host`, `port`, `engine` |
| `Database` on AWS, GCP or Azure | `<name>-db` (change it with `spec.writeConnectionSecretToRef.name`) | The managed resource, via `writeConnectionSecretToRef` | The provider's connection details |
| `Cache` (also what `adhar cache create` makes) | `<name>-cache` | The Composition, as a composed `Secret` | `host`, `port`, `engine`, `uri`; with `password: true`, also `passwordSecret` and `passwordKey`, which name the operator's own Secret |
| `Bucket` (also what `adhar bucket create` makes) | `<name>-bucket` (`adhar bucket credentials <name>` prints the name and keys) | The Composition, as a composed `Secret` | `endpoint`, `bucket`, `region` (always `us-east-1`), and `credentialsSecret`, `accessKeyKey` and `secretKeyKey`, which name where the keys live rather than copying them. In a team namespace that is `<name>-bucket-s3`, filled from the organisation's own store |

To give the Secret to your app, load it as environment variables in your Deployment:

```yaml
      containers:
        - name: payments-api
          envFrom:
            - secretRef:
                name: payments-db-app   # local PostgreSQL; on a cloud: payments-db-db
```

`adhar application bind` is the shortcut. It adds the Secret as `envFrom` on the app's first container and restarts the Deployment:

```bash
adhar application bind payments-api payments-db --namespace team-payments
# on a cloud, the Secret is <name>-db, so name it:
adhar application bind payments-api payments-db --secret payments-db-db --namespace team-payments
# caches and buckets name their Secrets differently, so they always need --secret:
adhar application bind payments-api payments-cache --secret payments-cache-cache --namespace team-payments
adhar application bind payments-api payments-invoices --secret payments-invoices-bucket --namespace team-payments
```

Without `--secret`, `bind` looks for `<name>-app`. That is right for a local `Database` (PostgreSQL, Valkey or Redis), and wrong for a cloud database, a `Cache` or a `Bucket`.

> **Warning:** Do not set `credentialsSecret` on a database whose apps read `<name>-app`. If you give CNPG your own bootstrap Secret, it stops writing the generated one, and every app that reads `<name>-app` loses it.

## Deleting, and keeping the data

Deleting a request deletes what it built. Whether the *real* resource (such as the cloud database) is deleted too depends on `managementPolicies`: the list of actions Crossplane is allowed to take on it.

| Request | On delete | How to keep the data |
|---|---|---|
| Cloud `Database` with `deletionPolicy: Delete` (the default) | Every MR has `managementPolicies: ["*"]`, so the cloud database is deleted. RDS takes a final snapshot unless `skipFinalSnapshot: true` | Set `deletionPolicy: Orphan` **before** deleting |
| Cloud `Database` with `deletionPolicy: Orphan` | MRs have `["Observe","Create","Update","LateInitialize"]`, with no `Delete`. The MR goes; the cloud database stays | Adopt it again later, or delete it in the provider's console |
| `Cluster` on AWS | The EKS Composition follows `deletionPolicy` too. With `Delete` (the default) the cluster is deleted; with `Orphan` the EKS cluster stays | Set `deletionPolicy: Orphan` before deleting, then clean up on purpose in the cloud account |
| Local `Database` (CNPG) | The CNPG `Cluster` is deleted with the request. This Composition does **not** read `deletionPolicy` | Backups go to `s3://adhar-backups/cnpg/<name>` on the platform object store, kept for `backupRetentionDays` (default 7). Restore with `adhar database restore`, which restores into a new cluster (by default `<name>-restored`) |

`managementPolicies` can say more than the old `deletionPolicy`:

- `Observe` alone imports an existing resource, read-only.
- Leaving out `Update` freezes it.
- Leaving out `Delete` keeps it when the request is deleted.

## Every self-service API the platform ships

The control plane ships more than 40 XRDs and 60 Compositions, and the numbers keep growing. List what your cluster has with `kubectl get xrd` and `kubectl get compositions --show-labels`. Every kind below has a working example under `examples/` in the platform repo.

Every kind has a default Composition, so a request with no selector works the same from the CLI, the Console or a bare manifest. Where a kind has several Compositions, *default* marks the one a request gets when it has no selector.

### Tenancy and delivery

| Kind | What you get | Implementations (Composition → selector) |
|---|---|---|
| `Organisation` | The top of a tenant: a home namespace with quota, a Gitea organisation, a private Harbor project, an object-store identity, a RabbitMQ vhost and the `tenant-<org>` secret store. See [Tenants](/docs/core-concepts/architecture#tenants-organisations-teams-and-projects) | `organisation-local` |
| `Team` | The unit you onboard and isolate, with its Keycloak group and Gitea team | `team-local` |
| `Project` | A namespace per environment with guardrails (quota, LimitRange, deny-by-default network policy), RBAC for the team's group, Gitea repo, AppProject, Kargo project. Waits (`TenancyReady=False`) until its `Organisation` and `Team` exist | `project-local` |
| `Environment` | A dev/test/prod environment with quotas and deny-by-default network policy | `environment-local` (default), `environment-kubernetes` |
| `Application` | An Argo CD Application (plus Kargo Warehouse and Stages in the multi-environment shape) | `application-local-argocd` (`provider=local`), `application-multienv` (default), `application-argocd` |
| `Release` | One promotion of one piece of freight into one environment. `adhar release` makes one | `release-kargo` |
| `Repository` | A private Gitea repository in the namespace's organisation, with its CI webhook, Harbor project and optional Nexus repositories. `adhar repo` makes one | `repository-local` |
| `Pipeline` | A CI pipeline (clone → build → scan → sign → deploy) | `pipeline-local` (default), `pipeline-tekton` |
| `Function` | An HTTP handler on Knative that scales to zero, with cron, CloudEvent and topic triggers. See [Functions](/docs/core-concepts/functions) | `function-local-knative` |
| `BatchJob` | A Spring Batch job, scheduled or on demand, with its run template, roles and alerts. See [Batch Jobs](/docs/core-concepts/batch) | `batchjob-kubernetes` |
| `GitOps` | An Argo CD AppProject and the ApplicationSets that fill it | `gitops-argocd` |
| `Service`, `Scale`, `Webhook` | A Service with its ServiceMonitor; an HPA; platform events sent to your endpoint | `service-k8s`, `scale-hpa`, `webhook-k8s` |
| `AgentWorkload` | A governed AI agent: namespace, quota, egress policy, allowed models and MCP tools | `agentworkload-kubernetes` |
| `DurableWorker` | A team's Temporal worker or client: its credential, connection settings, metrics and network access. Needs the `temporal` package, which is on in the production profile and off locally. See [Workflows](/docs/core-concepts/workflows) | `durableworker-local` |
| `TemporalNamespace` | The Temporal namespaces for one Kubernetes namespace. Only the `Project` composition creates these, where the `temporal` package is on | `temporalnamespace-local` |
| `GameDay` | A game-day plan for one of a project's environments: a planned failure test. It is checked, then turned into a workflow that `adhar gameday run` starts. Needs the `litmus` and `argo-workflows` packages, which are on in the production profile and off locally. See [Game days](/docs/core-concepts/workflows#game-days) | `gameday-argo` |
| `Model` | A self-hosted AI model served by the platform. See [Models](/docs/core-concepts/models) | `model-serving` |

### Backing services

| Kind | What you get | Implementations |
|---|---|---|
| `Database` | PostgreSQL (CNPG locally; RDS, Cloud SQL on a cloud), Valkey or Redis | `database-local-cnpg` (default), `database-local-valkey`, `database-local-redis`, `database-aws-rds-postgresql`, `database-gcp-cloudsql`, `database-azure-sql` |
| `Cache` | A team Valkey through the valkey-operator, with exporter and ServiceMonitor | `cache-local-valkey` |
| `Bucket` | An S3 bucket on RustFS with versioning, quota and lifecycle rule | `bucket-local-rustfs` |
| `Storage` | A PersistentVolume, or object storage (`type: object`, RustFS) as older releases made it | `storage-pv` (default), `storage-local-rustfs` |
| `NoSqlDatabase` | A MongoDB replica set with metrics, alerts, PDB and nightly dumps | `nosql-mongodb` |
| `GraphDatabase` | A Neo4j server with APOC, metrics and a nightly export | `graph-neo4j` |
| `Search` | An OpenSearch cluster with credentials, ISM policy and snapshots | `search-opensearch` |
| `Vector` | A Qdrant vector store with API keys and declared collections | `vector-qdrant` |
| `Messaging`, `Topic`, `Queue` | A Strimzi Kafka cluster; a topic on the shared cluster; a RabbitMQ queue with DLQ | `messaging-local-strimzi`, `topic-local-strimzi`, `queue-local-rabbitmq` |
| `Table` | An Iceberg table in the lakehouse, created with Trino DDL | `table-local-iceberg` |
| `Secret`, `SecretRotation` | A secret held in the request, or read from a store by External Secrets (`type: external`, through `tenant-<org>`); scheduled rotation | `secret-local` (default), `secrets-external`; `secretrotation-local` (default), `secretrotation-aws` |

### Clusters, observability and governance

| Kind | What you get | Implementations |
|---|---|---|
| `Cluster` | A real cloud cluster, a vcluster, or an adopted Kind cluster | `cluster-aws-eks` (default), `cluster-gcp-gke`, `cluster-azure-aks`, `cluster-digitalocean-doks`, `cluster-civo-k3s`, `vcluster`, `kind-kubernetes` |
| `Network` | A cloud VPC/VNet with subnets and flow logs | `network-aws-vpc` (default), `network-gcp-vpc`, `network-azure-vnet` |
| `Logging`, `Metrics`, `Trace`, `Health` | A Loki stack; scrape targets and alerts; a trace pipeline; synthetic checks | `logging-loki`, `metrics-prometheus`, `traces-jaeger`, `health-probe` |
| `CostTracker` | Cost per namespace with budget alerts | `costtracker-opencost` |
| `CompliancePolicy` | Kyverno guardrails (CEL `ValidatingPolicy` objects), or Gatekeeper, in audit or enforce mode | `compliancepolicy-local` (default), `policy-kyverno`, `policy-opa-gatekeeper` |
| `BackupPolicy`, `Restore` | A Velero schedule with retention; a restore from it | `backuppolicy-velero`, `restore-velero` |
| `AuthStack` | Your own Keycloak realm: clients, groups, federation, policies | `authstack-keycloak` |
| `PlatformConfig` | Platform-wide settings published for workloads to read | `platformconfig-default` |

## Anatomy of an XRD

The rest of this page is for operators who change or extend the control plane.

An XRD is a schema with a name: it lists the fields a request may set. This excerpt is from `database.xrd.yaml`, trimmed:

```yaml
apiVersion: apiextensions.crossplane.io/v2      # XRDs use the /v2 API
kind: CompositeResourceDefinition
metadata:
  name: databases.platform.adhar.io             # must be <plural>.<group>
spec:
  group: platform.adhar.io
  scope: Namespaced                             # a request lives in the requester's namespace
  names:
    kind: Database                              # named for the thing, not "CompositeDatabase"
    plural: databases
  # A request that selects nothing gets in-cluster CloudNativePG, which needs
  # no cloud credentials — a bare request can never reach for a cloud.
  defaultCompositionRef:
    name: database-local-cnpg
  versions:
    - name: v1alpha1
      served: true
      referenceable: true
      schema:
        openAPIV3Schema:
          type: object
          properties:
            spec:
              type: object
              properties:
                parameters:
                  type: object
                  required: [engine, engineVersion]
                  properties:
                    engine:
                      type: string
                      enum: [postgresql, mysql, mariadb, mongodb, redis, valkey]
                    engineVersion: { type: string, default: "16" }
                    storageSize:   { type: string, default: "10Gi" }
                    replicas:      { type: integer, minimum: 0, maximum: 5, default: 0 }
                    deletionPolicy:
                      type: string
                      enum: [Delete, Orphan]   # turned into managementPolicies
                      default: Delete
            status:
              type: object
              properties:
                phase:    { type: string }     # Pending, Creating, Available, Modifying, Failed
                endpoint: { type: string }
                port:     { type: integer }
```

The `engine` enum is wider than the Compositions that ship: none serves `mysql`, `mariadb` or `mongodb`, so a request for one of them matches no Composition. For MongoDB, use `NoSqlDatabase`.

Two rules before you write your own XRD:

- **Fields not in the schema are silently dropped.** The API server removes any field the schema does not list, so a Composition that reads it sees nothing. List every field a Composition uses.
- **Defaults are policy.** `engineVersion` defaults to `"16"` for the cloud Compositions. The local CNPG Composition ignores it on purpose and lets the operator choose its image, so a schema default can never downgrade a running database. Set `imageName` when you need a specific build.

## Anatomy of a Composition

A Composition names the XRD it implements, carries the labels a request can pick, and runs a list of functions in order (a **pipeline**). This is the start of `database-local-cnpg`, the one a local `Database` uses:

```yaml
apiVersion: apiextensions.crossplane.io/v1     # Composition is still /v1
kind: Composition
metadata:
  name: database-local-cnpg
  labels:                                      # what a request's selector matches
    feature: database
    provider: local
    engine: postgresql
spec:
  compositeTypeRef:
    apiVersion: platform.adhar.io/v1alpha1
    kind: Database
  mode: Pipeline                               # the only mode in v2
  pipeline:
    - step: render
      functionRef:
        name: function-go-templating           # writes the CNPG Cluster, backup, extra DBs
      input:
        apiVersion: gotemplating.fn.crossplane.io/v1beta1
        kind: GoTemplate
        source: Inline
        inline:
          template: |
            {{- $xr := .observed.composite.resource -}}
            {{- $p := dig "spec" "parameters" dict $xr -}}
            {{- $instances := add 1 (int (dig "replicas" 0 $p)) -}}
            ---
            apiVersion: postgresql.cnpg.io/v1
            kind: Cluster
            metadata:
              name: {{ $xr.metadata.name }}
              annotations:
                gotemplating.fn.crossplane.io/composition-resource-name: db-cluster
            spec:
              instances: {{ $instances }}      # CNPG counts TOTAL instances
              # … storage, bootstrap, backup to the platform object store …
    - step: ready
      functionRef:
        name: function-auto-ready              # the request is Ready when every part is
```

The cloud Compositions use KCL instead of Go templates. That is also where **retention** (whether the data outlives the request) is decided. From `database-aws-rds-postgresql`:

```python
# Namespaced (.m) managed resources have NO spec.deletionPolicy.
# Retention is expressed by withholding Delete from managementPolicies.
_retainOnDelete = (params.deletionPolicy or "Delete") in ["Orphan", "Retain"]
managementPolicies = ["Observe", "Create", "Update", "LateInitialize"] if _retainOnDelete else ["*"]
```

### The composition functions

Five functions are installed with the control plane (`configuration/functions/functions.yaml`). Use them by `functionRef.name`:

| Function | Used for |
|---|---|
| `function-kcl` | Cloud resources (RDS, Cloud SQL, Azure SQL), where logic and status mapping are easier in a typed language |
| `function-go-templating` | Most in-cluster Compositions: CNPG, Valkey, RustFS, Argo CD Applications |
| `function-patch-and-transform` | Simple field copying where a template would be too much |
| `function-auto-ready` | Marks the request `Ready` when its parts are; ends most pipelines |
| `function-python` | The day-2 Operations (backups, rotation, drift, drills) |

> **Note:** Use the name `function-go-templating`, not the old `fn-go-templating`.

## Two provisioning paths

Adhar has two ways to create infrastructure. The imperative path (code that runs steps) builds the management cluster. The declarative path (objects that describe the result) lets that cluster manage everything else.

```diagram
ncc-two-paths
```

| Path | Surface | Used for |
|---|---|---|
| **Imperative** | A Go provider interface (`aws`, `azure`, `gcp`, `digitalocean`, `civo`, `kind`, `custom`) | Creating the management cluster, and cluster operations from the CLI |
| **Declarative** | The Crossplane control plane | Self-service infrastructure, requested as Kubernetes objects |

A control plane cannot create the cluster it runs on, so the imperative path is needed once. After that, everything is declarative, including more clusters (through the `Cluster` API).

## Install order

The `AdharPlatform` controller installs the control plane from files built into the binary. It does this **after** it installs the GitOps ApplicationSet, so packages never wait for Crossplane. Inside the control plane, the order is strict:

```diagram
ncc-cp-install-order
```

Two choices in that order are deliberate:

- **No ProviderConfigs means failure, not success.** Provider CRDs appear some time after the provider packages install. Until then, the ProviderConfig step fails and is retried. It never reports success with none applied, because such a platform cannot build a single managed resource.
- **Only the current cloud's providers install.** Each cloud provider family adds hundreds of CRDs. AWS, Azure and GCP together add about 3,000, enough to overload a single control-plane node's API server. Kind installs no cloud provider at all. To add another cloud, opt in from `configuration/providers/cloud/`.

## Extend it: add a self-service API

To add a platform API, you add YAML files that follow `platform/controlplane/CONVENTIONS.md`.

**A new implementation of an existing API:** write one more Composition with the same `compositeTypeRef` and a new label. Requests that select that label get the new Composition; nobody else is affected.

**A whole new API**, for example a `Queue` backed by something other than RabbitMQ:

1. **Define the XRD** in `configuration/xrd/`: `apiextensions.crossplane.io/v2`, `scope: Namespaced`, `metadata.name` equal to `<plural>.<group>`, a `defaultCompositionRef` if a safe default exists, and **no** `spec.crossplane` in the schema.
2. **Write one Composition per implementation** in `configuration/compositions/<domain>/`: `apiextensions.crossplane.io/v1`, `mode: Pipeline`, labels `feature: <domain>` and `provider: <name>`, ending in `function-auto-ready` unless it works out readiness itself.
3. **Use the namespaced MR groups** for anything outside the cluster, with `providerConfigRef: { kind: ClusterProviderConfig, name: default }`. Control retention with `managementPolicies`, never `deletionPolicy`.
4. **Add an example** under `examples/`. The tests `TestEveryPlatformObjectHasAnExample` and `TestExamplesMatchTheirSchema` fail without one.
5. **Build and roll out.** The configuration is built into the binary (`make build`). On a running platform, run `adhar upgrade` with the new binary. It clears the `controlPlaneApplied` gate and re-applies every XRD, Composition and Function.

A minimal Composition to start from:

```yaml
apiVersion: apiextensions.crossplane.io/v1
kind: Composition
metadata:
  name: queue-local-nats                 # hypothetical — your implementation
  labels:
    feature: queue
    provider: local
    engine: nats
spec:
  compositeTypeRef:
    apiVersion: platform.adhar.io/v1alpha1
    kind: Queue
  mode: Pipeline
  pipeline:
    - step: render
      functionRef: { name: function-go-templating }
      input:
        apiVersion: gotemplating.fn.crossplane.io/v1beta1
        kind: GoTemplate
        source: Inline
        inline:
          template: |
            # emit native objects; omit metadata.namespace —
            # Crossplane applies the XR's namespace for you
    - step: ready
      functionRef: { name: function-auto-ready }
```

See [Customization](/docs/operations/customization#extend-the-infrastructure-apis) for the full workflow.

## Day-2 operations

Some jobs mean "do this on a schedule", not "keep this thing in existence". Crossplane's `Operation`, `CronOperation` and `WatchOperation` kinds (`ops.crossplane.io/v1alpha1`) handle them. They need Crossplane's `--enable-operations` flag, which the platform sets. Five operations ship in `configuration/operations/`, and all run `function-python`:

| Operation | Kind | Schedule | What it does |
|---|---|---|---|
| `adhar-daily-backup` | CronOperation | `0 2 * * *` | Creates a timestamped Velero `Backup` of `adhar-system` |
| `adhar-weekly-secret-rotation` | CronOperation | `0 3 * * 0` | Adds the `force-sync` annotation to one ExternalSecret, `adhar-system/adhar-platform-secrets`, so it fetches again. Edit the operation to target others |
| `adhar-configmap-drift` | WatchOperation | On change | Records a note whenever a ConfigMap labelled `adhar.io/managed=true` in `adhar-system` changes |
| `adhar-reconstructability-drill` (+ observer) | CronOperation + WatchOperation | `0 4 1 * *` | Creates a small Kind-backed drill `Cluster` and measures it against the one-hour rebuild target |
| `adhar-lakehouse-maintenance` | CronOperation | `0 3 * * *` | Asks the Iceberg catalog to plan and run table maintenance |

List the operations, and each run with its output:

```bash
kubectl get cronoperations,watchoperations
kubectl get operations --sort-by=.metadata.creationTimestamp
```

## What changed from Crossplane v1

Adhar runs Crossplane v2 and uses its namespaced model everywhere. If you know Crossplane v1, these differences matter. `platform/controlplane/CONVENTIONS.md` enforces each one:

| v1 habit | What Adhar does |
|---|---|
| Cluster-wide XRs plus namespaced **Claims** | **XRs are namespaced** (`scope: Namespaced`) and created directly. There is no claim kind |
| `spec.compositionSelector` on the XR | Crossplane reads **`spec.crossplane.compositionSelector`**, a section it adds to every XR itself. Never declare `spec.crossplane` in an XRD |
| Patch-and-transform `Resources` mode | **Pipeline mode only.** `Composition` stays `apiextensions.crossplane.io/v1`; only the XRD moved to `/v2` |
| Cluster-wide MRs (`rds.aws.upbound.io`) | **Namespaced MRs** in `.m` groups: `rds.aws.m.upbound.io/v1beta1`, `kubernetes.m.crossplane.io/v1alpha1`, `helm.m.crossplane.io/v1beta1` |
| A `ProviderConfig` per namespace | One shared **`ClusterProviderConfig`**: `default` for each cloud family, `kubernetes-provider` and `helm-provider` for the in-cluster providers. Civo is the exception: it still uses a legacy `ProviderConfig` named `civo` |
| `spec.deletionPolicy: Orphan` on an MR | **Not in the schema**: the apply fails with "field not declared in schema". Keep a resource by leaving `Delete` out of `managementPolicies` |
| `connectionSecretKeys` and automatic passing of credentials | **Removed.** A Composition that shares credentials writes a `Secret` itself |

Team requests and what they build live in the **team's namespace**, so normal RBAC and quotas apply. Crossplane itself runs in `adhar-system` with the other platform parts. There is no `crossplane-system` namespace.

## Debugging and verification

`adhar get status` reports platform health, including the `CrossplaneReady` condition. To confirm Crossplane can actually build things, check that the provider configs exist:

```bash
kubectl get clusterproviderconfigs.kubernetes.m.crossplane.io   # expect kubernetes-provider
kubectl get clusterproviderconfigs.helm.m.crossplane.io         # expect helm-provider
kubectl get clusterproviderconfigs.aws.m.upbound.io             # on AWS: expect default
kubectl get providers,functions                                 # all should be HEALTHY
```

If the first two return "No resources found", provisioning is broken. A provider showing **0 replicas** is fine: Crossplane runs provider runtimes at zero replicas until one of their CRDs is used.

Inspect a stuck request from the top down:

```bash
kubectl describe databases.platform.adhar.io payments-db -n team-payments   # events + parts not ready
kubectl get compositions -l feature=database --show-labels                  # did any match your labels?
kubectl get managed                                                         # cloud MRs and their SYNCED/READY
kubectl -n adhar-system logs deploy/crossplane | grep payments-db           # composition errors
```

## Common pitfalls

| Symptom | Cause | Fix |
|---|---|---|
| `no matches for kind "CompositeDatabase"` | The `Composite*` kinds were renamed and have no aliases | Use `kind: Database` (and likewise `Application`, `Project`, …) |
| Request accepted but nothing is built; events say no Composition matched | The labels match nothing, e.g. `engine: postgresql` on Azure, whose Composition is labelled `engine=mssql` | `kubectl get compositions -l feature=database --show-labels` and fix the labels |
| A `Bucket` fails with `must be named <org>.<name>` | `bucketName` in a team namespace lacks the organisation prefix | Drop `bucketName` (the default adds the prefix), or start it with `<organisation>.` |
| A `Project` stays not Ready with `TenancyReady=False` | Its `Organisation` or `Team` does not exist in `adhar-system`, or the team belongs to another organisation | Create them, or fix `organisation` / `team` on the project. Nothing else is held back while it waits |
| `adhar cache list` or `adhar bucket list` misses an old cache or bucket | Older releases made caches as `Database` and buckets as `Storage` | `adhar database list`, `adhar storage list` |
| `kubectl get database payments-db` returns the wrong object or nothing | `Database` also exists in `postgresql.cnpg.io` | Use the full name: `databases.platform.adhar.io` |
| A field in your request has no effect | It is not in the XRD, so the API server dropped it | `kubectl explain databases.platform.adhar.io.spec.parameters`; fix the spelling |
| A composed MR fails with "field not declared in schema" | A Composition set `deletionPolicy` on a namespaced MR | Use `managementPolicies` without `Delete` |
| Every local request fails with "cannot patch resource … forbidden" | Composition RBAC did not apply | Check `status.crossplane.controlPlaneApplied` on the `AdharPlatform`; re-run `adhar up` |
| `bind` says the `<name>-app` Secret is not found | Only a local `Database` writes `<name>-app` | Pass `--secret`: `<name>-db` (cloud database), `<name>-cache` or `<name>-bucket` |
| Local database runs, but its backups fail | The CNPG Composition reads object-store keys from a Secret named `root-creds` in the request's own namespace | Make `root-creds` available in that namespace (for example with an `ExternalSecret`), or set `enableBackup: false` for throwaway databases |
| Backup runs at the wrong time of day | A five-field cron in CNPG's six-field `backupSchedule` | Add seconds first: `"0 30 1 * * *"` |

More failure signs, including "zero ProviderConfigs", are in [Troubleshooting](/docs/reference/troubleshooting).

## Next steps

- [Your First Service](/docs/getting-started/first-service#give-your-app-a-backing-service) — request and bind a database from the CLI
- [Deploy a Database-Backed Service](/docs/guides/deploy-a-database-backed-service) — the full guide, end to end
- [Onboard a Team](/docs/guides/onboard-a-team) — `Organisation`, `Team` and `Project` in practice
- [Customization](/docs/operations/customization) — write your own XRDs and Compositions
- [Architecture](/docs/core-concepts/architecture) — how the control plane fits the rest of the platform
