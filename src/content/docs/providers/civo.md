---
title: "Civo"
section: "Cloud Providers"
order: 7
path: "/docs/providers/civo"
---

# Civo

Run Adhar on Civo, a low-cost cloud that suits dev and staging clusters. You create a token, check your quota, set up a Civo DNS zone, write one `config.yaml` and run `adhar up`. This page then shows how to check, scale, upgrade and tear the cluster down.

Civo differs from the other clouds in one way: **Civo's cloud-controller-manager (CCM) only works on Civo's own managed Kubernetes.** The CCM is what gives the platform a public load balancer. So Civo is the one cloud whose shipped config uses `clusterMode: managed`.

> **Note:** This provider is `status:in-progress`. It is built and passes config validation and `--dry-run`, but has not yet run end to end. Treat a first run as a bring-up exercise, and use [DigitalOcean](/docs/providers/digitalocean) as the reference for everything that is not Civo-specific.

## At a glance

| | |
|---|---|
| **Provider key** | `civo` |
| **Status** | `status:in-progress` |
| **Shipped mode** | `clusterMode: managed`: Civo k3s, built with Cilium |
| **Other modes** | `compute` = instances + kubeadm, host-network Gateway · `provided` = an existing cluster |
| **Credentials** | `CIVO_TOKEN` with `useEnvironment: true` (or `token` on the provider block) |
| **DNS / trusted TLS** | Civo DNS through external-dns; DNS-01 wildcard through a webhook solver when `dnsProvider: civo` |
| **Quota check** | At the start of the create, before anything exists: instances, CPU, RAM, disk, volumes, networks |
| **Default StorageClass** | `adhar-local` (node-local); block volumes only in `managed` mode |
| **Best for** | Low-cost dev and staging clusters |

## How it works

```diagram
dp-civo-topology
```

In the shipped **managed** mode, Civo builds the cluster for you. You get a k3s control plane (k3s is a small Kubernetes) that you never see as a machine, a pool of worker nodes, and Civo's own CCM and CSI driver.

Adhar asks Civo for the cluster with Cilium as its network plugin and without Civo's default marketplace apps. Those include Traefik, which would take ports and hostnames that the Cilium Gateway owns. Because Civo installed Cilium, the platform **does not** install its own over it. The Gateway Service gets a Civo load balancer, and external-dns publishes its address.

### Managed or compute

On plain instances there is no Civo cluster record. Without it, the Civo CCM cannot set nodes up, and the Civo CSI driver cannot work without the `providerID` the CCM sets. So compute mode installs **neither**, and serves the platform from the nodes themselves:

| | `managed` (shipped) | `compute` |
|---|---|---|
| Control plane | Run by Civo (k3s) | A `g3.large` instance you pay for |
| Way in | A Civo load balancer from Civo's CCM | Host-network Gateway: Envoy listens on :80/:443 on every node |
| DNS A records | The load balancer's IP | Every instance's public IP (round-robin) |
| Storage | `adhar-local` default + Civo volumes | `adhar-local` only |
| Node autoscaler | Not supported (Civo owns the pool; size it yourself) | Adds and removes instances |
| SSH to nodes | No | Yes |

In compute mode the platform sets up what a host-network Gateway needs:

- Cilium: `gateway-api-hostnetwork-enabled: "true"`, `NET_BIND_SERVICE` on `cilium-envoy`, and `--keep-cap-net-bind-service` on `cilium-envoy-starter`.
- The cluster firewall opens 80 and 443.
- external-dns publishes the instances' public IPs.
- CoreDNS points `*.<host>` at a helper Service listing the nodes' internal addresses, so pods reach `https://keycloak.<host>` without looping out through NAT.

The trade-off: one Envoy per node, with DNS round-robin. Losing a node removes one A record's worth of capacity until the next reconcile. A cloud load balancer would health-check instead.

## Before you start

You need:

| What | Check |
|---|---|
| A Civo account and API token | `civo apikey list` |
| Quota for the cluster at `maxWorkers` | The Civo dashboard quota page; `adhar up` checks the starting size too |
| A size that exists in your region **for your mode** | `civo size ls`; managed uses the `*.kube.*` / `*.k3s.*` rows |
| A domain and access to its registrar | You can add NS records |
| `adhar` ([Installation](/docs/getting-started/installation)), `kubectl`, `dig`, the `civo` CLI | `adhar version` |

