---
title: "Promote Across Environments"
section: "Guides"
order: 2
path: "/docs/guides/promote-across-environments"
---

# Promote Across Environments

**Promotion** means moving a tested version of your app to the next environment: dev → test → prod. This guide moves one app along that chain, then back again when a release goes wrong. You need an app that already builds through the platform's CI.

## What you'll build

```diagram
ha-promotion-chain
```

On Adhar, a promotion is a **Git change**. It works like this:

1. One build makes one signed image.
2. [Kargo](https://kargo.io), the promotion tool, records that image as **Freight**: a record of the image's exact fingerprint (its **digest**, `sha256:…`).
3. Kargo moves the same Freight from **Stage** to Stage. A Stage is Kargo's name for one environment in the chain.
4. Each move writes the environment's files, with the digest filled in, to that environment's Git branch.
5. Argo CD, which copies Git into the cluster, applies the commit.

Nothing is rebuilt between environments. What you tested is exactly what you ship.

> **Note:** The environments are called `dev`, `test` and `prod`. The `Project` schema accepts only those names for `environments[].name` and `tier`. If you usually say `staging` and `production`, use `test` and `prod` instead.

## Prerequisites

- **Kargo, Argo Rollouts and cert-manager.** Kargo does the promotion. Argo Rollouts runs the workload. cert-manager makes the certificates Kargo's webhook needs. Check with `adhar stack status kargo`, `adhar stack status argo-rollout` and `adhar stack status cert-manager`. All three are on in both the local and production profiles, so this works on a laptop too.
- **A Project with environments, in `adhar-system`.** It owns the namespaces, the Stages and the promotion rules. Check with `kubectl -n adhar-system get projects.platform.adhar.io`. This guide uses a project called `payments`; see [Onboard a Team](/docs/guides/onboard-a-team).
- **An app repository in the `adhar` Gitea organisation, built by `app-ci`.** This guide uses `adhar/checkout`. It needs one successful `app-ci` run, because Kargo watches the image CI publishes to Harbor.
- **The Kargo UI (`https://kargo.<host>`) or the `kargo` CLI**, to look at Freight.

## How it works

Two objects set up everything promotion needs:

```diagram
nga-promotion-objects
```

**The `Project` says where the environments live, who may change them, and the order.** It makes one `Environment` per entry. By default these are `dev`, `test` and `prod`, in the namespaces `<project>-dev`, `<project>-test` and `<project>-prod`. It lists them on `status.environments`. In its home namespace `<project>` it also makes:

- the Kargo `Project`;
- a `ProjectConfig` with the promotion rules: dev and test promote automatically, prod never does;
- the Stages `dev`, `test` and `prod`, in that order. `dev` takes Freight from each app's Warehouse. Each later Stage takes it only from the Stage before it.

Stages belong to the project, not the app. Every app in the project goes through the same three.

**The `Application` says what gets promoted.** Its default composition, `application-multienv`, reads the project's `status.environments`, so an app never guesses a namespace. It makes:

- one Argo CD Application `<project>-<app>-<env>` per environment. It copies the **rendered branch** `stage/<env>` of your repository into that environment's namespace, and keeps it in sync. Its annotation `kargo.akuity.io/authorized-stage: <project>:<env>` names the only Stage allowed to update it.
- one Kargo **Warehouse** `<app>` in namespace `<project>`. It watches the image `<imageRegistry>/<app>` (Harbor's `library` project by default). It accepts only tags that are a full 40-character commit SHA, which is what `app-ci` signs.
- a one-off Job that creates each `stage/<env>` branch from `main`, so Argo CD has something to sync before the first promotion.

**A promotion is a commit on `stage/<env>`.** Each promotion runs these steps for the app being moved:

```diagram
ha-promotion-steps
```

| Step | What it does |
|---|---|
| `git-clone` | Checks out `main` into `./src` and `stage/<env>` into `./out` |
| `kustomize-set-image` | Writes the image **digest** into `./src/deploy/envs/<env>/kustomization.yaml`. This edit stays in Kargo's copy and never reaches `main` |
| `git-clear` | Empties `./out` |
| `kustomize-build` | Builds the final files into `./out/manifests.yaml` |
| `git-commit` | Records `promote(<env>): <app> <image>@sha256:… [skip ci]`. `[skip ci]` stops the commit from starting another build |
| `git-push` | Pushes to `stage/<env>` |
| `argocd-update` | Waits until Argo CD has applied that commit and the app is Healthy |

So:

- A promotion writes only to its own environment's branch. It cannot change another environment's replicas, hostname or limits.
- Kargo never writes to the cluster. The cluster changes only when Argo CD syncs the commit.

**Why the digest, not the tag.** CI pushes every build as `:latest` and `:<commit sha>`, and cosign signs it. A later build can move a tag, but a digest always means the same bytes. Pinning `sha256:…` makes the cluster run exactly what passed scanning and signing, and lets the signature policy check it.

## Step 1 — Put the overlays in the repository

Each environment needs its own small folder of settings, called an **overlay** (a Kustomize file that changes the shared base). The pipeline `app-onboard-environments` in `adhar-system` writes them for you. It runs two tasks:

| Task | What it does |
|---|---|
| `app-env-scaffold` | Writes `deploy/base` and one `deploy/envs/<env>` per environment of the project, and pushes them to `main`. It takes the namespaces and the image registry from the Project's `status` |
| `app-env-register` | Creates an `Application` named after the repository, in `adhar-system`, which makes the objects described above |

Start the pipeline with this file:

```yaml
# onboard-checkout.yaml
apiVersion: tekton.dev/v1
kind: PipelineRun
metadata:
  generateName: onboard-checkout-      # each run gets a new name
  namespace: adhar-system
spec:
  pipelineRef:
    name: app-onboard-environments
  taskRunTemplate:
    serviceAccountName: adhar-pipeline   # may read projects and write applications
  params:
    - { name: repo-name, value: checkout }   # the Gitea repo adhar/checkout
    - { name: project,   value: payments }   # read from adhar-system
    - { name: port,      value: "8080" }     # the container port
```

```bash
kubectl create -f onboard-checkout.yaml
```

Use `kubectl create`, not `apply`. `generateName` gives each run a new name, and `apply` needs a fixed name. Running it again is safe: it does not touch a repository that already has `deploy/envs`.

The `main` branch now has:

```text
deploy/
├── base/
│   ├── kustomization.yaml
│   ├── rollout.yaml        # an Argo Rollout: 25% → 50% of traffic, with pauses
│   └── service.yaml
└── envs/
    ├── dev/kustomization.yaml
    ├── test/kustomization.yaml
    └── prod/kustomization.yaml
```

**Check:**

```bash
kubectl -n adhar-system get pipelineruns | grep onboard-checkout
kubectl -n adhar-system get applications.platform.adhar.io checkout
kubectl -n adhar-system get applications.argoproj.io | grep payments-checkout
git ls-remote https://gitea.<host>/adhar/checkout.git 'refs/heads/stage/*'
```

- The PipelineRun says `Succeeded`.
- The `Application` exists, and its status counts healthy environments (`n/3 environments healthy`).
- Argo CD lists `payments-checkout-dev`, `payments-checkout-test` and `payments-checkout-prod`.
- The branches `stage/dev`, `stage/test` and `stage/prod` exist.

## Step 2 — Own the per-environment configuration

Anything that differs in one environment goes in that environment's overlay on `main`. The scaffold starts you with different replica counts and pauses (`10s` in dev, `30s` in test, `120s` in prod). This is the prod overlay:

```yaml
# deploy/envs/prod/kustomization.yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: payments-prod          # from Project.status.environments — never edit by hand
resources:
  - ../../base                    # start from the shared files
images:                           # KARGO OWNS THIS BLOCK — it rewrites it on every promotion
  - name: harbor-core.adhar-system.svc.cluster.local/library/checkout
    newTag: latest                # a placeholder; the rendered branch always has a digest
patches:                          # YOU OWN THESE — settings for prod only
  - target: { kind: Rollout, name: checkout }
    patch: |-
      - op: replace
        path: /spec/replicas
        value: 2
      - op: replace
        path: /spec/strategy/canary/steps/1/pause/duration
        value: 120s
      - op: replace
        path: /spec/strategy/canary/steps/3/pause/duration
        value: 120s
```

Add your own patches here: resource limits, a feature flag in a ConfigMap, a different hostname. Two rules:

1. **Never edit the `images:` block.** Every promotion overwrites it, so a hand edit changes nothing and only confuses the next reader.
2. **Config changes go out with the next promotion.** Argo CD syncs `stage/<env>`, not `main`. A patch you commit to `deploy/envs/prod` reaches prod only when the next promotion into prod rebuilds the files. Review prod overlay changes as carefully as a release.

**Check:** each environment builds what you expect, before you push.

```bash
kustomize build deploy/envs/prod | grep -E 'namespace:|replicas:|image:'
```

## Step 3 — Watch the first promotion

Dev and test promote by themselves, so in this step you only watch. Push a change to the app's code. Then:

1. `app-ci` builds, tests, scans, signs and publishes the image.
2. The Warehouse finds the image and makes Freight.
3. The dev Stage promotes it automatically.
4. Once dev's Rollout is Healthy, test promotes the same Freight.

See the Freight and where it is:

```bash
kargo get freight --project payments
kargo get stages --project payments
```

Or open `https://kargo.<host>` and pick project `payments`. You see the Warehouse, the three Stages, and the Freight each one holds.

**Check:** the promotion commit is on `stage/dev`, not on `main`, and the cluster runs the digest it names.

```bash
git fetch origin
git log --oneline -3 origin/stage/dev
git show origin/stage/dev:manifests.yaml | grep 'image:'
kubectl -n payments-dev get rollout checkout \
  -o jsonpath='{.spec.template.spec.containers[0].image}{"\n"}'
```

- The log shows a `promote(dev): checkout …@sha256:… [skip ci]` commit.
- The file and the live Rollout both end in `@sha256:` with the same digest.

## Step 4 — Promote to prod with a Release

Prod is never promoted automatically, and the team can only look (`view`) in the prod namespace by default. So a prod change arrives as a **`Release`**: a small file that says "move this Freight into this environment", which people can review and list.

```diagram
nga-release-flow
```

Behind the scenes, the Release runs a one-off Job as the ServiceAccount `adhar-release` in the project namespace. The Job creates a Kargo `Promotion` for the project's Stage named after the environment, here `prod`. Kargo takes the steps from the Stage, so a Release cannot bring its own, different steps.

1. Find the Freight that test is running:

   ```bash
   kargo get freight --project payments
   ```

   Use the Freight **name** (the 40-character hash), not its alias. An alias looks like a name but finds nothing.

2. Write the Release. Put it in the project's own namespace, `payments`:

   ```yaml
   # release-checkout-prod.yaml
   apiVersion: platform.adhar.io/v1alpha1
   kind: Release
   metadata:
     name: checkout-prod-1             # a new Release for every promotion; they cannot be changed later
     namespace: payments               # the project's namespace
   spec:
     parameters:
       project: payments               # the Kargo project the Stage lives in
       application: checkout           # whose Warehouse made the Freight
       environment: prod               # dev | test | prod → the project's Stage `prod`
       freight: f7c9e2a1b4d8365f0a9c1e7b2d4f6a8c3e5b7d91   # the Freight name from step 1
       reason: "CHANGE-1234 — approved by the release owner"   # saved on the Promotion
   ```

   A Release outside `adhar-system` may name only a project in the organisation that owns the Release's namespace; any other project is refused. A Release in `adhar-system` (platform staff only) may name any project.

3. Commit it to the repository your team syncs for these objects, and Argo CD applies it. Or, if your role allows it, apply it yourself:

   ```bash
   kubectl auth can-i create releases.platform.adhar.io -n payments
   kubectl apply -f release-checkout-prod.yaml
   ```

The shortcut `adhar release create` makes the same object in the project's namespace:

```bash
adhar release create checkout-prod-1 --project payments --app checkout --env prod \
  --freight f7c9e2a1b4d8365f0a9c1e7b2d4f6a8c3e5b7d91 --reason "CHANGE-1234"
```

`kargo promote --project payments --stage prod --freight <freight-name>` also promotes, but leaves no object to review.

**Check:**

```bash
adhar release status checkout-prod-1 --project payments
kubectl -n payments get releases.platform.adhar.io checkout-prod-1 \
  -o jsonpath='{.status.phase}{"  "}{.status.stage}{"\n"}'
kubectl -n payments get promotions -l adhar.io/release=checkout-prod-1
```

- The Release goes from `Pending` to `Submitted`, with stage `prod`. `Submitted` means Kargo has the Promotion. It does not yet mean prod runs the new image.
- The Promotion has the labels `adhar.io/project`, `adhar.io/application`, `adhar.io/environment` and `adhar.io/release`, and the annotations `adhar.io/reason` and `adhar.io/released-by`.
- The Promotion reaches `Succeeded`. That happens only after Argo CD has applied the commit and the prod Rollout is Healthy.

If the Release says `Failed`, read the logs of its Job, `release-<release-name>`, in the project namespace:

```bash
kubectl -n payments logs job/release-checkout-prod-1
```

## Step 5 — Roll back

To undo a bad release, promote the **older** Freight again. Nothing is rebuilt and nothing is edited by hand.

1. Find the Freight prod ran before:

   ```bash
   kargo get freight --project payments
   ```

2. Write a new Release that names it. It must be a new object, because Promotions cannot be changed:

   ```yaml
   apiVersion: platform.adhar.io/v1alpha1
   kind: Release
   metadata:
     name: checkout-prod-1-rollback
     namespace: payments
   spec:
     parameters:
       project: payments
       application: checkout
       environment: prod
       freight: <previous-freight-name>   # the older Freight
       reason: "INC-88 — roll back checkout to the previous release"
   ```

3. Commit or apply it, as in Step 4. `adhar release list --project payments` shows every Release in the project's namespace, with its environment, Freight and age. Use it to find the one to go back to.

**Check:** as in Step 4. The Release reaches `Submitted`, its Promotion reaches `Succeeded`, and the prod Rollout runs the previous digest.

**If Kargo itself is down,** you can still roll back in Git. Run `git revert` on the latest `promote(prod): …` commit on `stage/prod` and push. Argo CD applies the previous files. Kargo then shows the wrong Freight for prod until the next promotion, so use this only in an emergency and follow it with a proper Release.

> **Warning:** Do not roll back with `kubectl`. Argo CD puts back anything that differs from Git, so it undoes a `kubectl set image` or `kubectl edit`, and the record of what happened is lost.

## The platform's own promotion

The Kargo UI shows a second project, `adhar-environments`. The `kargo` package creates it to promote the platform's *own* settings, with the same three stages and the same rules: dev and test automatic, prod manual. Those settings live in `platform/stack/environments/<env>/config.yaml` (`dev`, `test`, `prod`, plus `local`). You don't need it to promote apps.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `Application` stuck `Pending`: `waiting for project "…" to publish its environments` | The Project is missing, in another namespace, or not ready yet | Create the Project in the same namespace as the Application; `kubectl -n adhar-system get projects.platform.adhar.io` |
| `app-env-scaffold` fails: `Project … has not published its environments yet` | Same cause, seen from the pipeline | Wait for the Project's `READY=True`, then run it again |
| Schema error on `staging` or `production` | Only `dev`, `test` and `prod` are allowed | Rename the environment |
| No Freight ever appears | Kargo is off, CI has not published an image, or the Warehouse watches another repository | `adhar stack status kargo`; look in Harbor for `library/<app>`; set `parameters.image.repository` if you publish elsewhere |
| Warehouse finds no Freight, but images are in Harbor | It accepts only full 40-character commit-SHA tags | Publish through `app-ci`; `latest` and other tags are ignored on purpose |
| Freight in dev never reaches test | dev's Rollout is not Healthy, so dev has not passed it on | `kubectl -n payments-dev get rollout checkout`; fix dev first |
| prod never moves by itself | On purpose: `autoPromote` is false for prod | Create a Release |
| Release `Failed` | The Job could not create the Promotion: an alias was used, or prod cannot take that Freight yet | `kubectl -n payments logs job/release-<name>`; use the 40-character Freight name that test has passed |
| Release `SYNCED=False`, message ends `a release promotes only its own organisation's projects` | The Release's namespace belongs to a different organisation from the project | Create it in the project's own namespace |
| Promotion commit fails to push, and `kargo-git` is not Ready | The organisation's store `tenant-<organisation>` does not serve this namespace, or the organisation's credentials are not ready | `kubectl -n payments get externalsecret kargo-git`; check the Organisation's `CredentialsReady` condition |
| Release `Submitted` but prod has not changed | The Promotion is still running, or failed inside Kargo | `kubectl -n payments get promotions -l adhar.io/release=<name>`; open the Stage in the Kargo UI |
| Argo CD refuses the sync: destination not permitted | The overlay's namespace is not one of the Project's environments, or the repository is outside the organisation | Do not edit `namespace:` by hand; add other repositories with `allowedSourceRepos` |
| A config patch on `main` has not reached prod | Argo CD syncs `stage/prod`, and only a promotion into prod rewrites it | Create a new Release; it may name the Freight prod already runs |
| `argocd-update` fails with "not authorized" | The Argo CD Application lost its `kargo.akuity.io/authorized-stage` annotation, usually after a hand edit | Let the `Application` recreate it; do not edit the Argo CD Application directly |

## Next steps

- **[Onboard a Team](/docs/guides/onboard-a-team)** — the Project this guide uses, and why the team can only view prod
- **[Preview Environments per Pull Request](/docs/guides/preview-environments)** — a deployment for each pull request, before anything reaches dev
- **[The Paved Road to Production](/docs/platform-engineering/paved-road)** — why scanning, signing and promotion come in this order
- **[Upgrade the Platform](/docs/guides/upgrade-the-platform)** — the same Git-first habit, for the platform itself
