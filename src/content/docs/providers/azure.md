---
title: "Azure"
section: "Cloud Providers"
order: 6
path: "/docs/providers/azure"
---

# Azure

Run Adhar on Azure, on Azure virtual machines. Use it when your team already works in Azure. You register resource providers, raise two vCPU quotas, pick a VM size you can launch, delegate an Azure DNS zone, create one service principal, write one `config.yaml` and run `adhar up`. This page then shows how to check, scale, upgrade and tear the cluster down.

On Azure, `adhar up` checks more before it starts than on any other cloud: the resource group, the in-cluster credential, resource-provider registration, VM-size availability and both vCPU limits. If a check fails, nothing is created.

## At a glance

| | |
|---|---|
| **Provider key** | `azure` |
| **Status** | `status:complete` |
| **Default model** | Azure VMs + kubeadm (`clusterMode: compute`; Canonical Ubuntu 22.04 LTS by default, containerd, Cilium from the bootstrap) |
| **Other modes** | `managed` = AKS (BYO CNI) · `provided` = an existing cluster |
| **Kubernetes** | `v1.37.0` unless pinned with `--kube-version` or `clusterConfig.kubeVersion` |
| **Credentials** | A service principal (`clientId` / `tenantId` / `clientSecretFile`), which compute mode always needs; `az login` is used only when no complete principal is set |
| **DNS / trusted TLS** | Azure DNS DNS-01 wildcard; needs `subscriptionId` + `dnsResourceGroup` |
| **Key quota** | Total Regional vCPUs **and** the VM family: 44 vCPU on each for the shipped config |
| **Default StorageClass** | `adhar-local` (node-local); `adhar-block` (StandardSSD) is installed but not default |
| **Best for** | Teams that already use Azure |

## How it works

```diagram
npb-azure-topology
```

A **resource group** is an Azure folder for related resources. Everything the cluster owns lives in **one resource group**:

- a VNet (private network) and subnet
- one network security group (firewall)
- for each node: a network card (NIC), a public IP and a VM with a 256 GiB OS disk

The Standard load balancer in front of the Gateway is created later, by `cloud-provider-azure` inside the cluster. Because everything sits in one group, Azure teardown is the simplest of the clouds.

### One principal, two jobs

A **service principal** is an Azure login for a program instead of a person.

```diagram
npb-azure-credentials
```

**`az login` can create a cluster, but it cannot run one.** The controllers inside the cluster (`cloud-provider-azure`, the Azure Disk CSI driver, external-dns and the cert-manager DNS-01 solver) cannot use your CLI session. Adhar builds their `azure.json` from the service-principal fields, so compute mode **requires** a principal. Without one, the preflight fails and names the `az ad sp create-for-rbac` command to run.

When `clientId`, `tenantId` and a client secret are all set, Adhar also builds the cluster with that principal, before it tries `az login`. So the principal needs:

| Role | Scope | For |
|---|---|---|
| Contributor | The cluster's resource group | Creating VMs, NICs and disks; the cloud-controller-manager creating the load balancer and public IPs |
| DNS Zone Contributor | The DNS zone | external-dns and DNS-01. Already covered by Contributor when the zone is in the same resource group, as in the example |

A principal limited to the zone alone is not enough. Provisioning fails, or the Gateway Service sits at `EXTERNAL-IP <pending>`, which looks like a network fault.

**Managed identity is for AKS only.** In compute mode Adhar gives the VMs no identity, so `useManagedIdentity: true` without a client secret fails the preflight.

## Before you start

| # | What | Fails as |
|---|---|---|
| 1 | The resource group named in `config.resourceGroup` exists, and a service principal has Contributor on it | Preflight `✖ resource group` / `✖ cloud-provider credential` |
| 2 | `Microsoft.Compute`, `Microsoft.Network` and `Microsoft.Storage` are registered | `MissingSubscriptionRegistration`, naming a namespace rather than the VM |
| 3 | vCPU quota for the cluster at **full** size, on both meters | Preflight `✖` |
| 4 | A VM size this subscription may launch in this region | `409 SkuNotAvailable … Capacity Restrictions` |
| 5 | A delegated Azure DNS zone for `defaultHost` | Self-signed certificates; the platform still runs |

