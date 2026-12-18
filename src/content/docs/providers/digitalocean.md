---
title: "DigitalOcean"
section: "Cloud Providers"
order: 3
path: "/docs/providers/digitalocean"
---

# DigitalOcean

Run Adhar on DigitalOcean, on your own domain, with a trusted certificate. This is the easiest first cloud deployment. You create a token and a DNS zone, write one `config.yaml`, and run `adhar up`. This page then shows how to check, scale, upgrade and tear the cluster down.

## At a glance

| | |
|---|---|
| **Provider key** | `digitalocean` |
| **Status** | `status:complete` |
| **Default model** | Droplets + kubeadm (`clusterMode: compute`) |
| **Other modes** | `managed` = DOKS, with the high-availability control plane · `provided` = an existing cluster |
| **Credentials** | `DIGITALOCEAN_ACCESS_TOKEN` (`DIGITALOCEAN_TOKEN` also accepted) |
| **DNS / trusted TLS** | DigitalOcean DNS + Let's Encrypt DNS-01 wildcard |
| **Default StorageClass** | `adhar-local` (node-local); `adhar-block` = DigitalOcean volumes, 7 per droplet |
| **What you pay for** | The control plane, 2–4 workers with the shipped config, 1 load balancer, block volumes only where asked for |
| **Best for** | Your first cloud deployment |

## How it works

```diagram
dp-digitalocean-topology
```

A **droplet** is a DigitalOcean virtual machine. Adhar creates one droplet as the control plane and more as workers, and turns them into a cluster with kubeadm.

When your browser asks DigitalOcean DNS for `console.<defaultHost>`, it gets the load balancer's IP; external-dns wrote that record. The load balancer forwards ports 80 and 443 to the Gateway on the workers. Everything else sits in one VPC (a private network) behind one firewall.

Two parties create resources, and teardown removes each separately:

| Created by | Resources |
|---|---|
| The provider | Droplets, VPC, firewall, per-cluster SSH key |
| Controllers inside the cluster | The load balancer (made by the cloud-controller-manager, or CCM, for the Gateway `Service`) and any block volumes (made by the CSI driver) |

## Before you start

You need:

| What | Check |
|---|---|
| A DigitalOcean account with a payment method | The control panel shows **Droplets** |
| A droplet limit covering 1 + `maxWorkers` droplets | Your account's droplet limit. Adhar does not check it first; a `422` on create usually means it is too low |
| A domain you control, and access to its registrar | You can add NS records |
| `adhar` ([Installation](/docs/getting-started/installation)) | `adhar version` |
| `kubectl` and `dig` on your PATH | `kubectl version --client` |
| Optional: `doctl`, for checks and cleanup | `doctl version` |

The platform stack is built into the `adhar` binary, so `adhar up` works from any folder. There is no repository to clone.

### API token

In the control panel, open **API → Tokens** and create a token with read/write on these scopes:

| Scope | Why |
|---|---|
| Droplets | The control plane and workers |
| VPCs | The cluster network |
| Firewalls | API server, SSH, node ports, the Gateway |
| Load balancers | The CCM creates one for the Gateway |
| Block storage | The CSI driver's volumes |
| SSH keys | The per-cluster ed25519 key Adhar generates |
| DNS | external-dns records and DNS-01 challenges |
| Kubernetes | **Read in every mode**: preflight lists Kubernetes clusters and VPCs to prove the token works. Full access for `clusterMode: managed` (DOKS) or Crossplane workload clusters |

Then put it in your shell:

```bash
export DIGITALOCEAN_ACCESS_TOKEN="dop_v1_…"   # DIGITALOCEAN_TOKEN also works, and wins if both are set
```

> **Check:** `doctl --context default -t "$DIGITALOCEAN_ACCESS_TOKEN" compute droplet list` prints a table, even an empty one.

> **Note:** Don't test the token with `doctl account get`. A scoped token gets `401` on `/v2/account` and `/v2/projects`, yet works for droplets, volumes, load balancers, VPCs, DNS and Kubernetes. Also, `doctl` ignores both `-t` and `DIGITALOCEAN_ACCESS_TOKEN` when its config file has a `context:`. That is why the command says `--context default`.

### DNS zone

