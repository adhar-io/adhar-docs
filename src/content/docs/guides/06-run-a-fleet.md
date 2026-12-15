---
title: "Run a Multi-Cluster Fleet"
section: "Guides"
order: 6
path: "/docs/guides/run-a-fleet"
---

# Run a Multi-Cluster Fleet

A **fleet** is one management cluster that looks after several workload clusters. You want one when a single cluster is not enough: separate clusters for environments, for teams, or for compliance. In this guide you create a workload cluster from a file in Git, see it join Argo CD, send its metrics and logs to the management cluster, and optionally connect two clusters with a Cilium Cluster Mesh.

This is topology T3 in [Architecture](/docs/core-concepts/architecture). It is for platform engineers.

## What you'll build

```diagram
hb-fleet-topology
```

- A DigitalOcean Kubernetes (DOKS) workload cluster, created from a `Cluster` file in Git.
- The cluster registered in Argo CD, with the small set of platform add-ons running on it.
- Its telemetry stored on the management cluster's Mimir, Loki and Tempo.
- Optionally, a Cilium Cluster Mesh between two self-managed Adhar clusters.
- A clean teardown that leaves nothing you pay for.

> **Note:** `status:complete` on DigitalOcean (DOKS), which the examples use, and on GKE and AKS. EKS and Civo have the same Argo CD registration step and are `status:in-progress`.

## Prerequisites

- A production management cluster (see [DigitalOcean](/docs/providers/digitalocean) or another [provider](/docs/providers/overview)), with `adhar get status` green.
- Crossplane set up to create things in your cloud: `kubectl get clusterproviderconfigs.digitalocean.m.crossplane.io` is **not empty**.
- The cluster compositions installed: `kubectl get compositions -l feature=cluster`.
- `doctl` with a token, to list Kubernetes version slugs.

## Control plane and data planes

One rule runs the fleet: **your applications run only on workload clusters (data planes). The management cluster (control plane) runs only fleet and platform services.**

| | Management cluster (control plane) | Workload cluster (data plane) |
|---|---|---|
| Runs | Gitea, Argo CD, Crossplane, Keycloak, OpenBao + External Secrets, Harbor, the DataPlane controller, Mimir, Loki, Tempo, Grafana | A *thin profile* (`metrics-server`, `kyverno`, `kyverno-policies`, `alloy`, `external-secrets`) plus your applications |
| Holds state | Yes: Git, identity, the secrets root, telemetry | Only what your apps hold. The cluster itself is rebuilt from Git |
| Recovery | Backups ([Backup and Restore](/docs/guides/backup-and-restore)) | Recreate it and let Argo CD resync, target 1 hour or less |

Keep workload clusters thin. Anything shared or stateful stays on the management cluster. That is what lets you throw a workload cluster away and rebuild it from Git. The platform ships a monthly drill that measures exactly this.

### Two APIs, one fleet

There are two ways to bring a cluster into the fleet. Use **one per cluster**, because each one writes its own Argo CD cluster Secret.

```diagram
ngb-fleet-two-apis
```

| API | What it is | What it gives you | Status |
|---|---|---|---|
| `Cluster` (`platform.adhar.io/v1alpha1`, namespaced) | A Crossplane resource that builds a cloud cluster | The cluster, a kubeconfig Secret, Argo CD registration (`cluster-<name>`), the thin profile | `status:complete` on DOKS, GKE and AKS |
| `DataPlane` (`platform.adhar.io/v1alpha1`, cluster-scoped) | The fleet API, handled by the DataPlane controller | Argo CD registration (`dp-<name>-cluster`), telemetry wiring, Cluster Mesh, Karmada membership, `adhar fleet` commands | `mode: vcluster` and `mode: adopt` `status:complete`. `mode: composite` (the controller makes the `Cluster` for you) `status:complete` on GKE, AKS and DOKS, and `status:in-progress` on EKS. On AKS, the identity Crossplane uses must be allowed to create resource groups |

This guide uses a `Cluster` for the cloud cluster, and a `DataPlane` in `adopt` mode for the mesh.

## Step 1 — Check that the control plane can create clusters

Crossplane needs cloud credentials before it can build anything, so check them first.

```bash
kubectl get clusterproviderconfigs.digitalocean.m.crossplane.io
kubectl get compositions -l feature=cluster,provider=digitalocean
```