`adhar up` checks 1–4 itself and creates nothing if one fails. Adhar creates a resource group only when `resourceGroup` is unset; it then makes `<cluster>-rg`.

You also need `adhar`, `kubectl`, `dig` and the `az` CLI on your PATH. The platform stack is built into the `adhar` binary, so `adhar up` works from any folder; there is no repository to clone. See [Installation](/docs/getting-started/installation). Then sign in:

```bash
az login
az account set --subscription <subscription-id>
```

### Resource providers

A **resource provider** is an Azure service your subscription must switch on before use. A new subscription has these off. Registering twice is harmless.

```bash
az provider register --namespace Microsoft.Compute
az provider register --namespace Microsoft.Network
az provider register --namespace Microsoft.Storage
```

**Check:** each prints `Registered`.

```bash
for ns in Microsoft.Compute Microsoft.Network Microsoft.Storage; do
  az provider show -n $ns --query registrationState -o tsv
done
```

### vCPU quota

Azure counts vCPU twice: **Total Regional vCPUs** and a per-family quota. For the `Standard_E4bds_v5` and `Standard_E8bds_v5` sizes the example uses, the family is `standardEBDSv5Family`. A create can fail on either, and a new subscription starts at 4 total regional vCPUs.

```bash
az vm list-usage --location centralindia -o table
```

Ask for enough for the cluster's **maximum**. The shipped config runs one `Standard_E4bds_v5` control plane (4 vCPU), up to four `Standard_E8bds_v5` workers (8 vCPU each) and the 8-vCPU models node: 4 + (4 × 8) + 8 = **44 vCPU** on both meters. When a quota is short, the preflight names the `maxWorkers` that would fit.

> **Note:** Don't size the quota for the starting node count. The cluster boots, the packages need more, the autoscaler asks, and the limit says no.

### VM size

"Supported in this region" and "available to your subscription" are different things. A size with a capacity restriction fails at the first VM with `409 SkuNotAvailable … Capacity Restrictions`.

```bash
az vm list-skus --location centralindia --size Standard_E4bds_v5 -o table
```

> **Check:** the `Restrictions` column reads `None`.

### DNS zone and service principal

1. Create the resource group and the zone, and read the zone's nameservers:

   ```bash
   az group create --name adhar-rg --location centralindia
   az network dns zone create --resource-group adhar-rg --name platform.example.com
   az network dns zone show --resource-group adhar-rg --name platform.example.com \
     --query nameServers --output tsv
   ```

2. At your registrar, add four NS records named `platform` in the `example.com` zone, with those values. This **delegates** the subdomain to Azure DNS. `example.com` itself stays where it is.

3. Create the platform's service principal with Contributor on that resource group. Keep its secret in a file only you can read:

   ```bash
   az ad sp create-for-rbac --name adhar-platform --role Contributor \
     --scopes /subscriptions/<subscription-id>/resourceGroups/adhar-rg
   mkdir -p ~/.adhar && install -m 600 /dev/null ~/.adhar/azure-client-secret
   $EDITOR ~/.adhar/azure-client-secret        # paste the "password" value
   ```

4. Note `appId` (your `clientId`) and `tenant` (your `tenantId`). If the DNS zone is in a different resource group, also give the principal `DNS Zone Contributor` on the zone.

**Check:**

```bash
dig +short NS platform.example.com      # the nameservers from above
dig +short NS example.com               # your registrar's, unchanged
dig +noall +comment CAA example.com     # status: NOERROR (an empty answer is correct)
```

> **Warning:** Delegate the subdomain, not the whole domain, unless you also host `example.com` in Azure DNS. Let's Encrypt reads CAA records up the tree, so issuing `*.platform.example.com` also asks about `example.com`. If `example.com` is delegated to nameservers holding no zone for it, the order fails with a message naming CAA, while every app still resolves.

