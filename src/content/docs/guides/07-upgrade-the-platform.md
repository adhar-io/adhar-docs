---
title: "Upgrade the Platform"
section: "Guides"
order: 7
path: "/docs/guides/upgrade-the-platform"
---

# Upgrade the Platform

When a new Adhar release comes out, someone has to move the platform onto it safely. This guide shows how. You preview exactly what will change before anything is touched, upgrade staging and then production, and learn how to back out. You also learn to bump one package's chart, and why every Argo CD Application re-syncs after an upgrade.

## What you'll build

```diagram
ngb-upgrade-phases
```

- A pre-flight record: versions, health, and a backup you have checked.
- A reviewed list of what the release changes in your GitOps repositories.
- An upgraded platform, with every Application back to `Synced`/`Healthy`.
- A package chart bump that goes through the same path.
- A rollback plan written down before you need it.

## Prerequisites

- A **staging** platform on the release you run in production: `kubectl -n adhar-system get adharplatform`.
- `kubectl` pointing at the right cluster. `adhar upgrade` acts on the **current** context: `kubectl config current-context`.
- A checkout of the `adhar` repository at the target release tag, with your customisations: `git -C adhar describe --tags`.
- The matching CLI: `adhar version`.
- A recent backup that you have restored from. See [Backup and Restore](/docs/guides/backup-and-restore).

## Five kinds of upgrade, done separately

An "upgrade" is several independent changes. Each one is done differently and undone differently.

| What | What changes | How | Undo by |
|---|---|---|---|
| **CLI** | The `adhar` binary on your machine. It carries the built-in foundation manifests | `brew upgrade adhar`, or a release archive | Installing the previous release archive |
| **Platform** | Foundation components, and the package stack in Gitea | `adhar upgrade` | The previous binary's `adhar upgrade`, plus a Git revert |
| **A package** | One chart's version or values | Edit, `./generate-manifests.sh`, `adhar upgrade` | Revert the commit, `adhar upgrade` |
| **Kubernetes** | The control plane and nodes of one cluster | `adhar cluster upgrade` | Per provider. Plan forward, not back |
| **Fleet Kubernetes** | Every registered data plane, in waves | `adhar fleet upgrade` | `--rollback-on-failure` |

Keep them apart. If you upgrade the platform and Kubernetes at the same time, a failure has twice as many possible causes.

## How `adhar upgrade` works

`adhar upgrade` brings a running platform in line with what the binary and the *stack* describe. The stack is the set of package definitions that Argo CD syncs. The command has two phases.

### Phase 1: update the foundation

The CLI first updates the platform's CRDs (the custom resource types). Then it re-applies its **built-in** manifests with server-side apply, in this order:

1. `gateway-api-crds`
2. `cilium`
3. `gateway`
4. `cnpg` (only with HA mode on, so that Gitea's database can use it; otherwise the `cnpg` package installs it through Argo CD)
5. `argocd`
6. `gitea`
7. `crossplane`
8. `controller-manager` (the in-cluster `adhar-controller-manager` Deployment)

Re-applying a manifest that did not change does nothing. Two things work differently during an upgrade:

- **The control-plane configuration is re-applied.** XRDs, Compositions, Functions, provider packages and Operations are normally applied only once. An upgrade applies them again, because rolling out a newer version is the point.
- **The controller image is kept.** The Deployment is updated, but its image stays the one that is running now (see [Step 4](#step-4--upgrade-staging)).

### Phase 2: compare and push the stack

1. The CLI clones the `packages` and `environments` repositories from the in-cluster Gitea.
2. It prepares the stack (the one built into the CLI, or the copy you named) exactly as it would on a fresh install.
3. It prints the files that differ, per repository.
4. After you say yes, it **force-pushes** the stack, re-applies the platform ApplicationSet, and asks Argo CD to refresh.

That list of differences is your whole safety check. Packages are pre-rendered manifests, so the Git diff *is* the cluster diff.

| Flag | What it does |
|---|---|
| `--diff-only` | Show the stack diff and stop. Skips phase 1. Changes nothing |
| `--yes`, `-y` | Apply without asking (for CI) |
| `--skip-foundation` | Skip phase 1. Only compare and push the stack |
| `--stack-dir <path>` | Use this stack directory |
| `--name <platform>` | The `AdharPlatform` to upgrade. Needed only when the cluster has more than one |

### Why every Application re-syncs afterwards

```diagram
ngb-upgrade-resync
```

Every platform Application follows the whole `packages` repository at `HEAD`. So any push to that repository, even a one-file change, gives every Application a new target. All of them flip to `OutOfSync` at once. Applications with PostSync hooks stay `Progressing` until their Jobs finish. This is expected, not a fault.

The CLI warns you first and counts your Applications, but only when `packages` really changed:

- Pushing the same content makes no commit, so nothing re-syncs.
- A change to `environments` alone re-syncs only the Kargo projects and AppProjects built from it.

## Step 1 — Pre-flight

Check that everything is healthy and take a backup, so you can tell new problems from old ones. Do this on staging first, then on production in a later window.

```bash
adhar version                                         # the CLI you are about to replace
kubectl -n adhar-system get deploy adhar-controller-manager \
  -o jsonpath='{.spec.template.spec.containers[?(@.name=="manager")].image}{"\n"}'
adhar get status                                      # platform conditions and package health
kubectl -n adhar-system get applications.argoproj.io | grep -v 'Synced *Healthy'
```

Then take a Velero backup. A backup is one small object:

```yaml
# pre-upgrade-backup.yaml
apiVersion: velero.io/v1
kind: Backup
metadata:
  name: pre-upgrade                 # use a new name for each upgrade
  namespace: adhar-system           # Velero's namespace on this platform
spec:
  ttl: 720h0m0s                     # keep it 30 days, then Velero deletes it
```

Apply it with `kubectl apply -f pre-upgrade-backup.yaml`. The shortcut `adhar backup create pre-upgrade --ttl 720h` makes the same object. Then confirm it finished:

```bash
adhar backup verify pre-upgrade
```

Some components change their database schema when the new version first starts, and cannot go back without a restore. The release notes name them. Back up each one's database separately before you start. Harbor's database, for example, is on a node-local volume that nothing else backs up:

```bash
kubectl -n adhar-system exec harbor-database-0 -c database -- pg_dumpall -U postgres > harbor-db-backup.sql
```

**List any legacy Kyverno policies.** The platform's policies use Kyverno's CEL kinds (`ValidatingPolicy`, `MutatingPolicy`, `GeneratingPolicy` and the like). The Kyverno engine the platform installs ignores the old `kyverno.io` `ClusterPolicy` and `Policy` objects, and its upgrade waits while any are left (see [Step 5](#step-5--wait-for-the-re-sync-to-settle)). The platform ships none, so anything listed here was made by hand:

```bash
kubectl get clusterpolicies.kyverno.io,policies.kyverno.io -A
kubectl get policyexceptions.kyverno.io,cleanuppolicies.kyverno.io,clustercleanuppolicies.kyverno.io -A
```

Rewrite each one as a CEL policy, or delete it, before you upgrade.

**Check:**

- `adhar get status` is green.
- The `grep -v` prints only the header line, so every Application is `Synced`/`Healthy`.
- `adhar backup verify` reports `Completed`.
- The Kyverno query prints `No resources found` for every kind.

> **Warning:** Do not start an upgrade on an unhealthy platform. If an Application is broken before the push, you cannot tell it apart from one the push broke.

Go through this checklist:

- [ ] Release notes read; breaking changes, one-way migrations and removed namespaces noted
- [ ] The same release already upgraded and left running for a while on staging
- [ ] Every Application `Synced`/`Healthy`, with no sync still running
- [ ] A pre-upgrade Velero backup checked, and CNPG `lastFailedBackup` empty on platform databases
- [ ] A separate database backup of every component the release migrates one way
- [ ] No legacy `kyverno.io` policy objects left
- [ ] Operator CLIs the release names (for example `kargo`) upgraded to match
- [ ] Object-store volume usage under 80%
- [ ] `kubectl get clusterproviderconfigs.<provider-group>` not empty (a healthy-looking platform can still have none)
- [ ] `kubectl config current-context` is the cluster you mean
- [ ] Your stack contains **every** customization you have made: values, enabled packages, your own packages
- [ ] Someone owns the rollback, and the previous release's binary is at hand

## Step 2 — Install the new CLI and check out the release

The stack is built into the CLI, so installing the new CLI brings the new stack.

```bash
brew update && brew upgrade adhar         # or unpack the release archive for your platform
adhar version
git -C adhar fetch --tags && git -C adhar checkout <target-tag>   # the release you are moving to
```

If you work on an exported copy of the stack (`ADHAR_STACK_DIR` or `--stack-dir`), export the new version and carry your changes over first. Otherwise you push the old stack. If your customisations live on a branch, rebase that branch onto the release tag instead of checking out the tag.

> **Warning:** Anything missing from your stack shows up in the next step as a difference, and the push overwrites it.

**Check:** `adhar version` shows the target release. The first line of `adhar upgrade` output, `Platform stack: …`, says which stack is in use.

## Step 3 — Preview with `--diff-only`

See exactly what the push would change, without changing anything.

```bash
cd adhar
adhar upgrade --diff-only
```

```text
▸ Comparing local stack against in-cluster GitOps repositories…
   packages: 3 file(s) differ
      M  core/velero/manifests/install.yaml
      M  security/cert-manager/manifests/install.yaml
      A  application/new-tool/manifests/install.yaml
   environments: no changes
```

Read every line:

| Line | Meaning | What to do |
|---|---|---|
| `M` in `packages` | Changed by the release, or by you | Look it up in the release diff if you do not recognise it |
| `A` in `packages` | A file the push adds | Make sure it is a package you expect |
| `D` (deleted) | Something in Gitea that is not in your stack, usually a change committed straight to Gitea | Copy it into your stack first, **or the push removes it** |
| Anything in `environments` | This repository holds team environments and promotion settings | Assume you would overwrite someone's change until you have shown otherwise |

**Check:** you can explain every line.

## Step 4 — Upgrade staging

### First, move the controller to the new image

`adhar upgrade` keeps the in-cluster controller's current image, because an operator who pinned a tag did so on purpose. (The exception is an image that can no longer be pulled.) Set the new image yourself first, so the controller's own logic matches the binary that is about to upgrade the platform:

```bash
kubectl -n adhar-system set image deploy/adhar-controller-manager \
  manager=ghcr.io/adhar-io/adhar:<target-tag>   # the tag adhar version reports
kubectl -n adhar-system rollout status deploy/adhar-controller-manager
```

**Check:** the rollout completes, and the image query from Step 1 prints the target tag.

### Then run the upgrade

Run the upgrade for real. It shows the diff again and asks before it pushes.

```bash
adhar upgrade             # asks "Push these changes and sync? [y/N]"
# adhar upgrade --yes     # no question, for CI
```

Phase 1 prints one line per component, marked done or failed. A failure names its component. Fix the cause and run `adhar upgrade` again; running it twice is safe.

**Check:** every foundation component is marked done, then the stack summary appears, then the push. The last lines depend on what was pushed:

| What changed | The CLI reports |
|---|---|
| `packages` | Argo CD is re-comparing all N applications |
| `environments` only | Pushed; the application fleet is not re-comparing |
| Nothing | Nothing to push; the stack is already in sync |

If the release notes say Cilium's settings changed, restart the Cilium agents once after phase 1. Some options, such as Hubble's, are read only when an agent starts:

```bash
kubectl -n adhar-system rollout restart ds/cilium
```

## Step 5 — Wait for the re-sync to settle

Every Application re-syncs after the push, so wait for that before you judge health.

```bash
watch -n 15 'kubectl -n adhar-system get applications.argoproj.io | grep -vc "Synced *Healthy"'
adhar get status
```

**Check:** the count of unhealthy Applications jumps to nearly all of them right after the push, then falls to `1` (the header line). Only then judge health. Look into any Application still `Degraded` once the rest have settled.

Two cases take longer:

- **The `kyverno` Application waits in a PreSync hook.** Before the Kyverno chart moves the engine forward, a hook checks for legacy `kyverno.io` policy objects. While any are left, the hook fails and Argo CD retries, so the old engine keeps running. Once the last one is gone, the engine rolls forward. Do not switch the check off: the new engine would then silently enforce nothing for those objects.
- **A sync that was already stuck.** If an Application's sync was waiting on a resource when you pushed, it keeps applying the **old** revision until that sync is stopped. Pushing fixes does nothing, and manual patches are undone. Stop the sync through the Argo CD API, then hard-refresh. [Troubleshooting](/docs/reference/troubleshooting) has the exact commands, including the `content-type` header you must send.

Then check that policies are enforced, not only synced:

```bash
kubectl get validatingpolicies,mutatingpolicies,imagevalidatingpolicies,generatingpolicies \
  -o custom-columns=KIND:.kind,NAME:.metadata.name,READY:.status.conditionStatus.ready
kubectl get clusterpolicies.kyverno.io,policies.kyverno.io -A     # expect: none
```

**Check:** every policy shows `READY` `true`, and no legacy objects are listed.

## Step 6 — Promote to production

Repeat Steps 1–5 on production, with the same binary and the same stack.

If you run workload clusters, the order depends on what you upgrade:

- **Platform releases** go to the management cluster, because that is where the platform runs.
- **Kubernetes versions** go to the management cluster **last**, after the workload clusters have proven the version.

**Check:** the same checks as Steps 4 and 5, on the production context.

## Bump one package

Each package is a Helm chart rendered ahead of time into plain manifests. Its directory holds three files:

| File | What it is |
|---|---|
| `values.yaml` | Your settings for the chart |
| `generate-manifests.sh` | Pins `CHART_VERSION` and renders the chart |
| `manifests/install.yaml` | The rendered output that Argo CD syncs. **Never edit it by hand** |

```diagram
do-package-change
```

1. **Change the version and re-render.** Set the new version in `generate-manifests.sh`:

   ```bash
   # platform/stack/packages/core/velero/generate-manifests.sh
   CHART_VERSION="<new version>"   # the chart version you are moving to
   ```

   Then render it and read the result. This diff is what the cluster gets:

   ```bash
   cd platform/stack/packages/core/velero
   ./generate-manifests.sh                      # helm template … -f values.yaml > manifests/install.yaml
   git diff --stat manifests/install.yaml       # how big the change is
   git diff manifests/install.yaml | less       # the change itself
   ```

2. **Check the render before you commit.**

   ```bash
   grep -c 'kind: CustomResourceDefinition' manifests/install.yaml   # chart ships crds/? keep --include-crds in the script
   grep -n '^  namespace:' manifests/install.yaml | grep -v adhar-system   # every package installs into adhar-system
   ```

   **Check:** the CRD count matches what the chart ships, and the namespace grep prints nothing. The one exception is `buildpack`, which keeps `kpack-system`.

3. **Commit, then run Steps 3–5.** `adhar upgrade --diff-only` shows this package's files, and `adhar upgrade` pushes them.

A CI job that re-renders and opens one pull request per bump turns this into routine review.

Turning a package on or off works the same way. In the stack, each package has an `enabled: "true"` or `"false"` entry. `adhar stack enable <package>` flips it in every file that must agree, and you review and push with `adhar upgrade`. See [Customization](/docs/operations/customization).

## Upgrade Kubernetes

Kubernetes upgrades in place: the control plane first, then the workers.

```bash
adhar cluster upgrade prod --version 1.37.2 -p digitalocean -f config.yaml
```

- The cluster name is the **environment name** from your `config.yaml`, not `clusterConfig.name`.
- On managed clusters (`clusterMode: managed`), use the provider's own upgrade process instead.
- Nodes added later by `adhar cluster scale` or the autoscaler join on the minor version the running control plane reports. So adding nodes during the window cannot leave the cluster mixed.
- `adhar cluster scale` builds the provider from the cluster's environment in `config.yaml` (its region and cluster settings), as `adhar up` did. So `--node-group batch` on a batch pool with no nodes left adds nodes of the environment's `batchPool.machineType`. Pass `--env` when the cluster name matches more than one environment.
- For many workload clusters at once, use `adhar fleet upgrade` in canary waves. See [Run a Multi-Cluster Fleet](/docs/guides/run-a-fleet).

## Roll back

Before you start, decide what triggers a rollback and who does it. For example: "any platform Application still `Degraded` after the re-sync has settled".

**A package change.** Revert the commit in your stack checkout and run `adhar upgrade`. Argo CD syncs the previous manifests. Every Application re-syncs again, which is expected.

**A platform release.** Use the previous binary's `adhar upgrade`, plus a Git revert. Its phase 1 applies the older built-in manifests.

```bash
git -C adhar checkout <previous-tag>       # the release you came from, with your customisations
# install the <previous-tag> binary from its release archive, then:
adhar version                              # confirm the old CLI
adhar upgrade --diff-only                  # the reverse diff: review it like a forward one
adhar upgrade
```

Two things need care on the way back:

- **One-way migrations.** A component that migrated its database on the way up (the release notes say which) does not run on the old schema. Restore its database backup from Step 1 first, then push the previous stack.
- **Kyverno policy kinds.** If the release moved policies to a new kind, a newer Kyverno engine refuses to create the older kind. Sync the `kyverno` Application back first, then the policy Applications.

> **Warning:** How each foundation component behaves when moved back a version, especially across CRD changes, is not documented. Rehearse a platform rollback on staging, and keep the pre-upgrade backups from Step 1 until production has run well for a while.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `… is not a platform stack directory` | `--stack-dir` or `ADHAR_STACK_DIR` names a directory with no `packages/` inside | Fix the path, or leave it out to use the built-in stack |
| `reading AdharPlatform adhar-system/…` | Wrong kubeconfig context, or a non-default platform name with more than one platform | Check `kubectl config current-context`; pass `--name` |
| `cloning gitea repo "packages": … Failed to connect` | The CLI clones through the Gitea route, and stale DNS points at an old load balancer | The CLI dials the Gateway's load-balancer IP directly when it can find one; otherwise fix DNS or the `cilium-gateway-*` Service |
| Clone fails with `403` on one machine only | A local Git credential helper returned an old Gitea password | The CLI turns helpers off for its clone; update the CLI |
| Every Application `OutOfSync` right after the push | Expected: all Applications follow the `packages` repository | Wait for the re-sync to settle |
| One Application keeps applying old manifests | A sync stuck on the previous revision | Stop the sync through the Argo CD API, then hard-refresh |
| The diff shows `D` lines you did not expect | Changes exist in Gitea but not in your stack | Copy them into the stack before pushing |
| The controller is still on the old image | By design: the running image is kept | `kubectl set image` as in Step 4 |
| The `kyverno` Application keeps retrying a PreSync hook | Legacy `kyverno.io` policy objects remain, so the engine upgrade waits | List them (Step 1); rewrite them as CEL policies or delete them |
| A policy Application stays `Degraded` | Argo CD checks policy health, and Kyverno could not make a policy Ready | `kubectl get validatingpolicies,mutatingpolicies,generatingpolicies`; read the policy's status |
| A hand-made `ClusterPolicy` stopped enforcing | The engine acts only on CEL policy kinds | Rewrite it as a `ValidatingPolicy` (or the matching CEL kind) |
| A re-rendered package crash-loops on an unknown kind | CRDs dropped from the render | Keep `--include-crds` in `generate-manifests.sh` |
| `adhar cluster upgrade` reports cluster not found | Used `clusterConfig.name` instead of the environment name, or left out `-f` | Pass the environment name and `-f config.yaml` |

## Next steps

- [Backup and Restore](/docs/guides/backup-and-restore) — the pre-upgrade backup, and how to prove it works.
- [Customization](/docs/operations/customization) — values, packages and your own additions to the stack.
- [Run a Multi-Cluster Fleet](/docs/guides/run-a-fleet) — `adhar fleet upgrade` across workload clusters.
- [CLI Reference](/docs/reference/cli) — every flag of `upgrade`, `cluster upgrade` and `fleet upgrade`.