**Check:** at least one ClusterProviderConfig, and the composition `cluster-digitalocean-doks`. An empty ProviderConfig list means nothing can be created, however healthy the platform looks.

## Step 2 — Choose a version slug

DOKS wants its own version name (a *slug*), not a plain version number, and old slugs expire. List the current ones:

```bash
doctl kubernetes options versions
```

**Check:** you see slugs such as `1.36.3-do.4`. Pick one. The `Cluster` requires `version`, so a file without it is rejected straight away.

## Step 3 — Describe the cluster in a file

The whole cluster is one file. Argo CD applies it, and Crossplane builds what it describes.

```diagram
ngb-cluster-provisioning
```

```yaml
# clusters/wl-blr1.yaml
apiVersion: v1
kind: Namespace
metadata:
  name: fleet                       # a namespace is like a folder in the cluster; keep clusters here
---
apiVersion: platform.adhar.io/v1alpha1
kind: Cluster
metadata:
  name: wl-blr1                     # becomes the Argo CD cluster name and the adhar.io/cluster label
  namespace: fleet                  # any namespace you control with RBAC
spec:
  crossplane:
    compositionSelector:
      matchLabels:
        provider: digitalocean      # picks the cluster-digitalocean-doks composition
  parameters:
    displayName: "Workload — blr1"
    provider: DIGITALOCEAN_DOKS     # one of AWS_EKS GCP_GKE AZURE_AKS DIGITALOCEAN_DOKS CIVO_K3S KIND VCLUSTER
    region: blr1                    # required for every provider except VCLUSTER
    version: "1.36.3-do.4"          # required: a slug from Step 2
    controlPlane:
      highAvailability: false
      endpointAccess: Public
    nodePools:                      # required for every provider except VCLUSTER
      - name: workers
        instanceType: s-4vcpu-8gb   # the droplet size
        count: 3
    addons:
      enableMetricsServer: true
      enableClusterAutoscaler: false  # the platform brings its own
      enableIngress: false            # the platform brings the Cilium Gateway
```

Commit the file to a repository that an Argo CD Application already syncs. The cluster then exists as a reviewed change with history. The platform does not say which repository. For a first try, you can apply it by hand with `kubectl apply -f clusters/wl-blr1.yaml`.

**Check:** `SYNCED` is `True` straight away. `READY` stays `False` while DigitalOcean builds the cluster.

```bash
kubectl -n fleet get clusters.platform.adhar.io wl-blr1
```

> **Note:** Always use the full name `clusters.platform.adhar.io`. CloudNativePG also has a `Cluster` kind, and it is on in the production profile. A bare `kubectl get cluster` may show the database kind instead.

## Step 4 — Wait for the cluster

The cluster takes a while to build. Watch its phase:

```bash
kubectl -n fleet get clusters.platform.adhar.io wl-blr1 -o jsonpath='{.status.phase}{"  "}{.status.message}{"\n"}'
```

| Phase | Meaning |
|---|---|
| `Pending` | Waiting for credentials |
| `Provisioning` | The cluster exists but is not running yet |
| `Available` | DOKS reports `running` |

**Check:** `Available  DOKS cluster 'wl-blr1' is running`, and `READY True`.

## Step 5 — Check Argo CD registration and the thin profile

Once the cluster has credentials, the platform does two things for you. It copies the kubeconfig to `wl-blr1-kubeconfig` in `adhar-system`. It creates an Argo CD cluster Secret, so Argo CD can deploy there. Both are rewritten on every reconcile (each time the platform re-checks the resource), because DOKS credentials expire after seven days.

```bash
kubectl -n adhar-system get secret cluster-wl-blr1 --show-labels
kubectl -n adhar-system get applications.argoproj.io -l adhar.io/cluster=wl-blr1
```

**Check:**

- The Secret has the labels `argocd.argoproj.io/secret-type=cluster`, `adhar.io/cluster=wl-blr1`, `adhar.io/dataplane=wl-blr1` and `adhar.io/dataplane-mode=composite`.
- Five Applications turn Healthy: `wl-blr1-metrics-server`, `wl-blr1-kyverno`, `wl-blr1-kyverno-policies`, `wl-blr1-alloy` and `wl-blr1-external-secrets`.

Those labels are what makes it work. The `adhar-workload-clusters` ApplicationSet picks every registered cluster that has the `adhar.io/cluster` label. The management cluster's own entry has no such label, so it is never picked. Clusters labelled `adhar.io/dataplane-mode: vcluster` get the same set without `metrics-server`, because a vcluster gets metrics from its host.