### API token

Create a token in the Civo dashboard under **Settings → Profile → Security**. It must be able to create and delete instances or Kubernetes clusters, networks, firewalls, SSH keys, load balancers, volumes and DNS records.

```bash
export CIVO_TOKEN="…"
civo apikey list          # the token works
civo region ls            # LON1 / NYC1 / FRA1 / PHX1 …
```

Adhar reads `CIVO_TOKEN` only when the provider block says `useEnvironment: true`, as the shipped example does. Without that, and without an inline `token`, the run stops with `Civo token is required`.

In compute mode, Adhar also writes the token to the `kube-system/civo-api-access` Secret (API key, region, cluster id) for in-cluster parts that call Civo.

### Sizes

Managed mode uses a **different size family** (`g4s.kube.*`, `g3.k3s.*`, `g4m.kube.*`) from the instance list (`g3.*`). A `g3.*` size fails at create in managed mode.

The shipped `g4s.kube.large` is 4 vCPU / 8 GB with a 60 GB disk. The disk matters because `adhar-local` keeps platform volumes on the node's disk; the `g3.k3s.*` sizes have only 15 GB.

> **Warning:** Confirm the size and image for your region before the first run. A size that does not exist there fails at create time, *after* the network and firewall exist. The quota check cannot catch it: an unknown size adds nothing to the check.

### Quota

Civo accounts start with small limits, and the full platform is bigger than a default account. At the start of the create, `adhar up` reads your quota. If the cluster does not fit, it **stops before creating anything** and names each limit, for example `instances: need 4, 8 of 10 already in use`.

| Checked | Stops the run |
|---|---|
| Instances | yes |
| CPU cores | yes |
| RAM (MB) | yes |
| Disk (GB) | yes |
| Disk volumes (at least 3 free, for bootstrap) | yes |
| Networks (one per cluster) | yes |
| Load balancers | **no** |

- The check sizes the **starting** cluster. Leave room for `maxWorkers` yourself.
- If the load-balancer quota is used up, the Gateway Service stays `Pending` but the platform still comes up, so this check does not stop the run.
- A token that cannot read the quota logs a warning and carries on.

### DNS zone

Create the zone and read the nameservers Civo gives it:

```bash
civo domain create platform.example.com
civo domain list                          # shows the nameservers Civo assigns
```

At your registrar, in the `example.com` zone, add **NS records named `platform`** pointing at those nameservers. This **delegates** the subdomain to Civo. Leave `example.com` itself where it is.

> **Check:** `dig +short NS platform.example.com` shows Civo's nameservers, `dig +short NS example.com` still shows your registrar's, and `dig +noall +comment CAA example.com` says `status: NOERROR` (an empty answer is fine).

> **Warning:** Don't delegate the whole domain unless you also host `example.com` in Civo. Let's Encrypt reads CAA records up the tree, so issuing `*.platform.example.com` also asks about `example.com`. If `example.com` is delegated to nameservers holding no zone, the order fails with a message naming CAA.

You can skip DNS. The platform then runs self-signed, and `adhar up` says so in its closing summary. cert-manager issues a trusted certificate by itself once a usable zone exists.

### Certificates

cert-manager has no built-in Civo solver. With `dnsProvider: civo`, the cert-manager package adds:

- a webhook solver: `okteto/cert-manager-webhook-civo` 0.5.4 (image `okteto/civo-webhook:0.5.4`, pinned), registered as an aggregated APIService in `adhar-system`. Its secret-reader Role can read only the one `adhar-dns-provider` Secret.
- a `civo` branch of the `adhar-letsencrypt-dns` ClusterIssuer that uses it.

DNS-01 needs no public A record, so this works in both modes, and `*.<host>` gets a Let's Encrypt wildcard.

