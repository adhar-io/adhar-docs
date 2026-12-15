---
title: "Providers Overview"
section: "Cloud Providers"
order: 1
path: "/docs/providers/overview"
---

# Providers Overview

A **provider** is the part of Adhar that knows which cloud you are on. It creates the machines and the Kubernetes cluster, and nothing else. Everything on top of the cluster is the same on every target: Cilium, the Gateway, Argo CD, Gitea, Crossplane and the package catalogue. To move the platform to another cloud, you change `provider:` in `config.yaml`.

Read this page before any single provider page. It covers what all providers share: cluster modes, environments, DNS, storage and commands.

```diagram
npa-provider-boundary
```

## At a glance

| Provider | Key | Shipped `clusterMode` | Managed option | Credentials | Trusted wildcard certificate | Status |
|---|---|---|---|---|---|---|
| [Local (Kind)](/docs/providers/local-kind) | `kind` | local containers | n/a | none | no public certificate; signed by a local CA that your machine trusts | `status:complete` |
| [DigitalOcean](/docs/providers/digitalocean) | `digitalocean` | `compute` (droplets) | DOKS | `DIGITALOCEAN_ACCESS_TOKEN` | yes | `status:complete` |
| [Google Cloud](/docs/providers/gcp) | `gcp` | `compute` (GCE) | GKE | service-account key file, or Application Default Credentials | yes, needs a key file | `status:complete` |
| [AWS](/docs/providers/aws) | `aws` | `compute` (EC2) | EKS | `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` (static keys recommended), or the default AWS credential chain | yes, needs static keys | `status:complete` |
| [Azure](/docs/providers/azure) | `azure` | `compute` (VMs) | AKS | a service principal (required in compute mode); `az login` as a fallback | yes | `status:complete` |
| [Civo](/docs/providers/civo) | `civo` | `compute` (instances) | none: Civo's managed k3s is refused for the platform cluster | `CIVO_TOKEN` | yes, through a webhook solver | `status:complete` |
| [Custom / on-prem](/docs/providers/custom) | `custom` | `compute` (your hosts) | n/a (`provided` adopts an existing cluster) | an SSH key to your machines | through another `dnsProvider`, or your own certificate | `status:complete` |

`status:complete` means the provider has run the platform end to end. Not every cluster mode on every provider has, so check the mode you plan to use:

| Cluster mode | Status | Notes |
|---|---|---|
| `compute` (kubeadm on machines Adhar creates) | `status:complete` | Every cloud, and your own hosts with `custom` |
| `managed` (EKS, AKS, GKE, DOKS) | `status:complete` | DOKS is created with DigitalOcean's high-availability control plane |
| `managed` on Civo (k3s) | `status:blocked` | The preflight refuses it. See [Civo](/docs/providers/civo#why-managed-k3s-is-refused) |
| `provided` (install onto a cluster you already have) | `status:in-progress` | Built; treat a first run as a bring-up exercise |
| Several control planes in `compute` mode | `status:in-progress` | Built; see [Highly available control plane](#highly-available-control-plane) |

**Pick by what you are doing:**

- Learning, developing, demoing, CI → **Kind**. It is free and needs no credentials.
- First cloud deployment → **DigitalOcean**.
- Data/ML workloads, or you already use GCP → **GCP**.
- Cheap, short-lived dev and staging clusters → **Civo**.
- You already use AWS or Azure → **AWS** / **Azure**.
- Hardware you already own → **custom**.
- You want the cloud to run the Kubernetes control plane → AWS, Azure, GCP or DigitalOcean with `clusterMode: managed`.
- A cluster someone else already built → any provider with `clusterMode: provided`.

## How it works

A **cluster** is a group of machines running Kubernetes. One machine, the **control plane**, runs the cluster itself. The **workers** run the apps. When you run `adhar up`, the provider builds the cluster, then the platform installs itself on top:

```diagram
pv-provider-up-sequence
```

Two steps are worth knowing:

- **Step 4, preflight.** Before anything is created, Adhar checks your credentials, your quota, and whether the region offers the machine size you asked for. If a check fails, the run stops **before** anything costs money. A failed check prints `✖` and says how to fix it. Passing checks fold into the `Preflight ✓` line; add `--verbose` to see them. Kind skips preflight because it has no account or quota.
- **Step 5, reuse or create.** If `adhar up` fails, you fix the cause and run it again. If a cluster with that name exists, it is reused. Add `--recreate` to build a fresh one.

Every cloud run shows the same nine-stage checklist. The CLI runs the first three stages. The `AdharPlatform` controller, a program running inside the cluster, does the rest:

```terminal
$ adhar up -f config.yaml --env dev

  Provisioning Adhar Platform
  ✓  Preflight
  ✓  Cloud cluster
  ✓  Kubeconfig & TLS
  ✓  Cilium & Gateway
  ✓  ArgoCD
  ✓  Gitea
  ✓  GitOps repos
  ✓  Crossplane
  ⠋  GitOps sync - platform stack  26/75 apps Synced + Healthy
```

`--apps-timeout` (default 45m on a cloud) sets how long the CLI waits on the last stage. The packages keep installing after the CLI returns; that is expected.

### Cluster modes

`clusterMode` on the provider block says where the cluster comes from. Every cloud uses the same three words:

```diagram
dp-cluster-modes
```

| Provider | `compute` (Adhar builds it) | `managed` (the cloud runs it) |
|---|---|---|
| `digitalocean` | Droplets + kubeadm | DOKS, with the high-availability control plane (a flat monthly fee; `config.controlPlaneHA: false` declines it) |
| `civo` | Instances + kubeadm (host-network Gateway, no CCM) | k3s: **refused by the preflight**, because Civo's hosted control plane runs out of memory on the platform's CRDs |
| `aws` | EC2 + kubeadm | EKS (needs the `aws` CLI for `eks get-token`) |
| `azure` | VMs + kubeadm | AKS (BYO CNI; Cilium from the bootstrap) |
| `gcp` | GCE + kubeadm | GKE (needs `gke-gcloud-auth-plugin`, and `roles/container.admin` on the service account) |
| `custom` | Your machines + kubeadm | not applicable |
| `kind` | Local containers | not applicable |

**kubeadm** is the standard Kubernetes tool for turning plain machines into a cluster. `compute` is the default for three reasons:

- You pay no managed control-plane charge.
- Adhar controls the nodes: the kubelet flags, and the containerd trust that lets nodes pull images built in the in-cluster Harbor.
- It is the only mode where the autoscaler can add a worker. It creates a machine and runs `kubeadm join` on it, which a managed node pool does not allow.

`managed` uses the cloud's hosted Kubernetes. Adhar creates the cluster through the cloud's API, and every command works the same way: `adhar up`, `adhar cluster scale`, `adhar cluster upgrade` and `adhar down`. The cloud runs the control plane, so you never size or upgrade a control-plane machine. You resize a managed node pool with `adhar cluster scale`; the node autoscaler does not act on it. Cilium is still the network plugin, and `adhar down` removes the cluster with its disks and addresses. It leaves the DNS records in your zone; the next `adhar up` rewrites them.

`provided` installs onto a cluster that already exists, through your kubeconfig. Adhar creates no network, no machines and no control plane. The preflight checks the cluster before anything is installed:

| The cluster needs | If it is missing |
|---|---|
| Kubernetes ≥ 1.28, and cluster-admin access | The run stops |
| Either Cilium with `gatewayAPI.enabled=true`, or no CNI (network plugin) at all | The run stops. A cluster with another CNI is refused; Adhar does not replace its networking |
| At least one node | The run stops |
| A default StorageClass | A warning. This mode installs no storage provisioner |

```yaml
providers:
  custom:                              # or the cloud that hosts your DNS zone
    type: custom
    clusterMode: provided
    kubeconfig: ~/.kube/config         # default: $KUBECONFIG, then ~/.kube/config
    kubeContext: my-existing-cluster   # default: the file's current context
    # edge: hostNetwork                # only when the cluster cannot give a Service a load balancer
    # edgeAddresses: [203.0.113.10]    # with hostNetwork: the public addresses DNS should point at
```

`edge` says how the Gateway is reached. `loadBalancer` (the default) expects the cluster to give the Gateway's LoadBalancer Service an address. `hostNetwork` makes Envoy listen on ports 80 and 443 on every node instead. `region` is not needed in this mode. The shipped `examples/provided-config.yaml` is a complete file.

**`adhar down` on a provided cluster deletes nothing.** It reports the cluster as left running and tells you how to remove the platform from it. `--recreate` is refused, and the node autoscaler does not act.

### Highly available control plane

`status:in-progress`

A compute-mode cluster has **one** control plane by default. On AWS, Azure, GCP, DigitalOcean and Civo, `globalSettings.enableHAMode: true` also asks for **three** control planes with stacked etcd, behind an API load balancer that Adhar creates. This is built but has not yet run end to end, so treat it as a bring-up exercise.

- To keep one control plane on a platform with `enableHAMode: true`, add `- { key: controlPlaneReplicas, value: "1" }` to the environment's `clusterConfig`.
- Config validation currently rejects a `controlPlaneReplicas` above 1, so `enableHAMode` is the way to ask for three.
- A cluster built with one control plane cannot become highly available in place. Build a new cluster.
- Size your quota for every control plane, plus the load balancer.
- Managed and provided clusters are not affected: the cloud, or you, run their control planes. On `custom`, the control planes are the hosts you list in `masterIPs`.

> **Note:** The old per-cloud spellings (`eks`, `aks`, `gke`, `doks`, `k3s`, `cluster_mode: k3s`) and the `useManagedK8s` setting are **rejected** with a message naming the new value. They are not converted for you.

### What every cloud shares

| Layer | The same everywhere | What the provider decides |
|---|---|---|
| Node preparation | containerd, pinned kubeadm stream, swap off, Cilium images pre-pulled | which image and size |
| Network plugin (CNI) | Cilium with `kubeProxyReplacement` | nothing. A `provided` cluster that already runs Cilium keeps it as configured |
| Cloud integration | one shared step runner, safe to re-run, named failures | which CCM and CSI driver, if any |
| Storage | `adhar-local` default, `adhar-block` second (GKE keeps its own disk class as the default) | the CSI driver and its attach limit |
| Kubernetes version | `--kube-version` > `clusterConfig.kubeVersion` > v1.37.0; new nodes copy the control plane | managed-mode version names |
| Machine sizes | `controlPlaneMachineType` and `workerMachineType` size each role; `adhar config validate` warns about a control plane under 4 vCPU / 32 GiB | the default size names |
| Autoscaling | one controller for every cloud | whether `NodeRemover` exists |
| Bootstrap and stack | everything | nothing |
| Teardown | in-cluster resources removed **before** the network | which resources exist |

The **CCM** (cloud-controller-manager) runs in the cluster and asks the cloud for load balancers. The **CSI driver** asks it for disks.

### Storage

A **StorageClass** tells Kubernetes where to put an app's saved data. Every self-managed cloud installs two:

| Class | Provisioner | Default | For |
|---|---|---|---|
| `adhar-local` | `rancher.io/local-path` | yes | Everything that doesn't ask for something else |
| `adhar-block` | the cloud's CSI driver | no | Volumes that must outlive their node |

The default is node-local, a folder on the machine's own disk. A cloud disk uses one of the machine's few attach slots, and the enabled packages ask for about 90 volumes. A folder has no attach limit and needs no cloud API call.

The trade-off: a node-local volume **does not survive its node**, and it cannot grow in place. Data is kept safe by CNPG replication plus backups to object storage. A workload that needs a network disk sets `storageClassName: adhar-block`. Civo in compute mode and the custom provider have no cloud CSI, so node-local is all there is.

### Models node pool

A cloud platform serves its own [self-hosted models](/docs/core-concepts/models) on a node group of their own, `models`, sized by `globalSettings.ai.models`. With `placement: auto`, `adhar up` builds a **GPU** machine when the account has GPU quota for one, and otherwise the **high-memory CPU** machine. A **GPU** is a chip that runs a model much faster than CPUs; clouds ration it with a quota, which is 0 on most new accounts.

| Cloud | CPU machine | Smallest GPU machine | GPU quota to raise | Rule worth knowing |
|---|---|---|---|---|
| GCP | `n2-highmem-8` | `a2-ultragpu-1g` (1 × A100 80 GB) | `NVIDIA_A100_80GB_GPUS` in the region, and `GPUS_ALL_REGIONS` | The `pd-balanced` disk (100 GB on the CPU machine, 200 GB on a GPU machine) counts against `SSD_TOTAL_GB`. GKE installs its own NVIDIA device plugin |
| AWS | `r6i.2xlarge` | `p5.4xlarge` (1 × H100) | `L-417A185B` Running On-Demand P instances, in vCPUs | `p5.4xlarge` is On-Demand only in `eu-west-2`, `ap-south-1`, `ap-southeast-3`, `ap-northeast-1` and `sa-east-1` |
| Azure | `Standard_E8bds_v5` | `Standard_NC24ads_A100_v4` (1 × A100 80 GB) | The size's family vCPUs, and Total Regional vCPUs | The disk is Premium SSD: 128 GiB on the CPU machine, 256 GiB on a GPU machine |
| DigitalOcean | `m-8vcpu-64gb` | `gpu-h100x1-80gb` | None published: the size must be in your account's size list | GPU droplets exist only in `nyc2`, `ams3` and `tor1` |
| Civo | `g3.2xlarge` (32 GB) | none in compute mode | n/a | The CPU machine is too small for the default catalogue, so `auto` builds no pool |

- **Kind** has no models pool, and models are off there.
- **`clusterMode: provided`** builds no pool: label and taint one of your nodes yourself to serve models.
- **No quota for either machine** with `placement: auto`: no pool is built, self-hosted models are off for that bring-up, and `adhar up` warns you with what was short.

Every machine type, quota and rule is in the [Model API reference](/docs/reference/model-api#models-node-pool).

### Inside a provider

`platform/providers/interface.go` declares one Go `Provider` interface. Each of `kind/`, `aws/`, `azure/`, `gcp/`, `digitalocean/`, `civo/` and `custom/` implements it:

| Group | Methods | What it answers |
|---|---|---|
| Identity | `Name`, `Region` | Which cloud, which region |
| Authentication | `Authenticate`, `ValidatePermissions` | Can these credentials act here |
| Cluster lifecycle | `CreateCluster`, `Get`, `List`, `Update`, `Delete`, `GetKubeconfig` | Build and reach a cluster |
| Node groups | `AddNodeGroup`, `ScaleNodeGroup`, `RemoveNodeGroup`, `Get`, `List` | Grow and shrink the workers |
| Infrastructure | `CreateVPC`, `CreateLoadBalancer`, `CreateStorage` (+ get/delete) | The network and disks underneath |
| Lifecycle ops | `UpgradeCluster`, `BackupCluster`, `RestoreCluster` | Day-2 work |
| Health & cost | `GetClusterHealth`, `GetClusterMetrics`, `GetClusterCost`, `GetCostBreakdown` | Reporting |
| Addons | `InstallAddon`, `UninstallAddon`, `ListAddons` | Cloud-specific extras |

Two abilities are **optional**:

- **`NodeRemover`** removes one *named* worker. The autoscaler needs it to retire the emptiest node that is safe to drain. Without it, `ScaleNodeGroup` only sets a count and removes the highest-numbered machine, so automatic scale-down is not supported.
- **`Preflighter`** replaces the generic checks with ones that understand the cloud's own quotas and errors. AWS, Azure, GCP and Civo have it.

A provider that cannot do something returns a clear "not supported" error.

There are two ways to create infrastructure, and both use the same credentials and config file:

| Path | How | Used for |
|---|---|---|
| **Imperative** | The Go `Provider` interface | Creating the first cluster (`adhar up`, `adhar cluster create`) and later `scale`, `upgrade`, `delete` |
| **Declarative** | Crossplane Compositions | Infrastructure managed from Git (`Cluster`, `Database`, …) |

The first gives you a management cluster. The second lets that cluster manage everything else. See [Control Plane](/docs/core-concepts/control-plane).

## Before you start

Every cloud needs three things from you:

1. **Credentials.** Give them through environment variables, a file path or workload identity. Never put them in `config.yaml`; that file gets committed.
2. **A DNS zone** (recommended). `globalSettings.defaultHost` should be a subdomain, such as `platform.example.com`, that you **delegate** to the cloud's DNS. Delegating means adding NS records at your registrar that say "the cloud answers for this name". Without it, the platform runs on a self-signed certificate. cert-manager issues a trusted one by itself once DNS is fixed.
3. **Quota.** A **quota** is the cloud's limit on how much you may run. You need enough vCPU and machines for `maxWorkers`, not only the starting size. New accounts often start low (AWS 5 vCPU, Azure 4, GCP 12 project-wide). Self-hosted models add one [models machine](#models-node-pool), and a GPU machine needs GPU quota of its own.

> **Warning: the parent domain must resolve.** Let's Encrypt reads CAA records up the tree, so issuing `*.platform.example.com` also asks about `example.com`. If `example.com` is delegated to nameservers that hold no zone for it, orders fail with `SERVFAIL looking up CAA`. Check with `dig +short NS <host>` and `dig +noall +comment CAA <apex>`. An empty answer is correct; SERVFAIL is not.

`globalSettings.dnsProvider` picks the DNS service. A **wildcard certificate** (`*.<defaultHost>`) covers every app at once. **DNS-01** is how Let's Encrypt checks that you own the name: cert-manager writes a TXT record in your zone.

| `dnsProvider` | Zone service | Trusted wildcard (DNS-01) | What the in-cluster solver needs |
|---|---|---|---|
| `digitalocean` | DigitalOcean DNS | yes | the provider token |
| `aws` | Route 53 | yes | **static** access keys; an instance profile is not enough |
| `gcp` | Cloud DNS | yes | a service-account key file **and** `projectId` |
| `azure` | Azure DNS | yes | client id/secret/tenant, `subscriptionId`, `dnsResourceGroup` |
| `civo` | Civo DNS | yes, through a third-party webhook solver | the Civo token |
| `cloudflare` | Cloudflare | yes | `cloudflareApiToken` (or `CLOUDFLARE_API_TOKEN`) |
| `none` / omitted | none | no, self-signed | nothing |

## Write config.yaml

You choose the provider in two places, and they must agree: the `providers:` block and each environment's `provider:`.

```yaml
providers:
  digitalocean:              # the provider block, named after the cloud
    type: digitalocean       # which provider code to use
    region: blr1             # the cloud region
    primary: true            # only this cloud's Crossplane packages install
    useEnvironment: true     # read the token from an environment variable
    clusterMode: compute     # the default; or `managed` / `provided`

environments:
  dev:
    provider: digitalocean   # ← the selection: must match a provider block
    type: non-production     # `production` or `non-production`
    isolation: namespace     # the default: a namespace on one shared cluster
```

Keep exactly one provider `primary: true`. Only the primary cloud's Crossplane packages install. Each cloud's packages add many CRDs (AWS, Azure and GCP together are roughly 3000). That is enough to make a single control plane time out.

### Environments

Every shipped config declares `dev`, `test` and `prod`. `isolation` decides what each one really is:

| `isolation` | The environment is | Cost |
|---|---|---|
| `namespace` (default) | A namespace on **one** shared platform cluster. A **namespace** is like a folder in the cluster. | One cluster, one platform install |
| `cluster` | A cluster of its own, with its own platform | One cluster per environment |

- `adhar up -f config.yaml` (no `--env`) builds **one** cluster for all the namespace environments, sized from the production-type one. It then creates the `dev`, `test` and `prod` namespaces on it. Each `isolation: cluster` environment gets its own cluster.
- `adhar up -f config.yaml --env dev` builds only the cluster that `dev` describes.
- Give `prod` `isolation: cluster` when it needs its own API server and etcd, so a fault there cannot spread.

**Cluster name.** The cluster is named **`adhar`** unless you pass `--name`. `clusterConfig.name` does not rename it. When one run builds several `isolation: cluster` environments, each becomes `adhar-<env>`.

**Kubeconfig.** It is written to `~/.adhar/clusters/<cluster>/kubeconfig` and merged into `~/.kube/config` as context `adhar` (or `adhar-<cluster>`).

## Deploy

First check the file, then build the environment's cluster and install the platform. `--dry-run` only reads the config; it creates nothing and checks no credentials or quota.

```bash
adhar up -f config.yaml --env dev --dry-run   # check the file; create nothing
adhar up -f config.yaml --env dev             # build the cluster and install the platform
```

Each provider page shows the output and what happens underneath.

## Check it works

```bash
kubectl get nodes      # every node Ready
adhar get status       # platform and per-package health
```

## Sign in

Open `https://console.<defaultHost>` (Kind: `https://console.adhar.localtest.me:8443`). Get the platform passwords with:

```bash
adhar get secrets
```

Your username is always your email address. The test users `user1@noreply.com` (platform admin) and `user2@noreply.com` (developer) exist **only on Kind**. On a cloud, sign in to Keycloak's admin console as `adhar-admin` and create your own user first; the [DigitalOcean page](/docs/providers/digitalocean#sign-in) shows the steps, which are the same everywhere. Login, groups and roles are then the same on every provider. See [Accessing the Platform](/docs/operations/accessing-the-platform).

## Scale, upgrade and tear down

These commands work the same on every provider. Always pass `--file` to `adhar cluster` commands.

```bash
adhar get status                              # platform + package health
adhar cluster list --file config.yaml         # without --file, no cloud is asked
adhar cluster scale adhar --workers 8 --env prod -f config.yaml
adhar cluster upgrade adhar --version 1.37.2 -p <provider> -f config.yaml
adhar down -f config.yaml --env dev [--purge-orphaned-volumes]
```

On a compute-mode cloud with autoscaling on in `config.yaml`, the worker count moves between `minWorkers` and `maxWorkers` by itself; `cluster scale` sets it by hand.

`cluster scale` and `cluster upgrade` search every provider in the file when you leave out `-p`. For `scale`, `--env` names the environment that built the cluster, so its region and sizes apply as they did at `adhar up`. Pass it when several environments share one cluster, which is the default.

### Block volumes on teardown

A cloud disk outlives the machine it was attached to. So `adhar up` gives each cluster an **install id**, and the cloud's CSI driver marks every volume it creates with it. `adhar down` uses the id to find this cluster's volumes and nobody else's:

1. It deletes the cluster.
2. Once the machines are gone, it deletes the volumes that carry the install id. Your one confirmation at the start covers them.
3. It reads each volume back, and reports it deleted only when the cloud says it is gone.

| Flag | Effect |
|---|---|
| `--keep-volumes` | Keep the cluster's volumes and their data, and print how to delete them later |
| `--purge-orphaned-volumes` | Also delete unattached `pvc-*` volumes in the region that no cluster claims. Use it only when no other Kubernetes cluster uses the region. It never takes a volume that carries an install id |
| `--yes` / `--force` | Skip the confirmation |

On AKS, Azure deletes a managed cluster's disks together with the cluster, so `--keep-volumes` is refused there. On a `provided` cluster nothing is deleted at all.

### Batch pools

An environment can also have a **batch pool**: a separate group of nodes that only batch jobs use, so a big nightly job never squeezes the platform's own pods. You declare it with `batchPool` (`machineType`, `minNodes`, `maxNodes`) on the environment; with autoscaling on, the autoscaler grows the pool only for batch demand. Scale it by hand with `--node-group batch`. Kind, custom and `provided` clusters cannot have one.

> **Warning:** `adhar down --env dev` removes the cluster, not only the `dev` namespace. With the default `isolation: namespace`, `dev`, `test` and `prod` all live on the one cluster `adhar`, so tearing down any of them deletes all three. If you passed `--name` to `adhar up`, pass the same `--name` to `adhar down`.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `useManagedK8s has been removed` / `clusterMode "eks" names a cloud service` | An old config spelling | `clusterMode: managed` (or `compute`) |
| Preflight `✖ Civo control plane` | `clusterMode: managed` on Civo | `clusterMode: compute` |
| A `controlPlaneReplicas` above 1 fails validation | Config validation accepts only one control plane there | Remove it; `enableHAMode: true` asks for three in compute mode |
| `No clusters found` on a cloud you know has one | `adhar cluster list` without `--file` loads the default config and asks no provider | Pass `--file <config>` to `list`, `scale`, `upgrade`, `delete` |
| `adhar down` deletes nothing on a cloud environment | With no `--file` it only looks at Kind | Pass `--file` and `--env` |
| `down` prints `Nothing was deleted.` and names providers | The file does not define the provider that built the cluster | Use the file you ran `up` with |
| `cluster "adhar-dev" not found in any configured provider` | `clusterConfig.name` is not the cluster name | Use `adhar`, or the `--name` you gave `adhar up` |
| `adhar down --env dev` removed `test` and `prod` too | With `isolation: namespace` all three share one cluster, and `down` deletes the cluster | Give an environment `isolation: cluster` if it must be torn down alone |
| `adhar up -f` with no `--env` builds more clusters than expected | Each `isolation: cluster` environment gets its own | Leave environments as `namespace` unless they need their own cluster |
| `--dry-run` passed but the create failed on permissions | `--dry-run` checks the config only | Read the preflight `✖` line; it names the limit and the fix |
| Create stops on quota after a clean preflight | Quota sized for `nodeCount`; the autoscaler needs `maxWorkers` | Size every quota for `maxWorkers` |
| Control plane times out after adding a second cloud | Several Crossplane provider families ≈ 3000 CRDs | Keep one `primary: true` provider |

## Next steps

- [Local (Kind)](/docs/providers/local-kind): run the platform with no credentials
- [DigitalOcean](/docs/providers/digitalocean): a first cloud deployment
- [Configuration](/docs/getting-started/configuration): the full config schema and the four resolution layers
- [Troubleshooting](/docs/reference/troubleshooting): symptom-to-section lookup when a provider misbehaves
