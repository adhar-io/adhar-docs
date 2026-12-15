---
title: "Custom / On-Prem"
section: "Cloud Providers"
order: 8
path: "/docs/providers/custom"
---

# Custom / On-Prem

Run Adhar on machines you already have: bare metal, VMs, or another cloud's instances. Adhar logs in to them over SSH, installs Kubernetes with kubeadm, then installs the platform. Use this when you are on-prem, air-gapped, or on hardware Adhar has no provider for.

**Adhar manages the Kubernetes layer on these hosts, never the hosts themselves.** It builds, joins, drains, upgrades and resets nodes. It never creates, resizes or deletes a machine.

## At a glance

| | |
|---|---|
| **Provider key** | `custom` |
| **Status** | `status:complete` in compute mode · `status:in-progress` for `provided` and for several control planes |
| **Model** | kubeadm over SSH on machines you own |
| **Cluster modes** | `compute` (this page) · `provided` = install onto a cluster that already exists · no `managed` |
| **Control plane** | One host, or 3, 5 or 7 hosts behind a load balancer or virtual IP that you provide |
| **Credentials** | An SSH key with no passphrase; root or passwordless sudo on every host |
| **Kubernetes** | `v1.37.0` unless pinned with `--kube-version` or `clusterConfig.kubeVersion` |
| **Way in** | Host-network Gateway: Envoy listens on :80/:443 on every host |
| **DNS / TLS** | A `dnsProvider` publishes every host's IP and issues a DNS-01 wildcard; or your own DNS and certificate |
| **Default StorageClass** | `local-path` (node-local, not copied to other nodes) |
| **Lifecycle** | Scaling only within the hosts you list; `adhar down` runs `kubeadm reset` and leaves your machines |
| **Best for** | Bare metal, on-prem, air-gapped, or hardware Adhar has no provider for |

## How it works

```diagram
npa-custom-topology
```

Compared with a cloud, the difference is what is missing: no VPC, no load-balancer API, no block storage, no DNS zone. Creating the cluster is only the SSH setup.

Nothing can give the Gateway a load-balancer address, so the platform runs it on the **host network**: Envoy listens on ports 80 and 443 on every node, and no Gateway `Service` is created. With a `dnsProvider` set, external-dns publishes the IP of every host (control plane included) as the platform's A records. If clients reach the hosts on other addresses, such as behind a NAT or your own load balancer, list those in `edgeAddresses` and DNS carries them instead.

```diagram
pv-custom-ownership
```

### Build a cluster, or adopt one

