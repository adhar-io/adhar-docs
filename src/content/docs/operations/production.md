---
title: "Production"
section: "Operations"
order: 1
path: "/docs/operations/production"
---

# Production

This page takes you from Adhar on a laptop to Adhar in front of real teams. It covers the cluster layout to pick, high availability (HA), sizing, the front door, hardening, backup and upgrades. At the end you can write a production `config.yaml`, bring it up, and prove it is ready with the go-live checklist.

> **Note:** Adhar is in active development. Test each control in your own environment before you rely on it. See the [Roadmap](/docs/reference/roadmap).

## At a glance

| | |
|---|---|
| **Layouts** | T1 local → T2 one production cluster → T3 management + workload clusters |
| **Turn HA on** | `globalSettings.enableHAMode: true` in `config.yaml` (`--ha` exists for local Kind runs) |
| **HA does not change** | Gitea's single replica, or the control plane of a managed or provided cluster |
| **Capacity watch-out** | Each VM can attach only so many cloud disks (7 per droplet on DigitalOcean) |
| **Front door** | Cilium Gateway + cloud load balancer + `external-dns` + cert-manager (DNS-01 wildcard) |
| **Secrets** | OpenBao; add cloud-KMS auto-unseal; `adhar-credential-rotation` (on in the production profile) |
| **Backup and recovery** | Velero (cluster objects) + CNPG WAL archiving (database data); point both at storage outside the cluster |
| **Upgrades** | `adhar upgrade --diff-only` → `adhar upgrade`, staging first |

## Choose a topology

The same design comes in three sizes. All platform state lives in Git, so moving to the next size is a config change.

```diagram
do-topologies
```

| Topology | Shape | Choose it for | Trade-off | Status |
|---|---|---|---|---|
| **T1 — Local** | One Kind node; the manager runs inside the CLI and exits when apps settle | Trying it out, development, CI | Not for production | `status:complete` |
| **T2 — Single production cluster** | One cloud cluster runs the platform and the apps; the controller manager runs in the cluster | One team, one or two environments, getting to production fast | Platform and apps fail together and upgrade together | `status:complete` |
| **T3 — Management + workload clusters** | A management cluster creates workload clusters with a `Cluster` resource and deploys to them with ApplicationSets | Several teams or environments, compliance limits, keeping failures inside one cluster | More clusters to pay for and run | `status:complete` |

**Start with T2.** Moving to T3 only adds things. You create workload clusters from the management cluster with a `Cluster` resource, then move apps over. Each `Cluster` registers itself with Argo CD (labels `adhar.io/cluster`, `adhar.io/dataplane`, `adhar.io/dataplane-mode`) and gets the small workload profile. See [Run a Multi-Cluster Fleet](/docs/guides/run-a-fleet).

### What an environment is

Inside T2 there is one more choice. Each entry under `environments:` has an `isolation` field:

```yaml
environments:
  dev:
    isolation: namespace     # the default: a namespace on ONE shared platform cluster
    type: non-production
    provider: digitalocean
  prod:
    isolation: cluster       # its own cluster: own API server, own etcd, failures stay inside
    type: production
    provider: digitalocean
```

| `isolation` | What `adhar up -f config.yaml` builds |
|---|---|
| `namespace` (default) | One cluster, with `dev`, `test` and `prod` namespaces on it. One platform install and one bill. The cluster is sized from the production-type environment |
| `cluster` | A separate cluster for that environment. Use it where you need hard separation, usually `prod` only |

## HA mode

**High availability (HA)** means running extra copies of key parts, so one failure does not take the platform down. `enableHAMode` is one switch. It picks a different, pre-built set of foundation manifests for the controller to apply.

### How the flag flows

```diagram
nop-ha-flag
```

Turn it on in `config.yaml`:

```yaml
globalSettings:
  defaultHost: platform.example.com
  defaultHttpsPort: 443
  enableHAMode: true      # ArgoCD x2 + redis-ha x3, CNPG 2 instances, PDBs
  email: admin@platform.example.com
```

