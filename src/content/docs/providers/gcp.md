---
title: "Google Cloud"
section: "Cloud Providers"
order: 5
path: "/docs/providers/gcp"
---

# Google Cloud

Run Adhar on Google Cloud, on Compute Engine virtual machines. Use it when your team already works in GCP. You turn on billing and six APIs, create a service account with four roles, raise three quotas, delegate a Cloud DNS zone, write one `config.yaml` and run `adhar up`. This page then shows how to check, scale, upgrade and tear the cluster down.

Most of the setup work is in the project itself. A new project has every API switched off and a service account with no permissions, and the errors rarely name the real cause.

## At a glance

| | |
|---|---|
| **Provider key** | `gcp` |
| **Status** | `status:complete` |
| **Default model** | GCE + kubeadm (`clusterMode: compute`; Ubuntu 24.04 with the shipped config, containerd, Cilium from the bootstrap) |
| **Other modes** | `managed` = GKE (needs `gke-gcloud-auth-plugin` and `roles/container.admin`) · `provided` = an existing cluster |
| **Kubernetes** | `v1.37.0` unless pinned with `--kube-version` or `clusterConfig.kubeVersion` |
| **Credentials** | A service-account key file (needed for DNS), or Application Default Credentials for building the cluster only |
| **DNS / trusted TLS** | Cloud DNS DNS-01 wildcard; the solver needs a key file it can mount |
| **Key quotas** | Regional `CPUS`, project-wide `CPUS_ALL_REGIONS`, and `SSD_TOTAL_GB` or `DISKS_TOTAL_GB` |
| **Default StorageClass** | `adhar-local` (node-local); `adhar-block` (Persistent Disk) is installed but not default |
| **Best for** | Teams that already use GCP |

## How it works

```diagram
dp-gcp-topology
```

The provider creates a VPC network (private network) and subnet, firewall rules scoped by network tag, and the instances. Each instance gets a **temporary public IP**, so there is no Cloud NAT and no NAT charge, but the nodes face the internet.

The forwarding rule and target pool in front of the Gateway are created later, by `cloud-provider-gcp` inside the cluster. The provider's own tracker never sees them, which is why teardown cleans them up separately.

### Which credential does what

A **service account** is a Google login for a program instead of a person.

```diagram
pv-gcp-ownership
```

| Component | Credential |
|---|---|
| `adhar up` on your machine | The key file, or Application Default Credentials (`useApplicationDefault: true`), which also cover the GCE metadata server |
| Cloud-controller-manager | The nodes' own service account, which has the `cloud-platform` scope. No Secret |
| Persistent Disk CSI driver | `gce-pd-csi-driver/cloud-sa`, from the key file, else Application Default Credentials |
| external-dns and the cert-manager DNS-01 solver | A **mounted** service-account key |

**Use a key file unless you skip DNS.** The DNS parts run inside the cluster and need a key they can mount. With a real `defaultHost`, a deployment fails at `configuring edge DNS (gcp)` unless you give `serviceAccountKeyFile` (or `GOOGLE_APPLICATION_CREDENTIALS`) **and** the provider-level `projectId` (or `GOOGLE_PROJECT`). `config.project_id` alone is not enough for this step. Treat the key as a DNS credential and keep it out of Git.

`useComputeMetadata` is accepted but behaves like the default chain. `useWorkloadIdentity` is not read from `config.yaml`.

## Before you start