You can skip DNS. The platform runs self-signed, and cert-manager issues a trusted certificate once the delegation is fixed.

## Write config.yaml

Start from the shipped example `examples/azure-config.yaml` and change `defaultHost`, `email`, the IDs and the region. Here it is, shortened, with a comment on each important line:

```yaml
globalSettings:
  adharContext: adhar-mgmt
  defaultHost: platform.example.com       # your delegated Azure DNS zone; every URL ends in this
  defaultHttpPort: 80
  defaultHttpsPort: 443                   # a real load balancer is in front, so URLs need no port
  enableHAMode: false                     # true: extra platform copies, and in compute mode
                                          # three control planes (see below)
  email: admin@example.com                # Let's Encrypt expiry notices
  dnsProvider: azure                      # Azure DNS for DNS records + DNS-01; `none` = self-signed

providers:
  azure:
    type: azure                           # use the Azure provider
    region: centralindia                  # the Azure region
    primary: true                         # only Azure's Crossplane packages install
    useAzureCLI: true                     # fallback only: the complete principal below wins
    clientId: <client-id>                 # the platform principal (builds the cluster + runs in it)
    tenantId: <tenant-id>
    clientSecretFile: /home/you/.adhar/azure-client-secret   # full path; never the secret itself
    clusterMode: compute                  # VMs + kubeadm; `managed` = AKS; `provided` = existing
    config:
      subscriptionId: <subscription-id>
      resourceGroup: adhar-rg             # where the cluster lives (here: with its zone); must exist
      dnsResourceGroup: adhar-rg          # the group holding the DNS zone
      vnetCidr: 10.30.0.0/16              # private network range; must not overlap the pod range
      subnetCidr: 10.30.1.0/24
      controlPlaneMachineType: Standard_E4bds_v5   # 4 vCPU / 32 GiB (the default)
      workerMachineType: Standard_E8bds_v5         # 8 vCPU / 64 GiB (the default)
      diskSizeGb: 256                     # OS disk size of every VM
      diskType: Premium_LRS               # OS disk type of every VM

environmentTemplates:                   # what every environment of a kind shares
  non-production:
    type: non-production
    provider: azure                     # must match the provider block above
    isolation: namespace                # the default; `cluster` = a cluster of its own
    clusterConfig:
      - { key: nodeCount, value: "2" }  # workers at creation
    autoscaling: { enabled: true, minWorkers: 2, maxWorkers: 4 }  # maxWorkers = spend and quota ceiling
  production:
    type: production                    # sizes the shared cluster when no --env is given
    provider: azure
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
| `config.controlPlaneMachineType`, `config.workerMachineType` | The size of each role, set once for the whole cluster. The defaults are `Standard_E4bds_v5` and `Standard_E8bds_v5`. An environment's `clusterConfig.machineType` overrides the worker size. `config.vmSize` is the older single size: it sizes every VM that nothing more specific sizes. |
| `config.diskSizeGb`, `config.diskType` | Azure reads disk settings from the provider `config:` block only. A `diskSizeGb` in an environment's `clusterConfig` is recorded but never reaches a disk. |
| `config:` keys | Matched ignoring case and separators. |
| `clusterMode` | `compute`, `managed` or `provided`. `clusterMode: aks` and `useManagedK8s: true` are **rejected** with a message naming `managed`. |
| `clientSecretFile` | Write a **full path**. A leading `~` is not expanded. |

The client secret is looked up in this order, first match wins:

| # | Source | Note |
|---|---|---|
| 1 | `clientSecret` inline in the config | Avoid: the file gets committed |
| 2 | `clientSecretFile` in the config | **Preferred.** It wins over the environment on purpose |
| 3 | `AZURE_CLIENT_SECRET` | From your shell |
| 4 | `AZURE_CLIENT_SECRET_FILE` | From your shell, as a fallback |

The file wins because a stale or cut-off `AZURE_CLIENT_SECRET` looks exactly like a correct one and fails with `AADSTS7000215` ("invalid client secret"). When both are present, Adhar uses the file and says so.

### Node sizing

| Node | Size | Why |
|---|---|---|
| Control plane | 4 vCPU / 32 GiB (`Standard_E4bds_v5`) | The platform has many CRDs, which makes a smaller API server unstable: with 2 vCPU the controllers lose leader election. Several platform DaemonSets and `adhar-controller-manager` also run on the control plane. |
| Workers | 8 vCPU / 64 GiB (`Standard_E8bds_v5`), at least two | With one worker, evictions and drains have nowhere to go. The kubeadm path raises kubelet `maxPods` to 250 so pod count is not the first limit. |
| OS disk | 256 GiB Premium SSD | The image cache and every node-local volume share this disk. Too small, and the node gets a `disk-pressure:NoSchedule` taint. `StandardSSD_LRS` is cheaper, but its speed limit shows up as etcd delays. |

### Storage

The default StorageClass is `adhar-local`: folders under `/opt/adhar-local-path` on the node, with no attach limit.

Azure data disks are the alternative, and Azure limits data disks per VM: **4 on a `Standard_E2bds_v5`, 8 on an `E4bds_v5`, 16 only from 8 vCPU up**. The enabled packages ask for roughly 90 volumes, far more than a small cluster has slots. Pods then stay `Pending` with CPU to spare:

```text
0/5 nodes are available: 1 node(s) had untolerated taint(s),
                         4 node(s) exceed max volume count.
