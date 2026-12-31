---
title: "Preview Environments per Pull Request"
section: "Guides"
order: 8
path: "/docs/guides/preview-environments"
---

# Preview Environments per Pull Request

A *preview environment* is a running copy of your service, built from one pull request (PR) and served at its own URL. Reviewers can click it and try the change before it merges. It appears when you label the PR, updates on every push, and disappears when the PR closes.

In this guide you opt a repository in with one file, label a PR, and check each stage from the label to the cleanup. The guide is for application teams and the platform engineers who support them.

## What you'll build

```diagram
hb-preview-lifecycle
```

- A repository opted in to previews with one file.
- A PR labelled `preview` that gets its own image, namespace and hostname.
- A preview that follows every push to the PR.
- Automatic cleanup on close, merge or unlabel, with nothing left behind.

## Prerequisites

- The `adhar-preview-environments` package on. It is on in the production profile and **off** in the local core. Check: `kubectl -n adhar-system get applicationset preview-environments`.
- The guardrail package `adhar-preview-environments-kyverno` on. It needs `kyverno` and is on in production. Check: `kubectl get generatingpolicy preview-namespace-guardrails`.
- The standard CI (`adhar-supply-chain`), which builds PR heads. Check: `kubectl -n adhar-system get eventlistener app-ci`.
- A service repository in the Gitea org `adhar`, ideally made from a golden path (see [Your First Service](/docs/getting-started/first-service)).

On a laptop, turn both packages on. On a single Kind node, keep to one or two open previews. `adhar stack enable` sets each package's `enabled: "true"` in the stack, and `adhar upgrade` pushes it:

```bash
adhar stack enable adhar-preview-environments adhar-preview-environments-kyverno
adhar upgrade
```

## How it works

There is no special preview operator, and no CI step creates or deletes environments. The whole feature is **one Argo CD ApplicationSet** (`preview-environments` in `adhar-system`) plus one Kyverno policy. An ApplicationSet is a template that stamps out one Argo CD Application per item it finds.

### One Application per repository and PR

The ApplicationSet combines two lists from Gitea (a *matrix generator*):

```diagram
hb-preview-matrix
```

| List | Picks | Detail |
|---|---|---|
| `scmProvider` | Every repository in the org whose **default branch** has `preview/kustomization.yaml` | That file is the opt-in |
| `pullRequest` | Each of those repositories' **open** PRs labelled `preview` | Asks Gitea again every 60 seconds (`requeueAfterSeconds: 60`). That is how fast the platform notices a push or a label change |

Each repository and PR pair becomes one Argo CD Application named `<repo>-pr-<number>`.

### What the ApplicationSet fills in for each PR

Your overlay names things once. The ApplicationSet adds the PR number and the head commit:

```diagram
ngb-preview-overrides
```

This is the template, shortened from the package's `20-preview-appset.yaml`. You do not write it; it shows what each preview gets:

```yaml
template:
  metadata:
    name: "{{ .repository }}-pr-{{ .number }}"            # e.g. orders-api-pr-42
    labels:
      adhar.io/preview: "true"
      adhar.io/preview-repo: "{{ .repository }}"
      adhar.io/preview-pr: "{{ .number }}"
    annotations:
      adhar.io/preview-url: "https://{{ .repository }}-pr-{{ .number }}.adhar.localtest.me:8443"
      adhar.io/preview-head-sha: "{{ .head_sha }}"
    finalizers:
      - resources-finalizer.argocd.argoproj.io          # deleting the Application deletes what it made
  spec:
    source:
      repoURL: "http://gitea-http.adhar-system.svc.cluster.local:3000/adhar/{{ .repository }}"
      targetRevision: "{{ .head_sha }}"                 # the PR's latest commit, not the branch name
      path: preview                                     # your overlay
      kustomize:
        namespace: "preview-{{ .repository }}-{{ .number }}"   # one namespace per PR
        images:                                         # same image NAME, tag swapped to the commit
          - "harbor-core.adhar-system.svc.cluster.local/library/{{ .repository }}:{{ .head_sha }}"
        patches:                                        # every HTTPRoute gets the per-PR hostname
          - target: {group: gateway.networking.k8s.io, kind: HTTPRoute}
            patch: |-
              - op: replace
                path: /spec/hostnames
                value: ["{{ .repository }}-pr-{{ .number }}.adhar.localtest.me"]
    destination:
      server: https://kubernetes.default.svc
      namespace: "preview-{{ .repository }}-{{ .number }}"
    syncPolicy:
      automated: {prune: true, selfHeal: true}
      managedNamespaceMetadata:
        labels: {adhar.io/plane: preview, adhar.io/preview: "true"}
      syncOptions: [CreateNamespace=true, ServerSideApply=true, SkipDryRunOnMissingResource=true]
```

