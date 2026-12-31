---
title: "Customization"
section: "Operations"
order: 3
path: "/docs/operations/customization"
---

# Customization

This page shows how to make Adhar fit your organisation. You can turn packages on and off, change a package's settings, add your own package, and add new self-service APIs. Every change is a change to a file in the platform's **stack**: the set of package files, environments and ApplicationSets the platform installs.

One rule covers all of it: **you change a stack file, then `adhar upgrade` applies it.** Never `kubectl apply` or `kubectl edit` an object the platform manages, because Argo CD puts it back. If a routine change seems to need Go code, report it as a gap in the design.

## Get an editable copy of the stack

The stack built into the CLI is read-only. Write a copy into a new, empty directory once, and point the CLI at it:

```bash
adhar stack export ./stack             # the stack this binary was built with
export ADHAR_STACK_DIR=$PWD/stack      # every adhar command in this shell now uses it
```

- Keep the copy in your own Git repository, so every change is reviewed.
- After you upgrade the CLI, export again and carry your changes across before `adhar upgrade`. Otherwise you push the older stack.
- In the Adhar repository itself, name its tree instead: `--stack-dir platform/stack`.
- If you only want to toggle a package, the Console's Marketplace works too, with no copy. It makes the change as one commit in the platform's Gitea.

The paths on this page start with `stack/`, which is your copy.

## Pick the mechanism

```diagram
nop-change-routes
```

| Task | How |
|---|---|
| Turn a package on or off | Set `enabled` in its stack entry (`adhar stack enable <pkg>` does it) → `adhar upgrade` |
| Change a package's settings | Edit `values.yaml` → `generate-manifests.sh` → `adhar upgrade` |
| Add your own package | A new directory + `adhar-package.yaml` + an entry in the ApplicationSet and the environment config |
| Deploy team apps | A `CustomPackage` |
| Add a golden path | A Backstage scaffolder template (the CLI and the Console share it) |
| Add a self-service API | An XRD + a Composition (Crossplane) |
| Add a cloud provider | Implement the provider interface |
| Preview any change | `adhar upgrade --diff-only` |

## Why hand-edits do not stick

Argo CD keeps the cluster matching Git. Each platform package is an Argo CD `Application`. Its wanted state is a folder in the in-cluster Gitea repository `adhar/packages`. Argo CD compares the cluster with that folder all the time. With self-heal on, it overwrites anything that differs. A `kubectl edit` is a difference, so Argo CD undoes it, with no error message.

So the real source is your stack copy:

```diagram
gd-source-of-truth
```

> **Note:** The profile's ApplicationSet lives in the same repository, as `applicationset.yaml`. The Argo CD Application `adhar-platform-applicationset` keeps the live ApplicationSet equal to that file. That is how the Console's Marketplace turns a package on or off with one commit. From the CLI, edit the ApplicationSet in your stack copy and let `adhar upgrade` push it.

## Enable or disable a package

Each package has an entry in the stack with an `enabled` switch:

```yaml
- name: "velero"
  enabled: "true"                    # "true" turns it on, "false" turns it off
  namespace: "adhar-system"          # where it installs
  category: "core"                   # the top-level folder it lives in
  manifestPath: "core/velero/manifests"
```

The value is a quoted string, because the ApplicationSet picks entries by the label `enabled: "true"`.

```diagram
nop-stack-enable
```

The easy way is to let the CLI edit the entry. `adhar stack enable` and `adhar stack disable`:

- edit the profile's ApplicationSet and its matching environment config together
- check conflicts and dependencies first
- leave the change in your stack copy for review, without committing or pushing
- ask before writing (pass `--yes` in scripts and CI)

The local profile must stay a subset of production. So enabling a package locally also enables it in production, and disabling one in production also disables it locally.

1. Make the change.

   ```bash
   adhar stack list                     # every package: declared vs live state
   adhar stack enable velero
   adhar stack disable posthog
   ```

2. Review it before it reaches the cluster.

   ```bash
   git -C stack diff                    # the appset and its environment config (×2 if production changed too)
   adhar stack conflicts                # no rule broken
   adhar upgrade --diff-only            # the change ArgoCD will see
   ```

3. Apply it.

   ```bash
   adhar upgrade                        # update the foundation, push the stack, sync
   ```

**Check:** the package is declared on and running.

```bash
adhar stack status velero            # declared on, live Synced + Healthy
kubectl -n adhar-system get applications.argoproj.io velero   # SYNC Synced, HEALTH Healthy
```

Other `adhar stack` commands you will use:

```bash
adhar stack describe keycloak        # contract, live state, dependencies
adhar stack status                   # how much of the platform has caught up
adhar stack sync velero              # ask ArgoCD to compare a package now
```

