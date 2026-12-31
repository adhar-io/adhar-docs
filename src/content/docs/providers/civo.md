---
title: "Civo"
section: "Cloud Providers"
order: 7
path: "/docs/providers/civo"
---

# Civo

Run Adhar on Civo, a low-cost cloud that suits dev and staging clusters. You create a token, check your quota, set up a Civo DNS zone, write one `config.yaml` and run `adhar up`. This page then shows how to check, scale, upgrade and tear the cluster down.

Civo differs from the other clouds in two ways:

- **There is no cloud load balancer in front of the platform.** Civo's cloud-controller-manager (CCM) only works on Civo's own managed Kubernetes. So on Civo the Gateway listens on ports 80 and 443 on every node, and DNS points at the nodes.
- **Civo's managed Kubernetes (k3s) cannot run the platform.** `adhar up` refuses `clusterMode: managed` on Civo before anything is created. See [Why managed k3s is refused](#why-managed-k3s-is-refused).

Use [DigitalOcean](/docs/providers/digitalocean) as the reference for everything that is not Civo-specific.

## At a glance

| | |
|---|---|
| **Provider key** | `civo` |
| **Status** | `status:complete` in compute mode · `status:blocked` for managed k3s |
| **Shipped mode** | `clusterMode: compute`: Civo instances + kubeadm, host-network Gateway |
| **Other modes** | `provided` = an existing cluster · `managed` (Civo k3s) is refused by the preflight |
| **Credentials** | `CIVO_TOKEN` with `useEnvironment: true` (or `token` on the provider block) |
| **DNS / trusted TLS** | Civo DNS through external-dns; DNS-01 wildcard through a webhook solver when `dnsProvider: civo` |
| **Quota check** | In the preflight, before anything exists: cores, RAM and disk, counted at `maxWorkers` |
| **Default StorageClass** | `adhar-local` (node-local). It is the only one: compute mode has no block volumes |
| **Best for** | Low-cost dev and staging clusters |

## How it works

```diagram
dp-civo-topology
```

Adhar creates a Civo network, a firewall, an SSH key and plain instances. It then builds the cluster on them with kubeadm, the same way as on every other cloud: one control-plane instance and the workers you asked for.

The difference is what Adhar leaves out. Plain instances have no Civo cluster record. Without it, the Civo CCM cannot set nodes up, and the Civo CSI driver cannot work without the `providerID` that the CCM sets. So compute mode installs **neither**:

| | Civo compute mode | Most other clouds |
|---|---|---|
| Way in | Host-network Gateway: Envoy listens on :80/:443 on every node | A cloud load balancer from the CCM |
| DNS A records | Every instance's public IP (round-robin) | The load balancer's IP |
| Storage | `adhar-local` only (the node's own disk) | `adhar-local` default + `adhar-block` cloud volumes |
| Node autoscaler | Adds and removes instances | Adds and removes instances |

The platform sets up what a host-network Gateway needs:

- Cilium: `gateway-api-hostnetwork-enabled: "true"`, `NET_BIND_SERVICE` on `cilium-envoy`, and `--keep-cap-net-bind-service` on `cilium-envoy-starter`.
- The cluster firewall opens 22, 6443, 80 and 443 to the internet and nothing else. The NodePort range stays closed.
- external-dns publishes the instances' public IPs. The list follows the node set: after the autoscaler or `adhar cluster scale` changes the workers, the addresses are recorded again.
- CoreDNS points `*.<host>` at a helper Service listing the nodes' internal addresses, so pods reach `https://keycloak.<host>` without looping out through NAT.

The trade-off: one Envoy per node, with DNS round-robin. Losing a node removes one A record's worth of capacity until the next scale rewrites the list. A cloud load balancer would health-check instead.

### Why managed k3s is refused

`status:blocked`

In managed mode Civo hosts the k3s control plane for you, off the cluster. You cannot choose its size, and it has a fixed memory ceiling of about 1.6 GB. The platform installs a few hundred CRDs (custom resource types), and that control plane runs out of memory after about 60 of them. It then stops answering and does not recover, while Civo still reports the cluster as active.

Nothing in your config can change this, so the preflight stops the run before anything is billed:

```text
✖ Civo control plane: managed Civo hosts the k3s server off the cluster with a fixed
  memory ceiling (~1.6 GB); it dies permanently after ~60 of the platform's CRDs
```

Use `clusterMode: compute`. The old value `k3s` is rejected too, with a message naming the new spelling.

## Before you start

You need:

| What | Check |
|---|---|
| A Civo account and API token | `civo apikey list` |
| Quota for the cluster at `maxWorkers` | The Civo dashboard quota page; the preflight checks it too |
| An **instance** size that exists in your region | `civo size ls`; compute mode uses the `g3.*` rows, not the `*.kube.*` ones |
| A domain and access to its registrar | You can add NS records |
| `adhar` ([Installation](/docs/getting-started/installation)), `kubectl`, `dig`, the `civo` CLI | `adhar version` |

### API token

Create a token in the Civo dashboard under **Settings → Profile → Security**. It must be able to create and delete instances, networks, firewalls, SSH keys, load balancers and DNS records.

```bash
export CIVO_TOKEN="…"
civo apikey list          # the token works
civo region ls            # LON1 / NYC1 / FRA1 / PHX1 …
```

The shipped example sets `useEnvironment: true`, which reads `CIVO_TOKEN` (or `CIVO_API_KEY`) from the shell. With no token in the file and none in the shell, the run stops with `Civo token is required`.

Compute mode writes no Civo credential into the cluster for a CCM or CSI driver, because neither runs there. The token is used in the cluster only for DNS: external-dns and the certificate solver read it from the `adhar-dns-provider` Secret.

### Sizes

Compute mode takes **instance sizes** (`g3.*`). The `*.kube.*` sizes belong to Civo's managed pools, and the preflight refuses one in compute mode.

The shipped size for both roles is `g3.2xlarge`: 8 vCPU, 32 GB of memory and a 200 GB disk. The disk matters because `adhar-local` keeps every platform volume on the node's own disk.

> **Warning:** Before the first run, confirm the size and image for your region with `civo size ls`. Sizes and image names differ per region.

### Quota

Civo accounts start with small limits, and the full platform is bigger than a default account allows. The preflight reads your quota. If the cluster does not fit, it **stops before creating anything** and names each limit.

| Checked | Counted at | Stops the run |
|---|---|---|
| CPU cores | `maxWorkers` | yes |
| RAM | `maxWorkers` | yes |
| Disk (every node's root disk counts) | `maxWorkers` | yes |
| Instances, networks | the starting size, at the start of the create | yes |
| Load balancers | only for a [highly available control plane](#highly-available-control-plane) | yes, in that case |

- **Disk is usually the first limit you reach.** A `g3.2xlarge` has a 200 GB root disk, and every node's disk counts. The shipped example, with three control planes and `maxWorkers: 3`, needs 1200 GB. With one control plane (`controlPlaneReplicas` set to `"1"`) it needs 800 GB. A higher `maxWorkers` adds 200 GB for each worker. When a quota is short, the fix line names the `maxWorkers` that would fit.
- If the token cannot read the quota, the preflight logs a warning and carries on.
- A quota raise is a support request at Civo, not an instant change.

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

DNS-01 needs no public A record, so this works without a load balancer, and `*.<host>` gets a Let's Encrypt wildcard.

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

Start from the shipped example `examples/civo-config.yaml` and change `defaultHost`, `email` and `region`. Here it is, shortened, with a comment on each important line. `test` and `prod` are the same as `dev` except for their name and `type`.

```yaml
globalSettings:
  adharContext: adhar-mgmt              # kube-context prefix and Cilium cluster name
  defaultHost: platform.example.com     # YOUR Civo DNS zone; every URL ends in this
  defaultHttpPort: 80
  defaultHttpsPort: 443                 # served from the nodes, so URLs need no port
  enableHAMode: true                    # extra copies of ArgoCD, redis and CNPG, plus PDBs;
                                        # in compute mode also three control planes (see below)
  email: admin@example.com              # your Let's Encrypt account email
  dnsProvider: civo                     # Civo DNS records + the DNS-01 webhook solver

providers:
  civo:
    type: civo                          # use the Civo provider
    region: LON1                        # see `civo region ls`
    primary: true                       # only Civo's Crossplane packages install
    useEnvironment: true                # read the token from CIVO_TOKEN
    # token: "…"                        # or inline; avoid in a committed file
    clusterMode: compute                # instances + kubeadm; `managed` is refused on Civo
    config:
      network_label: adhar-network      # reuse the network with this label, or create it
      controlPlaneMachineType: g3.2xlarge   # 8 vCPU / 32 GB; an INSTANCE size
      workerMachineType: g3.2xlarge         # 8 vCPU / 32 GB
      # image: ubuntu-jammy             # the instance image (this is the default)
      tags: [adhar, adhar-mgmt]         # on every instance

environmentTemplates:                   # what every environment of a kind shares
  non-production:
    type: non-production
    provider: civo                      # must match the provider block above
    isolation: namespace                # the default; `cluster` = a cluster of its own
    clusterConfig:
      - { key: nodeCount, value: "3" }  # workers at creation
    autoscaling: { enabled: true, minWorkers: 2, maxWorkers: 3 }  # maxWorkers = spend and quota ceiling
  production:
    type: production                    # sizes the shared cluster when no --env is given
    provider: civo
    isolation: namespace
    clusterConfig:
      - { key: nodeCount, value: "3" }
    autoscaling: { enabled: true, minWorkers: 2, maxWorkers: 3 }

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
| `clusterMode` | `compute` (shipped and the default) or `provided`. `managed` is refused by the preflight. The old value `k3s` is **rejected** with a message naming the new spelling. |
| `controlPlaneMachineType` | The control-plane instance size. The default is `g3.2xlarge`. A control plane needs at least 4 vCPU and 8 GB, and should have 32 GB. One below that minimum starts and then stops answering once Argo CD syncs the full set. |
| `workerMachineType` | The worker instance size. The default is `g3.2xlarge`. An environment's `nodeSize` in `clusterConfig` wins over it. |
| `network_label` | Reuses the network with this label, or creates it. Accounts limit networks, so reuse helps. `network_id` names an existing network instead. |
| `nodeCount` | Workers at creation. |
| `autoscaling` | The worker range. `maxWorkers` is the spend ceiling, and your quota must hold it. |
| `firewall_rules` | Optional extra rules on the cluster firewall, each with `protocol`, `start_port` and `cidr`. |

The preflight warns about any key it does not act on, such as `disk_image`, `ssh_key_ids` and `reuse_existing_network`, instead of dropping it silently.

### Highly available control plane

`status:complete`

The shipped example sets `enableHAMode: true`. In compute mode that also asks for **three** control-plane instances with stacked etcd, behind a Civo load balancer named `adhar-<cluster>-api` that forwards port 6443.

- The three control planes and the load balancer count against your quota. The preflight stops the run if the account has no load balancer left.
- To keep **one** control plane, add `- { key: controlPlaneReplicas, value: "1" }` to the environment's `clusterConfig`. No load balancer is created then.
- A cluster built with one control plane cannot become highly available in place. Build a new cluster.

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

The `Preflight` stage confirms the token works, that the region offers instances, that the sizes exist in the instance family, and that your quota holds the cluster at `maxWorkers`. Any `✖` stops the run before anything is created. The checklist then reads `Cloud cluster · adhar · civo · LON1` and continues through the same stages as every cloud.

The create builds a network, firewall, SSH key and instances, then runs `kubeadm init` and `join`. It installs no Civo CCM or CSI, and makes `adhar-local` the only StorageClass, and the default. The `Cilium & Gateway` stage then sets the Gateway up on the host network.

With the production package set, a full run takes about 20 minutes to reach a ready platform.

The packages keep installing after the CLI returns; that is expected. `--apps-timeout` (default 45m on a cloud) only sets how long the CLI waits.

## Check it works

```bash
kubectl config use-context adhar                         # merged into ~/.kube/config by adhar up
kubectl get nodes                                        # all Ready
kubectl -n kube-system get pods -l k8s-app=cilium        # Cilium agents Running
dig +short console.platform.example.com                  # the nodes' public IPs
kubectl get storageclass                                 # adhar-local (default)
kubectl get clusterissuer adhar-letsencrypt-dns          # READY True
kubectl -n adhar-system get pods | grep civo-dns-webhook # the DNS-01 solver
adhar get status
```

## Sign in

Get the platform passwords:

```bash
adhar get secrets
```

A cloud platform has **no test users**. Sign in to `https://keycloak.<defaultHost>/admin/` as `adhar-admin`, create your own user in the `adhar` realm and add it to the `platform-admin` group (see [DigitalOcean](/docs/providers/digitalocean#sign-in)). Then open `https://console.<defaultHost>`. Your username is your email address.

The kubeconfig is at `~/.adhar/clusters/adhar/kubeconfig`, also merged into `~/.kube/config` as context `adhar`. Login, groups and roles are the same on every cloud; see [Accessing the Platform](/docs/operations/accessing-the-platform).

## Scale, upgrade and tear down

### Scale

The shipped shape is three `g3.2xlarge` control planes and three `g3.2xlarge` workers. The autoscaler adds and removes instances between `minWorkers` and `maxWorkers` from `config.yaml`. To set a count by hand:

```bash
adhar cluster scale adhar --workers 3 --env dev -f config.yaml
```

After any scale, the DNS records are rewritten so they list the current nodes.

Too few workers shows up like this, in this order:

- Pods `Pending` with `Insufficient cpu`, `Insufficient memory` or `Too many pods`. The autoscaler treats all three as a reason to add a worker.
- A quota error from Civo, when the account (not the cluster) runs out. Disk is usually the first limit.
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

`adhar down` shows what it will delete and asks you to type `yes` (skip with `--yes` or `--force`).

> **Warning:** `--env dev` removes the whole cluster. With `isolation: namespace`, `dev`, `test` and `prod` share the one cluster `adhar`, so tearing down any of them deletes all three. If you passed `--name` to `adhar up`, pass the same `--name` to `adhar down`.

| Created by | Resource | Removed by teardown |
|---|---|---|
| provider | instances, firewall, network, SSH key | yes |
| provider (highly available control plane) | the API load balancer `adhar-<cluster>-api` | yes, found by its exact name |
| an earlier cluster | unattached `pvc-*` volumes nobody claims | only with `--purge-orphaned-volumes` |
| anything | a volume attached elsewhere, or tagged for another cluster | never |

A compute cluster makes no Civo volumes of its own, so there are none to delete. Load balancers are removed **before** the network, because a load balancer holds a reference to it.

Load balancers are matched by **identity, not by name prefix**: the cluster's instance tag, an instance name or IP, or the exact name `adhar-<cluster>-api`. A load balancer that belongs to a cluster with a similar name is never touched.

**Check** that nothing is still costing money:

```bash
civo instance list
civo loadbalancer list
civo volume list
civo network list
```

### Cost

While the cluster runs, you pay for the control-plane and worker instances. A highly available control plane adds two more instances and one load balancer. Civo publishes no price API, so `adhar cost` reads OpenCost. What changes the bill most: `maxWorkers`, `nodeCount`, and running `adhar down` when you are done.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Preflight `✖ Civo control plane` | `clusterMode: managed`, which Civo's hosted control plane cannot carry | `clusterMode: compute` |
| Preflight fails on the size | A `*.kube.*` size in compute mode, or a size the region does not offer | Use a `g3.*` instance size from `civo size ls` |
| `clusterMode "k3s" names a cloud service` | An old config spelling | `clusterMode: compute` |
| `CIVO_TOKEN environment variable is not set` / `Civo token is required` | Token not exported | Export `CIVO_TOKEN` in the shell that runs `adhar up` |
| Preflight `✖` naming cores, RAM or disk | The quota does not hold the cluster at `maxWorkers` | Lower `maxWorkers` to the number the fix line names, or ask Civo for a raise |
| Preflight `✖ Civo load-balancer quota` | `enableHAMode: true` asks for three control planes behind a load balancer, and none is left | Free a load balancer, or set `controlPlaneReplicas` to `"1"` |
| Nodes keep `…/uninitialized`, or no URL answers | An older build installed the Civo CCM, or ran without the host-network Gateway | Use a current build and run `adhar up` again |
| Control plane stops answering API and SSH mid-sync | A control plane smaller than 4 vCPU / 8 GB | `controlPlaneMachineType: g3.2xlarge` |
| Browsers warn on every URL | `dnsProvider` is not `civo`/`cloudflare`, or the delegation is not live | Fix the zone; cert-manager retries by itself |

## Next steps

- [Providers Overview](/docs/providers/overview): the provider model, cluster modes and the comparison table
- [DigitalOcean](/docs/providers/digitalocean): the reference for everything not Civo-specific
- [Configuration](/docs/getting-started/configuration): the full config schema
- [Troubleshooting](/docs/reference/troubleshooting): symptom-to-section lookup
