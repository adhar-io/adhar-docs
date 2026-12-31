---
title: "Platform Services"
section: "Core Concepts"
order: 4
path: "/docs/core-concepts/platform-services"
---

# Platform Services

Adhar comes with a catalogue of **100+ open-source packages**: identity, registry, monitoring, databases, AI and more. A **package** is one tool, ready to install, that you turn on or off with one line in Git. This page shows how the catalogue is organised and how to find, turn on and check a package.

> **Tip:** The [interactive Integrations explorer](/integrations) lets you search and filter every tool Adhar builds on, with logos and a note on how each one is used.

## At a glance

| | |
|---|---|
| **What a package is** | A folder under `platform/stack/packages/<category>/<name>/` |
| **What installs it** | One Argo CD ApplicationSet, which makes one Application per package that is on |
| **Where it installs** | `adhar-system`, for every package |
| **How you turn one on** | `adhar stack enable <pkg>` → review the change → `adhar upgrade` |
| **How you inspect one** | `adhar stack describe <pkg>` |
| **Categories** | Nine in the contract; seven have packages wired in today |
| **Profiles** | `local` (Kind, a chosen core) and `production` (cloud/on-prem). `adhar stack list` prints what each turns on |

## Turning a package on

Every package is one entry in a list. This entry turns on Harbor, the container registry:

```yaml
- name: "harbor"
  enabled: "true"             # the on/off switch: a STRING, "true" or "false"
  namespace: "adhar-system"   # every platform package installs here
  category: "application"     # also added to the Application as adhar.io/category
  manifestPath: "application/harbor/manifests"   # folder inside the adhar/packages repo
```

The list lives in an Argo CD **ApplicationSet**: an object that turns each list entry into one Argo CD Application. Argo CD then installs each Application from the in-cluster Gitea and keeps it that way.