```

A node-local volume does **not** survive losing its node. Data is kept safe by CNPG replication plus backups to object storage. To use a data disk for one claim, set `storageClassName: adhar-block`.

### Highly available control plane

`status:in-progress`

A compute-mode cluster has one control plane by default. With `enableHAMode: true` it asks for **three**, with stacked etcd, behind an Azure Standard Load Balancer named `<cluster>-api-lb` on the public IP `<cluster>-api-pip`. This path is built but has not yet run end to end.

- Every control plane is a `controlPlaneMachineType` VM and counts against both vCPU quotas.
- To keep one control plane with `enableHAMode: true`, add `- { key: controlPlaneReplicas, value: "1" }` to the environment's `clusterConfig`.
- A cluster built with one control plane cannot become highly available in place. If you turn `enableHAMode` on for such a cluster, set `controlPlaneReplicas` to `"1"`, or build a new cluster.
- AKS ignores this setting: Azure runs that control plane.

### Use managed AKS instead

`status:complete`

AKS is Azure's managed Kubernetes. Azure runs the control plane, and every Adhar command works the same way. Change one line:

```yaml
providers:
  azure:
    type: azure
    clusterMode: managed     # AKS instead of VMs + kubeadm
```

Managed mode creates the resource group (or uses the one you set), then:

- an AKS cluster with `networkPlugin: none`. This is BYO CNI, so the bootstrap installs Cilium as elsewhere
- a system-assigned identity
- one agent pool per node group. The first is the System pool. Names are cut to AKS's 12 lowercase letters and digits

The kubeconfig is the cluster-admin credential AKS issues. Adhar asks for no paid AKS tier, so the cluster uses AKS's default tier; check current AKS pricing before you rely on it.

What differs from compute mode:

- **One more resource provider.** Register `Microsoft.ContainerService` (`az provider register --namespace Microsoft.ContainerService`). The preflight checks it.
- **No service principal is needed inside the cluster.** Azure assigns the cluster its own identity.
- **Scaling is by hand.** Resize an agent pool with `adhar cluster scale`. The Adhar autoscaler does not act on a managed pool.
- **Disks go with the cluster.** AKS keeps a cluster's disks in its node resource group, and Azure deletes that group together with the cluster. So `adhar down --keep-volumes` is refused on AKS before anything is deleted.

Node-local `adhar-local` is the default StorageClass here too.

## Deploy

**Step 1: check the file.** `--dry-run` prints the environment, provider, region, type and merged `clusterConfig`. It creates nothing and **checks no permissions, quota or DNS**. Use it to catch mistakes in the file before the preflight.

```bash
adhar up -f config.yaml --env dev --dry-run
```

**Step 2: build the cluster and install the platform.**

```bash
adhar up -f config.yaml --env dev
```

```diagram
npb-azure-sequence
```

The preflight runs first. Any `✖` stops the run before anything is created. `--verbose` prints the passing checks too:

```text
preflight ● resource group adhar-rg: exists and is readable
preflight ● cloud-provider credential: service principal configured
preflight ● resource provider Microsoft.Compute: Registered
preflight ● resource provider Microsoft.Network: Registered
preflight ● resource provider Microsoft.Storage: Registered
preflight ● VM size Standard_E4bds_v5: available to this subscription in
            centralindia, 4 vCPU each