Two details matter:

- **The domain is swapped in.** When the stack is copied into Gitea, `adhar.localtest.me` becomes your platform host, as in every package. The URL is `https://<repo>-pr-<number>.<your domain>` in the cloud, and `https://<repo>-pr-<number>.adhar.localtest.me:8443` locally.
- **Deleting cascades.** The ApplicationSet sets `preserveResourcesOnDeletion: false`. When a PR drops out of the list, its Application and everything it made are deleted.

### Where the image comes from

The `app-ci` Tekton pipeline tags every build twice: `:latest` and `:<commit sha>`. A separate trigger, `pr-preview-build`, builds the head of any PR labelled `preview`. It fires on the `opened`, `synchronized`, `reopened` and `label_updated` actions, and writes nothing back to `main`.

So the image the preview runs is the one built from this PR. A preview never quietly shows `:latest` from `main`.

### The guardrails

```diagram
ngb-preview-guardrails
```

Previews must not use up the cluster. The Kyverno `GeneratingPolicy` `preview-namespace-guardrails` matches every Namespace labelled `adhar.io/preview: "true"`. It creates two objects there: a ResourceQuota (a cap for the whole namespace) and a LimitRange (defaults and a cap per container).

| ResourceQuota `preview-quota` | | LimitRange `preview-limits` (per container) | cpu | memory |
|---|---|---|---|---|
| `requests.cpu` | `2` | `default` | `250m` | `256Mi` |
| `requests.memory` | `4Gi` | `defaultRequest` | `50m` | `64Mi` |
| `limits.cpu` | `4` | `max` | `1` | `2Gi` |
| `limits.memory` | `8Gi` | | | |
| `pods` | `20` | | | |
| `persistentvolumeclaims` | `2` | | | |
| `services.nodeports` / `services.loadbalancers` | `0` | | | |

The policy turns on two settings:

- `synchronize`: Kyverno keeps both objects matching the policy and recreates them if they are deleted. If the namespace loses the preview label, they are removed.
- `generateExisting`: previews that already exist when the policy arrives get both objects too.

> **Note:** Kyverno acts only on its CEL policy kinds (`ValidatingPolicy`, `GeneratingPolicy` and the like). It refuses a new legacy `ClusterPolicy`, and enforces nothing for one that already exists. Write extra preview rules as CEL policies.

> **Warning:** The sample `adhar-appset-gitops.yaml`, which bootstrap does not apply, turns on the preview ApplicationSet but not the guardrails. If you build a profile from it, turn on `adhar-preview-environments-kyverno` too. Without it, previews run with no quota.

## Step 1 — Opt the repository in

This one file tells the platform the repository wants previews. It must be on the **default branch**. A repository made from a web-service or web-app golden path already has one. The function, batch, workflow-worker and agent templates do not include it, and nor does a repository you brought yourself. For those, add it:

```yaml
# preview/kustomization.yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources:
  - ../manifests              # or ../deploy: wherever this repo's manifests live
patches:
  # 1. Give the image the exact NAME the ApplicationSet looks for. The repo name must
  #    equal the image name in Harbor. `latest` is only a stand-in for the commit tag.
  - patch: |-
      apiVersion: apps/v1
      kind: Deployment
      metadata:
        name: orders-api
      spec:
        replicas: 1           # a preview does not need production's replica count
        template:
          spec:
            containers:
              - name: app
                image: harbor-core.adhar-system.svc.cluster.local/library/orders-api:latest
  # 2. Label the Namespace as a preview, so the guardrail policy finds it.
  - target:
      kind: Namespace
    patch: |-
      - op: add
        path: /metadata/labels/adhar.io~1plane
        value: preview
      - op: add
        path: /metadata/labels/adhar.io~1preview
        value: "true"
```

