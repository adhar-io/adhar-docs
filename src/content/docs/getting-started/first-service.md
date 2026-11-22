---
title: "Your First Service"
section: "Getting Started"
order: 4
path: "/docs/getting-started/first-service"
---

# Your First Service

This page puts your first app, `hello`, on the platform and follows it all the way. You create it from a template, the platform builds and signs it, and it goes live in `dev`. You change it, move the same build to `test` and `prod`, give it a database, and clean up.

**You never change a running app by hand.** You describe what you want in a file, and the platform makes it happen. To change what runs, you change what is committed.

```diagram
nst-journey-first-service
```

> **You are here: page 3 of 4.**
> **What you do:** create `hello`, watch it go live in `dev`, change it, promote it to `test` and `prod`, add the database `hello-db`, then remove it all.
> **What you need:** the local platform from [Quick Start](/docs/getting-started/quick-start), `kubectl` and `git`.
> **What comes next:** [Configuration](/docs/getting-started/configuration) builds the same platform in your cloud.

```diagram
nst-service-steps
```

## At a glance

| | |
|---|---|
| **Start with** | `adhar application deploy hello --template go-web-service` |
| **What it creates** | A Git repository `adhar/hello` in Gitea, and an `Application` object in `adhar-system` |
| **What builds it** | The `app-ci` pipeline, on every push to `main` |
| **What deploys it** | Kargo moves each signed image forward; Argo CD keeps the cluster matching Git |
| **Where it lands** | `https://hello.dev.adhar.localtest.me:8443` first. `test` follows by itself. `prod` needs a `Release` |
| **Watch it with** | `adhar application status hello --detailed` |

## Before you start

You need the running local platform from [Quick Start](/docs/getting-started/quick-start). On a cloud platform only the address changes (`hello.dev.<your-domain>`, no port). The local profile has everything this page uses: the build pipeline, Harbor, Kargo, Argo Rollouts, cert-manager and CloudNativePG.

**Check:** the platform and the delivery packages are healthy.

```bash
adhar get status                  # Overall Status: ● Healthy
adhar stack status kargo          # Synced, Healthy
adhar stack status argo-rollout   # Synced, Healthy
```

## The words on this page

| Word | What it means |
|---|---|
| **Template** (or *golden path*) | A ready-made starting point for a new service: code, build settings and deploy files |
| **Application** | One small Kubernetes object (`platform.adhar.io/v1alpha1`) that says where your code is and which project it belongs to |
| **Project** | Owns a list of environments and the order a build moves through them. The default project, `adhar`, has `dev`, `test` and `prod`. Each is a namespace with the same name |
| **Image** | The saved, ready-to-run copy of your app. Harbor stores it |
| **Freight** | Kargo's name for one build of your app (one image) |
| **Stage** | One step in the promotion chain. The project has a Stage for each environment |
| **Promotion** | Moving a build to the next environment |
| **Release** | A file you write to send one build to one environment, usually `prod` |

From the one `Application` object, the platform sets up everything needed to run your app in each environment:

```diagram
nst-app-environments
```

> **Note:** Argo CD also has a kind called `Application`. In commands, call the platform's one by its full name, `applications.platform.adhar.io`. The old name `CompositeApplication` is rejected.

## Step 1 — Pick a template

**What it does:** shows the templates your platform offers, and the settings one of them takes.
**Why:** the template decides the language, the build and the deploy files your app starts with.

Templates live in the `adhar/adhar-templates` repository in Gitea. The Console's *Create* wizard offers the same ones, so a service made from the CLI and one made from the Console are the same.

```bash
adhar application templates                    # list every template
adhar application templates go-web-service     # show what one template accepts
```

The collection includes:

| Family | Templates |
|---|---|
| Web services | `go-web-service`, `nodejs-web-service`, `python-web-service`, `quarkus-web-service`, `springboot-web-service`, `springboot-hexagon-service`, `springboot-gateway-service` |
| Frontends | `react-spa-app`, `angular-spa-app`, `tanstack-start-fullstack-app` |
| Functions | `function-go-service`, `function-nodejs-service`, `function-python-service`, `function-java-service`, `function-deno-service` |
| Batch | `springboot-batch-service`, `springboot-batch-partitioned` |
| AI | `agent-service` |

The list changes between releases. Trust `adhar application templates` on your own platform.

This page uses `go-web-service`, a small Go web service. Some of its settings:

| Parameter | Default | What it does |
|---|---|---|
| `port` | `3000` | The port the app listens on |
| `replicas` | `1` | How many copies run (1–5) |
| `withDatabase` | `false` | Also create a PostgreSQL database and pass its address to the app as `DATABASE_URL` |

**Check:** the second command prints the template's parameters. These are the values `--param key=value` takes.

## Step 2 — Create the service

**What it does:** makes a new Git repository for `hello` from the template, and registers the app with the platform.
**Why:** creating a repository is an action, not a state, so this one step is a command, not a file. Run it once:

```bash
adhar application deploy hello --template go-web-service
```

**What you see:** three progress lines. First `Rendering template go-web-service into adhar/hello`, then `Committed <n> files to <repository URL>`, then the result: `Application hello registered in project adhar: its environments and promotion chain come from the project`.

**Behind the scenes:** the CLI does three things.

1. **Scaffold.** It fills in the template and commits the result to a **new repository, `adhar/hello`**, as one commit on `main` named `scaffold hello from go-web-service`. The repository holds the source code and the deploy files: `deploy/base`, plus one folder per environment in `deploy/envs/{dev,test,prod}`.
2. **Declare.** It creates an `Application` named `hello` in `adhar-system` that points at that repository.
3. **Set up.** Crossplane (the part of the platform that turns small request objects into real resources) creates the Kargo Warehouse and the three Argo CD Applications shown above.

This is the `Application` it creates. Once your repository exists, this object is all the platform needs:

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Application
metadata:
  name: hello
  namespace: adhar-system                   # applications live next to the project
  labels:
    adhar.io/managed-by: adhar-cli
    adhar.io/project: adhar
    adhar.io/application: hello
    adhar.io/scaffolded: "true"
    adhar.io/dashboard-type: backend-generic   # which Grafana dashboard the app gets
spec:
  parameters:
    project: adhar                          # the project: environments dev → test → prod
    displayName: hello
    source:
      repoURL: <platform Gitea URL>/adhar/hello.git   # the new repository
      path: deploy                                     # the deploy files; one folder per environment in deploy/envs/
      targetRevision: main                             # the branch to follow