preflight ● vCPU quota (Total Regional vCPUs): limit 64, cluster needs 44
            at full size
```

The preflight checks both meters: the regional total and the VM family.

Then the CLI shows the same checklist as on every cloud, with `Cloud cluster` reading `adhar · azure · centralindia`. After the first nodes join, compute mode installs:

- `cloud-provider-azure`, which reads `kube-system/azure-cloud-provider`, and `/etc/kubernetes/azure.json` on the control plane
- the Azure Disk CSI driver
- the `adhar-block` StorageClass
- `adhar-local` as the default StorageClass

The CLI ends with a panel of platform URLs and warns if TLS is still self-signed. **The packages keep installing after the CLI returns**, and the autoscaler adds workers while they do. `--apps-timeout` (default 45m on a cloud) only sets how long the CLI waits.

> **Note:** Without `--env`, `adhar up -f config.yaml` builds **one** cluster for every `isolation: namespace` environment, sized from the production-type environment (`prod`, which starts at 5 workers), and creates the `dev`, `test` and `prod` namespaces on it. Each `isolation: cluster` environment gets its own cluster.

## Check it works

```bash
export KUBECONFIG=~/.adhar/clusters/adhar/kubeconfig     # or: kubectl config use-context adhar
kubectl get nodes                                        # all Ready
kubectl -n adhar-system get svc | grep -i gateway        # EXTERNAL-IP is an address, not <pending>
kubectl get storageclass                                 # adhar-local (default), adhar-block
kubectl -n adhar-system get certificate adhar-cert       # READY True once DNS-01 completes
adhar get status                                         # platform + per-package health
```

`EXTERNAL-IP <pending>` here is a credential fault, not a network one: the principal cannot create load balancers. See [One principal, two jobs](#one-principal-two-jobs).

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
adhar cluster scale adhar --workers 4 --env dev -f config.yaml   # --env: the environment that built it
```

Raise `autoscaling.maxWorkers`, and both vCPU quotas with it, before you turn on more of the catalogue.

After you resize a VM, the CSI driver keeps the old attach limit until that node's `csi-azuredisk-node` pod restarts.

### Upgrade

```bash
adhar upgrade --name dev --diff-only                                 # show what would change
adhar upgrade --name dev --yes                                       # update foundation + stack
adhar cluster upgrade adhar --version 1.37.2 -p azure -f config.yaml # Kubernetes itself
```

On a cloud the `AdharPlatform` resource is named after the environment you built (`dev` here). `adhar upgrade` looks for one named `adhar` unless you pass `--name`. Find the name with `kubectl -n adhar-system get adharplatform`.

### Tear down

```bash
adhar down -f config.yaml --env dev
adhar down -f config.yaml --env dev --keep-volumes             # keep the cluster's disks (compute mode)
adhar down -f config.yaml --env dev --purge-orphaned-volumes   # also sweep unmarked leftovers
```

`adhar down` shows what it will delete and asks you to type `yes` (skip with `--yes` or `--force`).

> **Warning:** `--env dev` removes the whole cluster. With `isolation: namespace`, `dev`, `test` and `prod` share the one cluster `adhar`, so tearing down any of them deletes all three. If you passed `--name` to `adhar up`, pass the same `--name` to `adhar down`.