The solver is a **third-party part in the certificate path**. If that is not acceptable, host the platform zone somewhere cert-manager supports directly and point `dnsProvider` there; the cluster stays on Civo. Cloudflare is the lightest option: one API token with `Zone:Read` + `DNS:Edit`.

```yaml
globalSettings:
  dnsProvider: cloudflare      # certificates + DNS records; the cluster is still Civo
providers:
  civo:
    config:
      cloudflareApiToken: "…"  # or CLOUDFLARE_API_TOKEN in the environment
```

## Write config.yaml

Start from the shipped example `examples/civo-config.yaml` and change `defaultHost`, `email` and `region`. Here it is, shortened, with a comment on each important line. `test` is the same as `dev` except for its name.

```yaml
globalSettings:
  adharContext: adhar-mgmt              # kube-context prefix and Cilium cluster name
  defaultHost: platform.example.com     # YOUR Civo DNS zone; every URL ends in this
  defaultHttpPort: 80
  defaultHttpsPort: 443                 # behind a load balancer, so URLs need no port
  enableHAMode: true                    # extra copies of ArgoCD, redis and CNPG, plus PDBs
  email: admin@example.com              # your Let's Encrypt account email
  dnsProvider: civo                     # Civo DNS records + the DNS-01 webhook solver

providers:
  civo:
    type: civo                          # use the Civo provider
    region: LON1                        # see `civo region ls`
    primary: true                       # only Civo's Crossplane packages install
    useEnvironment: true                # REQUIRED for CIVO_TOKEN to be read
    # token: "…"                        # or inline; avoid in a committed file
    clusterMode: managed                # Civo k3s; `compute` = instances + kubeadm
    config:
      network_label: adhar-network      # compute: reuse the network with this label, or create it
      reuse_existing_network: true      # recorded; reuse is by label
      cidr: 10.7.0.0/16                 # recorded; not currently applied
      size: g4s.kube.large              # 4 vCPU / 8 GB / 60 GB: the managed size family
      disk_image: ubuntu-24.04          # recorded; compute mode boots Civo's ubuntu-jammy (22.04)
      default_node_count: 3             # recorded; nodeCount below decides
      tags: [adhar, adhar-mgmt]         # managed: tags on the Civo cluster

environmentTemplates:
  nonprod-defaults:                     # REQUIRED by validation; has no effect on this path
    clusterConfig:
      - { key: autoScale, value: "true" }
    coreServices:
      cilium:
        chart: { repoURL: https://helm.cilium.io/, name: cilium, version: 1.15.7 }

environments:                           # dev, test, prod: namespaces on ONE cluster
  dev:
    isolation: namespace                # the default; `cluster` = a cluster of its own
    type: non-production
    provider: civo                      # must match the provider block above
    template: nonprod-defaults
    clusterConfig:
      - { key: name,                    value: adhar-dev }
      - { key: controlPlaneMachineType, value: g3.large }        # COMPUTE MODE ONLY
      - { key: nodeSize,                value: g4s.kube.large }  # worker size; wins over config.size
      - { key: nodeCount,               value: "3" }             # workers at creation
    autoscaling: { enabled: true, minWorkers: 2, maxWorkers: 10 }   # acts in compute mode only
  # test: same as dev, with name adhar-test
  prod:
    isolation: namespace
    type: production                    # sizes the shared cluster
    provider: civo
    template: nonprod-defaults
    clusterConfig:
      - { key: name,                    value: adhar-prod }
      - { key: controlPlaneMachineType, value: g3.large }
      - { key: nodeSize,                value: g4s.kube.large }
      - { key: nodeCount,               value: "3" }
    autoscaling: { enabled: true, minWorkers: 3, maxWorkers: 10 }
```

### What the main fields mean

| Field | Meaning |
|---|---|
| `clusterMode` | `managed` (shipped), `compute` or `provided`. The old value `k3s` is **rejected** with a message naming `managed`. |
| `size` / `nodeSize` | Provider default and per-environment value; the environment value wins. It must come from the family your mode uses. |
| `controlPlaneMachineType` | Compute mode only; ignored under managed, where Civo runs the control plane. Use at least `g3.large` (4 vCPU / 8 GB), **never** `g3.medium`: etcd and the API server run out of RAM on a smaller control plane once Argo CD reconciles the full set. `adhar config validate` still warns about `g3.large`, because a control plane should have 32 GB; `g3.2xlarge` clears it. |
| `network_label` | Compute mode reuses the network with this label, or creates it. Accounts limit networks, so reuse helps. Clusters you mesh must share a network. |
| `nodeCount` | Workers at creation. (`default_node_count` is recorded but not used.) |
| `autoscaling` | Acts in compute mode only; a managed node pool is Civo's to size. |