`adhar config set enableHAMode true` makes the same edit. Then:

1. `adhar up` copies the value onto the `AdharPlatform` resource as `spec.buildCustomization.enableHAMode`.
2. The controllers read that field. Argo CD, Gitea and Crossplane each load `install-ha.yaml` instead of `install.yaml`. The CNPG operator is installed **before** Argo CD and Gitea, because Gitea's database now needs it.
3. When the stack is copied into Gitea, its templates read the same flag. The Keycloak package uses it to ask for a second database instance.
4. `adhar upgrade` reads the same field, so an upgrade keeps your choice.

The `--ha` flag on `adhar up` sets the same field for **local Kind**. On a cloud (`adhar up -f config.yaml`), the config value is what counts.

### What changes

```diagram
do-ha-mode
```

| Component | `enableHAMode: false` | `enableHAMode: true` |
|---|---|---|
| Argo CD application controller | 1 replica | StatefulSet × 2, PDB `minAvailable: 1` |
| Argo CD server and repo-server | 1 replica each | HPA `minReplicas: 2`, `maxReplicas: 5`, each with a PDB |
| Argo CD Redis | One Redis pod | `redis-ha` StatefulSet × 3 + HAProxy × 3 |
| Gitea database | PostgreSQL bundled with the chart | CNPG `Cluster` `gitea-db`, `instances: 2` (services `gitea-db-rw` / `gitea-db-ro`) |
| CNPG operator | Arrives later, from the stack | Installed in the foundation, before Argo CD and Gitea |
| Crossplane | 1 replica | 2 replicas (`install-ha.yaml`) |
| Keycloak database | 1 instance | `keycloak-db`, 2 instances |

A PDB (PodDisruptionBudget) stops Kubernetes from taking down too many copies at once, for example during node maintenance.

### What does not change

- **The control plane of a managed or provided cluster.** With `clusterMode: managed` the cloud runs the control plane, under its SLA. With `clusterMode: provided` you run it.
- **Gitea's replica count.** Gitea runs one replica behind a PDB. HA mode moves its *database* onto a two-instance CNPG cluster, not the Gitea process.
- **Your apps and most stack packages.** HA mode covers the foundation. Package replica counts come from each package's `values.yaml` (see [Customization](/docs/operations/customization)).

### Verify HA mode

Run these after the first HA bring-up:

```bash
# 1. The flag reached the platform resource
kubectl -n adhar-system get adharplatform \
  -o jsonpath='{.items[0].spec.buildCustomization.enableHAMode}{"\n"}'
# want: true

# 2. ArgoCD runs the HA version
kubectl -n adhar-system get statefulset argo-cd-argocd-application-controller argo-cd-redis-ha-server
kubectl -n adhar-system get hpa argo-cd-argocd-server argo-cd-argocd-repo-server
kubectl -n adhar-system get pdb

# 3. Gitea and Keycloak run on two-instance CNPG clusters
kubectl -n adhar-system get clusters.postgresql.cnpg.io gitea-db keycloak-db
```

Then **sign in to Argo CD through Keycloak as a non-admin** and check you see the full application list. This catches the two failures specific to HA mode: `Invalid redirect URL` on login, and an empty application list after a good SSO login. Both are in [Troubleshooting](/docs/reference/troubleshooting).

### The control plane in compute mode

`status:in-progress`

In compute mode (`clusterMode: compute`, the default), Adhar builds the cluster itself with kubeadm on machines it creates. Without HA mode it starts **one** control-plane node. On AWS, Azure, GCP, DigitalOcean and Civo, `enableHAMode: true` also asks for **three** control planes with stacked etcd, behind an API load balancer that Adhar creates and that `adhar down` deletes. This part is built but has not yet run end to end. A control plane that has run in production today is `clusterMode: managed`.