To talk to the cluster directly, save its kubeconfig and list the nodes:

```bash
kubectl -n adhar-system get secret wl-blr1-kubeconfig -o jsonpath='{.data.kubeconfig}' \
  | base64 -d > wl-blr1.kubeconfig
kubectl --kubeconfig wl-blr1.kubeconfig get nodes
```

**Check:** three `Ready` nodes.

## Step 6 — Send telemetry to the hub

The fleet keeps all metrics, logs and traces in one place. Workload clusters (*spokes*) run only Alloy, a collector. Alloy sends everything to the management cluster (the *hub*), tagged with the spoke's name. One Grafana query then covers the whole fleet.

```diagram
ngb-fleet-telemetry
```

A spoke needs two things: the hub's addresses, and a token.

**1. Addresses.** Alloy reads them from the `observability-hub` ConfigMap in `adhar-system` on the spoke. The defaults point at the hub's in-cluster services, which a spoke cannot reach.

| The cluster was registered by | Who sets the addresses |
|---|---|
| A `DataPlane` | The controller does. It writes the hub's external URLs and the plane's name into the ConfigMap on the plane. Argo CD ignores those fields, so the two never fight |
| A `Cluster` only | You do. Nothing changes the defaults for you |

For a `Cluster`, change these four keys in the ConfigMap on the spoke, with your own host:

```yaml
# kubectl -n adhar-system edit configmap observability-hub   (on the SPOKE)
data:
  HUB_MIMIR_URL: https://mimir.<host>/api/v1/push      # metrics
  HUB_LOKI_URL: https://loki.<host>/loki/api/v1/push   # logs
  HUB_TEMPO_URL: https://tempo.<host>                  # traces
  HUB_CLUSTER_NAME: wl-blr1                            # the name the hub stores this spoke's data under
```

[Observability](/docs/operations/observability) has more on the spoke ConfigMap.

**2. A token.** The hub only accepts data from callers that sign in. A spoke must send a Keycloak access token for the `mimir`, `loki` or `tempo` client. It gets one with the `client_credentials` flow, using secrets from the hub's `keycloak-clients` Secret.

> **Warning:** The shipped Alloy configuration does not fetch that token. Add it before you rely on spoke data.

**Where the data lands.** The hub keeps each organisation's metrics, logs and traces apart (one *tenant* per organisation). Alloy stamps every series with the organisation from its namespace's `adhar.io/organisation` label; a namespace with no such label belongs to the platform organisation `adhar`. Platform staff read every tenant in Grafana's main organisation. Each organisation's members get a Grafana organisation of their own that reads only their data.

**Check:** in Grafana on the management cluster, as platform staff, open Explore, pick the Mimir data source and filter on the spoke's cluster name. Recent data means it works. No data usually means the `HUB_*` addresses still point in-cluster, or no token is sent.

## Step 7 (optional) — Join a Cilium Cluster Mesh

A **Cluster Mesh** connects the networks of two clusters, so pods in one can reach services in the other. It is `status:complete` between two **self-managed** Adhar clusters, each created by `adhar up` with the platform's own Cilium. A managed cluster built by a `Cluster`, such as DOKS, uses the cloud's network plugin and is not covered.

Every requirement below is mandatory:

| Requirement | Why |
|---|---|
| A different cluster name **and** id (1–255) on each cluster | Two clusters with the same id cannot mesh. The management cluster is `adhar-mgmt`, id 1 |
| Pod address ranges that do not overlap, for example `10.244.0.0/16` and `10.245.0.0/16` | Packets must know which cluster to go to |
| One shared Cilium CA | Agents use it to trust each other. Adhar builds the same CA into every cluster, so this holds by default |
| **The same VPC**, or a LoadBalancer for the mesh API server | On DigitalOcean the platform's Cilium answers node ports only on the private network, so a peer outside the VPC cannot reach it |
| Firewall open between peers | The platform opens the VPC range for VXLAN 8472/udp. A rule scoped to one cluster's tag silently drops packets |
| The mesh API server turned on, on each side | Each cluster reads the other's state through it |

Set these in each cluster's `config.yaml` before `adhar up`. On DigitalOcean, each cluster normally gets its own VPC, named `adhar-<cluster>-vpc`. To put the second cluster in the management cluster's VPC, look up that VPC's ID and give it as `vpc_uuid`:

```bash
doctl vpcs list --format ID,Name,IPRange      # find adhar-<management cluster>-vpc
```

Here is the second cluster, environment `test`:

```yaml
# config.yaml of the second cluster (only the mesh-related lines)
providers:
  digitalocean:
    config:
      vpc_uuid: <management VPC ID> # join the management cluster's VPC instead of making a new one
environments:
  test:
    clusterConfig:
      - key: name
        value: adhar-test           # the mesh name; must differ from adhar-mgmt
      - key: clusterMeshId
        value: "2"                  # 1 is taken by the management cluster
      - key: podCIDR
        value: 10.245.0.0/16        # must not overlap the management cluster's 10.244.0.0/16
      - key: clusterMeshApiServer
        value: "true"               # set this on the management cluster too
      - key: clusterMeshServiceType
        value: NodePort             # or LoadBalancer, if the peers are not in one VPC
```

With both clusters up, copy the second cluster's kubeconfig into a Secret on the management cluster:

```bash
kubectl -n adhar-system create secret generic adhar-test-kubeconfig \
  --from-file=kubeconfig=$HOME/.adhar/clusters/test/kubeconfig
```

Then add it to the fleet as an *adopted* data plane (one that already exists), with the mesh turned on:

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: DataPlane
metadata:
  name: adhar-test                  # cluster-scoped: no namespace
spec:
  infrastructure:
    mode: adopt                     # the cluster already exists; do not create one
    kubeconfigSecretRef:
      name: adhar-test-kubeconfig   # the Secret you just made
      namespace: adhar-system
  profile: standard                 # standard | edge | gpu | isolated
  mesh:
    enabled: true                   # only once the requirements above hold
  observability:
    hub: adhar-mgmt                 # the cluster that stores its telemetry
  placement:
    labels:                         # copied onto the Argo CD cluster Secret (and the Karmada member)
      adhar.io/environment: test
      region: blr1
```

Commit it, or `kubectl apply -f` it. The controller tells each cluster where the other is. Then it runs a Job, `clustermesh-connect-<name>`, that waits until **both** sides report the mesh as connected. `MeshJoined` turns `True` only after that Job succeeds.

```bash
kubectl get dataplane adhar-test -o jsonpath='{range .status.conditions[*]}{.type}={.status} {end}{"\n"}'
cilium clustermesh status -n adhar-system      # Cilium runs in adhar-system, not kube-system
```

**Check:** `InfraReady`, `Registered`, `AgentsReady`, `ObservabilityWired`, `MeshJoined` and `Ready` are all `True`, and `cilium clustermesh status` shows every node connected.

### What the mesh does not give you

**The platform does not give workloads mutual authentication across the mesh.** Cilium's SPIRE-based mutual authentication is off, for two reasons:

- Unknown identities flood the Cilium operator with retries. That slows its Gateway API controller, so the Gateway takes longer to reach `Programmed`.
- Cilium has deprecated the feature in 1.20 and will remove it in 1.21. The platform runs 1.20.

So "mesh-ready identity" means a unique cluster name and id, and one shared CA. For privacy on the wire, use WireGuard or IPsec encryption and network policy. Where you need to know who the caller is, use mTLS in the application. See [Security Best Practices](/docs/security/security-best-practices).

## Step 8 — Operate the fleet

`adhar fleet` works on every registered `DataPlane` at once. A cluster registered only through a `Cluster` does not show up there.

```bash
adhar fleet list     # each plane: mode, Ready, Kubernetes version, app count, labels
adhar fleet drift    # planes whose minor Kubernetes version differs from the hub
```

To upgrade Kubernetes across the fleet, `adhar fleet upgrade` changes `spec.infrastructure.version` on each `DataPlane`, a few at a time (*waves*). It never calls a cloud API itself. For one plane you can edit that field in Git yourself. For many, the command does the careful ordering. Always print the plan first:

```bash
adhar fleet upgrade --to-version v1.37.2 --dry-run   # show the waves, change nothing
adhar fleet upgrade --to-version v1.37.2 --canary 1 --batch-size 3 --rollback-on-failure
```

```diagram
ngb-fleet-upgrade-waves
```

| Flag | Default | What it does |
|---|---|---|
| `--to-version` | required | The Kubernetes version to move to |
| `--canary` | `1` | How many planes go first. The least-busy plane goes first |
| `--batch-size` | a quarter of the fleet | How many planes per wave after the canary |
| `--wave-timeout` | `20m` | How long to wait for a wave to become Ready |
| `--include-not-ready` | off | Also upgrade planes that are not Ready. By default they are skipped, so they do not block the rollout |
| `--rollback-on-failure` | off | Put the old version back on planes that got worse |
| `--dry-run` | off | Print the wave plan and stop |

The rollout stops as soon as a plane that **was** Ready stops being Ready.

> **Important:** `status:in-progress` — the wave planner is tested in code, but not yet across a live multi-cluster fleet. Always dry-run first, and pass `--rollback-on-failure`.

**Check:** `adhar fleet list` shows every plane Ready on the new version.

### Add or remove nodes on a self-managed cluster

For a cluster that `adhar up` built (not a managed one like DOKS), `adhar cluster scale` changes the worker count. Scaling up creates instances and joins them; scaling down drains nodes, removes them, then deletes the instances.

```bash
adhar cluster scale test --workers 4 -f config.yaml                      # the workers pool
adhar cluster scale test --workers 2 --node-group batch -f config.yaml   # the batch pool
```

The name is the **environment name** from `config.yaml` (here `test`), as for `adhar cluster upgrade`. The command builds the provider from that environment, as `adhar up` did: same region and cluster settings. So a batch pool that has lost every node grows back with the environment's `batchPool.machineType`. If the name matches more than one environment, pass the environment with `-e/--env`.

## Step 9 — Tear down

Remove `clusters/wl-blr1.yaml` from Git and commit, or delete it by hand. Deleting a `Cluster` removes its Argo CD Secret at the same moment as the cluster. The Applications that pointed at it then hang in `Terminating`, because their cleanup step (a *finalizer*) can no longer reach the cluster. Clear those finalizers:

```bash
kubectl -n fleet delete clusters.platform.adhar.io wl-blr1      # skip if you removed it from Git
for app in $(kubectl -n adhar-system get applications.argoproj.io -l adhar.io/cluster=wl-blr1 -o name); do
  kubectl -n adhar-system patch "$app" --type merge -p '{"metadata":{"finalizers":[]}}'