`globalSettings.defaultHost` is the name every URL ends in (`<app>.<defaultHost>`). The wildcard certificate covers `*.<defaultHost>`. It must be a zone **hosted in DigitalOcean DNS**. Adhar never creates the zone.

1. Create a zone for exactly your `defaultHost`:

   ```bash
   doctl --context default -t "$DIGITALOCEAN_ACCESS_TOKEN" compute domain create platform.example.com
   ```

2. At your registrar, in the `example.com` zone, add **three NS records named `platform`** pointing at `ns1.digitalocean.com`, `ns2.digitalocean.com` and `ns3.digitalocean.com`. This **delegates** the subdomain: it tells the internet that DigitalOcean answers for it. Leave `example.com` itself where it is.

3. **Check** before `adhar up`:

   ```bash
   dig +short NS platform.example.com      # → ns1/2/3.digitalocean.com
   dig +short NS example.com               # → your registrar's, unchanged
   dig +noall +comment CAA example.com     # → status: NOERROR (an empty answer is fine)
   ```

> **Warning:** Delegate the subdomain, not the whole domain, unless you also host `example.com` in DigitalOcean. Let's Encrypt reads CAA records up the tree, so issuing `*.platform.example.com` also asks about `example.com`. If `example.com` is delegated to nameservers holding no zone for it, the order fails with a message naming CAA, while every app still resolves.

You can skip DNS. The platform then runs on its self-signed certificate. `adhar up` says so in its closing summary, and `adhar get status` shows a warning. cert-manager issues a trusted certificate by itself once the zone is fixed.

## Write config.yaml

Start from the shipped example `examples/digitalocean-config.yaml` and change three values: `defaultHost`, `email` and `region`. Here it is, shortened, with a comment on each important line. The example file is laid out the same way.

