---
title: "Troubleshooting"
section: "Reference"
order: 4
path: "/docs/reference/troubleshooting"
---

# Troubleshooting

Something on the platform is not working, and you need to find out what and fix it. First find which layer is broken, then look up what you see in the tables below. Each table lists the symptom, the usual cause and the fix, followed by commands that confirm the cause.

Examples assume the namespace `adhar-system` and local Kind (`*.adhar.localtest.me`). On a cloud, use your `globalSettings.defaultHost` instead.

## Triage

The platform is built in layers, like floors of a building. If a lower floor is broken, everything above it looks broken too. Work down this flow and stop at the first "no".

```diagram
do-triage
```

The same checks as commands. The first one whose output does not match its comment shows you the broken layer:

```bash
kubectl config current-context                      # 1. the cluster you think you are on
adhar get status                                    # 2. platform conditions + package health
kubectl -n adhar-system get pods | grep -v Running  # 3. what is not running
adhar stack list --problems                         # 4. packages not Synced + Healthy
kubectl get gateway -n adhar-system adhar-gateway \
  -o custom-columns=PROGRAMMED:'.status.conditions[?(@.type=="Programmed")].status'
                                                    # 5. is traffic getting in
```

`adhar get status` shows the conditions `ArgoCDReady`, `GatewayReady`, `GiteaReady`, `CrossplaneReady`, `GitOpsReady` and the overall `Ready`, plus package health. The raw resource shows each setup step's flag:

```bash
kubectl get adharplatform -n adhar-system -o yaml
# key flags: .status.gateway.available, .status.gitea.repositoriesCreated,
#            .status.crossplane.controlPlaneApplied, .status.autoscaling
```