| What | Check |
|---|---|
| A project with billing turned on | `gcloud billing projects describe $PROJECT --format='value(billingEnabled)'` prints `True` |
| A service account with four roles and a key file | `gcloud services list --project $PROJECT` works as that account |
| Six APIs turned on, Service Usage first | `gcloud compute zones list --project $PROJECT` succeeds |
| `CPUS`, `CPUS_ALL_REGIONS` and disk quota for the full cluster | See [Quotas](#quotas) |
| A Cloud DNS zone delegated from your registrar | `dig +short NS $HOST` |
| `adhar`, `kubectl`, `gcloud` and `dig` on your PATH | `adhar version` |

The platform stack is built into the `adhar` binary, so `adhar up` works from any folder; there is no repository to clone. See [Installation](/docs/getting-started/installation). Set two shell variables the commands below use:

```bash
PROJECT=<project-id>
REGION=asia-southeast1
```

Billing is not only about cost. The Cloud DNS and Compute APIs refuse to work for a project without it, and the error only sometimes says so, so it can look like a permissions problem.

### Service account

Create the account, give it four roles, and download a key file:

```bash
SA=adhar@$PROJECT.iam.gserviceaccount.com
gcloud iam service-accounts create adhar --project $PROJECT \
  --display-name "Adhar platform provisioner"
for role in roles/compute.admin roles/dns.admin roles/iam.serviceAccountUser \
            roles/serviceusage.serviceUsageAdmin; do
  gcloud projects add-iam-policy-binding $PROJECT --member "serviceAccount:$SA" --role $role
done
gcloud iam service-accounts keys create ~/.config/gcloud/$PROJECT-adhar.json \
  --iam-account $SA --project $PROJECT
```

| Role | Why it is needed |
|---|---|
| `roles/compute.admin` | Instances, disks, networks, subnets, firewall rules, addresses, forwarding rules, health checks, backend services |
| `roles/dns.admin` | external-dns writes one record per app; cert-manager writes the ACME TXT records |
| `roles/iam.serviceAccountUser` | The nodes themselves run as a service account |
| `roles/serviceusage.serviceUsageAdmin` | Turns on and reads the APIs below |

The last role is the one most often missed, and when it is missing the error blames the API instead. Tell the two apart:

```bash
gcloud services list --project $PROJECT        # AUTH_PERMISSION_DENIED → the role is missing
gcloud compute zones list --project $PROJECT   # SERVICE_DISABLED       → an API is off
```

### APIs

```bash
gcloud services enable \
  serviceusage.googleapis.com cloudresourcemanager.googleapis.com \
  compute.googleapis.com container.googleapis.com \
  dns.googleapis.com iam.googleapis.com --project $PROJECT
```

- **Turn on `container.googleapis.com` even for compute mode.** Managed mode needs it, and the provider lists GKE clusters when it looks for existing clusters.
- **Service Usage cannot turn itself on.** On a project where it has never been used, the API that turns APIs on is itself off. Turn it on once from the console with a user account.

### Quotas

| Metric | Scope | Typical default | What it stops |
|---|---|---|---|
| `CPUS` | Per region | Varies by project | Creating nodes in that region |
| `CPUS_ALL_REGIONS` | **Project-wide** | 12 on a new project | The last worker of a first deployment. It is not on the region object, so a regional-only check misses it |
| `SSD_TOTAL_GB` | Per region | 250 GB | Any cluster on `pd-balanced` or `pd-ssd`. `pd-standard` counts against `DISKS_TOTAL_GB` (2 TB) instead |

```bash
gcloud compute regions describe $REGION --project $PROJECT \
  --format='table(quotas.metric,quotas.limit,quotas.usage)' | grep -E 'CPUS|DISKS|SSD'
gcloud compute project-info describe --project $PROJECT \
  --format='table(quotas.metric,quotas.limit)' | grep CPUS_ALL_REGIONS
```

Size the CPU quotas for the full cluster: control plane + (`maxWorkers` × worker vCPU) + the models node, on both `CPUS` and `CPUS_ALL_REGIONS`. With the shipped file every node is an `e2-highmem-8` (8 vCPU). So one control plane, up to four workers and the 8-vCPU models node is 8 + (4 × 8) + 8 = **48 vCPU**. To need less:

- lower `autoscaling.maxWorkers`, or
- set `controlPlaneMachineType: e2-highmem-4`. It has 4 vCPU and the 32 GiB a control plane needs; `e2-standard-4` (16 GiB) makes `adhar config validate` warn.

For disks, the shipped config uses `disk_type: auto`. At create time it reads `SSD_TOTAL_GB`. If the quota holds the boot disks at the starting size, with 50 GB to spare, every node gets `pd-balanced` (SSD). If not, the nodes get `pd-standard` at 300 GB, and a warning names the number to raise the quota to. `auto` never fails the run. With the shipped sizes the cluster uses about 500 GB of `SSD_TOTAL_GB`, so a default 250 GB quota falls back to `pd-standard`.

### DNS zone

1. Create the zone and read its nameservers:

   ```bash
   HOST=cloud.example.com        # must equal globalSettings.defaultHost
   gcloud dns managed-zones create adhar-platform --project $PROJECT \
     --dns-name "$HOST." --description "Adhar platform zone for $HOST"
   gcloud dns managed-zones describe adhar-platform --project $PROJECT \
     --format='value(nameServers)'
   ```

2. That prints four `ns-cloud-XX.googledomains.com.` nameservers. At your registrar, in the **parent** zone, add one NS record per nameserver for the subdomain label only (`cloud` for `cloud.example.com`). This **delegates** the subdomain to Cloud DNS. The parent domain and its records stay untouched.

**Check:**

```bash
dig +short NS $HOST                     # the four googledomains nameservers
dig +noall +comment CAA "${HOST#*.}"    # status: NOERROR, not SERVFAIL
```

> **Warning:** The parent domain must resolve, even though nothing of yours lives there. Let's Encrypt reads CAA records up the tree, so issuing `*.cloud.example.com` also asks about `example.com`. If `example.com` is delegated to nameservers holding no zone for it, the order fails with a message naming CAA, while every app still resolves. It is a delegation fault, not a certificate fault.

You can skip DNS. The platform runs self-signed, and cert-manager issues a trusted certificate once the delegation is fixed. To skip it for good, set `dnsProvider: none`; then, once the Gateway has its public IP, add a wildcard `A` record for `*.<host>` by hand.

## Write config.yaml

Start from the shipped example `examples/gcp-config.yaml` and change `defaultHost`, `email`, `projectId` and the key path. Here it is, shortened, with a comment on each important line. `test` is the same as `dev` except for its name.

```yaml
globalSettings:
  adharContext: adhar-mgmt
  defaultHost: cloud.example.com         # your Cloud DNS zone; every URL ends in this
  defaultHttpPort: 80
  defaultHttpsPort: 443                  # a real load balancer is in front, so URLs need no port
  enableHAMode: false                    # true: extra ArgoCD, redis and CNPG copies, and in
                                         # compute mode three control planes (see below)
  email: admin@example.com               # Let's Encrypt expiry notices
  dnsProvider: gcp                       # Cloud DNS for DNS records + DNS-01; `none` = self-signed

providers:
  gcp:
    type: gcp                            # use the Google Cloud provider
    region: asia-southeast1              # the GCP region
    primary: true                        # only GCP's Crossplane packages install
    projectId: <project-id>              # required; the DNS-01 issuer and DNS secret need it too
    serviceAccountKeyFile: /home/you/.config/gcloud/<project-id>-adhar.json   # full path
    clusterMode: compute                 # GCE + kubeadm; `managed` = GKE; `provided` = existing
    config:
      zone: asia-southeast1-a            # must lie in the provider region (default <region>-a)
      vpc_name: adhar-vpc
      subnet_name: adhar-subnet
      subnet_cidr: 10.20.0.0/16          # node address range; the firewall rules are built from it
      controlPlaneMachineType: e2-highmem-8   # default e2-highmem-4 (4 vCPU / 32 GiB)
      workerMachineType: e2-highmem-8         # 8 vCPU / 64 GiB (the default)
      disk_type: auto                    # the default: SSD when the quota holds it (see below)
      disk_size_gb: 100                  # boot disk of every worker
      control_plane_disk_size_gb: 50     # boot disk of the control plane
      image_family: ubuntu-2404-lts-amd64   # the operating system image
      image_project: ubuntu-os-cloud
      # admin_source_ranges: [203.0.113.4/32]   # who may reach SSH (22) and the API (6443);
      #                                         # left out = open to the internet, with a warning

environmentTemplates:                   # what every environment of a kind shares
  non-production:
    type: non-production
    provider: gcp                       # must match the provider block above
    isolation: namespace                # the default; `cluster` = a cluster of its own
    clusterConfig:
      - { key: nodeCount, value: "2" }  # workers at creation
    autoscaling: { enabled: true, minWorkers: 2, maxWorkers: 4 }  # maxWorkers = spend and quota ceiling
  production:
    type: production                    # sizes the shared cluster when no --env is given
    provider: gcp
    isolation: namespace
    clusterConfig:
      - { key: nodeCount, value: "3" }
    autoscaling: { enabled: true, minWorkers: 2, maxWorkers: 4 }

environments:                           # dev, test and prod: namespaces on ONE cluster
  dev:
    template: non-production            # states only what is its own; its own entries win
    clusterConfig:
      - { key: name, value: adhar-dev }  # the Cilium cluster-mesh name, not the cluster name
  test:
    template: non-production
    clusterConfig:
      - { key: name, value: adhar-test }
  prod:
    template: production
    clusterConfig:
      - { key: name, value: adhar-prod }
```

### What the main fields mean

| Field | Meaning |
|---|---|
| `projectId` | The project has **no default**. Set `projectId` on the provider block; the DNS step needs it there. (`config.project_id` is the older spelling; the provider-level key wins.) The preflight stops on a missing or placeholder value before anything is created. |
| `serviceAccountKeyFile` | Write a **full path**. Logging in expands a leading `~`, but the steps that copy the key into the cluster (the PD CSI driver and the DNS secret) read the path as written. |
| `image_family` | The shipped file sets `ubuntu-2404-lts-amd64`. Without it, the provider uses `ubuntu-2204-lts`. |
| `disk_type` | `auto` (the default), or a fixed `pd-balanced`, `pd-ssd` or `pd-standard`. Under `auto`, `adhar-block` volumes stay on `pd-standard` so they cannot use up `SSD_TOTAL_GB` later. |
| `disk_size_gb`, `control_plane_disk_size_gb` | Boot disk sizes. A worker's disk holds the image cache (about 40 GB) and the small node-local volumes. The control plane's holds etcd and images only. |
| `subnet_cidr` | The firewall rules are built from it: SSH (22), the API server (6443), all internal traffic from the subnet, HTTP/HTTPS plus the NodePort range, and Google's load-balancer health-check ranges. Without the last rule, a `LoadBalancer` Service has backends that never turn healthy. |
| `admin_source_ranges` | Who may reach SSH and the API server. Left out, both are open to the internet. A range that leaves out the machine running `adhar` also blocks scaling and upgrades. |
| `controlPlaneMachineType`, `workerMachineType` | The size of each role, set once under the provider's `config:`. The defaults are `e2-highmem-4` and `e2-highmem-8`. An environment's `clusterConfig` can override them (`controlPlaneMachineType`, and `machineType` for workers). |
| `clusterConfig` keys | Matched ignoring case and separators. |
| `clusterMode` | `compute`, `managed` or `provided`. `clusterMode: gke` and `useManagedK8s: true` are **rejected** with a message naming `managed`. |

### Node sizing

| Node | Size | Why |
|---|---|---|
| Control plane | 4 vCPU / 32 GiB or more (`e2-highmem-4`; the example uses `e2-highmem-8`) | The API server's memory grows with every resource the platform stores, so `adhar config validate` warns below 32 GiB. |
| Workers | 8 vCPU / 64 GiB (`e2-highmem-8`), at least two | The platform's services run out of memory long before CPU. Three `e2-highmem-8` workers carry the production package set. |

The shipped `prod` starts at 3 workers and lets the autoscaler move between `minWorkers` and `maxWorkers`. Keep the quotas in step with `maxWorkers`.

### Highly available control plane

`status:in-progress`

A compute-mode cluster has one control plane by default. With `enableHAMode: true` it asks for **three**, with stacked etcd, behind a regional Network Load Balancer on port 6443 that Adhar creates (address `<cluster>-api-ip`). This path is built but has not yet run end to end.

- The quota check counts every control plane, plus one more static address.
- A highly available cluster is refused when `admin_source_ranges` restricts the API, because the workers reach the load balancer from their own public addresses.
- To keep one control plane with `enableHAMode: true`, add `- { key: controlPlaneReplicas, value: "1" }` to the environment's `clusterConfig`.
- A cluster built with one control plane cannot become highly available in place. Build a new cluster.
- GKE ignores this setting: Google runs that control plane.

### Use managed GKE instead

`status:complete`

GKE is Google's managed Kubernetes. Google runs the control plane, and every Adhar command works the same way. Change one line:

```yaml
providers:
  gcp:
    type: gcp
    clusterMode: managed     # GKE instead of GCE + kubeadm
```

Managed mode creates the VPC and subnet as compute mode does. Then it creates a zonal GKE cluster in the provider's `zone`, with one node pool per node group (VPC-native, REGULAR release channel unless pinned).

The kubeconfig logs in through `gke-gcloud-auth-plugin`, so the plugin must be on PATH wherever that kubeconfig is used:

```bash
gcloud components install gke-gcloud-auth-plugin
```

What differs from compute mode:

- **One more role.** Give the service account `roles/container.admin`. It creates the cluster and also lets `adhar up` install the platform's CRDs and cluster-wide RBAC inside it. `roles/container.clusterAdmin` is not enough. The preflight asks GCP which permissions the account holds and names any that are missing.
- **Volumes are cloud disks.** GKE keeps its own `pd-balanced` class as the default StorageClass, so the platform's volumes count against `SSD_TOTAL_GB`: about 600 GB, on top of the node disks. The preflight stops the run if the region's quota cannot hold them. `adhar-block` uses `pd-standard`, which counts against `DISKS_TOTAL_GB`.
- **Cilium is still the network plugin.** The bootstrap installs it and moves GKE's own system pods onto it.
- **Scaling is by hand.** Resize a node pool with `adhar cluster scale`. The Adhar autoscaler does not act on a managed pool.

GKE adds a cluster-management charge. `adhar down` deletes the cluster, the `gke-<cluster>-*` firewall rules GKE added, and then the network.

## Deploy

**Step 1: check the file.** First make the `gcloud` CLI act as the same service account the provisioner uses, so your checks see the same permissions. `--dry-run` then prints the cluster shape. It creates nothing and **checks no permissions, quota or DNS**.

```bash
gcloud auth activate-service-account --key-file ~/.config/gcloud/$PROJECT-adhar.json
gcloud config set project $PROJECT

adhar up -f config.yaml --env prod --dry-run
```

**Step 2: build the cluster and install the platform.**

```bash
adhar up -f config.yaml --env prod
```

```diagram
npb-gcp-sequence
```

The preflight runs first. It confirms the Compute Engine API answers for your project, then asks GCP which of the permissions this create needs the account holds. A missing permission stops the run and names the role that grants it. `--verbose` prints the passing checks:

```text
preflight ● credentials and API access: the Compute Engine API answered for
            project <project-id>
preflight ● IAM permissions for the create
```

Before creating anything, the provider then runs its own quota check against `CPUS`, `CPUS_ALL_REGIONS` and `SSD_TOTAL_GB` / `DISKS_TOTAL_GB`. A shortfall stops the run and names the metric, the shortfall and the fix.

> **Warning:** The quota check counts the **starting** nodes, not `maxWorkers`. A clean pass does not mean the autoscaler has room. Size the quotas yourself, as in [Quotas](#quotas).

The CLI then shows the same checklist as on every cloud, with `Cloud cluster` reading `adhar · gcp · asia-southeast1`. After the first nodes join, compute mode installs:

- the `cloud-provider-gcp` manifest
- the Persistent Disk CSI driver
- the `adhar-block` StorageClass (`pd-standard` under `disk_type: auto`, otherwise the nodes' disk type)
- the CSI startup-taint toleration
- `local-path-provisioner`, with the default node-local `adhar-local` StorageClass

The CLI ends with a panel of platform URLs and warns if TLS is still self-signed. **The packages keep installing after the CLI returns**, and the autoscaler adds workers while they do. `--apps-timeout` (default 45m on a cloud) only sets how long the CLI waits.

> **Note:** Without `--env`, `adhar up -f config.yaml` builds **one** cluster for every `isolation: namespace` environment, sized from the production-type environment, and creates the `dev`, `test` and `prod` namespaces on it. Each `isolation: cluster` environment gets its own cluster.

## Check it works

```bash
export KUBECONFIG=~/.adhar/clusters/adhar/kubeconfig     # or: kubectl config use-context adhar
kubectl get nodes                                        # all Ready
kubectl -n adhar-system get svc | grep -i gateway        # a public IP, not <pending>
gcloud compute firewall-rules list --project $PROJECT --format='value(name)' | grep health-checks
kubectl -n adhar-system get certificate adhar-cert       # READY True once DNS-01 completes
adhar get status                                         # platform + per-package health
```

## Sign in

Open `https://console.<defaultHost>`. Get the platform passwords:

```bash
adhar get secrets              # all platform credentials
adhar get secrets -p argocd    # one package
```

A cloud platform has **no test users** (`user1@noreply.com` exists only on Kind). Sign in to `https://keycloak.<defaultHost>/admin/` as `adhar-admin` (the **Keycloak (admin)** row of `adhar get secrets`), create your own user in the `adhar` realm and add it to the `platform-admin` group. Your username is your email address. The [DigitalOcean page](/docs/providers/digitalocean#sign-in) walks through it. For SSO, kubeconfig access and group-to-role mapping, see [Accessing the Platform](/docs/operations/accessing-the-platform).

## Scale, upgrade and tear down

Always pass `--file` to `adhar cluster` commands. The cluster is named `adhar` unless you passed `--name` to `adhar up`; `clusterConfig.name` is not the cluster name.

```bash
adhar cluster list --file config.yaml
```

### Scale

With autoscaling on in `config.yaml`, the worker count moves between `minWorkers` and `maxWorkers` by itself. To set a count by hand:

```bash
adhar cluster scale adhar --workers 6 --env prod -f config.yaml  # --env: the environment that built it
```

Raise `autoscaling.maxWorkers`, and the CPU quotas with it, before you turn on more of the catalogue.

### Upgrade

```bash
adhar upgrade --name prod --diff-only                              # show what would change
adhar upgrade --name prod --yes                                    # update foundation + stack
adhar cluster upgrade adhar --version 1.37.2 -p gcp -f config.yaml # Kubernetes itself
```

On a cloud the `AdharPlatform` resource is named after the environment you built (`prod` here). `adhar upgrade` looks for one named `adhar` unless you pass `--name`. Find the name with `kubectl -n adhar-system get adharplatform`.

### Tear down

```bash
adhar down -f config.yaml --env prod
adhar down -f config.yaml --env prod --keep-volumes             # keep the cluster's persistent disks
adhar down -f config.yaml --env prod --purge-orphaned-volumes   # also sweep unlabelled leftovers
```

`adhar down` shows what it will delete and asks you to type `yes` (skip with `--yes` or `--force`).

> **Warning:** `--env prod` removes the whole cluster. With `isolation: namespace`, `dev`, `test` and `prod` share the one cluster `adhar`, so tearing down any of them deletes all three. If you passed `--name` to `adhar up`, pass the same `--name` to `adhar down`.

| Resource | Removed by teardown |
|---|---|
| Instances, firewall rules, subnet, VPC | Yes |
| The forwarding rule, target pool and `k8s-*` firewall rules that the cloud-controller-manager created | Always. They hold no data, and the firewall rule keeps the VPC from being deleted |
| The API load balancer of a highly available control plane | Yes, after the instances and before the network |
| Persistent disks labelled with this cluster's install id (`adhar-cluster-id`) | Yes, once the instances are gone; `--keep-volumes` keeps them |
| Unattached `pvc-*` disks with no install id | Only with `--purge-orphaned-volumes`, because a disk may hold data worth keeping |

Teardown finds the cluster again from the project by network tag and naming pattern, so a missing local state file does not block it.

**Check** that nothing is still costing money:

```bash
gcloud compute instances list --project $PROJECT
gcloud compute forwarding-rules list --project $PROJECT
gcloud compute disks list --project $PROJECT --filter='-users:*'    # unattached disks
```

### Cost

While the cluster runs you pay for:

- node hours: `maxWorkers` is your spend ceiling as well as your quota ceiling
- the Gateway's forwarding rule and target pool
- each node's boot disk, plus one persistent disk per `adhar-block` volume

No Cloud NAT is created. GKE adds a cluster-management charge.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `SERVICE_DISABLED` on a compute call | An API is off | `gcloud services enable …`; turn on Service Usage from the console first |
| `AUTH_PERMISSION_DENIED` from `gcloud services list` | `roles/serviceusage.serviceUsageAdmin` is missing | Grant the role; this is not an API problem |
| Managed mode fails calling the Container API | `container.googleapis.com` is off | Turn it on |
| The run fails early naming the project | `projectId` is unset or a placeholder | Set it to your project ID |
| Fails at the CSI step or `configuring edge DNS (gcp)` reading the key | `serviceAccountKeyFile` is written with `~` | Use the full path |
| Fails at `configuring edge DNS (gcp)` | Application Default Credentials alone, or no provider-level `projectId` | Set `serviceAccountKeyFile` **and** `projectId` |
| The DNS-01 ClusterIssuer is rejected outright | The cert-manager `cloudDNS` solver requires a `project` field | Set `projectId` so the issuer is rendered with it |
| Create fails partway with `QUOTA_EXCEEDED` on disks | A fixed `pd-balanced` / `pd-ssd` against a 250 GB `SSD_TOTAL_GB` | Use `disk_type: auto`, or raise `SSD_TOTAL_GB` |
| GKE: preflight `✖ SSD quota for platform volumes` | GKE puts the platform's volumes on SSD, and the region's `SSD_TOTAL_GB` cannot hold them | Raise `SSD_TOTAL_GB` to the number the fix line names, or use `clusterMode: compute` |
| GKE: preflight `✖ IAM permissions for the create` | The service account lacks `roles/container.admin` | Grant the role the check names |
| The last worker of a first deployment fails while the regional quota looks fine | Project-wide `CPUS_ALL_REGIONS` (default 12) | Raise the project-wide limit, not only the regional one |
| Workers never finish joining | A firewall source range that does not match `subnet_cidr` drops node-to-node traffic | Set `subnet_cidr` to the range the nodes use |
| `LoadBalancer` Service stays `<pending>` | Health-check ranges or CCM permissions are missing, so the address is never written back | Confirm the `*-allow-health-checks` rule exists and the CCM pod is running |
| Order fails with `SERVFAIL looking up CAA` | `example.com` is delegated to nameservers holding no zone | Delegate only the platform subdomain |
| `useManagedK8s has been removed` / `clusterMode "gke" names a cloud service` | An old config spelling | `clusterMode: managed` |

## Next steps

- [Providers Overview](/docs/providers/overview): the shared model, storage classes and the comparison table
- [Accessing the Platform](/docs/operations/accessing-the-platform): SSO, kubeconfig and platform identity
- [Configuration](/docs/getting-started/configuration): the full config schema
- [Troubleshooting](/docs/reference/troubleshooting): autoscaler and volume failures