> **Warning:** Disabling deletes things. With prune on (the platform default), Argo CD uninstalls the package. Its PersistentVolumes follow their reclaim policy, so data can go with them.

### Editing by hand

You can edit the entries yourself. Keep each ApplicationSet and its matching environment config the same; a test checks they match.

| Profile | ApplicationSet | Matching environment config |
|---|---|---|
| Local (Kind) | `stack/adhar-appset-local.yaml` | `stack/environments/local/config.yaml` |
| Production | `stack/adhar-appset-production.yaml` | `stack/environments/prod/config.yaml` |

Two more ApplicationSets sit beside them. `adhar-appset-workload.yaml` is the small profile installed on registered workload clusters. `adhar-appset-gitops.yaml` is a sample for `adhar gitops resolve`; bootstrap does not apply it.

The catalogue holds 105 packages, wired as 116 entries, because a few packages ship more than one variant. The local profile turns on 20 entries, and production turns on 85. `adhar stack list` gives the live answer for your profile.

`adhar upgrade` pushes your whole stack copy, so read `adhar upgrade --diff-only` first. A package toggled in the Marketplace keeps its state through the push, unless your stack copy changed the same package. The diff marks files that were last changed inside the cluster, by the Marketplace or by Kargo.

## Conflicts, advisories and dependencies

Every package installs into the shared `adhar-system` namespace. A **namespace** is like a folder in the cluster. Some pairs of packages create the same object. Two Applications that own one object flip between `OutOfSync` and `Synced`, both show `Degraded`, and neither says why. So the CLI refuses such a change up front.

| Kind | Rule | What happens |
|---|---|---|
| **Hard exclusion** | `vault` / `openbao`: both create `ClusterSecretStore/vault` and `Service/vault` | `adhar stack enable` refuses until you disable the other |
| **Hard exclusion** | `vllm-cpu` / `vllm-gpu`: both Deployments are named `vllm` and share one Service | `adhar stack enable` refuses until you disable the other |
| **Advisory** | `minio` / `rustfs`: both are S3 endpoints, but every consumer reads RustFS's root credentials | Warns, then goes ahead |
| **Dependency** | `agentgateway` ↔ `adhar-ai`; `vllm-cpu`/`vllm-gpu` → `vllm` | Warns that the partner is missing |

```bash
adhar stack conflicts     # the rules, and whether your profile breaks any
```