```yaml
globalSettings:
  adharContext: adhar-mgmt              # kube-context prefix and Cilium cluster name
  defaultHost: platform.example.com     # YOUR DigitalOcean DNS zone; every URL ends in this
  defaultHttpPort: 80
  defaultHttpsPort: 443                 # behind a cloud load balancer, so URLs need no port
  enableHAMode: true                    # extra copies of ArgoCD, redis and CNPG, plus PDBs;
                                        # in compute mode also three control planes (see below)
  email: admin@example.com              # your Let's Encrypt account email
  dnsProvider: digitalocean             # DNS records + DNS-01 certificates; `none` = self-signed

providers:
  digitalocean:
    type: digitalocean                  # use the DigitalOcean provider
    region: blr1                        # nyc3, fra1, sgp1, … : your region
    primary: true                       # only this cloud's Crossplane packages install
    useEnvironment: true                # read the token from DIGITALOCEAN_ACCESS_TOKEN
    clusterMode: compute                # droplets + kubeadm; `managed` = DOKS
    config:
      vpc_cidr: 10.3.0.0/16             # private address range of the cluster's new VPC
      controlPlaneMachineType: m-4vcpu-32gb   # 4 vCPU / 32 GiB (the default)
      workerMachineType: g-8vcpu-32gb         # 8 vCPU / 32 GiB (the default)
      image: ubuntu-24-04-x64           # the operating system image (compute mode)
      tags: [adhar, adhar-mgmt]         # on DOKS node pools (managed mode)

environmentTemplates:                   # what every environment of a kind shares
  non-production:
    type: non-production
    provider: digitalocean              # must match the provider block above
    isolation: namespace                # the default; `cluster` = a cluster of its own
    clusterConfig:
      - { key: nodeCount, value: "2" }  # workers at creation
    autoscaling: { enabled: true, minWorkers: 2, maxWorkers: 4 }  # maxWorkers = your spend ceiling
  production:
    type: production                    # sizes the shared cluster when no --env is given
    provider: digitalocean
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
| `defaultHost` | The zone. Every hostname is `<app>.<defaultHost>`; the certificate covers `*.<defaultHost>`. |
| `enableHAMode` | Runs more copies of key parts: Argo CD controller ×2, redis-ha ×3, CNPG at 2 instances, PDBs. In compute mode it also asks for three control planes; see [Highly available control plane](#highly-available-control-plane). |
| `primary` | Only this cloud's Crossplane packages install. All clouds together are about 3000 CRDs, enough to make one control plane time out. |
| `clusterMode` | `compute`, `managed` or `provided`. The old `useManagedK8s` and `cluster_mode: doks` spellings are **rejected**, not converted. |
| `vpc_cidr` | The private address range of the VPC Adhar creates for the cluster (`adhar-<cluster>-vpc`). If it overlaps another network in your account, Adhar tries `10.20.0.0/16` to `10.27.0.0/16` instead. |
| `vpc_uuid` | Put the cluster in an existing VPC instead of creating one. This is how you place two clusters you will mesh in the same VPC. `adhar down` only deletes a VPC named `adhar-<cluster>-vpc`, so it leaves yours alone. |
| `reuse_existing_vpc` | Adhar reads it and does nothing with it. To share a VPC, set `vpc_uuid`. |
| `controlPlaneMachineType`, `workerMachineType` | The droplet size of each role, set once under the provider's `config:`. The defaults are `m-4vcpu-32gb` and `g-8vcpu-32gb`. An environment's `nodeSize` overrides the worker size. `droplet_size` is the older single size: it sizes any droplet nothing more specific sizes. |
| `isolation` | `namespace` (default) puts the environment in a namespace on one shared cluster; `cluster` gives it its own cluster and platform. |
| `nodeCount` | Workers at **creation**. With autoscaling on, only the starting point. With `--env dev` the cluster starts at 2 workers; without `--env` it is sized from `prod` and starts at 3. |
| `kubeVersion` (in `clusterConfig`) | Pins Kubernetes for this environment. `--kube-version` wins over it; the built-in default is v1.37.0. |
| `autoscaling.maxWorkers` | The spend ceiling. Three or four `g-8vcpu-32gb` workers carry the production set; lower it to keep a smaller platform cheap. |

An environment whose `clusterConfig` is still empty once its template's entries are added is rejected, and so is a `template:` that names no template. An environment's own entry replaces the template's for the same setting, so `- { key: nodeCount, value: "1" }` under `dev` starts only `dev` smaller.

### Highly available control plane

`status:in-progress`

The shipped example sets `enableHAMode: true`. In compute mode that also asks for **three** control-plane droplets with stacked etcd, behind a DigitalOcean load balancer named `adhar-<cluster>-api` that forwards port 6443. This path is built but has not yet run end to end.

- The extra droplets and the load balancer are billed, and count against your droplet limit.
- To keep **one** control plane, add `- { key: controlPlaneReplicas, value: "1" }` to the environment's `clusterConfig`.
- A cluster built with one control plane cannot become highly available in place. Before you re-run `adhar up` on such a cluster with `enableHAMode: true`, set `controlPlaneReplicas` to `"1"`.

### Use managed DOKS instead

`status:complete`

DOKS is DigitalOcean's managed Kubernetes. Change one line:

```yaml
providers:
  digitalocean:
    type: digitalocean
    clusterMode: managed     # DOKS; the token also needs the Kubernetes scope
```

DigitalOcean then runs the control plane, and every Adhar command works the same way.

| | Droplets + kubeadm (default) | DOKS (`clusterMode: managed`) |
|---|---|---|
| Control plane | A droplet you pay for | Run by DigitalOcean, with its high-availability option |
| Kubernetes version | v1.37.0, or your pin | Resolved to a DOKS version that DigitalOcean currently offers |
| Node scaling | The Adhar autoscaler, or `adhar cluster scale` | `adhar cluster scale` resizes the node pool; the Adhar autoscaler does not act |
| Kubernetes upgrades | `adhar cluster upgrade` (kubeadm) | `adhar cluster upgrade`, through the DOKS API |
| SSH to nodes | Yes | No |

**DOKS is created with the high-availability control plane.** DigitalOcean's free, single control plane is too small for this platform: its controllers kept losing their leader leases, and every platform controller restarted with them. The high-availability option costs a flat monthly fee and cannot be turned off on a running cluster. To decline it and accept that risk, set `controlPlaneHA: false` under the provider's `config:`.

Node-local `adhar-local` is the default StorageClass here too, because a droplet holds at most 7 block volumes.

## Deploy

**Step 1: check the file.** `--dry-run` merges the four config layers (`globalSettings` → `providers` → `environmentTemplates` → `environments`) and prints the result. It creates nothing and **checks no credentials, quota or DNS**:

```terminal
$ adhar up -f config.yaml --env dev --dry-run