```

Useful flags with `--template`:

| Flag | What it does |
|---|---|
| `--param key=value` | Set a template parameter. Repeat it for more |
| `--project <name>` | Put the app in another project. Default `adhar`. The project must exist |
| `--env <name>` | The environment whose address the template writes in. Default `dev` |
| `--path <dir>` | Leave it off. The template knows where its files are, and a path with no `envs/` folder is refused |
| `--wait` | Wait until the app is healthy. `--timeout` defaults to `10m` |

`--namespace`, `--dest-namespace`, `--dest-server` and `--version` do nothing with a template. The project decides where the app runs, and the app always follows `main`. The CLI warns you if you pass them.

> **Note:** The repository must be new or empty. The CLI never overwrites a repository that has files. Delete it, or pick another name.

**Check:** the `Application` exists, and so do its three Argo CD Applications.

```bash
kubectl get applications.platform.adhar.io hello -n adhar-system
kubectl get applications.argoproj.io -n adhar-system | grep hello    # adhar-hello-dev, -test, -prod
```

## Step 3 — Watch it build and go live in dev

**What it does:** nothing for you to run. The platform builds `hello` and puts it in `dev` by itself. You watch.
**Why:** the first commit counts as a push, and every push to `main` starts a build.

`app-ci` is a Tekton pipeline (a list of build steps) that runs on every push to `main`:

```diagram
gd-ci-pipeline
```

Two things make it safer than a plain build script:

- **The image is scanned before it is signed**, so only a clean image gets a signature.
- **Unsigned images are blocked.** The Kyverno policy `verify-supply-chain-images` rejects a Pod in a workload namespace that uses a Harbor `library/*` image without a valid Cosign signature. Two limits: it does not check `adhar-system`, and if Kyverno itself is down, Pods are let through.

Follow along:

```bash
tkn -n adhar-system pipelinerun logs -f --last       # the build, if you have the Tekton CLI
adhar application status hello --detailed            # sync, health, version, each environment
```

You can also watch the build in the Tekton dashboard (`https://tekton.adhar.localtest.me:8443`) and the image arrive in Harbor under `library/hello`.

**Behind the scenes:** when the image reaches Harbor, Kargo records it as *Freight*. The `dev` Stage takes every new Freight: Kargo writes `deploy/envs/dev` with the exact image into the branch `stage/dev`, and Argo CD syncs that branch into the `dev` namespace. The app runs as an Argo Rollout, which brings new versions in step by step.

`adhar application status` looks in `adhar-system` and then `dev`, unless you pass `-n`. Add `-o json` for scripts.

**Check:** each layer, top to bottom. The address is `<app>.<environment>.<host>`, so each environment has its own URL.

```bash
kubectl -n adhar get freights.kargo.akuity.io       # one Freight per build
kubectl get rollout,pods,svc,httproute -n dev       # the running app
curl -sk https://hello.dev.adhar.localtest.me:8443  # the app answers
```

The template's app answers with a small JSON message:

```terminal
$ curl -sk https://hello.dev.adhar.localtest.me:8443
{"service":"hello","status":"ok"}
```

## Step 4 — Make a change

**What it does:** changes the app's reply, and sends the change through the same path.
**Why:** this is how you change any app on the platform: commit and push. No `kubectl edit`.

Git talks to the local Gitea over HTTPS, so it must trust the platform's certificate first. These commands save the platform CA to a file and tell Git to use it for Gitea:

```bash
kubectl -n default get secret adhar-cert -o jsonpath='{.data.ca\.crt}' | base64 -d > adhar-ca.crt
git config --global http.https://gitea.adhar.localtest.me:8443/.sslCAInfo "$PWD/adhar-ca.crt"
```

Clone the repository. Sign in as `gitea_admin` with the password from `adhar get secrets -p gitea`:

```bash
git clone https://gitea.adhar.localtest.me:8443/adhar/hello.git
cd hello
```

Open `main.go` and find the handler for `/`. Add a `message` to the reply:

```go
mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
	_ = json.NewEncoder(w).Encode(map[string]string{"service": "hello", "status": "ok", "message": "my first change"})
})
```

Commit and push:

```bash
git commit -am "Add a message to the reply"
git push
```

**Behind the scenes:** the same loop runs again. `app-ci` builds and signs a new image, Kargo records a new Freight and moves it to `dev`, and Argo CD syncs it. Argo Rollouts swaps the old version for the new one gradually, so the app keeps answering during the change.

```diagram
gd-sync-states
```

Three Argo CD states are worth knowing:

- **`OutOfSync`**: Git and the cluster differ. Normal right after a commit or a promotion.
- **`Progressing`**: applied, and waiting for pods or images.
- **`Healthy` + `Synced`**: done. The URL serves the new version.

**Check:** `kubectl -n adhar get freights.kargo.akuity.io` lists one more Freight, and `dev` serves your change:

```terminal
$ curl -sk https://hello.dev.adhar.localtest.me:8443
{"message":"my first change","service":"hello","status":"ok"}
```

> **Warning:** Do not fix a running app with `kubectl edit`. Argo CD puts managed objects back the way Git says. Commit to the repository instead.

## Step 5 — Promote to test and prod

**Promotion** follows the project's order, **`dev` → `test` → `prod`**, and always moves the same signed image. You never rebuild for `test` or `prod`.

```diagram
ha-promotion-chain
```

### test follows by itself

**What it does:** nothing for you to run. Once a build runs Healthy in `dev`, Kargo checks it and moves the same Freight to `test`.
**Why:** `test` should always run the latest build that worked in `dev`. Until a build passes `dev`, `test` and `prod` run nothing.

**Check:** the `test` Stage has the Freight, and `test` answers.

```bash
kubectl -n adhar get stages.kargo.akuity.io       # dev, test, prod and their Freight
curl -sk https://hello.test.adhar.localtest.me:8443
```

### prod needs a Release

**What it does:** sends one chosen build to production.
**Why:** `prod` never updates by itself. A person decides, and the `reason` field records why.

First, find the build to release. Copy the Freight name: the 40-character hash in the `NAME` column, not its alias.

```bash
kubectl -n adhar get freights.kargo.akuity.io
```

Then write a **Release** file:

```yaml
# release-hello-prod.yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Release
metadata:
  name: hello-prod-1                 # a new Release for every promotion; old ones cannot change
  namespace: adhar-system            # next to the Project and the Application
spec:
  crossplane:
    compositionSelector:
      matchLabels:
        provider: kargo
  parameters:
    project: adhar                   # the Kargo project the Stages live in
    application: hello
    environment: prod                # where it goes: dev, test or prod
    freight: <freight-name>          # which build: the 40-character name
    reason: "first production release of hello"
```

Apply it:

```bash
kubectl apply -f release-hello-prod.yaml
```

You can also commit this file to a repository that Argo CD syncs, so every release is recorded in Git.

**Behind the scenes:** the Release starts a one-time Job, `release-hello-prod-1`, in the Kargo namespace `adhar`. The Job asks Kargo to promote that Freight into the `prod` Stage. Kargo writes `stage/prod`, and Argo CD syncs it into the `prod` namespace.

**Check:** the promotion succeeded and `prod` answers.

```bash
kubectl -n adhar get promotions.kargo.akuity.io -l adhar.io/release=hello-prod-1   # Succeeded
curl -sk https://hello.prod.adhar.localtest.me:8443
```

You can watch the same steps in the Kargo UI at `https://kargo.adhar.localtest.me:8443`. [Promote Across Environments](/docs/guides/promote-across-environments) covers settings per environment, waiting periods and rollback.

## Give your app a backing service

Most apps need a database, a cache or file storage. You ask for one with a small file, and the platform creates it.

### Ask for a database

**What it does:** creates a PostgreSQL database called `hello-db` in the `dev` namespace, next to your app.
**Why:** your app gets a real database without a ticket, and the same file works on a cloud.

Save this as `hello-db.yaml`:

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Database                         # "I want a database"
metadata:
  name: hello-db
  namespace: dev                       # the database lives next to your app
spec:
  crossplane:
    compositionSelector:
      matchLabels:
        provider: local                # aws or gcp on a cloud
        feature: database
        engine: postgresql
  parameters:
    engine: postgresql
    engineVersion: "16"                # the PostgreSQL major version
    storageSize: 20Gi                  # disk size
```

Apply it with `kubectl apply -f hello-db.yaml`, or commit it to a repository that Argo CD syncs.

**Behind the scenes:** Crossplane reads the `provider` label and picks how to build it. Locally, you get a CloudNativePG cluster inside your cluster, with scheduled backups. On a cloud, the same file becomes a managed cloud database. Your app does not change. Locally, the connection details go in the Secret `<name>-app`, here `hello-db-app`; the cloud versions write `<name>-db` instead. [Control Plane](/docs/core-concepts/control-plane) lists every kind of service you can ask for (caches, buckets and more) and where each puts its connection details.

**Check:** follow the request down to what it made.

```bash
kubectl get databases.platform.adhar.io hello-db -n dev      # the request: READY True
kubectl get clusters.postgresql.cnpg.io hello-db -n dev      # what it created locally
kubectl get secret hello-db-app -n dev                       # the connection details
```

### Connect hello to it

**What it does:** gives `hello` in `dev` an environment variable, `DATABASE_URL`, read from the Secret.
**Why:** the Secret exists only in `dev`, so you add it in the `dev` overlay, not in `deploy/base`.

In your `hello` clone, open `deploy/envs/dev/kustomization.yaml`. It already has a patch for the Rollout. Add one more operation to that patch:

```yaml
patches:
  - target: {kind: Rollout, name: "hello"}
    patch: |-
      # … the operations already here stay as they are …
      - op: add
        path: /spec/template/spec/containers/0/env/-    # append to the env list
        value:
          name: DATABASE_URL                            # what your code reads
          valueFrom:
            secretKeyRef:
              name: hello-db-app                        # the Secret from the database
              key: uri                                  # a ready-to-use connection string
```

Commit and push. A new build runs and `dev` picks up the change, as in Step 4. Your code reads the value with `os.Getenv("DATABASE_URL")`.

For `test` and `prod`, create a `Database` in each of those namespaces and add the same patch to their overlays.

**Check:** the running app has the variable.

```bash
kubectl get rollout hello -n dev -o jsonpath='{.spec.template.spec.containers[0].env[*].name}'   # includes DATABASE_URL
```

### With the template

For a **new** service, the web-service templates can add a database for you when you create it:

```bash
adhar application deploy shop --template go-web-service --param withDatabase=true
```

The repository then has `deploy/base/database.yaml`, a CloudNativePG PostgreSQL cluster named `shop-db`. Its connection details go in the Secret `shop-db-app`, and the app reads the connection string as `DATABASE_URL`. Because the file is in `deploy/base`, each environment gets its own database once a build reaches it.

**Check:** `kubectl get clusters.postgresql.cnpg.io shop-db -n dev` shows the cluster as healthy.

### Shortcut commands

The CLI can write these requests for you. `adhar cache create` makes a `Database` with a Valkey engine, and `adhar bucket create` makes a `Storage` object:

```bash
adhar database create --name hello-db --engine postgresql --version 16 --size 20Gi --namespace dev
adhar cache create sessions --engine valkey --replicas 2 --namespace dev
adhar bucket create uploads --size 100Gi --namespace dev
```

Watch the namespace flags:

- On `adhar database`, `-n` means `--name`, not namespace. Write `--namespace` in full; without it the database goes to `default`. `--version` is required.
- `adhar cache` and `adhar bucket` default to `adhar-system`, so pass `--namespace` to them too.

### `adhar application bind`

`bind` connects a service to an app that runs as a **Deployment** named after the app, such as one deployed with `--repo`:

```bash
adhar application bind my-app hello-db -n dev
```

```diagram
ds-bind-flow
```

It finds the connection Secret (`<service>-app` by default; change it with `--secret`), adds it as `envFrom` on the Deployment's first container, and lets the Deployment restart. Running it again changes nothing. `bind` changes the live Deployment only, so Git does not record it. Template services such as `hello` run as Argo Rollouts and list their Secrets in Git instead, as above.

**Check:** `kubectl get deploy my-app -n dev -o jsonpath='{.spec.template.spec.containers[0].envFrom}'` names the Secret.

## Clean up

**What it does:** removes everything this page created.
**Why:** so you can start again with the same names, and free memory on your laptop.

Delete the database with the same file you created it with:

```bash
kubectl delete -f hello-db.yaml
```

Delete the app:

```bash
adhar application delete hello            # asks first; --force skips the question
```

**Behind the scenes:** this deletes the `Application`. Crossplane and Argo CD then remove everything it created, in every environment. It does not delete the repository `adhar/hello`: delete that in Gitea (the repository's *Settings* page) before you reuse the name.

**Check:** nothing is left.

```bash
kubectl get applications.argoproj.io -n adhar-system | grep hello    # returns nothing
kubectl get databases.platform.adhar.io -n dev                        # no hello-db
```

To remove the whole platform, run `adhar down`, as in [Quick Start](/docs/getting-started/quick-start#clean-up).

## Other ways in

### Kubernetes files you already have

If your Kubernetes files are already in Git, write an `Application` that points at them. One Argo CD Application then syncs that folder:

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Application
metadata:
  name: my-app
  namespace: dev                       # where the Application object lives
spec:
  crossplane:
    compositionSelector:
      matchLabels:
        provider: local                # the local platform
        feature: application           # one Argo CD Application for one folder
  parameters:
    project: adhar                     # must allow the namespace below
    source:
      repoURL: https://github.com/org/repo
      path: manifests                  # the folder with your Kubernetes files
      targetRevision: main
    destination:
      namespace: dev                   # where the app runs
```

Apply it with `kubectl apply -f my-app.yaml`, or with `adhar application deploy my-app --file my-app.yaml`.

The project must allow the destination namespace. The default `adhar` project allows only `adhar`, `dev`, `test` and `prod`. For a namespace of your own, use your team's project, or Argo CD's unrestricted `default`.

The command shortcut writes the same object, and checks the project first:

```bash
adhar application deploy my-app --repo https://github.com/org/repo --path manifests/ --dest-namespace my-team --project default --wait
```

It creates the `Application` in the namespace given by `-n` (default `dev`).

### Adopting an existing repo

Add a file called **`.adhar/app.yaml`** to any repository in the `adhar` organisation in the platform's Gitea. The `adhar-services` ApplicationSet scans that organisation and picks it up. The repository then gets an Argo CD Application named `<repo>-bootstrap`, synced from its `.adhar` folder, with prune and self-heal on. There is no sign-up step.

### What `adhar push` does today

`adhar push` (and `adhar routes new`) runs a smaller Tekton pipeline called `new-service`:

```bash
adhar push api --git-url https://github.com/paketo-buildpacks/samples --subpath go/mod --wait
```

That pipeline creates a Deployment and a Service named `api` in `adhar-system`, running `harbor-core.adhar-system.svc.cluster.local/library/api:latest`. It does **not** build the image. The image appears only after `app-ci` has built and pushed it, so until then the pod cannot start. `--wait` waits for the `new-service` run only, not for a healthy pod.

**Check:** `kubectl get deploy,pods -n adhar-system -l app=api`.

## Secrets, monitoring and previews

**Secrets** never go in Git. Commit an `ExternalSecret` instead. It is a pointer: when the app runs, External Secrets fetches the real value from the platform's secret store and creates a normal Kubernetes Secret.

```yaml
apiVersion: external-secrets.io/v1
kind: ExternalSecret
metadata:
  name: myapp-config
  namespace: my-team
spec:
  secretStoreRef:
    name: openbao
    kind: SecretStore              # your namespace's own store
  target:
    name: myapp-config             # the Secret it creates
  data:
    - secretKey: password
      remoteRef:
        key: tenants/my-team/myapp/config   # where the value lives in OpenBao
        property: password
```

You create the `SecretStore` (here named `openbao`; you choose the name) once in your namespace. It signs in to OpenBao as the ServiceAccount `adhar-secrets` through OpenBao's `tenant` role, which can read only `secret/tenants/<your namespace>/`. The platform's `vault` `ClusterSecretStore` serves `adhar-system` only. OpenBao is part of the production profile, so turn it on (`adhar stack enable openbao`) before you use this on a laptop. [Manage Secrets End to End](/docs/guides/manage-secrets) has the full setup.

**Monitoring** works for the basics with no setup. Prometheus and Grafana are on in both profiles, so CPU, memory and restarts for your pods show up as soon as they run. Loki, Tempo and Hubble are in the production profile; turn them on locally with `adhar stack enable`. See [Observability](/docs/operations/observability).

**Preview environments** give every pull request its own copy of the app:

1. Add a `preview/kustomization.yaml` overlay to your default branch, once.
2. Label a pull request `preview`.

Argo CD checks for labelled pull requests every 60 seconds and deploys each to `https://<repo>-pr-<number>.<host>` in namespace `preview-<repo>-<number>`. Closing or merging the pull request, or removing the label, deletes it. Previews have no login, so use fake data only. The package (`adhar-preview-environments`) is on in production and off locally. See [Preview Environments per Pull Request](/docs/guides/preview-environments).

## Manage a running application

```bash
adhar application list -A                 # every app, in every namespace
adhar application status hello --detailed
```

`adhar application scale <name> --replicas <n>` and `adhar application restart <name>` act on a Deployment named after the app in `-n` (default `dev`). For a template service such as `hello`, change the replica count in `deploy/` and push.

## Troubleshooting

Work down the chain: `Application` → build → Freight → Argo CD → running app → route. Fix the first layer that is wrong.

| Symptom | Cause | Fix |
|---|---|---|
| `repository adhar/hello already exists and is not empty` | An earlier run already created the repository | Delete it in Gitea, or pick another name |
| `--path …: template … renders nothing under …/envs/` | `--path` was used with a template | Leave `--path` off |
| `project "…" does not exist in adhar-system` | `--project` names a project that is not there | `kubectl get projects.platform.adhar.io -n adhar-system`, then use one that exists |
| `argo CD project "adhar" does not allow namespace …` on a `--repo` deploy | The project does not allow that namespace | Use your team's project, or `default` |
| `application not found: hello in adhar-system or dev` | The Application is in another namespace | `adhar application list -A`, then pass the right `-n` |
| Application exists but nothing runs in `dev` | The build has not finished, or a check failed | Look at the `app-ci` run: `tkn -n adhar-system pipelinerun list` |
| No Freight appears | No image is published yet, or Kargo is not healthy | `adhar stack status kargo`; look in Harbor for `library/hello` |
| `test` or `prod` runs nothing | Nothing has been promoted there yet | Normal: `test` waits for `dev` to pass a build; `prod` waits for a Release |
| Release does not reach `prod` | The Freight name is an alias, or `test` has not passed that Freight | `kubectl -n adhar logs job/release-hello-prod-1`; use the 40-character name of a Freight `test` has passed |
| Stuck `OutOfSync` | The path is wrong, or the repository has no files there | Look at the repository in Gitea. For `--repo`, deploy again with the right `--path` |
| `Progressing` forever, pods `Pending` | The node is out of memory or CPU | `kubectl describe pod -n dev` and `kubectl top nodes`. Give the engine more memory |
| `ImagePullBackOff` | The image is missing or not built yet | `kubectl describe pod -n dev`. Check that the build finished |
| `CreateContainerConfigError` after adding `DATABASE_URL` | The Secret named in the patch does not exist in that namespace | Create the `Database` in that namespace first, or patch only the `dev` overlay |
| Pod rejected when created | The image is unsigned, so Kyverno blocks it | Build through the pipeline so the image gets signed |
| `Healthy` but the URL shows nothing | No `HTTPRoute`, or the address does not match | `kubectl get httproute -A -o 'custom-columns=NAME:.metadata.name,HOST:.spec.hostnames[*]'` |
| `git clone` fails with `SSL certificate problem` | Git does not trust the local certificate | Set `http.<url>.sslCAInfo` to the platform CA, as in Step 4 |

[Troubleshooting](/docs/reference/troubleshooting) has more.

## What's next

You took `hello` from a template to production, changed it, and gave it a database. **Next: [Configuration](/docs/getting-started/configuration)** explains `config.yaml`, the file that builds this same platform in your cloud.

- [Deploy a Database-Backed Service](/docs/guides/deploy-a-database-backed-service): a service and its database, in depth.
- [Promote Across Environments](/docs/guides/promote-across-environments): settings per environment, waiting periods and rollback.
- [Platform Services](/docs/core-concepts/platform-services): everything else your app can use.