The overlay must get three things right:

| Requirement | Why |
|---|---|
| **Include a Namespace** in the resources, through `../manifests` or directly | Kustomize renames it to `preview-<repo>-<number>`, and Argo CD then owns it, so cleanup deletes it. A namespace made only by `CreateNamespace=true` is not owned and outlives the preview |
| **Use the exact image name** `harbor-core.adhar-system.svc.cluster.local/library/<repo>` | The tag swap matches on the name. Any other name keeps its original tag |
| **Include an HTTPRoute** if you want a URL | The hostname patch replaces the route's hostnames. With no route, the preview runs but nothing sends traffic to it |

**Check:** `kubectl kustomize preview/` renders with no errors, and shows the Namespace with both labels.

> **Note:** A PR that **adds** `preview/` does not get a preview itself, because the platform reads the default branch. The first preview starts after that change merges.

## Step 2 — Label a pull request

The label is how you ask for a preview. Open a PR, then add the label **`preview`** in Gitea. If the label does not exist in the repository yet, create it first.

The label sends Gitea's `pull_request` webhook to the `app-ci` EventListener, which builds the PR's latest commit:

```bash
kubectl -n adhar-system get pipelineruns --sort-by=.metadata.creationTimestamp | tail -3
```

**Check:** a new `app-pr-ci-orders-api-…` run succeeds and pushes `library/orders-api:<head sha>` to Harbor.

> **Note:** PRs from forks get no preview. Their branch cannot be cloned from the base repository, so the build fails at clone.

## Step 3 — See the Application appear

Within a minute the ApplicationSet notices the label and makes the Application.

```bash
kubectl -n adhar-system get applications.argoproj.io -l adhar.io/preview=true
kubectl -n adhar-system get application orders-api-pr-42 \
  -o jsonpath='{.metadata.annotations.adhar\.io/preview-url}{"\n"}{.metadata.annotations.adhar\.io/preview-head-sha}{"\n"}'
```

**Check:** `orders-api-pr-42` appears within one 60-second poll of the label. The annotations give the preview URL and the commit it runs. The Application may show `Degraded` until the image from Step 2 exists, then turns `Healthy`.

## Step 4 — Check the namespace and the guardrails

Make sure the preview got its own namespace, its limits, and the right image.

```bash
kubectl get namespace preview-orders-api-42 --show-labels
kubectl -n preview-orders-api-42 get resourcequota,limitrange
kubectl -n preview-orders-api-42 get deploy,svc,httproute
kubectl -n preview-orders-api-42 get deploy orders-api \
  -o jsonpath='{.spec.template.spec.containers[0].image}{"\n"}'
```

**Check:**

- The namespace has `adhar.io/plane=preview` and `adhar.io/preview=true`.
- `preview-quota` and `preview-limits` exist.
- The Deployment's image ends in `:<head sha>`.
- The HTTPRoute's hostname is `orders-api-pr-42.<your domain>`.

## Step 5 — Open the preview

Call the preview's URL to see it answer.

```bash
curl -sk https://orders-api-pr-42.platform.example.com/healthz     # cloud
curl -sk https://orders-api-pr-42.adhar.localtest.me:8443/healthz  # local
```

**Check:** HTTP 200.

> **Warning:** Previews have no login. Anyone who can reach the platform Gateway can open them: `localhost:8443` locally, or whatever sits in front of the Gateway in the cloud (usually a private load balancer or VPN). Give previews **made-up test data only**, and never point one at a production database.

The missing login is on purpose. Every other platform UI sits behind a Keycloak sign-in proxy, which needs a Keycloak client per hostname. Preview hostnames come and go with PRs, so a client per PR would need its own controller, which is exactly the operator this design avoids.