▸ Dry Run - Configuration Preview
┌─────────────────────────────────────────────┐
│ Environment: dev                            │
│ Provider:    digitalocean                   │
│ Region:      blr1                           │
│ Type:        non-production                 │
└─────────────────────────────────────────────┘

Cluster Configuration:
  name: adhar-dev
  nodeCount: 2

Core Services:
  ArgoCD:    false
  Gitea:     false
  Gateway:   false
  Cilium:    true

No changes will be made in dry-run mode
```

Template entries come first, then the environment's own. The `Core Services` flags only show which chart blocks the file has. Argo CD, Gitea and the Gateway install either way.

**Step 2: build the cluster and install the platform.** The CLI runs the first three stages itself. From **Cilium & Gateway** on, the `AdharPlatform` controller inside the cluster does the work and the CLI reports what it sees:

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

What happens underneath:

```diagram
npa-digitalocean-sequence
```

Nodes stay `NotReady` until Cilium arrives. That is expected: `kubeadm init` installs no network plugin and skips kube-proxy.

During bootstrap the CLI also:

- writes the kubeconfig to `~/.adhar/clusters/adhar/kubeconfig` and merges it into `~/.kube/config` as context `adhar`, made current. With `--name`, the context is `adhar-<name>`;
- creates the `adhar-dns-provider` Secret for external-dns and cert-manager;
- fills in the stack for your domain (ClusterIssuers with the DigitalOcean DNS-01 solver, external-dns with `--provider=digitalocean --domain-filter=<host>`) and stores it in Gitea;
- applies the cloud Gateway as a `Service` of type `LoadBalancer`.

The closing panel lists the Console, Argo CD, Gitea, Keycloak, Grafana, Headlamp and Hubble URLs, the `adhar get secrets` and `adhar get status` commands, and the kube-context. If the zone was not delegated, it ends with a `▲ Platform URLs will not resolve, and TLS is SELF-SIGNED` block that names the fix.

**The packages keep installing after the CLI returns**, and the autoscaler adds workers while they do. `--apps-timeout` (default 45m on a cloud) only sets how long the CLI waits.

> **Note:** Without `--env`, `adhar up -f config.yaml` builds **one** cluster for every `isolation: namespace` environment. It sizes it from the production-type environment (`prod` here) and creates the `dev`, `test` and `prod` namespaces on it. Each `isolation: cluster` environment gets its own cluster.

## Check it works

```bash
export KUBECONFIG=~/.adhar/clusters/adhar/kubeconfig
kubectl get nodes                                       # all Ready
kubectl -n adhar-system get gateway adhar-gateway       # ADDRESS = the load balancer IP
dig +short console.platform.example.com                 # = the load balancer IP
kubectl get clusterissuer                               # adhar-letsencrypt-dns True
kubectl -n adhar-system get certificate adhar-cert      # READY True
curl -sI https://console.platform.example.com | head -1 # HTTP/2 200, trusted certificate
adhar get status                                        # platform + per-package health
```

## Sign in

A cloud platform has **no test users**. The `user1@noreply.com` and `user2@noreply.com` accounts exist only on a local Kind platform, because a known admin name with a stored password is too risky on a public cluster. So first make yourself a real account:

1. Get the Keycloak admin password, from the **Keycloak (admin)** row:

   ```bash
   adhar get secrets              # sign-in credentials
   adhar get secrets -p argocd    # one package
   ```

2. Open `https://keycloak.platform.example.com/admin/` and sign in as `adhar-admin`.
3. In the `adhar` realm, create your user and add it to the `platform-admin` group. **The username is your email address**, because the realm sets `registrationEmailAsUsername: true`.
4. Open `https://console.platform.example.com` and sign in. Every other UI (`argocd.`, `gitea.`, `grafana.`, …) uses the same single sign-on (SSO).

Other ways in: sign up on the console and have an existing admin add you to a group, or connect your company's identity provider to Keycloak.

Keycloak groups map to Kubernetes roles:

| Group | Kubernetes role |
|---|---|
| `platform-admin` / `platform-engineer` | `cluster-admin` |
| `platform-developer` | `edit` |
| `platform-viewer` | `view` |
| `application-admin`, `application-developer` | Nothing cluster-wide |

App teams get no cluster-wide role. Onboarding a team gives its `oidc:ws-team-<organisation>.<team>` group (and the `oidc:org-<organisation>-admin` group) `admin` in that team's own namespaces only. See [Accessing the Platform](/docs/operations/accessing-the-platform).

## Scale, upgrade and tear down

Always pass `--file` to `adhar cluster` commands:

```bash
adhar cluster list --file config.yaml
```

### Scale

With `autoscaling.enabled: true` in `config.yaml`, workers come and go by themselves between `minWorkers` and `maxWorkers`. To set a count by hand:

```bash
adhar cluster scale adhar --workers 8 --env prod -f config.yaml    # join or drain workers
```

A new worker copies the size of the workers already there. `--env` names the environment that built the cluster, so the command also reads that environment's settings (region, sizes, batch pool) the way `adhar up` did. Pass it whenever several environments share one cluster, which is the default; otherwise only the provider block counts. A new worker takes its Kubernetes version from the running control plane, so a newer CLI cannot cause a version mismatch.

Size for **memory and pod count**, not CPU:

| Package set | Workers |
|---|---|
| Starting size | 2 × `g-8vcpu-32gb` |
| Full production | 3–4 × `g-8vcpu-32gb` |

Too few workers shows up like this, in this order:

- Pods `Pending` with `Insufficient cpu`, `Insufficient memory` or `Too many pods`. The kubeadm path raises kubelet `maxPods` to 250.
- `node(s) exceed max volume count`. A droplet holds at most **7 block volumes**. This only affects claims that ask for `adhar-block`; the default `adhar-local` has no limit. The autoscaler treats this message as a reason to add a worker.
- SystemOOM (out of memory). The eBPF agents (Beyla, Tetragon, Pixie) are killed first when a node fills up. The node flips to `NotReady` and takes down whatever stateful pod lives there.

The fix every time is more workers, not bigger ones. Raise `autoscaling.maxWorkers` **before** you turn on the full set.

The **control plane** is the exception: it needs at least 4 vCPU and 32 GiB, because the API server's memory grows with every resource the platform stores. The shipped `m-4vcpu-32gb` meets that. With a 16 GiB size, `adhar config validate config.yaml` prints a warning.

**Autoscaler.** See its decisions in `.status.autoscaling` on the `AdharPlatform`: `workers`, `lastScaleUp`, `lastScaleDown`, `underutilizedSince`, `lastReason`. Pause it before a manual capacity test. Otherwise it sees an empty new node on a quiet cluster as spare and drains it after the scale-down delay (10 minutes by default):

```bash
kubectl -n adhar-system patch adharplatform dev --type=merge -p '{"spec":{"autoscaling":{"enabled":false}}}'
```

### Upgrade

```bash
adhar upgrade --name dev --diff-only                                    # show what would change
adhar upgrade --name dev --yes                                          # update foundation + stack
adhar cluster upgrade adhar --version 1.37.2 -p digitalocean -f config.yaml   # Kubernetes itself
```

On a cloud the `AdharPlatform` resource is named after the environment you built (`dev` here; `prod` for a shared cluster built without `--env`). `adhar upgrade` looks for one named `adhar` unless you pass `--name`. Find the name with `kubectl -n adhar-system get adharplatform`.

To replace the cluster with a fresh one, run `adhar up -f config.yaml --env dev --recreate --force`.

### Tear down

```bash
adhar down -f config.yaml --env dev
adhar down -f config.yaml --env dev --keep-volumes             # keep the cluster's block volumes
adhar down -f config.yaml --env dev --purge-orphaned-volumes   # also sweep untagged leftovers
# or one cluster by name:
adhar cluster delete adhar --force --file config.yaml
```

`adhar down` shows what it will delete and asks you to type `yes` (skip with `--yes` or `--force`). It then removes:

1. every droplet (and waits for them to go)
2. the load balancers in the cluster's VPC
3. the firewall, the VPC and the SSH key
4. the block volumes behind the cluster's `adhar-block` claims
5. local state