| Case | What happens |
|---|---|
| The group has the tag `managedBy=adhar-platform` | The whole group is deleted, once the cluster's `adhar-block` disks in it are dealt with: they are found by the cluster's install id (the `adhar-cluster-id` tag) and deleted, or kept with `--keep-volumes` |
| AKS (`clusterMode: managed`) | Azure deletes the cluster's node resource group, with every disk in it, together with the cluster |
| A highly available control plane | The API load balancer `<cluster>-api-lb` and its public IP are removed with the other load balancers and addresses |
| The group was **not** created by Adhar (as in the example, which reuses the DNS group) | The group stays; this cluster's VMs, NICs, load balancers, public IPs, disks, NSGs and VNet are deleted one by one |
| No local state for the cluster | Adhar finds the cluster again from Azure: VMs tagged `managedBy=adhar-platform` that carry the cluster's name |
| `pvc-*` disks outside the group | Only with `--purge-orphaned-volumes`, and only in the cluster's own location |

An attached disk is never deleted, whatever flags you pass.

**Check** that nothing is still costing money:

```bash
az resource list --resource-group adhar-rg -o table      # only the DNS zone should remain
az disk list --query "[?diskState=='Unattached'].name" -o tsv
```

### Cost

While the cluster runs you pay for:

- VM hours: `maxWorkers` is your spend ceiling as well as your quota ceiling
- the Standard load balancer `cloud-provider-azure` creates for the Gateway
- a public IP per node
- 256 GiB of Premium SSD per node, which costs more per GiB than StandardSSD

Node-local volumes add nothing beyond that OS disk.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `MissingSubscriptionRegistration` naming a namespace | A resource provider is not registered | `az provider register --namespace <namespace>` |
| Preflight `✖` on vCPU | The quota is sized for the starting node count, or only one meter was raised | Raise both the regional total and the family quota to cover `maxWorkers` |
| `409 SkuNotAvailable … Capacity Restrictions` | The size is supported in the region but not available to this subscription | Choose from `az vm list-skus` entries with no restrictions |
| Preflight `✖ cloud-provider credential` | No service principal, or `useManagedIdentity` in compute mode | Set `clientId`, `tenantId` and `clientSecretFile` |
| Gateway Service stuck at `EXTERNAL-IP <pending>` | The principal cannot create load balancers (for example, it is limited to the DNS zone) | Give it Contributor on the cluster's resource group |
| `AADSTS7000215` invalid client secret | A stale or cut-off `AZURE_CLIENT_SECRET` | Use `clientSecretFile`; it wins over the environment |
| API server slow; controllers crash on lease renewal | A 2-vCPU control plane | Set `config.controlPlaneMachineType` to a 4-vCPU, 32 GiB size (`Standard_E4bds_v5`) |
| Pods `Pending` with `exceed max volume count` while CPU is idle | The per-VM data-disk limit | Use `adhar-local`, add workers, or choose a larger size |
| After resizing a VM the attach limit does not change | The CSI driver reads it at startup | Delete that node's `csi-azuredisk-node` pod |
| Node tainted `disk-pressure` soon after boot | The OS disk is too small for the image cache plus node-local volumes | `config.diskSizeGb: 256` |
| Order fails with `SERVFAIL looking up CAA` | `example.com` is delegated to nameservers holding no zone | Delegate only the platform subdomain |
| external-dns writes nothing | `subscriptionId` / `dnsResourceGroup` missing, or the principal has no access to the zone | Set both keys and grant DNS Zone Contributor on the zone |

## Next steps

- [Providers Overview](/docs/providers/overview): the shared model, storage classes and the comparison table
- [Accessing the Platform](/docs/operations/accessing-the-platform): SSO, kubeconfig and platform identity
- [Configuration](/docs/getting-started/configuration): the full config schema
- [Troubleshooting](/docs/reference/troubleshooting): autoscaler and volume failures