The rules live in `cmd/stack/profile.go` in the Adhar repository. `packages/CONFLICTS.md` in the stack explains the object clashes behind them, including the service-link clashes in [Add your own package](#add-your-own-package).

> **Note:** A single Kind node cannot run the whole catalogue. Check `kubectl top nodes` before you enable anything heavy. Too many packages is the usual reason a local cluster never settles.

## Anatomy of a package directory

Most packages are **pre-rendered Helm charts**. The chart is turned into plain YAML inside the stack. So the Git diff is exactly what changes in the cluster.

```text
stack/packages/security/cert-manager/
├── adhar-package.yaml        # the package contract (category, version,
│                             #   maintainer, provenance, stability, verification)
├── values.yaml               # the settings you change
├── generate-manifests.sh     # helm template … -f values.yaml > manifests/
└── manifests/
    ├── install.yaml          # what ArgoCD applies (generated)
    ├── cluster-issuers.yaml.tmpl  # filled in from the platform settings
    ├── civo-dns-webhook.yaml.tmpl
    └── servicemonitor.yaml   # hand-written extras live here too
```

| File | What to know |
|---|---|
| `manifests/install.yaml` | Generated. Hand-edits are lost the next time you render |
| `*.yaml.tmpl` | Filled in from the `AdharPlatform` settings when the controller copies the stack into Gitea; the `.tmpl` ending is dropped. This is how your host and email reach the stack without being written into its files |
| `adhar-package.yaml` | The package contract. CI fails a package without one (`hack/validate-packages.sh` in the Adhar repository checks it against `marketplace.schema.json`) |

## Retune a package

Every package change goes through the same steps. Everything before `adhar upgrade` happens in your stack copy and can be thrown away.

```diagram
do-package-change
```

This example runs cert-manager with two replicas and a stricter DNS-01 lookup. cert-manager is on in both profiles.

1. Change the settings in `stack/packages/security/cert-manager/values.yaml`.

   ```yaml
   replicaCount: 2                              # run two copies instead of one
   extraArgs:
     - --dns01-recursive-nameservers-only       # check DNS-01 records only through recursive nameservers
   ```

2. Render again. To change the chart version too, change `CHART_VERSION` at the top of the script.

   ```bash
   cd stack/packages/security/cert-manager
   ./generate-manifests.sh
   git diff manifests/install.yaml
   ```

   ```text
      spec:
   -    replicas: 1
   +    replicas: 2
          containers:
            - args:
   +            - --dns01-recursive-nameservers-only
   ```

   That diff is what will change in the cluster.

3. Preview and apply.

   ```bash
   adhar upgrade --diff-only     # show the change, touch nothing
   adhar upgrade                 # update the foundation, push the stack, refresh ArgoCD
   ```

**Check:** `adhar stack status cert-manager` shows it back at `Synced` and `Healthy`.

> **Warning:** Two rules apply to every `generate-manifests.sh`:
>
> - Render the chart's CRDs: pass `--include-crds`, or the chart's own switch (cert-manager uses `--set crds.enabled=true`). Without them the controller crash-loops on an unknown kind.
> - Render with `--namespace adhar-system`. Otherwise a chart writes a different namespace into its CA-injection annotations and APIService names.

## Add your own package

1. Create the directory.

   ```bash
   mkdir -p stack/packages/application/my-tool/manifests
   ```

   For a Helm chart, copy a neighbour's `generate-manifests.sh`. Otherwise put plain manifests in `manifests/`.

2. Write the contract, `adhar-package.yaml`. Every field below is required except `dependencies`. `category` must match the top-level folder the package sits in. `security/cert-manager/adhar-package.yaml` is a complete example.

   ```yaml
   apiVersion: marketplace.adhar.io/v1alpha1
   kind: AdharPackage
   name: my-tool
   category: application            # must match the folder: packages/application/
   version: "1.4.0"                 # your package's own version
   description: Internal tool for X.
   maintainer:
     name: Platform Team
     firstParty: false
   license: Apache-2.0
   adharCompatibility:
     minVersion: "0.1.0"
   provenance:
     sourceRepo: https://git.example.com/platform/my-tool
     signed: false
     cosignKeyless: false
     scanned: false
   planeAffinity: control-plane    # control-plane | data-plane | any
   stability: alpha                # alpha | beta | stable | community
   dependencies: []
   ```

3. Add the entry to **both** the ApplicationSet and the matching environment config.

   ```yaml
   - name: "my-tool"
     enabled: "true"
     namespace: "adhar-system"
     category: "application"
     manifestPath: "application/my-tool/manifests"
   ```

4. If the package has a web UI, ship an `HTTPRoute` so it gets `my-tool.<domain>` like every other package.

   ```yaml
   apiVersion: gateway.networking.k8s.io/v1
   kind: HTTPRoute
   metadata:
     name: my-tool
     namespace: adhar-system
   spec:
     parentRefs:
       - name: adhar-gateway                    # the platform's front door
         namespace: adhar-system
     hostnames: ["my-tool.adhar.localtest.me"]  # write the local domain; see below
     rules:
       - backendRefs:
           - name: my-tool                      # your Service
             port: 80
   ```

   Write the local domain as is. When the controller copies the stack into Gitea, it swaps `adhar.localtest.me` (with or without `:8443`) for your host in every file. So one manifest works on every platform.

5. Check and apply.

   ```bash
   adhar stack list | grep my-tool
   adhar upgrade
   ```

Three habits keep your package safe across upgrades:

- Keep it in its **own directory**, never inside a shipped package.
- Install it into `adhar-system`.
- Set `enableServiceLinks: false` on any pod that reads environment variables strictly. In the shared namespace, Kubernetes adds a `<NAME>_PORT` variable for every Service.

## Deploy team applications

Platform packages are for platform features. Team apps use a `CustomPackage`. It delivers an Argo CD `Application` or `ApplicationSet` through the platform's own Gitea, so the cluster never depends on your laptop or an outside Git server.

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: CustomPackage
metadata:
  name: my-app
  namespace: adhar-system
spec:
  argoCD:
    applicationFile: ./my-app/app.yaml   # the ArgoCD Application to deliver
  replicate: true                        # copy the package's files into the in-cluster Gitea
```

## Add a golden path

A **golden path** is a ready-made, supported starting point for a new service. It is a Backstage scaffolder template. The CLI and the Console read the same set: the `adhar/adhar-templates` repository in the platform's Gitea. The controller creates that repository at bootstrap, in every profile, as a pull mirror of `github.com/adhar-io/adhar-templates`.

Each template is a folder under `templates/` with a `template.yaml` and the `skeleton/` it fills in. Because the repository is a mirror, templates stay current without a platform release. A mirror cannot be pushed to, so a new template is a change to the upstream repository.

A new template needs:

- `templates/<id>/template.yaml`: a Backstage `scaffolder.backstage.io/v1beta3` Template with its parameters and steps.
- `templates/<id>/skeleton/`: the files to generate. The renderer supports `${{ values.<key> }}` and `{% if %}…{% endif %}`. A template that uses more than that fails with an error.
- `preview/kustomization.yaml` in the skeleton when the service answers at a URL of its own, so each new repository gets per-pull-request previews. The function, batch, workflow-worker and agent templates leave it out.
- `catalog-info.yaml`, `mkdocs.yml` and `docs/` in the skeleton, so the service shows up in the catalog with its docs.

Render every skeleton file before you merge. A file the renderer cannot read is left out of the new repository.

```bash
adhar application templates                 # what this platform offers
adhar application templates <template>      # one template's parameters
adhar application deploy my-app --template <template> --param key=value --wait   # --param repeats
```

With a template, leave `--path` off. The template says where its manifests live, and the CLI refuses a path with no `envs/` directory. See [Your First Service](/docs/getting-started/first-service).

The stack folder `packages/application/adhar-templates/` holds a different set of Backstage catalog templates. They are registered through the `targets` list in its `catalog-info.yaml`: `basic`, `app-with-bucket`, `microservice`, `frontend`, `data-pipeline` and `ml`. They are not in the mirrored set, so neither the Console nor `adhar application deploy --template` offers them.

> **Note:** Ship `.adhar/app.yaml` in the skeleton if the control plane should adopt the service. The `adhar-services` ApplicationSet picks up every organisation repository that has this file. So do not also create an Argo CD Application for it (leave out the `adhar:create-argocd-app` step): two Applications managing the same resources fight each other.

## Environments and config layers

Environments live in `stack/environments/` (`local`, `dev`, `test`, `prod`). Each has a `config.yaml` that lists that environment's packages. Moving a change from one environment to the next is a Git change, run by Kargo. See [Promote Across Environments](/docs/guides/promote-across-environments).

Your own `config.yaml` has four layers. Each one overrides the one before: `globalSettings → providers → environmentTemplates → environments`. Keep each environment block to what differs, and never put secrets in it. See [Configuration](/docs/getting-started/configuration).

## Extend the infrastructure APIs

The control plane (`platform/controlplane/` in the Adhar repository) ships self-service APIs built on Crossplane. Each API is an XRD (it defines the new resource kind) plus Compositions (each one says how to build it).

| To add | Write |
|---|---|
| A new way to build an existing API | A Composition that selects on your label |
| A new API | An XRD (`apiextensions.crossplane.io/v2`, `scope: Namespaced`, no claims) plus one Composition per way to build it |

Namespaced managed resources have no `spec.deletionPolicy`. Use `managementPolicies` to say what to keep. See [Control Plane](/docs/core-concepts/control-plane).

The control plane is built into the `adhar` binary and applied by the controller. So a new API reaches a cluster with an Adhar release. Release the controller before you push packages that use the new API.

## Add a provider

Implement the `Provider` interface (`platform/providers/interface.go`) and register it in `platform/providers/factory.go`. `platform/providers/civo/` is a small example.

Before you write one, check two easier options:

- The **`custom` provider** builds a kubeadm cluster on machines you already have.
- **`clusterMode: provided`**, on any provider, installs the platform onto a cluster that already exists. Adhar never changes or deletes that cluster.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `the stack built into adhar is read-only` | `adhar stack enable` needs an editable copy | `adhar stack export ./stack` and set `ADHAR_STACK_DIR` |
| Your `kubectl edit` disappears | Argo CD self-heal puts managed objects back | Change `values.yaml`, render again, `adhar upgrade` |
| A Marketplace toggle is undone after `adhar upgrade` | Your stack copy changed the same package's `enabled` flag, and the stack copy wins | Read `adhar upgrade --diff-only` first; set the flag you want in your stack copy |
| A matching test fails in CI | The appset and environment config differ, or a package is on locally but off in production | Use `adhar stack enable/disable`, which keeps both files and both profiles in step |
| Two packages both `Degraded`, no reason given | A hard exclusion is broken | `adhar stack conflicts` |
| Controller crash-loops on an unknown kind | Rendered without `--include-crds` | Add the flag and render again |
| A pod crashes reading `<NAME>_PORT` | Service-link variables in the shared namespace | `enableServiceLinks: false` |
| CI rejects a new package | Missing or incomplete `adhar-package.yaml` | Add every required field, run `hack/validate-packages.sh` |
| A new template never appears | `adhar/adhar-templates` in Gitea is a pull mirror and takes no pushes | Add it to the mirrored source repository |
| A package edit vanished after rendering | You edited the generated `install.yaml` | Change `values.yaml` and run `generate-manifests.sh` again |

## Next steps

- [CLI Reference](/docs/reference/cli): `adhar stack` and `adhar upgrade` in full.
- [Configuration](/docs/getting-started/configuration): the four config layers.
- [Control Plane](/docs/core-concepts/control-plane): XRDs and Compositions.
- [Troubleshooting](/docs/reference/troubleshooting): when a change does not settle.