| Cloud | The API load balancer (TCP 6443) |
|---|---|
| AWS | Network Load Balancer `<cluster>-api` |
| Azure | Standard Load Balancer `<cluster>-api-lb` on public IP `<cluster>-api-pip` |
| GCP | A regional passthrough load balancer on address `<cluster>-api-ip` |
| DigitalOcean | Load Balancer `adhar-<cluster>-api` in the cluster's VPC |
| Civo | Load balancer `adhar-<cluster>-api` in the cluster's network |
| custom | Yours: the `controlPlaneEndpoint` you set (see [Custom](/docs/providers/custom#highly-available-control-plane)) |

- To keep one control plane on an HA platform, add `- { key: controlPlaneReplicas, value: "1" }` to the environment's `clusterConfig`.
- A cluster built with one control plane cannot become highly available in place, because its certificates name that one machine. Build a new cluster.
- Every control plane is a full `controlPlaneMachineType` machine. Size your quota for all of them, plus the load balancer.
- Scaling and the node autoscaler only ever touch workers.

## Sizing

### Management / platform cluster baseline

| Component | Smallest production shape |
|---|---|
| Control plane | Managed mode: the provider's control plane and SLA. Compute mode: one node, or three with HA mode ([above](#the-control-plane-in-compute-mode)) |
| Platform node pool | 3× 4 vCPU / 16 GB across ≥ 2 zones, autoscaling on |
| Argo CD | HA version (above) |
| Gitea | 1 replica + PDB; database on CNPG (`gitea-db`) |
| Gateway (Cilium Envoy) | Behind the cloud load balancer |
| Keycloak | Database on CNPG (`keycloak-db`) |
| Observability | Mimir and Loki on object storage; Tempo keeps 24 hours locally (see [Observability](/docs/operations/observability#retention-and-object-storage-sizing)) |

### Storage is the limit

The production profile turns on most of the 100+ packages in the catalogue (`adhar stack list` shows the live count and state). That is a few hundred pods and dozens of PersistentVolumes. So plan storage as carefully as CPU and memory.

Many clouds limit **how many block volumes (cloud disks) one VM can attach**. On DigitalOcean the limit is 7 per droplet. When pods need more cloud disks than the nodes can hold, the scheduler says:

```text
0/3 nodes are available: 3 node(s) exceed max volume count
```

Fix it by adding workers, because each one brings its own attach slots. Bigger nodes do not help. The autoscaler treats this message as a reason to add a node.

On DigitalOcean compute-mode clusters, Adhar makes a node-local StorageClass (`adhar-local`) the default and marks `do-block-storage` as non-default. So the 7-disk limit only applies to claims that ask for `do-block-storage` by name.

### Node autoscaling

Autoscaling turns the worker count into a range: the platform adds and removes nodes as needed. A controller in the Adhar controller manager does this, because the upstream cluster-autoscaler does not support self-managed kubeadm clusters.

```diagram
nop-autoscaler
```

It works with `clusterMode: compute`. It does not resize a `managed` node pool: change that with `adhar cluster scale`. It refuses to act on a `provided` cluster, because the platform did not create those nodes. Set the range in `config.yaml`:

```yaml
environments:
  prod:
    provider: digitalocean
    type: production
    autoscaling:
      enabled: true
      minWorkers: 3        # your HA floor: a quiet night cannot go below it
      maxWorkers: 10       # the spending limit; it never goes above this
      # scaleDownDelay: 10m  # least time between moves (default 10m)
```

| Field | Default | Meaning |
|---|---|---|
| `minWorkers` | 1 | Scale-down stops here |
| `maxWorkers` | 5 | Scale-up stops here |
| `scaleDownDelay` | `10m` | At most one node is removed per period |

Watch `.status.autoscaling.lastReason` on the `AdharPlatform`. If it ends in `… but maxWorkers=N reached`, the platform wanted more nodes than you allow.

To scale by hand (it uses the same code):

```bash
adhar cluster scale <cluster> --workers 10 --node-group workers -p digitalocean -f config.yaml
```

> **Warning:** The autoscaler can undo a manual `adhar cluster scale`, because pods waiting for room make it add nodes. Before scaling by hand, change `maxWorkers` or set `autoscaling.enabled: false`.

### Kubernetes version

The built-in default is **v1.37.0**. The version comes from the first of these that is set:

1. the `adhar up --kube-version` flag
2. `kubeVersion` in the environment's `clusterConfig`
3. the default

So a newer CLI never quietly changes your clusters' version. A node added later, by `adhar cluster scale` or the autoscaler, uses the version the **running** control plane reports. So it cannot introduce a version mismatch.

### Workload clusters (T3)

Keep them small: Cilium, Alloy collectors, Kyverno and its policies, External Secrets, metrics-server, plus your apps. Everything shared and stateful stays on the management cluster.

You should be able to rebuild a workload cluster from Git and Crossplane within one hour. The monthly [rebuild drill](#routine) measures this, so you do not have to assume it.

## The edge: DNS, TLS and load balancing

On cloud and on-prem, the Gateway (the platform's front door) uses its production setup automatically: a LoadBalancer Service (instead of Kind's fixed NodePorts), an HTTPS listener on the platform's wildcard hostname, and a certificate from cert-manager. Where nothing can give that Service an address (Civo in compute mode, and the `custom` provider), the Gateway listens on ports 80 and 443 of every node instead, and DNS points at the nodes.

```diagram
gd-request-path
```

Set the base domain once and every URL comes from it:

```yaml
globalSettings:
  defaultHost: platform.example.com    # a zone you have handed to your DNS provider
  defaultHttpsPort: 443
  email: admin@platform.example.com    # the Let's Encrypt (ACME) registration address
  # dnsProvider: cloudflare            # only when it differs from the environment's cloud
```

| Concern | What ships | For a publicly trusted setup |
|---|---|---|
| DNS | `external-dns`, `--domain-filter=<defaultHost>`, `--txt-owner-id` per cluster | Hand `<defaultHost>` to the provider **before** `adhar up`; the platform does not create the zone |
| TLS | cert-manager: `adhar-selfsigned`, `adhar-letsencrypt-staging`, `adhar-letsencrypt-prod` (HTTP-01), `adhar-letsencrypt-dns` (DNS-01) | The wildcard `*.<defaultHost>` needs DNS-01; it is stored in `Secret/adhar-cert` |
| Ingress | Cilium Gateway API, one cloud load balancer on 80/443 | — |

The CLI writes DNS credentials into the `adhar-dns-provider` Secret. They never go into Git. For the full request path and how to test each step, see [Accessing the Platform](/docs/operations/accessing-the-platform).

## Security hardening

A control that ships is not always turned on. Do these in order; later steps assume earlier ones. [Security Best Practices](/docs/security/security-best-practices) explains each one, its default and how to check it.

1. **Check SSO for a non-admin user** in Argo CD, Gitea, Grafana and the Console. If group mapping is broken, step 2 locks you out.
2. **Rotate the day-0 passwords.** `adhar-credential-rotation` (on in the production profile) replaces the `gitea_admin` and Argo CD `admin` passwords. It writes break-glass (emergency) copies to `secret/adhar/bootstrap-credentials`. Check the marker: `kubectl -n adhar-system get secret bootstrap-credentials-rotated`.
3. **Add cloud-KMS auto-unseal to OpenBao** (a `seal "awskms"` / `"azurekeyvault"` / `"gcpckms"` block in the package values). Until then, the bootstrap Job keeps the unseal key and root token in the `openbao-keys` Secret.
4. **Turn on etcd encryption at rest**, or check the managed provider's default.
5. **Turn on API-server OIDC as a day-2 change**, never at creation time. Test it with a kubeconfig that holds only a token.
6. **Give Crossplane cloud access through workload identity** (IRSA, Workload Identity, Managed Identity), never long-lived keys in Secrets.
7. **Write network policy.** A pod that no policy selects can talk to anything, and nothing that ships limits outgoing (egress) traffic. Write egress policy for app namespaces from Hubble flow data, and turn on WireGuard node-to-node encryption.
8. **Run the supply-chain drill** (`hack/verify-supply-chain.sh`) and know which image policies are enforced. Tighten the registry allowlist if you need Harbor-only.
9. **Move the Pod Security policies from Audit to Enforce** one at a time, reading PolicyReports between each.
10. **Limit who can reach the API server** to a VPN or an allowlist. Keep the Gateway as the only public entry.

## Backup and disaster recovery

**Git holds the config, Velero holds cluster objects, and CNPG holds database data.** Everything else rebuilds itself. The full procedure, with restore drills, is in [Backup and Restore](/docs/guides/backup-and-restore).

```diagram
hb-backup-coverage
```

| Data | How it is protected | What ships |
|---|---|---|
| Config, packages, environments | Git (the in-cluster Gitea repositories) | Both Gitea manifests (standard and HA) add the `data` volume to Velero file backup. Mirror to an outside Git server too |
| Cluster objects | Velero | `adhar-platform-daily` (02:00 UTC, `adhar-system` + cluster-wide objects, kept 30 days) and `adhar-cluster-weekly` (Sunday 03:00 UTC, all namespaces, kept 90 days) |
| Platform databases | CNPG WAL archiving + scheduled base backups | WAL all the time, base backups daily |
| Other volume data | Velero node agent, **opt-in per pod** | Annotate the pod with `backup.velero.io/backup-volumes: <volume>` |
| Crossplane-managed infrastructure | Nothing extra | Managed resources rebuild from the resources declared in Git |

**WAL** (write-ahead log) is Postgres's running record of every change. Archiving it lets you restore a database to any recent moment.

> **Warning:** Point the backup store at object storage outside the cluster. By default it is the in-cluster object store (RustFS, bucket `adhar-backups`). A backup inside the cluster it protects is lost with that cluster. A full object store also stops WAL archiving for **every** database at once; Postgres volumes then fill up and SSO goes down. Set a CNPG `retentionPolicy` on every database as well.

To move Velero's store, change the `default` location in `stack/packages/core/velero/values.yaml`, re-run `generate-manifests.sh`, then `adhar upgrade`:

```yaml
configuration:
  backupStorageLocation:
    - name: default
      provider: aws
      bucket: my-offsite-backups           # a bucket outside this cluster
      prefix: velero                       # Velero owns only this folder
      credential:
        name: velero-s3-credentials        # an AWS-style profile under the key `cloud`
        key: cloud
      config:
        region: eu-west-1
        s3Url: https://s3.eu-west-1.amazonaws.com
```

`manifests/credentials.yaml` fills `velero-s3-credentials` from RustFS's `root-creds`. Change it so the Secret holds the outside store's keys.

### Recovery targets

RPO is how much recent data you can lose. RTO is how long it takes to be back.

| Scenario | RPO | RTO |
|---|---|---|
| Package or app misconfiguration | 0 (Git revert) | Minutes |
| Platform service data loss | ≤ 15 min (WAL) | ≤ 1 h |
| Workload cluster loss (T3) | 0 for config; app data per its own backups | ≤ 1 h |
| Management cluster loss | ≤ 1 h | ≤ 4 h |

### Recover a lost management cluster

1. Run `adhar up -f config.yaml --env <name>` against a fresh cluster.
2. Restore the databases from object storage with a CNPG `bootstrap.recovery` section (see [Backup and Restore](/docs/guides/backup-and-restore)).
3. Restore the objects that live outside Git with a Velero `Restore`, then `kubectl create -f platform-restore.yaml`:

   ```yaml
   apiVersion: velero.io/v1
   kind: Restore
   metadata:
     name: platform-restore
     namespace: adhar-system                              # Velero's namespace on this platform
   spec:
     backupName: adhar-platform-daily-<timestamp>         # the latest good daily backup
   ```

   `velero restore create --from-backup adhar-platform-daily-<timestamp>` does the same.

4. Let Argo CD and Crossplane catch up.
5. Check with `adhar get status`, an SSO login, a golden-path deploy and `kubectl get clusterproviderconfigs.kubernetes.m.crossplane.io`.

## Upgrades

There are three separate kinds of upgrade. The step-by-step guide is [Upgrade the Platform](/docs/guides/upgrade-the-platform).

| Stream | What changes | How |
|---|---|---|
| **Platform** (an Adhar release) | The foundation manifests built into the binary, and the stack | `adhar upgrade --diff-only`, then `adhar upgrade` |
| **Packages** (chart bumps) | One package's rendered manifests | Change `CHART_VERSION` in `generate-manifests.sh`, render, review, merge |
| **Kubernetes** | The cluster version, control plane first, then workers | `adhar cluster upgrade` (compute mode) or the provider's process (managed mode) |

```diagram
hb-upgrade-phases
```

```bash
# Platform: always preview, always staging first, always with a fresh backup
adhar upgrade --diff-only          # what the release would change; touches nothing
adhar upgrade                      # update the foundation, show the stack diff, confirm, push
adhar upgrade --yes                # the same, without questions (CI)
adhar upgrade --skip-foundation    # only diff and sync the stack

# Kubernetes: workload clusters first, the management cluster last
adhar cluster upgrade <cluster> --version 1.37.2 -p digitalocean -f config.yaml
```

Before a platform upgrade, check three things:

- **The in-cluster controller.** `adhar upgrade` keeps whatever image the `adhar-controller-manager` Deployment runs. Point it at the new release first (`kubectl set image`, as in [Upgrade the Platform](/docs/guides/upgrade-the-platform)).
- **Hand-made Kyverno policies.** The platform ships only Kyverno's CEL policy kinds. A legacy `ClusterPolicy` or `Policy` that a team created holds the Kyverno engine on its old version until it is migrated or deleted: `kubectl get clusterpolicies.kyverno.io,policies.kyverno.io -A`.
- **One-way migrations.** Some component upgrades change their database for good (Harbor, for example). Back up what the release notes name before you push.

After a platform upgrade, many Applications flip to `OutOfSync` and then settle. That is expected. Every platform Application follows the `main` branch of the same in-cluster `adhar/packages` repository, so one push moves all of them at once. Look only at what stays `Degraded`.

## Go-live checklist

Check each item with the command beside it before the first team deploys.

1. **The platform has settled.** `adhar get status` shows `Ready`, and `adhar stack list --problems` lists nothing: every package is `Synced` and `Healthy`.
2. **HA is real.** The commands in [Verify HA mode](#verify-ha-mode) pass, and a non-admin Keycloak user sees the full Argo CD application list.
3. **The front door is public and trusted.** `curl -sI https://console.<defaultHost> | head -1` returns `HTTP/2 200` with no `-k`, and `kubectl -n adhar-system get certificate` shows `READY True`.
4. **Crossplane can create resources.** `kubectl get clusterproviderconfigs.kubernetes.m.crossplane.io` returns at least one row. `adhar get status` does not check this.
5. **There is room to grow.** `kubectl get pods -A --field-selector=status.phase=Pending` is empty, and you chose `minWorkers` and `maxWorkers` on purpose.
6. **Passwords are rotated.** `kubectl -n adhar-system get secret bootstrap-credentials-rotated` exists.
7. **Backups leave the cluster.** `velero backup get` (or `adhar backup list`) shows completed backups to a store outside the cluster, and no CNPG cluster reports a `lastFailedBackup`.
8. **A restore has been practised.** At least one restore into a scratch namespace worked ([Backup and Restore](/docs/guides/backup-and-restore)).
9. **You know your policy state.** You have read `adhar compliance --failures-only`, and `hack/verify-supply-chain.sh` prints `SUPPLY-CHAIN ENFORCEMENT DRILL PASSED`.
10. **Alerts reach a person.** A test alert fired and showed up in the Console's Notification Center. If you page through Grafana OnCall, you added the Alertmanager receiver for it (none ships by default) and a test page arrived.
11. **A golden path works end to end.** One service went from a push to a live URL through the supply chain ([Your First Service](/docs/getting-started/first-service)).

## Day-2 operations

### Alert on these

| Area | Alert on |
|---|---|
| Argo CD | Apps `Degraded`/`OutOfSync` for more than 15 minutes; sync failures |
| Controllers | Reconcile error rate, workqueue depth |
| Gitea, Keycloak, CNPG | Availability, replication lag, **`lastFailedBackup` on any CNPG cluster** |
| Gateway | 5xx rate, certificate expiry under 21 days, load balancer health |
| Cilium | Agent health, unusual policy drops in Hubble |
| Capacity | Node memory pressure, **PVC usage above 80%, especially the object store's claim**, pods `Pending` for room, autoscaler at `maxWorkers` |

[Observability](/docs/operations/observability#alerts-that-predict-outages) explains why each of these comes before an outage.

### Routine

| How often | What to do |
|---|---|
| Daily | Review Argo CD drift and failed syncs. Normal is zero |
| Weekly | Sort through scan reports; review pending package updates |
| Monthly | Rebuild-drill result; workload-cluster rebuild test (T3); Keycloak access review |
| Quarterly | Full disaster-recovery restore into an isolated network; capacity and cost review; supply-chain drill |

The monthly rebuild drill ships as a Crossplane CronOperation (`platform/controlplane/configuration/operations/reconstructability-drill.yaml`). The platform's Crossplane already runs with the `--enable-operations` flag it needs. At 04:00 on the 1st of each month, the drill creates a `Cluster` named `drill-reconstructability`. It records how long the cluster takes to become Ready, against a one-hour target. Review the result, then delete the drill cluster:

```bash
kubectl -n adhar-system delete cluster drill-reconstructability
```

### Everyday commands

```bash
adhar get status                                    # platform conditions + per-package health
adhar get apps                                      # ArgoCD application states
adhar get secrets -p argocd                         # platform logins
adhar cluster list --file config.yaml               # --file is required for cloud clusters
kubectl -n adhar-system get adharplatform -o yaml   # component conditions + autoscaling status
cilium status && cilium connectivity test           # network layer
hubble observe --namespace <ns>                     # live traffic debugging
```

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `adhar up -f config.yaml` built every environment | Without `--env`, every environment in the file is built | Always pass `--env <name>` |
| "HA" platform loses its API server with one node | The cluster was built with one control plane (`enableHAMode` was off, or `controlPlaneReplicas` is `"1"`) | Use `clusterMode: managed` for a provider-run control plane, or build a new cluster with HA mode on |
| `exceed max volume count` while CPU is idle | Per-VM disk-attach limit | Add workers (`adhar cluster scale` or raise `maxWorkers`) |
| Autoscaler adds nothing | `maxWorkers` reached, or not in compute mode | Read `.status.autoscaling.lastReason` |
| Certificates stay self-signed | Zone not handed to the DNS provider, or no DNS-01-capable provider | Delegate `<defaultHost>`; check `adhar-dns-provider` and cert-manager logs |
| SSO returns 503 everywhere | The in-cluster object store filled; WAL archiving stopped; Keycloak's database filled | Grow the store, set `retentionPolicy`, move backups off the cluster |
| SSO works, Argo CD list is empty (HA) | Empty `argocd-rbac-cm` policy | See [Troubleshooting](/docs/reference/troubleshooting) |
| `adhar cluster list` says "No clusters found" | Without `--file` it knows no cloud (only local Kind clusters are listed) | `adhar cluster list --file config.yaml` |

## Next steps

- [Backup and Restore](/docs/guides/backup-and-restore): the full backup model and restore drills.
- [Upgrade the Platform](/docs/guides/upgrade-the-platform): each kind of upgrade, step by step.
- [Security Best Practices](/docs/security/security-best-practices): every control behind the hardening list.
- [Run a Multi-Cluster Fleet](/docs/guides/run-a-fleet): moving from T2 to T3.