> **Note:** `CrossplaneReady` means the control-plane configuration was applied. It does not prove Crossplane can build resources right now: the ProviderConfigs may have been deleted since, or the provider credentials may be wrong. See [Health is green but nothing provisions](#install-and-provisioning).

## Find your symptom

| What you see | Section |
|---|---|
| `adhar up` was interrupted, or `failed installing <component>` | [Install and provisioning](#install-and-provisioning) |
| `Gitea not ready`, `CrossplaneReady` stays false, nothing gets created | [Install and provisioning](#install-and-provisioning) |
| `adhar cluster list` prints `No clusters found` | [Install and provisioning](#install-and-provisioning) |
| Argo CD is empty, every app is `OutOfSync`, a sync is stuck | [Argo CD and GitOps](#argocd-and-gitops) |
| SSO login works but the Argo CD application list is empty | [Argo CD and GitOps](#argocd-and-gitops) |
| `HTTP 000` on every URL, HTTPS fails, a service has no URL | [DNS, TLS and reachability](#dns-tls-and-reachability) |
| Pods `Pending`, `exceed max volume count`, a node keeps going `NotReady` | [Capacity](#capacity) |
| The autoscaler does nothing | [The autoscaler is not scaling](#the-autoscaler-is-not-scaling) |
| Every SSO login returns 503 | [Storage saturation](#storage-saturation) |
| `ExternalSecret` in `SecretSyncedError` | [Secrets and OpenBao](#secrets-and-openbao) |
| A deploy or an `HTTPRoute` is rejected by an admission webhook | [Policy denials](#policy-denials) |
| A test user cannot sign in, a `Project` is refused for quota, `adhar traces` is empty | [Common mistakes](#common-mistakes) |

## How the platform comes up

Setup has two phases. If an early step fails, every later step waits, so the order tells you how to read a half-finished install.

| Phase | What happens |
|---|---|
| **1. Foundation** (step by step) | The controller installs, in order: Gateway API CRDs, Cilium, the Gateway, the CNPG operator (HA mode only), Argo CD, Gitea. It starts installing Crossplane early, so its images download in the meantime. |
| **2. GitOps** (from Git) | It fills the `packages` and `environments` repositories in the Gitea `adhar` org, gives Argo CD access to them, applies the platform ApplicationSet, and only then applies Crossplane's control-plane configuration. From then on, Argo CD manages everything. |

```diagram
do-bootstrap-failures
```

Locally, the controller runs inside the `adhar up` process. It exits when phase 2 is done, the Gateway is available and the GitOps sync has settled, or when `--apps-timeout` (default 30m locally) runs out. **After that, nothing retries by itself.** Running `adhar up` again without `--recreate` is safe: each step records when it is done, and finished steps are skipped.

```bash
adhar up               # safe: picks up where it stopped
adhar up --recreate    # DESTRUCTIVE: deletes the cluster and starts over
```

On a cloud, roll changes out with `adhar upgrade --yes` (preview first with `--diff-only`). When you run `adhar up -f` again, always pass `--env <name>`.

## Install and provisioning

| Symptom | Cause | Fix |
|---|---|---|
| Ctrl-C, sleep mode or a timeout stopped `adhar up` | The local controller only runs while `adhar up` runs; nothing retries | Run `adhar up` again. It continues from the step that was waiting |
| `failed installing <component>: …` for `gateway-api-crds`, `cilium`, `gateway`, `cnpg`, `argocd` or `gitea`; the component never becomes `Available` | An image download, an admission webhook or a lack of resources broke the ordered install | It usually fixes itself on the next retry. If not, run `adhar up`; if the node is out of resources, `adhar up --recreate` |
| Setup sits at "Setting up GitOps repositories…" and logs `Gitea not ready` or `Gitea API not responding after 5 minutes` | Gitea took longer than this step waits: a slow disk, an image download, or (HA mode) a CNPG database still starting | `kubectl rollout status deploy/gitea -n adhar-system --timeout=10m`, then `adhar up` to finish filling the repositories |
| The foundation is up and apps exist, but `CrossplaneReady` stays false and `adhar up` keeps retrying | The control-plane configuration is applied only after the provider CRDs register, and `CrossplaneReady` waits for that | Wait; it retries every 15 seconds. If it still fails, check the next row |
| Health is green but nothing can be created | The ProviderConfigs are missing: deleted later, or dropped by an older binary that applied them before their CRDs registered | Run `adhar up` again with a current binary, or apply them by hand from the Adhar repository (see below) |
| `adhar cluster list` prints `No clusters found` for a cluster that is running | Without `--file`, the command loads the default config, which has no cloud provider | `adhar cluster list --file config.yaml`. The same goes for `status`, `scale`, `upgrade` and `delete` |
| Argo CD Applications are stuck `Terminating` after you delete a `Cluster` | Deleting the `Cluster` also removed Argo CD's login Secret for it, so Argo CD's clean-up step (the prune finalizer) can never reach that cluster | Clear the finalizers (see below). Next time, remove the Applications **before** you delete the `Cluster` |

Crossplane failures show up as `failed reconciling Crossplane`, not as `failed installing`.

**Find out why an install is stuck:**

```bash
kubectl get adharplatform -n adhar-system -o yaml           # which step is waiting
kubectl -n adhar-system describe pod <pod>                  # why a component is not Available
kubectl get deploy,pods -n adhar-system -l app=gitea
kubectl get clusters.postgresql.cnpg.io -n adhar-system     # HA: is gitea-db healthy?
kubectl get pkg -A                                          # Crossplane packages
```

**Check that the ProviderConfigs exist.** `adhar get status` does not check this:

```bash
kubectl get clusterproviderconfigs.kubernetes.m.crossplane.io
kubectl get clusterproviderconfigs.helm.m.crossplane.io
kubectl get clusterproviderconfigs.aws.m.upbound.io   # per cloud in use (Civo: providerconfigs.civo.crossplane.io)
```

If every one says "No resources found", they are missing. The files are in `platform/controlplane/configuration/providers/config/` (Kubernetes and Helm) and `platform/controlplane/configuration/providers/cloud/` (one file per cloud).

**Clear a stuck Application finalizer:**

```bash
kubectl -n adhar-system patch application <app> --type merge \
  -p '{"metadata":{"finalizers":[]}}'
```

## Argo CD and GitOps

| Symptom | Cause | Fix |
|---|---|---|
| Argo CD is healthy but the UI is empty | The GitOps phase never finished; the Gitea `adhar` org was never filled | Run `adhar up` again, without `--recreate` |
| One commit to `adhar/packages` turns every application `OutOfSync` | This is normal. Every Application follows `main` of the same repository, so one commit changes them all | Wait for them to catch up. Only look into an app that is still `Degraded` afterwards |
| A sync sits at `waiting for healthy state of <resource>`; pushing a fix changes nothing | The running sync is stuck on the old commit it started with, and keeps applying old files | Stop the running sync, then hard-refresh the Application (see below) |
| Your `kubectl edit` changes undo themselves | Argo CD self-heal puts managed objects back to what Git says | Change the stack and run `adhar upgrade`. See [Customization](/docs/operations/customization) |
| On HA, a Keycloak user sees no applications, while the local `admin` sees everything | `argocd-rbac-cm.policy.csv` is empty, so no group gets a role | Restore the shipped policy, then restart the Argo CD server (see below) |
| `Invalid redirect URL` when logging in to Argo CD (HA) | `argocd-cm.url` is wrong | Set it to `https://argocd.<defaultHost>` and restart the Argo CD server |
| Two packages keep switching to `Degraded` | Two packages that cannot run together (for example `vault` and `openbao`) are both on | `adhar stack conflicts`, turn one off, `adhar upgrade` |

**Check for an empty Argo CD:**

```bash
kubectl get applicationset,applications -n adhar-system    # empty = never filled
kubectl get svc -n adhar-system gitea-argocd               # missing = never filled
```

**Unstick a sync.** Stop the running sync from the Argo CD UI or API. An API call needs the header `content-type: application/json`; without it you get `415 Unsupported Media Type`. Then force a fresh comparison:

```bash
kubectl -n adhar-system annotate application <app> \
  argocd.argoproj.io/refresh=hard --overwrite
```

**Restore the access policy.** Check it is empty, copy the full `policy.csv` back, and restart the server:

```bash
kubectl -n adhar-system get cm argocd-rbac-cm -o jsonpath='{.data.policy\.csv}'   # prints nothing
kubectl -n adhar-system rollout restart deploy/argo-cd-argocd-server
```

The shipped policy maps `platform-admin` to `role:admin`, `platform-viewer` to `role:readonly`, and `platform-developer` to a custom `role:platform-developer` (see and sync applications; read logs, repositories, projects and clusters). Copy it from the `argocd-rbac-cm` ConfigMap in the Argo CD manifests of your Adhar version: `platform/controllers/adharplatform/resources/argocd/install.yaml`, or `install-ha.yaml` in HA mode. Do not write a shorter one: mapping developers to `role:readonly` takes away their right to sync.

## DNS, TLS and reachability

| Symptom | Cause | Fix |
|---|---|---|
| `curl` returns `HTTP 000` on every URL: it connects but nothing answers | The Gateway is not `Programmed`. Usually its `CiliumGatewayClassConfig` was applied before the CRD registered, so Cilium made the Service a `LoadBalancer`, which never gets an address on Kind | Run `adhar up` again. The Gateway step runs again because `Gateway.Available` was never set |
| DNS, the load balancer and the Gateway look healthy, but HTTPS fails | The certificate request (ACME DNS-01) never finished, so `Secret/adhar-cert` still holds the self-signed certificate. On AWS the usual reason is a missing Route 53 region; elsewhere, a missing or expired DNS credential | Fix the credential or region, then run `adhar upgrade`. Temporary cloud credentials expire and silently stop renewals |
| A pod is `Running` but its hostname returns 404 or does not resolve | The package ships no `HTTPRoute`, or external-dns has not published the DNS record yet | Add an `HTTPRoute` whose `parentRefs` point at `adhar-gateway` ([Customization](/docs/operations/customization)). Meanwhile, port-forward to the service |

**Check the Gateway:**

```bash
kubectl get gateway -n adhar-system adhar-gateway \
  -o custom-columns=PROGRAMMED:'.status.conditions[?(@.type=="Programmed")].status'
kubectl get svc -n adhar-system cilium-gateway-adhar-gateway   # should be NodePort locally
kubectl get ciliumgatewayclassconfig                           # empty = this is the cause
```

**Check TLS and routes:**

```bash
kubectl -n adhar-system get certificate
kubectl -n adhar-system get secret adhar-dns-provider
kubectl get httproute -A | grep <service>
dig +short <service>.<defaultHost>
```

**Reach a service directly** while DNS catches up:

```bash
kubectl port-forward -n adhar-system svc/argo-cd-argocd-server 8443:443
kubectl port-forward -n adhar-system svc/console              3000:80
```

## Capacity

| Symptom | Cause | Fix |
|---|---|---|
| Pods stay `Pending` on Kind; the node is low on memory | One Kind node cannot run the whole catalogue | `adhar stack disable <package>`, then `adhar upgrade`. Or give the container engine more resources: 8 GB of RAM is the minimum, and 8 CPU with 16 GiB free is comfortable for the local core. If everything is stuck, `adhar up --recreate` |
| `0/3 nodes are available: 3 node(s) exceed max volume count` on a cloud, while CPU and memory look fine | Every cloud limits how many disks one machine can attach: 7 per DigitalOcean droplet, 4–16 on Azure depending on size. Claims on `adhar-block` hit that limit | Add workers; each one brings its own disk slots. Keep `adhar-local` as the default StorageClass |
| Pods `Pending` with `volume node affinity conflict` | **Not** a capacity problem. The disk is tied to a zone or node the pod cannot use, so more workers do not help | Check the PV's `nodeAffinity` and the StorageClass `volumeBindingMode` |
| A worker drops to `NotReady`; `SystemOOM` events; containerd died | The node is overloaded. eBPF agents usually fail first, and a starved kubelet takes its pods down | Run `sudo systemctl restart containerd kubelet` on the node. Then add workers and set limits on memory-hungry agents |

**Check:**

```bash
kubectl top nodes
kubectl get events -n adhar-system --sort-by=.lastTimestamp | tail -30
kubectl get sc                                   # adhar-local must be the default
kubectl get csinodes -o yaml | grep -A3 allocatable
kubectl get volumeattachments
```

**Add workers:**

```bash
adhar cluster scale <cluster> --workers 10 --env <environment> -f config.yaml
```

Pass `--env`: with the default `isolation: namespace`, every environment uses the cluster name `adhar`, so the name alone cannot tell the CLI which environment's settings to use.

`spec.storageClassName` cannot be changed. To move a PVC that has the wrong class, you must delete it.

### The autoscaler is not scaling

Pods are `Pending`, or the cluster is idle, but the number of workers does not change. This is usually a deliberate safety limit, and the platform resource records why:

```bash
kubectl get adharplatform -n adhar-system \
  -o jsonpath='{.items[0].status.autoscaling}{"\n"}'
# workers, lastScaleUp, lastScaleDown, underutilizedSince, lastReason
```

| `lastReason` says | Cause | Fix |
|---|---|---|
| `N pod(s) pending for capacity but maxWorkers=N reached` | The spending limit | Raise `autoscaling.maxWorkers` |
| `… waiting out the 3m0s scale-up cooldown` | The wait time after adding a worker, `scaleUpCooldown` (default 3m0s) | Wait, or lower the cooldown |
| `cluster idle for Xs of the required 10m0s` | The cluster has not been idle for `scaleDownDelay` yet (default 10m0s) | Wait, or lower the delay |
| `cluster idle … but minWorkers=N reached` | The lower limit | Lower `autoscaling.minWorkers` |
| `cluster idle but a worker was added recently; holding` (or `removed recently`) | Only one change per waiting period, so the cluster can settle | Wait |
| `… no worker is safe to drain: pod <ns>/<name> holds ReadWriteOnce volume <claim>` | A node with a ReadWriteOnce disk is never removed | Move or remove the disk if you need the node gone |

Pods stuck on taints, node affinity or a disk affinity conflict do not trigger a scale-up. A new worker is a copy of the existing ones, so it would not help them either.

### Storage saturation

| Symptom | Cause | Fix |
|---|---|---|
| Every SSO login returns 503, and `barman-cloud-wal-archive: … no space left on device` appears on every database at once | The in-cluster object store (RustFS) is where every platform database sends its backups by default. When its disk fills, backups fail everywhere, the databases cannot clear their logs (WAL), and their own disks fill. Keycloak usually runs out first | Grow the object store's claim, set a CNPG `retentionPolicy` on every database, then grow any Postgres claim that already filled |

**Check:**

```bash
kubectl -n adhar-system get pvc rustfs-data
kubectl -n adhar-system get clusters.postgresql.cnpg.io \
  -o custom-columns=NAME:.metadata.name,STATUS:.status.phase,LASTFAILED:.status.lastFailedBackup
```

**Grow a full Postgres claim:**

```bash
kubectl -n adhar-system patch pvc keycloak-db-1 --type merge \
  -p '{"spec":{"resources":{"requests":{"storage":"20Gi"}}}}'
```

In production, send backups to object storage outside the cluster, and alert when the object store's PVC is more than 80% full. See [Backup and Restore](/docs/guides/backup-and-restore).

## Secrets and OpenBao

*Production profile.* OpenBao is off locally.

| Symptom | Cause | Fix |
|---|---|---|
| `ExternalSecret`s sit in `SecretSyncedError` and their Secrets never appear | OpenBao is sealed (locked) or was never set up | Sync the `openbao` Application: `adhar gitops sync openbao`. Its `openbao-bootstrap` Job runs on every sync and safely repeats setup, unsealing and configuration |
| Same | `ClusterSecretStore/vault` is missing | Same sync; the bootstrap Job creates the configuration again |
| Same, and `vault` and `openbao` both keep failing | Both secret backends are on. Both create `ClusterSecretStore/vault` and `Service/vault` | Turn one off, then `adhar upgrade` |
| Same, for an ExternalSecret in an application namespace | It names `ClusterSecretStore/vault`, which only serves `adhar-system` | Use the namespace's own `SecretStore`, with OpenBao role `tenant` and ServiceAccount `adhar-secrets`. See [Manage Secrets End to End](/docs/guides/manage-secrets) |

**Check:**

```bash
kubectl -n adhar-system get pods -l app.kubernetes.io/name=openbao
kubectl -n adhar-system logs job/openbao-bootstrap
kubectl get clustersecretstore vault -o yaml
adhar stack conflicts
```

> **Note:** `adhar stack sync openbao` is not enough. It only asks Argo CD to compare again, and comparing an app that is already in sync does not start a sync, so the Job does not run. Use `adhar gitops sync openbao` or **Sync** in the Argo CD UI.

The unseal key and root token are in `Secret/openbao-keys`. In production, prefer automatic unsealing with a cloud key service (KMS).

## Policy denials

*Mostly production profile.* Locally, only `verify-supply-chain-images` (unsigned Harbor `library/*` images) blocks anything; the audit and enforce policy packs are off.

Kyverno policies are written in its CEL form (`policies.kyverno.io/v1`): `ValidatingPolicy`, `ImageValidatingPolicy`, `MutatingPolicy` and so on. A policy *blocks* when its `validationActions` is `[Deny]`, and only *reports* when it is `[Audit]`.

| Symptom | Cause | Fix |
|---|---|---|
| A deploy is rejected by an admission webhook, or an app is `Degraded` with a Kyverno message | A policy with `validationActions: [Deny]` matched the resource. The usual reasons are an unsigned image, a `:latest` tag, or a registry not on the allowed list | Fix the resource |
| A team's `HTTPRoute` is refused | `adhar-tenant-route-hostnames` blocks routes outside `adhar-system` that claim a hostname that is not the team's. A team may use `<app>.<env>.<domain>`, where `<env>` matches the namespace's `adhar.io/environment` label. Platform names such as `keycloak.<domain>` are refused | Use a hostname in your own environment |
| You added a `PolicyException` and the deploy is still rejected | Exceptions are honoured only from `adhar-system`, so a team cannot exempt its own workloads | Fix the resource, or ask the platform team to add the exception in the stack |
| Your own policy is applied but never blocks or reports anything | It is an old `kyverno.io` `ClusterPolicy` or `Policy`. Kyverno still accepts these, but they enforce **nothing** | Rewrite it as a `policies.kyverno.io/v1` policy. `adhar policy apply` warns about old ones |
| The `kyverno` Application keeps failing to sync after an upgrade | A pre-upgrade check found old `kyverno.io` policies still on the cluster, and holds the engine back until they are gone | Migrate or delete them. Do not set `acknowledgeLegacyPoliciesNotEnforced`: that only accepts the loss of enforcement |
| A policy reports failures but blocks nothing | It is an Audit policy. Every policy in `adhar-kyverno-policies` is Audit except `adhar-tenant-route-hostnames` | This is expected. Fix the finding in the resource |

The supply-chain pack ships twice, with the same rules: `adhar-supply-chain-policies` (Audit) reports, and `adhar-supply-chain-policies-enforce` (Deny) blocks. So the audit findings tell you what enforce will reject. The enforce policies skip platform namespaces, by name and by the `adhar.io/plane: control` label. Moving a rule from enforce to audit, or skipping a namespace, is a policy decision: make it in the stack, not with `kubectl`.

**Check:**

```bash
adhar policy status                 # pass/fail/warn per PolicyReport
adhar compliance --failures-only    # the same data, per control
adhar policy list                   # every CEL policy and its action
kubectl get validatingpolicies,imagevalidatingpolicies
kubectl get clusterpolicies.kyverno.io,policies.kyverno.io -A   # old policies: should be empty, or the type not found
```

## Common mistakes

| Symptom | Cause | Fix |
|---|---|---|
| You are looking at the wrong cluster | Another kube-context is selected | Run `kubectl config current-context` before anything else |
| `adhar up --recreate` "fixed" it but the data is gone | `--recreate` deletes the cluster | Run `adhar up` without it first; it continues where it stopped |
| `adhar up -f config.yaml` changed every environment | No `--env` | Always pass `--env <name>` |
| `adhar get apps` is empty | It lists your own applications, not platform packages | `adhar stack list --problems` |
| `Invalid username or password` for `user1@noreply.com` on a cloud | The test users exist only on a local (Kind) platform, so `adhar get secrets` does not list them elsewhere | Get the Keycloak admin login with `adhar get secrets`, then create a real user in the `adhar` realm |
| A `Project` is refused with `project exceeds the "<org>.<team>" team's tenant quota` | The team's projects together would pass the ceiling in the `adhar-tenant-quotas` ConfigMap. The key is `<organisation>.<team>`, else `default` | Raise that team's entry, or lower the project's quotas. See [Onboard a Team](/docs/guides/onboard-a-team#step-3--set-the-teams-quota-ceiling) |
| `adhar traces` finds nothing for your service | Traces are kept per organisation (tenant), and the CLI reads `adhar` unless told otherwise | `adhar traces search … --tenant <organisation>` |

## Debugging toolbox

```bash
adhar ai diagnose <package>          # AI-assisted investigation, if the AI layer is on
kubectl -n adhar-system logs deploy/argo-cd-argocd-server
kubectl get events -n adhar-system --sort-by=.lastTimestamp | tail -30
cilium status && hubble observe --since 5m --namespace <ns>   # needs the cilium and hubble CLIs; run `cilium hubble port-forward` first
```

Still stuck? Ask on [Slack](https://join.slack.com/t/adhar-io/shared_invite/zt-4e93jrspf-HpEo6FRHwi1LA05TEJUCVg) or open a [GitHub issue](https://github.com/adhar-io/adhar/issues).

## Next steps

- [Accessing the Platform](/docs/operations/accessing-the-platform): how a request reaches a service
- [CLI Reference](/docs/reference/cli): every diagnostic command
- [Customization](/docs/operations/customization): making a fix last