### Use compute mode instead

Compute mode builds the cluster on plain Civo instances with kubeadm. Change one line:

```yaml
providers:
  civo:
    type: civo
    clusterMode: compute     # instances + kubeadm; host-network Gateway, no Civo CCM or CSI
```

Then `controlPlaneMachineType` takes effect, `nodeSize` must be an instance size, and the autoscaler acts. See [Managed or compute](#managed-or-compute) for what changes.

## Deploy

**Step 1: check the file.** This prints the resolved environment, provider, region, type and merged `clusterConfig`. It checks the **config** only: no token, quota or size check.

```bash
adhar up -f config.yaml --env dev --dry-run
```

**Step 2: build the cluster and install the platform.**

```bash
adhar up -f config.yaml --env dev
```

```diagram
npa-civo-sequence
```

The `Preflight` stage confirms the token works. The quota check runs next, before the network is created. The checklist then reads `Cloud cluster · adhar · civo · LON1` and continues through the same stages as every cloud. In managed mode the `Cilium & Gateway` stage finds Cilium already there and leaves it as Civo set it up.

In **compute mode**, the create instead builds a network, firewall, SSH key and instances, then runs `kubeadm init` and `join`. It installs no Civo CCM or CSI. It writes `kube-system/civo-api-access` and makes `adhar-local` the only, default StorageClass.

The packages keep installing after the CLI returns; that is expected. `--apps-timeout` (default 45m on a cloud) only sets how long the CLI waits.

## Check it works

```bash
kubectl config use-context adhar                         # merged into ~/.kube/config by adhar up
kubectl get nodes                                        # all Ready
kubectl -n kube-system get pods -l k8s-app=cilium        # Cilium agents Running
kubectl -n adhar-system get svc | grep -i gateway        # managed: a Civo load balancer address
dig +short console.platform.example.com                  # managed: the load balancer IP; compute: node IPs
kubectl get clusterissuer adhar-letsencrypt-dns          # READY True
kubectl -n adhar-system get pods | grep civo-dns-webhook # the DNS-01 solver
adhar get status
```

## Sign in

Get the platform passwords:

```bash
adhar get secrets
```

A cloud platform has **no test users**. Sign in to `https://keycloak.<defaultHost>/admin/` as `adhar-admin`, create your own user in the `adhar` realm and add it to the `platform-admin` group (see [DigitalOcean](/docs/providers/digitalocean#sign-in)). Then open `https://console.<defaultHost>`. Your username is your email.

The kubeconfig is at `~/.adhar/clusters/adhar/kubeconfig`, also merged into `~/.kube/config` as context `adhar`. Login, groups and roles are the same on every cloud; see [Accessing the Platform](/docs/operations/accessing-the-platform).

## Scale, upgrade and tear down

### Scale

The shipped shape is three `g4s.kube.large` workers. Memory and pod count run out before CPU.

- **Managed mode:** Civo owns the node pool. Resize it yourself; the Adhar autoscaler does not act.
- **Compute mode:** the autoscaler adds and removes instances between `minWorkers` and `maxWorkers` from `config.yaml`. To set a count by hand:

  ```bash
  adhar cluster scale adhar --workers 5 --env dev -f config.yaml
  ```

Too few workers shows up like this, in this order:

- Pods `Pending` with `Insufficient cpu`, `Insufficient memory` or `Too many pods`. In compute mode the autoscaler treats all three as a reason to add a worker.
- `RAM MB quota limit exceeded` from Civo, when the account (not the cluster) runs out.
- Full nodes. The eBPF observability agents are killed first (SystemOOM), and the node flips to `NotReady`.

### Upgrade

```bash
adhar upgrade --name dev --diff-only                                  # show what would change
adhar upgrade --name dev --yes                                        # update foundation + stack
adhar cluster upgrade adhar --version 1.37.2 -p civo -f config.yaml   # Kubernetes itself
```

The `AdharPlatform` resource is named after the environment you built. Find it with `kubectl -n adhar-system get adharplatform`.

### Tear down

```bash
adhar down -f config.yaml --env dev
adhar down -f config.yaml --env dev --purge-orphaned-volumes
```

`adhar down` shows what it will delete and asks you to type `yes` (skip with `--force`).

> **Warning:** `--env dev` removes the whole cluster. With `isolation: namespace`, `dev`, `test` and `prod` share the one cluster `adhar`, so tearing down any of them deletes all three. If you passed `--name` to `adhar up`, pass the same `--name` to `adhar down`.

| Created by | Resource | Removed by teardown |
|---|---|---|
| provider (compute) | instances, firewall, network, SSH key | yes |
| provider (managed) | the Civo Kubernetes cluster | yes, **after** the cleanups below |
| Civo CCM | one load balancer per `LoadBalancer` Service | yes |
| Civo CSI (managed) | volumes linked to the cluster | yes, no flag needed |
| CSI driver | unattached `pvc-*` volumes nobody claims | only with `--purge-orphaned-volumes` |
| anything | a volume attached elsewhere, or tagged for another cluster | never |

Teardown removes what the in-cluster controllers created **before** it deletes the cluster or network, because those resources are found through the cluster record. Volumes left behind count against your volume quota and can block the next create.

Load balancers are matched by **identity, not by name prefix**: the cluster's instance tag, an instance name or IP, its Civo cluster id, or a name exactly equal to the cluster's. A load balancer that belongs to a cluster with a similar name is never touched.

**Check** that nothing is still costing money:

```bash
civo kubernetes list
civo instance list
civo loadbalancer list
civo volume list
civo network list
```

### Cost

While the cluster runs you pay for nodes (in compute mode also the control-plane instance), volumes, and the load balancer Civo's CCM creates. What changes the bill most: `maxWorkers`, `nodeCount`, and running `adhar down` when you are done.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Managed create fails on the size | A `g3.*` instance size in managed mode | Use `g4s.kube.*` / `g3.k3s.*` / `g4m.kube.*` |
| Create fails after the network exists, on `invalid size` | The size or image does not exist in that region | `civo size ls` and `civo diskimage ls` **before** the run |
| `clusterMode "k3s" names a cloud service` | An old config spelling | `clusterMode: managed` |
| `CIVO_TOKEN environment variable is not set` / `Civo token is required` | Token not exported, or `useEnvironment: true` missing | Export `CIVO_TOKEN` and set `useEnvironment: true` |
| `adhar up` stops at the start, naming a limit | The quota check found a shortfall | Raise the limit, lower `nodeCount`, or pick a smaller size |
| Compute: nodes keep `…/uninitialized`, or no URL answers | An older build installed the Civo CCM, or ran without the host-network Gateway | Use a current build, or switch to `clusterMode: managed` |
| Compute control plane stops answering API and SSH mid-sync | A `g3.medium` (4 GB) control plane | `controlPlaneMachineType: g3.large` |
| Gateway Service stuck `Pending`, platform otherwise fine | Load-balancer quota used up (not a blocking check) | Free or raise the load-balancer quota |
| Create fails on `Requested volume would exceed volume count limit quota` | Unattached volumes left on the account | `civo volume list`; delete unattached `pvc-*` volumes, or `adhar down --purge-orphaned-volumes` |
| Browsers warn on every URL | `dnsProvider` is not `civo`/`cloudflare`, or the delegation is not live | Fix the zone; cert-manager retries by itself |

## Next steps

- [Providers Overview](/docs/providers/overview): the provider model, cluster modes and the comparison table
- [DigitalOcean](/docs/providers/digitalocean): the reference for everything not Civo-specific
- [Configuration](/docs/getting-started/configuration): the full config schema
- [Troubleshooting](/docs/reference/troubleshooting): symptom-to-section lookup