`adhar stack enable harbor` flips this line for you (see [step 3](#3-turn-it-on) below), then `adhar upgrade` applies it.

```diagram
ncc-gitops-path
```

Two things to know before you change anything:

- **Do not edit the live object.** The profile's ApplicationSet is also stored in the `adhar/packages` repository as `applicationset.yaml`, and Argo CD keeps the live object equal to that file. So Argo CD reverts a `kubectl edit`. Change the *source*, then run `adhar upgrade`. The Console's Marketplace switches a package with one commit to the same file, and `adhar upgrade` keeps that choice.
- **Turning a package off deletes it.** Prune is on, so Argo CD uninstalls the package's workloads. PersistentVolumes then follow their reclaim policy, and data can go with them.

## What a package is

A package holds **ready-made manifests**, not charts. Nothing is filled in at install time, so the change you see in Git *is* the change to the cluster:

```text
platform/stack/packages/security/cert-manager/
├── adhar-package.yaml        # marketplace contract (name, category, origin…)
├── values.yaml               # the settings you change
├── generate-manifests.sh     # helm template … -f values.yaml > manifests/install.yaml
└── manifests/
    └── install.yaml          # what Argo CD installs (generated: never edit by hand)
```

`adhar-package.yaml` is the package's contract. CI checks every contract against `marketplace.schema.json`, so a broken one fails the build. Besides the name and licence, it tells you what you need to know before you turn the package on:

| Field | Why you care |
|---|---|
| `dependencies` | Packages that must be on first. `agentgateway` serves `adhar-ai`'s endpoints, so one without the other is a gateway with nothing behind it |
| `planeAffinity` | `control-plane`, `data-plane` or `any`: where it belongs in a fleet |
| `stability` | `alpha`, `beta`, `stable` or `community`: how mature it is *meant* to be |
| `verification` | What was *seen* on a live cluster: `verified`, `known-broken` or `unverified`, with the profile it was seen on |
| `resources` | Size hints, including `localSafe`: whether one Kind node can run it |

> **Note:** `stability` is the plan; `verification` is the evidence. `adhar stack verify` reads the evidence from live Argo CD health, and `adhar stack verify --write` saves it in the contract. Do not edit it by hand.

## Enabled by default, and opt-in

A **profile** is the set of packages one ApplicationSet file turns on. The file is **picked by provider**: Kind gets the *local* profile; any cloud or on-prem target gets the *production* profile.

```diagram
ds-profiles
```

| Profile | File | Used for | Turns on | Why |
|---|---|---|---|---|
| **local** | `adhar-appset-local.yaml` | Kind, or no provider set | A small chosen core | One Kind node cannot run the full catalogue; it runs out of memory |
| **production** | `adhar-appset-production.yaml` | Any other provider: AWS, Azure, GCP, DigitalOcean, Civo, custom | Most of the catalogue | All but the packages that clash or are alternatives; each one that is off says why, inline |

Every package is *listed* in both profiles. The `enabled` flag is what differs; a few packages also point at a smaller local variant. So "opt-in" means "flip one line", not "find and wire up a tool". Run `adhar stack list --enabled` to see what your profile turns on today.

Two rules for edits:

1. **Each profile's ApplicationSet has a matching environment file that must agree with it.** For `local`: `platform/stack/adhar-appset-local.yaml` and `platform/stack/environments/local/config.yaml`. For `production`: `platform/stack/adhar-appset-production.yaml` and `platform/stack/environments/prod/config.yaml`. A test checks they match.
2. **Everything on locally must also be on in production.** Turning a package on locally also turns it on in production. Turning one off in production also turns it off locally. (The one exception is `adhar-local-budget`, a Kyverno policy that is on only locally and caps CPU requests so the platform fits on one Kind node.)

`adhar stack enable` and `adhar stack disable` follow both rules for you. Use them instead of editing the files by hand.

## How services relate to each other

Every platform package installs into the shared **`adhar-system`** namespace (a namespace is like a folder in the cluster). That makes the platform easy to read and services easy to connect. But upstream charts expect a folder of their own, so two kinds of relationship matter.

**Dependencies.** Some packages are only useful with another:

- `agentgateway` sits in front of `adhar-ai`: it is the one door for every model call and shared AI tool. Turn the two on together. See [Adhar AI](/docs/core-concepts/adhar-ai).
- `adhar-supply-chain` builds images, pushes them to `harbor` and signs them with the cosign tool (from its own pipeline Tasks, not from the retired `cosign` package).
- `adhar-cost-governance` reads OpenCost's metrics.

**Clashes.** Some pairs create the same object. When two Applications fight over one object, both show `Degraded` without saying why. `platform/stack/packages/CONFLICTS.md` lists the clashes. `adhar stack conflicts` checks your profile against the CLI's built-in rules, and `adhar stack enable` refuses to turn on the second package of a clashing pair.

| Pair | Why they clash |
|---|---|
| `vault` ↔ `openbao` | Both define `ClusterSecretStore/vault` and `Service/vault`. Only one may be on. Production runs OpenBao (MPL-2.0), not Vault (BUSL-1.1), and keeps every name the same, so apps never need to know which one runs |
| `vllm-cpu` ↔ `vllm-gpu` | Both Deployments are named `vllm` and share one Service. Each needs the shared `vllm` entry, so turn on `vllm` plus exactly one variant |
| `cosign` ↔ `buildpack` | Both webhooks hardcode `Secret/webhook-certs`. The `cosign` package is retired and off in both profiles, so this pair cannot clash today; Kyverno checks image signatures instead |

> **Note:** Renaming an object in a manifest cannot fix a name that a package hardcodes in its program. That is why some pairs are fixed by renaming and others can never run together.

## The catalogue, by category

The contract knows nine categories. Seven have packages wired in, each with a folder on disk. `backup` and `plugins` hold no package: `plugins` is an empty folder, and `backup` has no folder (Velero is under `core`).

| Category | What it covers | Packages |
|---|---|---|
| **core** | Portal, fleet, batch and backup | `adhar-console`, `vcluster`, `karmada`, `kamaji`, `velero`, `adhar-batch`, `adhar-batch-volcano`, `volcano` |
| **infrastructure** | Provisioning engines and node runtimes | `crossplane`, `terraform`, `kata-containers`, `gpu-operator` |
| **security** | Sign-in, secrets, policy, runtime and supply-chain security | `keycloak`, `adhar-local-budget` (on locally only), `openbao`, `vault`, `external-secrets`, `cert-manager`, `kyverno`, `adhar-kyverno-policies`, `adhar-policy-packs`, `adhar-policy-reporter`, `adhar-supply-chain-policies`, `adhar-supply-chain-policies-enforce`, `adhar-tenant-quotas`, `adhar-credential-rotation`, `falco`, `tetragon`, `trivy`, `cosign` |
| **observability** | Metrics, logs, traces, profiles, network flows, cost, alerts | `kube-prometheus`, `mimir`, `loki`, `tempo`, `alloy`, `faro`, `beyla`, `pyroscope`, `pixie`, `hubble`, `hubble-l7-visibility`, `metrics-server`, `victoria-metrics`, `fluent-bit`, `opencost`, `adhar-cost-governance`, `oncall`, `headlamp`, `langfuse` (AI call tracing) |
| **application** | Delivery, supply chain, runtimes and developer tools | `tekton`, `buildpack`, `harbor`, `nexus`, `adhar-supply-chain`, `adhar-supply-chain-kyverno`, `adhar-libraries`, `adhar-scorecards`, `adhar-preview-environments`, `adhar-preview-environments-kyverno`, `argo-events`, `argo-rollout`, `argo-workflows`, `argo-workflows-triggers`, `temporal`, `apisix`, `kargo`, `keda`, `knative`, `dapr`, `external-dns`, `coder`, `k6`, `litmus`, `n8n`, `posthog`, `plane`, `penpot`, `baserow`, `strapi`, `tolgee`, `tooljet` |
| **data** | Databases, streaming, object storage, lakehouse, ML and BI | `cnpg`, `mongodb`, `mysql-operator`, `mariadb-operator`, `neo4j`, `valkey`, `valkey-admin`, `redis`, `rabbitmq`, `kafka-operator`, `kafka-ui`, `opensearch`, `rustfs`, `minio`, `trino`, `airbyte`, `dagster`, `prefect`, `spark-operator`, `kubeflow`, `jupyterhub`, `mlflow`, `metabase`, `open-metadata`, `libredb-studio` |
| **ai** | The AI agent layer ([Adhar AI](/docs/core-concepts/adhar-ai)) and model serving ([Self-Hosted Models](/docs/core-concepts/models)) | `adhar-ai`, `agentgateway`, `k8sgpt`, `pr-agent`, `adhar-models`, `llm-d`, `llm-d-cpu`, `llm-d-gpu`, `vllm`, `vllm-cpu`, `vllm-gpu` |

The full searchable list, with logos, is on the [Integrations explorer](/integrations).

## Discover, enable, and inspect a service

`adhar application` manages what *you* deploy. `adhar stack` manages what the platform is *made of*.

```diagram
ncc-enable-package
```

### 1. See what is there

```bash
adhar stack list                     # the catalogue: what is declared vs what is running
adhar stack list --category data     # ai, application, core, data,
                                     # infrastructure, observability, security
adhar stack list --enabled           # only what this profile turns on
adhar stack list --problems          # only what is not Synced and Healthy
```

Each row puts what the profile **declares** next to what the cluster is **doing**. Look for rows where they differ:

- On but `Missing`: it has not installed yet.
- Off but still there: it has not been removed yet.

This output is the true answer to "what is running here?"

### 2. Look at one package

```bash
adhar stack describe keycloak        # contract, live state, clashes, dependencies
adhar stack describe keycloak --json # the same, for scripts
adhar stack status                   # how far the whole platform has come up
```

`describe` shows the version, stability, verification evidence, licence, maintainer, upstream chart and dependencies. It also shows what Argo CD reports now and which packages this one must not run with.

### 3. Turn it on

`adhar stack enable` sets `enabled: "true"` on the package's entry in both matching files. It only edits files: nothing is committed, pushed or applied until you run `adhar upgrade`.

```bash
adhar stack conflicts                # check for clashes first
adhar stack enable harbor            # edits the ApplicationSet + matching environment file
git diff                             # review the change
adhar upgrade --diff-only            # see exactly what will change in the cluster
adhar upgrade                        # apply it
adhar stack sync harbor              # force a refresh if it stays at Unknown
```

### 4. Check it is running

```bash
adhar stack list --enabled --category application   # harbor now listed as on
adhar stack status harbor                           # declared vs running, one package
kubectl -n adhar-system get applications.argoproj.io harbor   # SYNC Synced, HEALTH Healthy
kubectl get httproute -A | grep harbor              # the route that serves its UI
```

**Check:** the Application is `Synced` and `Healthy`. For a package with a UI, an `HTTPRoute` exists for its host.

- `Progressing` usually means it is still pulling images or waiting for a database.
- `Unknown` needs `adhar stack sync <pkg>`.

### Change a package's settings

To change how a package is set up, not whether it is on:

1. Edit `values.yaml`.
2. Re-run `generate-manifests.sh`.
3. Commit the new manifests, then run `adhar upgrade`.

That workflow, and how to add your own package, is in [Customization](/docs/operations/customization).

## Accessing services

Every UI has its own address under the platform host, served by the shared Cilium Gateway:

- Locally: `https://<name>.adhar.localtest.me:8443`
- On a cloud: `https://<name>.<your-domain>` on port 443

Every UI uses the same Keycloak realm (`adhar`), so you sign in once. A URL works only if its package is on in your profile; Headlamp and Hubble, for example, are off locally.

| Service | Local URL | What it is |
|---|---|---|
| Adhar Console | `https://console.adhar.localtest.me:8443` | Developer portal: catalogue, golden paths, scorecards, cloud shell |
| Argo CD | `https://argocd.adhar.localtest.me:8443` | GitOps applications |
| Gitea | `https://gitea.adhar.localtest.me:8443` | The platform's Git server, the source of truth |
| Keycloak | `https://keycloak.adhar.localtest.me:8443` | Sign-in (identity provider) |
| Grafana | `https://grafana.adhar.localtest.me:8443` | Metrics, logs, traces, cost |
| Harbor | `https://harbor.adhar.localtest.me:8443` | Container registry (signed images) |
| Headlamp | `https://headlamp.adhar.localtest.me:8443` | Kubernetes UI (production profile) |
| Hubble | `https://hubble.adhar.localtest.me:8443` | Live network flows (production profile) |
| APISIX | `https://apisix.adhar.localtest.me:8443` | Admin UI of the API gateway, for platform staff (production profile) |

To list the addresses on your own platform, read the routes. Get passwords from the CLI:

```bash
kubectl get httproute -A -o custom-columns=NAME:.metadata.name,HOST:.spec.hostnames[*]
adhar get secrets                 # everything the CLI knows about
adhar get secrets -p <service>    # argocd | gitea | keycloak | adhar-console | openbao | vault | postgres | redis | harbor | rustfs
```

Keycloak groups map to platform roles:

| Keycloak group | Gitea | Kubernetes |
|---|---|---|
| `platform-admin` | Owners of the `adhar` organisation | `cluster-admin` |
| `platform-developer` | `developers` team of `adhar` | `edit` |
| `platform-viewer` | `viewers` team of `adhar` | `view` |
| `org-<org>-admin` | Owners of the organisation's Gitea organisation | `admin` in the organisation's namespaces |
| `org-<org>` | `members` team (no repositories by itself) | `view` in the organisation's home namespace |
| `ws-team-<org>.<team>` | The team `<team>`, with the repositories it owns | `admin` in its projects' namespaces (`view` in prod) |

Full detail is in [Accessing the Platform](/docs/operations/accessing-the-platform).

## How your workloads use these services

Platform services are also what your apps run on:

- **Secrets:** use an `ExternalSecret`. External Secrets fetches the value from OpenBao at runtime, so nothing secret lives in Git. OpenBao is on in production and off locally.
- **Registry:** the supply chain pushes images to Harbor and signs them with cosign. Kyverno checks signatures in two layers:
  - In **every profile**, the `verify-supply-chain-images` policy (from `adhar-supply-chain`) requires a valid signature on Harbor `library/*` images in workload namespaces. It does not check images from anywhere else, and it skips `adhar-system`.
  - In **production only**, the `adhar-supply-chain-policies` pack adds `verify-image-signatures`, `restrict-image-registries` and `disallow-latest-tag`, each in an Audit and an Enforce version. It is off locally.
- **Observability:** telemetry is collected automatically. Once a package is on, Grafana sees it. Each organisation's metrics, logs and traces are stored separately; see [Observability](/docs/operations/observability#tenancy-who-sees-which-data).
- **Workflows:** Argo Workflows (production profile) runs step-by-step jobs, approvals and game days. Temporal (`temporal`, on in production, opt-in locally) runs durable workflows that wait on people, timers and signals. See [Workflows](/docs/core-concepts/workflows).
- **APIs:** Apache APISIX (`apisix`, on in production, opt-in locally) is the API gateway. It serves your APIs at `https://api.<host>/<namespace>/…`, behind the platform Gateway. You publish an API with an `ApisixRoute` in your own namespace, and the shared `keycloak-jwt` plugin config makes the route ask for a Keycloak token.
- **Policy:** Kyverno lets workloads in or turns them away. When an Enforce-mode policy rejects one, the message names the policy.
- **Self-service infrastructure:** request databases, caches and buckets as [Control Plane](/docs/core-concepts/control-plane) objects.
- **Readiness:** every 30 minutes, `adhar-scorecards` scores every service 0–100 from signals in the cluster. It writes the `adhar-scorecards` ConfigMap, which the Console reads. To score now and read the result:

```bash
kubectl -n adhar-system create job --from=cronjob/adhar-scorecard-scorer scorecard-now
kubectl -n adhar-system get configmap adhar-scorecards -o jsonpath='{.data.summary\.json}' | jq .
```

## Common pitfalls

| Symptom | Cause | Fix |
|---|---|---|
| Two Applications flip to Degraded with no clear error | Both create the same object in `adhar-system` | `adhar stack conflicts`, then turn one off |
| A package turned on in Git never appears | The matching environment file was not updated | Use `adhar stack enable`, or edit both files; the test catches it |
| An edit to a manifest keeps disappearing | Argo CD self-heal put it back | Edit `values.yaml`, re-run `generate-manifests.sh`, commit |
| Kind node runs out of memory after turning on several packages | The local profile is sized for one node | Check `kubectl top nodes`; turn packages on a few at a time, or move to a cloud profile |
| `… is not a platform stack directory` | `--stack-dir` or `ADHAR_STACK_DIR` points at a folder that is not a stack | Fix the path, or drop it: the CLI then uses the stack built into the binary |

## Next steps

- [Customization](/docs/operations/customization) — turn on, configure and add packages
- [Control Plane](/docs/core-concepts/control-plane) — the self-service infrastructure APIs
- [Upgrade the Platform](/docs/guides/upgrade-the-platform) — bring a live platform up to a newer stack
- [Architecture](/docs/core-concepts/architecture) — how packages fit the four-layer design