- **`clusterMode: compute`** (the default, and the subject of this page) builds the cluster on your hosts.
- **`clusterMode: provided`** installs onto a cluster that **already exists**, through your kubeconfig. Adhar creates nothing, and `adhar down` deletes nothing. See [Use an existing cluster instead](#use-an-existing-cluster-instead).
- There is no `managed` mode. Don't set `clusterMode: managed` here: it is not rejected, and builds a kubeadm cluster just as `compute` does.

### What Adhar installs on your hosts

| Installs | Detail |
|---|---|
| containerd | systemd cgroup driver; `certs.d` host config enabled |
| kubeadm, kubelet, kubectl | From the pinned `pkgs.k8s.io` minor stream for the target version |
| Kernel and systemd tuning | `overlay`/`br_netfilter`, IP forwarding, higher inotify and file limits, swap off |
| DNS resolver fix | `/etc/resolv.conf` pinned to real upstream servers, so image pulls do not depend on the local `systemd-resolved` stub |
| The cluster | `kubeadm init` with **kube-proxy skipped**, workers joined, kubelet `maxPods` raised to 250 |
| Cilium | `kubeProxyReplacement`; also the Gateway data path, on the host network at :80/:443 |
| Storage | The local-path provisioner, with `local-path` as the default StorageClass |
| The platform | Argo CD, Gitea, the GitOps stack and the package catalogue, as on every provider |

It leaves alone your machines, firewall and iptables rules (also after a reset), load balancers, block storage, DNS zones and certificates.

### What you supply

| Concern | What ships | What you add |
|---|---|---|
| **Way in** | Cilium Gateway on the host network, :80/:443 on every node | Optionally your own load balancer in front of the nodes |
| **Storage** | local-path provisioner (node-local, not copied, cannot grow online) | Longhorn, Rook/Ceph or your SAN's CSI before trusting it with data |
| **DNS / TLS** | A self-signed certificate | A `dnsProvider`, or your own records and certificate |
| **Backups** | Velero and CNPG write to object storage | An S3-compatible endpoint they can reach |

## Before you start

### Hosts

| Each host needs | Why |
|---|---|
| **Ubuntu 22.04 or 24.04 LTS** | The node-prep script is written for them (apt, containerd, `pkgs.k8s.io`) |
| **Root, or passwordless `sudo`** | Every command runs as root; Adhar checks `id -u` on each host and stops otherwise |
| **An SSH key with no passphrase, on port 22** | Keys with a passphrase are rejected; only port 22 is supported |
| **A kernel that supports Cilium's eBPF data path** | Cilium is the network plugin and the Gateway, with `kubeProxyReplacement` |
| **An empty `/etc/cni/net.d`** | No network plugin is installed at `kubeadm init`; a leftover config fights with Cilium |
| **Internet access, or a mirror** | Node prep installs packages and pulls the platform's images |
| **Open host-to-host traffic** | etcd, the kubelet API and Cilium's VXLAN/Geneve and health traffic run between nodes |

Node prep handles swap, kernel modules, sysctls and resolver settings. Don't set them up yourself first.

**Run `adhar up` from where the host addresses are reachable.** Adhar connects to the `masterIPs` and `workerIPs` over SSH, and the hosts join each other on the same addresses. If the hosts have private addresses behind a NAT, list the private addresses, run `adhar up` from a machine inside that network, and put the public addresses in `edgeAddresses`.

**The cluster gets an SSH key of its own.** `adhar up` creates one per cluster (`~/.adhar/clusters/<name>/id_ed25519`) and adds its public half to the SSH user's `authorized_keys` on every host. It also stores the key in the cluster, as the Secret `adhar-system/adhar-cluster-ssh`, so that scaling from inside the cluster can reach the hosts. `adhar down` removes that line from every host again.

### Network

| From → to | Ports |
|---|---|
| The machine running `adhar` → every host | TCP 22 |
| The machine running `adhar` and all nodes → control plane | TCP 6443 |
| Node ↔ node | all TCP/UDP/ICMP, open |
| Clients, or your load balancer → every node | TCP 80, 443 (the host-network Gateway) |

The pod address range (default `10.244.0.0/16`) must not overlap your LAN or any cluster you plan to mesh with.

### Sizing

No autoscaler can rescue a too-small cluster here, so size it up front:

| Role | Shape | Why |
|---|---|---|
| Control plane | 4 vCPU / 32 GiB, dedicated | It runs no apps (`NoSchedule`), but the API server's memory grows with every resource the platform stores. On the clouds, Adhar warns below 4 vCPU or 32 GiB |
| Workers | 4 vCPU / 32 GiB each, at least two | With one worker, drains and evictions have nowhere to go. Four workers of 8 vCPU / 32 GiB carry the production package set |
| Disk | 256 GiB per node | The image cache alone is about 35 GiB, and every volume is a folder on the same disk. Too small, and the kubelet adds a `disk-pressure:NoSchedule` taint |

### Check readiness

Adhar checks SSH access and root on every host. Run the same check yourself first:

```bash
for ip in 192.0.2.10 192.0.2.11 192.0.2.12 192.0.2.13; do
  ssh -i ~/.ssh/id_ed25519 -o BatchMode=yes ubuntu@$ip 'echo connection-ok; sudo -n id -u'
done
```

> **Check:** every host prints `connection-ok` and `0`.

### DNS and TLS

`*.<defaultHost>` must point at the hosts, or at your load balancer in front of them. There are two ways to a trusted wildcard certificate:

1. **Delegate the platform name to a DNS service Adhar can use for DNS-01**: `digitalocean`, `aws`, `gcp`, `azure`, `civo` or `cloudflare`. Set `globalSettings.dnsProvider` to it, with that provider's credentials. The cluster stays on your hosts; only the zone lives there. Cloudflare is the lightest (one API token). external-dns then publishes every host's IP. DNS-01 never contacts the cluster, so this also works for a cluster the internet cannot reach.
2. **Bring your own certificate.** Leave `dnsProvider` unset, point the records at the hosts or your load balancer yourself, and replace the platform certificate Secret with yours.

If your hosts sit behind NAT or your own load balancer, their own IPs are not what clients should use. List the public addresses in `edgeAddresses`, and external-dns publishes those instead.

Either way, delegate **only the platform name** (such as `platform.example.com`) at your registrar and leave `example.com` where it is. Let's Encrypt reads CAA records up the tree; a domain delegated to nameservers holding no zone makes every order fail with `SERVFAIL looking up CAA`.

> **Check:** `dig +short NS platform.example.com` returns the DNS provider's nameservers, and `dig +noall +comment CAA example.com` says `NOERROR`.

## Write config.yaml

There is no shipped example file for compute mode. Start from this one, with a comment on each important line:

```yaml
globalSettings:
  adharContext: adhar-mgmt
  defaultHost: platform.example.com  # every URL ends in this
  defaultHttpPort: 80
  defaultHttpsPort: 443
  enableHAMode: true                 # extra platform replicas; the control planes are the hosts you list
  email: admin@example.com           # your Let's Encrypt account email
  # dnsProvider: cloudflare          # optional; see DNS and TLS above

providers:
  custom:
    type: custom                     # use the custom (bring-your-own-hosts) provider
    region: on-prem                  # a label only; nothing is looked up from it
    primary: true
    config:
      masterIPs:
        - 192.0.2.10                 # the control plane: one host, or 3 / 5 / 7 with controlPlaneEndpoint
      # controlPlaneEndpoint: 192.0.2.100   # your load balancer or virtual IP on port 6443;
      #                                     # required with more than one control-plane host
      workerIPs:                     # every host here is joined as a worker
        - 192.0.2.11
        - 192.0.2.12
        - 192.0.2.13
      sshUser: ubuntu                # root, or a passwordless-sudo user
      sshKeyPath: ~/.ssh/id_ed25519  # private key with no passphrase
      sshPort: 22                    # only 22 is supported
      # edgeAddresses: [203.0.113.10, 203.0.113.11]   # public addresses for DNS, when they differ
      #                                              # from the host IPs above

environmentTemplates:
  nonprod-defaults:
    coreServices:                    # may not be empty; has no effect at install
      cilium:
        chart: { repoURL: https://helm.cilium.io/, name: cilium, version: 1.15.7 }

environments:
  dev:
    type: non-production
    provider: custom                 # must match the provider block above
    template: nonprod-defaults
    clusterConfig:
      - { key: name,      value: adhar-mgmt }   # the Cilium cluster-mesh name; the cluster is named `adhar` unless --name
      - { key: nodeCount, value: "3" }          # keep equal to the number of workerIPs
      # - { key: podCIDR, value: 10.244.0.0/16 }   # pod addresses; must not overlap your LAN
```

### What the main fields mean

| Field | Meaning |
|---|---|
| `masterIPs` | The control-plane hosts: one, or an odd number (3, 5 or 7) together with `controlPlaneEndpoint`. A host may not be in both `masterIPs` and `workerIPs`. |
| `controlPlaneEndpoint` | The address of a TCP load balancer or virtual IP that you run in front of every control-plane host, on port 6443. Required with more than one control-plane host. It may not be one of the hosts' own addresses. |
| `edgeAddresses` | The public addresses DNS should carry, when they differ from the host IPs. Default: `masterIPs` plus `workerIPs`. |
| `workerIPs` | The worker hosts. Create joins every host in the list, whatever `nodeCount` says. `nodeIPs` is an old alias (its first entry becomes the control plane). |
| `sshUser` | `root`, or a user with passwordless sudo. `username` is an old alias. |
| `sshKeyPath` | Path to a private key with no passphrase. Required. |

### Highly available control plane

`status:in-progress`

List three (or five, or seven) hosts in `masterIPs` and name the address in front of them as `controlPlaneEndpoint`. Adhar then builds a kubeadm control plane with stacked etcd on those hosts, and every worker joins through the endpoint. This path is built but has not yet run end to end.

```yaml
      masterIPs: [192.0.2.10, 192.0.2.20, 192.0.2.30]
      controlPlaneEndpoint: 192.0.2.100      # or api.example.com
      workerIPs: [192.0.2.11, 192.0.2.12, 192.0.2.13]
```

The endpoint is yours to run: HAProxy or nginx in TCP mode, a hardware load balancer, or a virtual IP held by keepalived or kube-vip. It must:

- forward TCP 6443 to port 6443 on every control-plane host, without ending TLS, with a health check on 6443;
- already reach the **first** host when `adhar up` starts;
- be reachable from every host and from the machine running `adhar`.

The control-plane hosts must reach each other on ports 2379–2380 (etcd), 6443 and 10250. `enableHAMode` does not change the number of control planes here: the hosts you list are the control plane.

A single host **with** an endpoint can grow later: add two hosts to `masterIPs` and run `adhar up` again. A single host without an endpoint cannot, because its certificates name the host itself.

### Use an existing cluster instead

`status:in-progress`

When the cluster already exists, start from `examples/provided-config.yaml`. Adhar then installs only the platform:

```yaml
providers:
  custom:                            # or the cloud that hosts your DNS zone
    type: custom
    primary: true
    clusterMode: provided            # the cluster exists; create and delete nothing
    kubeconfig: ~/.kube/config       # default: $KUBECONFIG, then ~/.kube/config
    kubeContext: my-existing-cluster # default: the file's current context; name it explicitly
    # edge: hostNetwork              # when the cluster cannot give a Service a load balancer
    # edgeAddresses: [203.0.113.10]  # with hostNetwork: the public addresses DNS should carry
```

Preflight checks the cluster before anything is installed:

| Requirement | If missing |
|---|---|
| Kubernetes ≥ 1.28, cluster-admin through that kubeconfig | **fail** |
| Cilium with `gatewayAPI.enabled=true`, **or no network plugin at all** | **fail**: another CNI (Calico, Flannel, the AWS VPC CNI, kindnet, …) is refused, not replaced |
| At least one node | **fail** |
| A default StorageClass | warning: this mode installs no provisioner |

In provided mode:

- An existing Cilium is left as it is.
- `region:` is not required, and sizing keys do nothing.
- The autoscaler does not act, and `--recreate` is refused.
- `adhar down` deletes nothing. To remove the platform, run `kubectl delete adharplatform --all -n adhar-system`.

**How the Gateway is reached** is set by `edge`:

| `edge` | Use it when | What happens |
|---|---|---|
| `loadBalancer` (default) | The cluster can give a LoadBalancer Service an address (a cloud controller, MetalLB, kube-vip) | The Gateway gets that address |
| `hostNetwork` | It cannot | Envoy listens on :80/:443 on every node, and DNS points at the nodes' ExternalIP addresses, or at `edgeAddresses` when you set it. Open 80 and 443 to the nodes |

With `hostNetwork` on a cluster whose Cilium is yours, turn on `gatewayAPI.hostNetwork.enabled` in your Cilium first and let Envoy bind ports below 1024. The preflight refuses otherwise, and `examples/provided-config.yaml` has the exact `helm` command. On a cluster with no CNI, the platform's own Cilium does this for you.

## Deploy

**Step 1: check the file.** This prints the resolved environment, provider, region and cluster shape. It checks the config only and touches no host.

```bash
adhar up -f config.yaml --env dev --dry-run
```

**Step 2: build the cluster and install the platform.**

```bash
adhar up -f config.yaml --env dev
```

```diagram
npa-custom-sequence
```

The `custom` provider has no deep preflight, so quota and permissions are not checked; the run relies on the SSH and root checks. The `Cloud cluster` stage is the SSH setup:

1. **Node prep** on each host in turn: apt installs, containerd, the pinned kubeadm stream. Each host has a 20-minute timeout.
2. **`kubeadm init`** on the control plane, with kube-proxy skipped.
3. **`kubeadm join`** on the workers.

With `--verbose`, the lines look like this:

```text
Preparing host 192.0.2.10 (containerd + kubeadm 1.37)
Worker 192.0.2.11 is already part of the cluster; skipping join
Cluster "adhar" is up: API https://192.0.2.10:6443 (3 workers).
Nodes stay NotReady until the platform bootstrap installs Cilium.
```

`NotReady` at that point is correct: no network plugin is installed at `kubeadm init`. The bootstrap installs Cilium next, and the nodes turn Ready. The rest of the checklist is the same as on every cloud: Cilium & Gateway, Argo CD, Gitea, GitOps repos, Crossplane, GitOps sync.

The packages keep installing after the CLI returns; that is expected. `--apps-timeout` (default 45m on a cloud) only sets how long the CLI waits.

**Running it again is safe.** Node prep is skipped on hosts that finished it, `kubeadm init` is skipped on a set-up control plane, and a worker already in the cluster is not joined again. Add hosts to `workerIPs` and run again to grow the cluster.

## Check it works

If you use a load balancer, point it at ports 80 and 443 on every node first. Then:

```bash
export KUBECONFIG=~/.adhar/clusters/adhar/kubeconfig     # or: kubectl config use-context adhar
kubectl get nodes                                        # every host Ready
kubectl -n kube-system get pods -l k8s-app=cilium        # Cilium agents Running
kubectl get storageclass                                 # local-path (default)
curl -skI https://console.platform.example.com | head -1 # through DNS or your load balancer
adhar get status                                         # platform conditions + per-package health
adhar get apps                                           # application sync/health
```

## Sign in

Get the platform passwords:

```bash
adhar get secrets
```

Your own hosts get **no test users**. Sign in to `https://keycloak.<defaultHost>/admin/` as `adhar-admin`, create your own user in the `adhar` realm and add it to the `platform-admin` group (see [DigitalOcean](/docs/providers/digitalocean#sign-in)). Then open `https://console.<defaultHost>`. Your username is your email.

Without a `dnsProvider` or your own certificate, the platform uses a self-signed certificate and browsers warn. Login, groups and roles are the same on every provider; see [Accessing the Platform](/docs/operations/accessing-the-platform).

## Scale, upgrade and tear down

```bash
adhar cluster list --file config.yaml     # the cluster is `adhar` unless you passed --name
```

### Scale

Scaling does not create machines. It moves the cluster's edge within `workerIPs`:

```bash
adhar cluster scale adhar --workers 3 --env dev -f config.yaml
```

- **Up:** joins the first N hosts that are not yet in the cluster (node prep plus `kubeadm join`).
- **Down:** retires the hosts beyond N (drain, delete the Node, `kubeadm reset`).
- **More than the list:** add hosts to `workerIPs` first.

Removing a node group outright is not supported. Drain and reset the nodes, then drop their IPs from the list. Adhar cannot buy a machine, so nothing ever scales beyond the hosts in `workerIPs`. Size the cluster up front.

### Upgrade

```bash
adhar upgrade --name dev --diff-only                                    # show what would change
adhar upgrade --name dev --yes                                          # update foundation + stack
adhar cluster upgrade adhar --version 1.37.2 -p custom -f config.yaml   # Kubernetes itself
```

The Kubernetes upgrade runs on the control plane first (one host at a time when there are several), then the workers. The `AdharPlatform` resource is named after the environment you built; find it with `kubectl -n adhar-system get adharplatform`.

### Tear down

```bash
adhar down -f config.yaml --env dev
```

`adhar down` shows what it will delete and asks you to type `yes` (skip with `--yes` or `--force`). If you passed `--name` to `adhar up`, pass the same `--name` here. Run it from the machine that holds `~/.adhar/clusters/<name>`, so that it can remove the cluster's SSH key from the hosts.

> **Warning:** With `isolation: namespace`, every environment shares this one cluster, so tearing down `dev` removes the platform for `test` and `prod` too.

On `compute`, teardown runs `kubeadm reset -f` and clears `/etc/cni/net.d` on every host: workers first, the control plane last. Then it removes local state.

Your machines, disks and firewall rules are untouched. Volume data written by the local-path provisioner (by default under `/opt/local-path-provisioner`) survives the reset; delete it yourself if you want the hosts clean. Your own load balancer and DNS records are yours to remove.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `SSH key … is passphrase-protected` | Only keys without a passphrase work | Use a dedicated key with no passphrase, kept safe |
| `root access check failed on host … (is passwordless sudo configured …?)` | `sudo` asks for a password | Set up passwordless `sudo` for `sshUser`, or use `root` |
| `at least one control-plane host IP is required (masterIPs)` | `masterIPs` is missing or empty | Set `masterIPs` under the provider's `config:` block |
| The run stops asking for `controlPlaneEndpoint` | More than one entry in `masterIPs` | Set `controlPlaneEndpoint` to your load balancer or virtual IP, or list one host |
| Records resolve but nothing connects | DNS carries private host addresses | List the public addresses in `edgeAddresses` |
| Nodes `NotReady` right after create | No network plugin yet; expected | Wait for the bootstrap to install Cilium |
| Nodes still `NotReady` after Cilium installs | A leftover config in `/etc/cni/net.d`, or a kernel too old for eBPF | Remove the old config and run again; check the Cilium agent logs |
| Node count does not match `nodeCount` | Create joins every host in `workerIPs` | Keep them equal, or scale explicitly |
| Node prep times out | apt or registry access is slow or blocked; the timeout is 20 minutes per host | Use a local mirror, then run again; prep is safe to repeat |
| Image pulls fail with `connection refused on 127.0.0.53` | The local resolver stub died | Node prep pins `/etc/resolv.conf` to real upstreams; run prep again on that host |
| Pods `Pending` on `volume node affinity conflict` | A node-local volume is tied to a node that changed | Install a replicated CSI for stateful workloads |
| Provided mode refused: different CNI | The cluster runs Calico, Flannel or another CNI | Remove it, or let Adhar build a cluster with `compute` |
| Certificates stay self-signed | No `dnsProvider`, or the parent domain does not resolve | Delegate the platform name to a DNS-01-capable provider, or supply your own certificate |

## Next steps

- [Providers Overview](/docs/providers/overview): the shared model, cluster modes and the comparison table
- [Configuration](/docs/getting-started/configuration): the full config schema
- [Production](/docs/operations/production): hardening, HA and backups
- [Troubleshooting](/docs/reference/troubleshooting): decoding node, volume and sync failures