done
```

**Check:** `doctl kubernetes cluster list` no longer shows `wl-blr1`, and its droplets are gone.

Deleting a `DataPlane` is gentler. It first removes the labels from its Argo CD Secret, so no new Applications are made. Then it deletes the Applications while the cluster can still be reached.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `Cluster` stays `Pending`; nothing appears in DigitalOcean | No ClusterProviderConfigs, so Crossplane cannot create anything | `kubectl get clusterproviderconfigs.digitalocean.m.crossplane.io`; fix the provider credentials |
| Rejected with `region is required` or `nodePools ... is required` | Both are required except for `VCLUSTER` | Add `region` and at least one node pool |
| The status message mentions a defaulted or invalid version slug | DOKS slugs expire | Set `version` from `doctl kubernetes options versions` |
| The cluster is up but no Applications target it | The Argo CD Secret lacks `adhar.io/cluster`, or a second registration path clashes | `kubectl -n adhar-system get secret -l argocd.argoproj.io/secret-type=cluster --show-labels`; use one path per cluster |
| Applications hang `Terminating` after delete | The Argo CD Secret vanished with the cluster | Clear their finalizers (Step 9) |
| The spoke is missing in Grafana | `HUB_*` still point in-cluster, or no token is sent | Set the ConfigMap (Step 6); send a `client_credentials` token |
| `MeshJoined` stays `False`; the connect Job fails | Overlapping Pod ranges, a duplicate cluster id, an unreachable API server (different VPC), or VXLAN blocked | Go through the requirements table; read `kubectl -n adhar-system logs job/clustermesh-connect-<name> --all-containers` |
| `cilium` CLI says Cilium is not installed | It looks in `kube-system` by default | Pass `-n adhar-system` |
| `adhar fleet list` says "No workload clusters are registered" | The cluster was registered through a `Cluster` only | Expected: fleet commands work on `DataPlane`s |

## Next steps

- [Architecture](/docs/core-concepts/architecture) — topologies T1 to T3 and the control/data-plane rule.
- [Observability](/docs/operations/observability) — how the hub and spokes fit together.
- [Upgrade the Platform](/docs/guides/upgrade-the-platform) — where fleet upgrades fit among the other upgrades.
- [Backup and Restore](/docs/guides/backup-and-restore) — what to back up when workload clusters are throwaway.