## Step 6 — Push, and see it follow

Push another commit to the PR branch. Three things happen:

1. `app-ci` builds the new commit (`synchronized` action).
2. The ApplicationSet sees the new `head_sha` on its next poll.
3. Argo CD syncs the same Application to the new commit and image tag.

**Check:** run the `preview-head-sha` query from Step 3 again. It shows the new commit, and the Deployment rolls to the matching image. The URL stays the same.

## Step 7 — Close the PR and check the cleanup

Close or merge the PR, or remove the `preview` label. Then:

1. The PR drops out of the ApplicationSet's list, and its Application is deleted.
2. The `resources-finalizer.argocd.argoproj.io` finalizer (a cleanup step that runs before deletion) deletes everything the Application owned, including the Namespace.
3. The quota and limit range go with the namespace.

```bash
kubectl -n adhar-system get application orders-api-pr-42          # NotFound
kubectl get namespace preview-orders-api-42                        # NotFound, or Terminating briefly
```

**Check:** both are gone after the next poll. There is no cleanup job and nothing to delete by hand.

## What previews do not do

| Not provided | What to do instead |
|---|---|
| Cleanup of an **abandoned but still open** PR | A preview lives as long as its PR is open and labelled; the quota caps its cost. Close stale PRs or remove the label. No stale-PR cleaner ships |
| A database per preview | Previews get only what the overlay declares. For a throwaway CNPG database or other per-repo needs, copy the single-repo ApplicationSet in `examples/preview-environments-appset.yaml` into the `environments` repo and extend it |
| Login on preview URLs | On purpose (Step 5); keep previews internal |
| Previews for fork PRs | The build cannot clone a fork's branch; push the branch into the org repository |
| vcluster-backed previews | Previews are namespaces only |
| Network policy, TTL labels or Pod Security labels on preview namespaces | The guardrail policy adds exactly a ResourceQuota and a LimitRange. Add more through your own Kyverno CEL policies |
| Previews for the platform's own repos | `app-ci` ignores `adhar`, `adhar-ui`, `adhar-kit`, `packages`, `environments`, `templates`, `adhar-templates` and `performance-tests` |

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| No Application after labelling | `preview/kustomization.yaml` is only on the PR branch | Merge it to the default branch first |
| No Application, and the overlay is on the default branch | The label is not exactly `preview`, the repo is outside the `adhar` org, or the package is off | Check the label; read the status conditions of `kubectl -n adhar-system get applicationset preview-environments -o yaml` |
| Application `Degraded` with `ImagePullBackOff` | No image for the commit: the build failed, it is a fork PR, or the image name differs from the repo name | Check the PipelineRun; make the image name `library/<repo>` |
| Pods rejected with `exceeded quota` or `must specify requests` | The preview quota. The LimitRange fills in defaults only up to its `max` | Lower replicas and requests in the overlay; stay within the quota table |
| The preview runs but has no URL | No HTTPRoute in the overlay's resources | Add the route to `../manifests` or the overlay |
| Namespace left behind after close | The overlay does not include the Namespace, so Argo CD never owned it | Include it as a resource; delete the leftover by hand once |
| Preview shows old code after a push | The ApplicationSet has not polled yet, or the build is still running | Wait one 60-second poll after the build finishes; check the `preview-head-sha` annotation |
| No ResourceQuota in the preview namespace | `adhar-preview-environments-kyverno` or `kyverno` is off (the sample `adhar-appset-gitops.yaml` leaves out the guardrails), or the policy is not Ready | Turn both packages on; `kubectl get generatingpolicy preview-namespace-guardrails` |
| Many previews `Pending` | Previews use real capacity: N previews × the quota must fit the cluster | Close stale PRs; add nodes |

## Next steps

- [Your First Service](/docs/getting-started/first-service) — make a service to preview.
- [Promote Across Environments](/docs/guides/promote-across-environments) — what happens after the PR merges.
- [Customization](/docs/operations/customization) — turn on the preview packages, or add your own guardrail policies.
- [Security Best Practices](/docs/security/security-best-practices) — why previews without login must stay internal.