The CSI driver tags every volume it creates with the cluster's **install id** (`adhar-cluster-id:<id>`). That is how teardown finds this cluster's volumes once the droplets are gone. `--keep-volumes` keeps them and prints how to delete them later. `adhar cluster delete` and `adhar up --recreate` delete the volumes with the cluster without asking. See [Block volumes on teardown](/docs/providers/overview#block-volumes-on-teardown).

> **Warning:** `--env dev` removes the whole cluster. With `isolation: namespace`, `dev`, `test` and `prod` share the one cluster `adhar`, so tearing down any of them deletes all three. If you passed `--name` to `adhar up`, pass the same `--name` to `adhar down`.

`--purge-orphaned-volumes` also removes unattached `pvc-*` volumes in the region that carry no cluster's tag. Use it only when no other Kubernetes cluster lives in that account and region.

**DNS records stay**: external-dns only adds and updates, never deletes.

**Check** that nothing is still costing money:

```bash
T="$DIGITALOCEAN_ACCESS_TOKEN"
doctl --context default -t "$T" compute droplet list --format Name,Status --no-header
doctl --context default -t "$T" compute volume list --format Name,Region --no-header
doctl --context default -t "$T" compute load-balancer list --format Name,IP --no-header
doctl --context default -t "$T" compute firewall list --format Name --no-header
doctl --context default -t "$T" vpcs list --format Name --no-header
```

If all five are empty, or list only things that are not Adhar's, nothing is billing.

### Cost

While the cluster runs you pay for the control-plane droplet (three, plus a load balancer, with a highly available control plane), each worker droplet, one load balancer for the Gateway, and any block volumes beyond the node-local default. Each droplet's disk comes with its size; it holds the image cache and every node-local volume. DNS records and the VPC are free.

What changes the bill most, in order:

1. `maxWorkers`: the most you can pay
2. `nodeCount`: what a quiet cluster costs
3. which packages are turned on

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `doctl account get` returns 401, so the token "looks broken" | Scoped tokens get 401 on `/v2/account` by design | Test with `doctl compute droplet list` instead |
| `doctl` seems to ignore `-t` / `DIGITALOCEAN_ACCESS_TOKEN` | `doctl`'s config has a `context:` | `doctl --context default -t "$TOKEN" …` |
| `useManagedK8s has been removed` / `clusterMode "doks" names a cloud service` | An old config spelling | `clusterMode: managed` (or `compute`) |
| `cluster "adhar-dev" not found in any configured provider` | `clusterConfig.name` is not the cluster's name; the cluster is `adhar` unless `--name` was given | Use `adhar` (or your `--name`), and always pass `--file` |
| Certificate never issues; every app reachable | `example.com` is delegated to nameservers holding no zone → `SERVFAIL looking up CAA` | Delegate the subdomain only, or host `example.com` too |
| StatefulSets `Pending` on `exceed max volume count` | Something asked for `adhar-block`; 7 volumes per droplet | Raise `maxWorkers`, or leave those PVCs on `adhar-local` |
| `422` on droplet create | Account droplet limit, or a size that does not exist in the region | Ask DigitalOcean to raise the limit; check the size |
| `--workers <current>` does nothing and billing continues | A droplet was created but never joined, so the provider's count and `kubectl get nodes` disagree | Compare `adhar cluster status` with `kubectl get nodes`; delete the stray |
| Two clusters you meant to share a VPC each got their own | `reuse_existing_vpc` is read but has no effect | Set `vpc_uuid` to the existing VPC's ID on both |
| `Invalid username or password` on the console | No test users on a cloud, or you typed a short name | Create your own user in Keycloak (see [Sign in](#sign-in)); the username is the email |
| Browser shows a stranger's certificate after a recreate | A hand-made `*.<host>` wildcard record hides hostnames and points at a reused load balancer IP | Never keep a hand-made wildcard in the platform zone |

## Next steps

- [Accessing the Platform](/docs/operations/accessing-the-platform): SSO, kubeconfig, and platform identity
- [Production](/docs/operations/production): HA, backups, hardening
- [Providers Overview](/docs/providers/overview): the provider model and the comparison table
- [Troubleshooting](/docs/reference/troubleshooting): symptom-to-section lookup
