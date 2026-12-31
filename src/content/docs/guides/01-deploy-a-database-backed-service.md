---
title: "Deploy a Database-Backed Service"
section: "Guides"
order: 1
path: "/docs/guides/deploy-a-database-backed-service"
---

# Deploy a Database-Backed Service

Most real services need somewhere to keep data. This guide gives one service its own PostgreSQL database, shows how the two are connected, and then removes both. Complete [Your First Service](/docs/getting-started/first-service) first.

## What you'll build

A service called `orders` with a PostgreSQL database called `orders-db`. Both are declared in the same Git repository:

```diagram
ha-db-binding
```

You run one command. It creates a repository that already contains the database and its wiring. The platform then delivers both to every environment.

| You run or edit | The platform creates |
|---|---|
| `adhar application deploy orders --template go-web-service --param withDatabase=true` | The Gitea repository `adhar/orders`, and an `Application` called `orders` in `adhar-system` |
| `deploy/base/database.yaml` (written for you) | In each environment: a database `Cluster` `orders-db`, its pod `orders-db-1`, the Service `orders-db-rw` and the Secret `orders-db-app` |
| The `secretKeyRef` in `deploy/base/rollout.yaml` (written for you) | Nothing more: the pod reads the Secret as `DATABASE_URL` |

There are six steps. Each one ends with a check:

```diagram
ha-db-guide-steps
```

## Prerequisites

- A running platform. The commands use the local one from [Quick Start](/docs/getting-started/quick-start). On a cloud platform only the host name changes. Check with `adhar get status`.
- `kubectl` pointed at it. `kubectl config current-context` shows `kind-adhar` on a laptop, or `adhar` (`adhar-<cluster>` with `--name`) on a cloud install.
- The `cnpg` package, which is on in both the local and production profiles. Check with `adhar stack status cnpg`.
- A Gitea login, to clone the new repository: `adhar get secrets -p gitea`.

> **Note:** Argo CD also has a kind called `Application`. Use the full name on the command line: `kubectl get applications.platform.adhar.io`.

## How it works

A few terms first:

- **CloudNativePG (CNPG)** is the operator that runs PostgreSQL in the cluster. You describe a database `Cluster` in YAML, and CNPG starts and looks after it.
- A **namespace** is like a folder in the cluster. Each environment (`dev`, `test`, `prod`) is its own folder.
- **Argo CD** copies what is in Git into the cluster. This is **GitOps**: you change a file and commit it, and Argo CD makes the cluster match.

A template service is an `Application` in `adhar-system`. It belongs to a project (`adhar` by default), and the project owns the environments `dev`, `test` and `prod`. For each environment the platform creates one Argo CD Application: `adhar-orders-dev`, `-test` and `-prod`. It also creates a Kargo Warehouse, which turns each signed image into something you can promote.

The database travels with the service because it is a file in the same repository:

1. `deploy/base/database.yaml` describes a CNPG `Cluster` called `orders-db`.
2. Argo CD applies it to the environment's namespace, together with the workload.
3. CNPG starts the pod `orders-db-1` and the Service `orders-db-rw`. It also writes the Secret `orders-db-app`, with the keys `uri`, `host`, `port`, `dbname`, `username` and `password`.
4. The workload, an Argo Rollout, reads `uri` from that Secret as `DATABASE_URL`.

The `-app` Secret is the link between the database and the app. It is made in the cluster and never committed. **Each environment gets its own database:** `orders-db` in `dev` shares nothing with `orders-db` in `prod`.

> **Note:** The template describes the CNPG `Cluster` directly. To ask for a database through the platform's `Database` API instead, or to wire one into your own manifests, see [Alternative: your own manifests](#alternative-your-own-manifests).

## Step 1 — Scaffold the service

A **golden-path template** is a ready-made starter project. You start from one so the database wiring is already there. Templates live in the `adhar/adhar-templates` repository in Gitea, a copy of `github.com/adhar-io/adhar-templates`. The Console's create wizard uses the same list.

See the templates, and the details of the one you will use:

```bash
adhar application templates
adhar application templates go-web-service
```

`go-web-service` is a Go HTTP service with its delivery files under `deploy/`. Its `withDatabase` parameter, off by default, adds the database. The other web-service templates have the same parameter.

There is no YAML form of this step, because it creates a new repository from the template. Run:

```bash
adhar application deploy orders --template go-web-service --param withDatabase=true
```

The command does three things:

1. It writes the template into a new Gitea repository, `adhar/orders`, as one commit on `main`.
2. It creates an `Application` called `orders` in `adhar-system`, in project `adhar`.
3. Crossplane then creates the Argo CD Application for each environment, and the Kargo Warehouse.

With a template, leave the placement flags off. The project's environments decide where the service runs.

| Flag | With `--template` |
|---|---|
| `--param key=value` | Sets a template parameter. You can repeat it |
| `--project <name>` | Puts the application in another project. Default `adhar`. The project must exist |
| `--path <dir>` | Refused unless the template writes `<dir>/envs/`. Leave it off |
| `-n/--namespace`, `--dest-namespace`, `--dest-server`, `--version` | Ignored, with a warning |

**Check:**

```bash
kubectl get applications.platform.adhar.io orders -n adhar-system
```

The Application exists, and `adhar/orders` is in Gitea.

## Step 2 — Read the wiring in Git

Everything that connects the service to its database is a file in the repository, so read it there. Clone it (this is the local URL; on a cloud use `https://gitea.<host>`):

```bash
git clone https://gitea.adhar.localtest.me:8443/adhar/orders.git
cd orders
```

```text
deploy/
├── base/
│   ├── database.yaml        # the database orders-db and its daily backup
│   ├── rollout.yaml         # the workload; reads orders-db-app
│   ├── service.yaml
│   ├── httproute.yaml
│   └── kustomization.yaml
└── envs/
    ├── dev/                 # one folder of changes per environment
    ├── test/
    └── prod/
```

`deploy/base/database.yaml` describes the database:

```yaml
apiVersion: postgresql.cnpg.io/v1
kind: Cluster
metadata:
  name: orders-db            # also the start of the names orders-db-rw and orders-db-app
spec:
  instances: 1               # one PostgreSQL pod
  storage:
    size: 1Gi                # disk size
  bootstrap:
    initdb:
      database: app          # the database created inside PostgreSQL
      owner: app             # its owner; the password goes into orders-db-app
```

The same file also turns on backups to the platform's object store, kept for seven days, and adds a daily `ScheduledBackup` called `orders-db-daily`. Both use the Secret `root-creds`, which the platform copies into every environment namespace.

`deploy/base/rollout.yaml` reads the Secret by key:

```yaml
      containers:
        - name: app
          env:
            - name: DATABASE_URL           # the variable your code reads
              valueFrom:
                secretKeyRef:
                  name: orders-db-app      # made by CNPG, never committed
                  key: uri                 # the full connection URL
```

**Check:**

```bash
grep -n "orders-db" deploy/base/database.yaml deploy/base/rollout.yaml
```

You see the `Cluster` name in `database.yaml` and `orders-db-app` in `rollout.yaml`.

## Step 3 — Watch it land in dev

You don't need to do anything here: the first commit starts the delivery by itself. The `app-ci` pipeline builds, scans and signs the image. Kargo promotes the image into `dev`. Argo CD then applies `deploy/envs/dev` to the `dev` namespace.

Follow it with:

```bash
adhar application status orders --detailed
```

**Check:** the database and the workload are in the `dev` namespace.

```bash
kubectl get applications.argoproj.io -n adhar-system | grep orders   # adhar-orders-dev, -test, -prod
kubectl -n dev get clusters.postgresql.cnpg.io orders-db
kubectl -n dev get secret orders-db-app -o jsonpath='{.data}' | jq 'keys'
kubectl -n dev get rollouts.argoproj.io orders
```

- `adhar-orders-dev` is `Synced` and `Healthy`.
- The database says `Cluster in healthy state`.
- The Secret has the keys `dbname`, `host`, `password`, `port`, `uri` and `username`, among others.
- The Rollout has all its replicas available.

The app and the database arrive at the same time. Until CNPG writes the Secret, the pod can show `CreateContainerConfigError`. Kubernetes keeps retrying, and the error goes away by itself.

## Step 4 — Verify end to end

Check each link in the chain on its own, starting from the database.

1. **PostgreSQL answers, in the right database.** The database pod's container is called `postgres`.

   ```bash
   kubectl -n dev exec orders-db-1 -c postgres -- \
     psql -d app -c 'select current_database(), version();'
   ```

   **Check:** one row that names `app` and the server version.

2. **The host points at the main database.** The `-rw` Service ("read-write") points only at the primary pod.

   ```bash
   kubectl -n dev get endpoints orders-db-rw
   ```

   **Check:** one address on port `5432`.

3. **The workload uses the Secret.** Never print the URL itself: it contains the password.

   ```bash
   kubectl -n dev get rollouts.argoproj.io orders -o yaml | grep -B2 -A3 secretKeyRef
   ```

   **Check:** `DATABASE_URL` reads the key `uri` from `orders-db-app`.

4. **The service can query PostgreSQL.** The service has a `/db` page that runs `SELECT now()`. A service's address is `<name>.<environment>.<host>`.

   ```bash
   curl -sk https://orders.dev.adhar.localtest.me:8443/db
   ```

   **Check:** `{"db":"ok","now":"…"}`.

## Step 5 — Change the wiring in Git

Git is the only place to change how the service reaches its database. As an example, give the app the host, user and password as separate variables. Add these lines below `DATABASE_URL` in `deploy/base/rollout.yaml`:

```yaml
            - name: PGHOST          # each line reads one key from the same Secret
              valueFrom: { secretKeyRef: { name: orders-db-app, key: host } }
            - name: PGUSER
              valueFrom: { secretKeyRef: { name: orders-db-app, key: username } }
            - name: PGPASSWORD
              valueFrom: { secretKeyRef: { name: orders-db-app, key: password } }
```

Database settings change the same way: edit `storage.size` or `instances` in `deploy/base/database.yaml`. Commit and push:

```bash
git add -A
git commit -m "orders: expose discrete database connection values"
git push origin main
```

The same delivery runs again: `app-ci` builds a new image, Kargo promotes it into `dev`, and Argo CD applies the files from that commit.

> **Warning:** Do not edit the running workload. Argo CD puts back anything that differs from Git, so a `kubectl edit` is undone. `adhar application bind`, `scale` and `restart` work on a Deployment named after the app. A template service runs as a Rollout, so they do not apply here.

**Check:**

```bash
adhar application status orders --detailed
kubectl -n dev get rollouts.argoproj.io orders -o yaml | grep -A1 "name: PGHOST"
```

The application is back to `Synced` / `Healthy`, and the live Rollout has the lines you committed.

### Test and prod

Promotion goes `dev` → `test` → `prod`. `test` is promoted automatically once `dev` passes its checks, and gets its own `orders-db` in the `test` namespace. `prod` is never promoted automatically: it changes through a Release. See [Promote Across Environments](/docs/guides/promote-across-environments).

## Step 6 — Clean up

Remove the service when you are done, so it stops using cluster resources.

> **Warning:** The data is lost. Deleting the application deletes the database and its disks in every environment. To keep the data, take a backup first. See [Backup and Restore](/docs/guides/backup-and-restore).

```bash
adhar application delete orders --force
```

Without `-n`, the command looks in `adhar-system` first. It removes the Argo CD Applications, and each one deletes what it deployed: the Rollout, the Service, the route and the database.

Then delete the `adhar/orders` repository in Gitea (**Settings → Danger Zone**). Deleting the application keeps the repository, and the next `adhar application deploy orders --template …` refuses to write into a repository that is not empty.

**Check:**

```bash
kubectl get applications.platform.adhar.io -A | grep orders
kubectl get clusters.postgresql.cnpg.io -A | grep orders-db
```

Both print nothing.

## Alternative: your own manifests

Use this path when you write your own manifests, in a repository of your own, and the workload is a **Deployment**. You ask for the database through the platform's `Database` API, deploy your repository, and connect the Secret yourself.

A **`Database`** is a request you write in YAML (a Crossplane composite resource in `platform.adhar.io/v1alpha1`). Crossplane picks a **composition**, a recipe that turns the request into real resources, by its labels:

| Labels on the request | Composition | Result |
|---|---|---|
| `provider: local`, `engine: postgresql` (the default) | `database-local-cnpg` | A CNPG `Cluster` inside the platform cluster |
| `provider: aws` (or `gcp`, `azure`) | That cloud's managed-database composition | A managed cloud database; the rest of the request stays the same |

`database-local-cnpg` makes a CNPG `Cluster` with the same name as the `Database`. So the Service is again `<name>-rw`, and the Secret is again `<name>-app`.

> **Warning:** If you set `credentialsSecret` on the `Database`, CNPG uses your Secret for the owner and does not write `<name>-app`. Anything that reads `orders-db-app` then fails with `secret "orders-db-app" not found`. Leave `credentialsSecret` unset unless you mean it.

### 1. Create the namespace

The `Database` and the `Application` both live in a namespace, and nothing creates it for you.

```yaml
# namespace.yaml
apiVersion: v1
kind: Namespace
metadata:
  name: orders
```

Apply it with `kubectl apply -f namespace.yaml` (or `kubectl create namespace orders`).

**Check:** `kubectl get namespace orders` shows `STATUS` `Active`.

> **Tip:** If your team runs more than one service, use a Project instead. It gives you namespaces that already have quotas, network rules and team access. See [Onboard a Team](/docs/guides/onboard-a-team).

### 2. Request the database

This file asks the platform for a PostgreSQL database. Copy the field names exactly: Kubernetes silently drops a misspelled field, so a typo applies with no error and does nothing.

```yaml
# database.yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Database
metadata:
  name: orders-db          # also the CNPG Cluster name, and the start of orders-db-app
  namespace: orders        # must be the namespace the service runs in
spec:
  crossplane:
    compositionSelector:
      matchLabels:
        provider: local      # in-cluster CNPG; aws | gcp | azure on a cloud
        feature: database
        engine: postgresql
  parameters:
    engine: postgresql
    # Required. The cloud compositions use this version. The in-cluster one
    # ignores it and lets CNPG pick the image; set `imageName` to pin one.
    engineVersion: "16"
    storageSize: 5Gi
    replicas: 0              # 0 = one instance; 1–5 adds read copies
    databaseName: orders     # the database created inside PostgreSQL
    credentials:
      masterUsername: orders # the owner; its password goes into orders-db-app
    # Nothing is filled in for you: without these, the pod gets no reserved CPU or memory.
    resources:
      cpu: 100m
      memory: 256Mi
      memoryLimit: 512Mi
    # Backups use your organisation's object-store login, which reaches only
    # namespaces a Project made. A namespace you made by hand cannot get it,
    # so turn backups off.
    enableBackup: false
```

```bash
kubectl apply -f database.yaml
```

The shortcut `adhar database create --name orders-db --engine postgresql --version 16 --size 5Gi --namespace orders` makes a similar object. It leaves backups on, which fails in a hand-made namespace. Prefer the file: you can commit it. (On `adhar database`, `-n` means `--name`; the namespace flag has no short form.)

> **Note:** In a Project's environment namespace, such as `payments-dev`, leave backups on. The platform copies the organisation's object-store keys into the Secret `<name>-backup-s3` and backs up under `adhar-backups/<organisation>/cnpg/<name>`. See [Backup and Restore](/docs/guides/backup-and-restore).

**Check:**

```bash
kubectl -n orders get databases.platform.adhar.io orders-db
kubectl -n orders get clusters.postgresql.cnpg.io orders-db
kubectl -n orders get secret orders-db-app -o jsonpath='{.data}' | jq 'keys'
```

- `SYNCED` and `READY` on the `Database` both become `True`. `READY` stays `False` until the database is up.
- The database says `Cluster in healthy state`.
- The Secret has the keys `dbname`, `host`, `password`, `port`, `uri` and `username`, among others.

If `READY` stays `False`, the events say which part failed: `kubectl -n orders describe databases.platform.adhar.io orders-db`.

> **Note:** `adhar database status orders-db --namespace orders` shows the engine, version and size. Only the cloud compositions fill in its `Phase` and `Endpoint`. In the cluster, readiness is the `READY` column and the address is the `orders-db-rw` Service.

### 3. Deploy your repository

This file tells the platform to deploy your repository. The repository holds a Deployment called `orders` and its Service under `manifests/`.

```yaml
# application.yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Application
metadata:
  name: orders
  namespace: orders
spec:
  crossplane:
    compositionSelector:
      matchLabels:
        provider: local          # → composition application-local-argocd
        feature: application
  parameters:
    project: default             # Argo CD's open "default" project (see below)
    source:
      repoURL: <repo-url>        # your Git repository
      path: manifests            # the folder Argo CD deploys
    destination:
      namespace: orders          # where the workload runs
      server: https://kubernetes.default.svc
```

```bash
kubectl apply -f application.yaml
```

The file makes one Argo CD Application that deploys the folder you name. That Application has no environments and no promotion. The shortcut does the same and can wait for the result:

```bash
adhar application deploy orders --repo <repo-url> --path manifests \
  -n orders --project default --wait
```

| Flag | Why you pass it |
|---|---|
| `--path manifests` | The folder Argo CD deploys |
| `-n orders` | The namespace of the `Application`, and of the workload unless `--dest-namespace` says otherwise. Default `dev` |
| `--project default` | Argo CD's open `default` project. The CLI's default, `--project adhar`, allows only the namespaces `adhar`, `dev`, `test` and `prod`. In a team Project, use the team's project |
| `--wait` | Waits until the app is healthy, up to `--timeout` (default `10m`) |

**Check:**

```bash
adhar application status orders -n orders --detailed
kubectl -n orders get deploy
```

The status shows `Synced` and `Healthy`, and the Deployment `orders` is listed.

### 4. Wire in the credentials

The app needs the values in `orders-db-app`. You can give them to it in two ways:

```diagram
nga-bind-vs-commit
```

**The GitOps way: commit the reference.** In `manifests/deployment.yaml`, read each value by key. Naming keys is clearer than taking the whole Secret, and lets you use the names your code expects.

```yaml
# manifests/deployment.yaml — container section only
      containers:
        - name: app
          env:
            - name: DATABASE_URL           # what your code reads
              valueFrom:
                secretKeyRef:
                  name: orders-db-app      # made by CNPG, never committed
                  key: uri                 # postgresql://orders:…@orders-db-rw.orders:5432/orders
            - name: PGHOST
              valueFrom: { secretKeyRef: { name: orders-db-app, key: host } }
            - name: PGUSER
              valueFrom: { secretKeyRef: { name: orders-db-app, key: username } }
            - name: PGPASSWORD
              valueFrom: { secretKeyRef: { name: orders-db-app, key: password } }
```

Put `database.yaml` in the same folder, so the database sits next to the code that needs it and Argo CD looks after both:

```bash
cp ../database.yaml manifests/database.yaml
git add -A
git commit -m "orders: declare orders-db and read its credentials"
git push origin main
```

Argo CD takes over the `Database` you already applied. The object is the same, so nothing is recreated. Argo CD then restarts the Deployment with the new variables.

> **Warning:** A `metadata.namespace` written into a manifest wins over the Application's destination. If the Deployment names a namespace other than `orders`, the pod fails with `secret "orders-db-app" not found`.

**The shortcut: `adhar application bind`.** For a quick experiment:

```bash
adhar application bind orders orders-db -n orders
```

`bind` finds the Deployment named after the app and checks that `orders-db-app` exists. It adds the whole Secret to the first container (as `envFrom`) and lets the Deployment restart. Running it twice is safe: the second run says "already bound". Pass `--secret <name>` if the Secret is not called `<service>-app`. `bind` changes the live Deployment only, and Git does not record it.

**Check:**

```bash
adhar application status orders -n orders
kubectl -n orders get deploy orders -o yaml | grep -A3 secretKeyRef | head -8
kubectl -n orders rollout status deploy/orders
```

The app is back to `Synced` / `Healthy`, the live Deployment has the `secretKeyRef` lines you committed, and `rollout status` ends with `successfully rolled out`.

### 5. Clean up

Delete things in reverse order. The in-cluster composition ignores `deletionPolicy`: deleting the `Database` deletes the database and its disks.

```bash
# 1. Stop Argo CD managing the app (and the Database you committed).
adhar application delete orders -n orders --force

# 2. Delete the database request. If you committed it, Argo CD already removed it
#    with the app, and this says "not found". That is fine.
adhar database delete orders-db --namespace orders --force

# 3. Delete the namespace.
kubectl delete namespace orders
```

**Check:** `kubectl get namespace orders` says `NotFound`.

## Troubleshooting

Template service:

| Symptom | Cause | Fix |
|---|---|---|
| `repository adhar/orders already exists and is not empty` | The Gitea repository from an earlier run is still there | Delete `adhar/orders` in Gitea, or pick another name |
| `--path …: template … renders nothing under …/envs/` | `--path` was used with a template | Leave `--path` off |
| `project "…" does not exist in adhar-system` | `--project` names a project that is not there | `kubectl get projects.platform.adhar.io -n adhar-system`, then use one that exists |
| No `orders-db` or Rollout in `dev` | The build has not finished, or a check failed | Look at the `app-ci` run: `tkn -n adhar-system pipelinerun list` |
| Pod in `CreateContainerConfigError`, `secret "orders-db-app" not found` | The database is not ready yet | Wait for the database to be healthy; Kubernetes retries |
| CNPG pods `Pending` | The node is short of memory or CPU | `kubectl -n dev describe pod orders-db-1`; add capacity |
| `/db` returns `{"db":"error",…}` | The service cannot reach or log in to PostgreSQL | Read the `error` field; check `kubectl -n dev get clusters.postgresql.cnpg.io orders-db` |
| `adhar application bind` says the deployment was not found | A template service runs as a Rollout, not a Deployment | Add the Secret reference to `deploy/base/rollout.yaml` and push |
| `test` or `prod` has no database | Nothing has been promoted there yet | `test` follows `dev`; `prod` needs a Release |
| Changes made with `kubectl edit` disappear | Argo CD puts back what Git says | Commit the change instead |

Your own manifests:

| Symptom | Cause | Fix |
|---|---|---|
| `namespaces "orders" not found` on create | The namespace does not exist; nothing creates it for you | Create it, or create a Project |
| `no matches for kind "CompositeDatabase"` | The old kind name | Use `kind: Database` |
| `Database` `SYNCED=False` | The composition could not be picked, or one of its steps failed | `kubectl -n orders describe databases.platform.adhar.io orders-db`; the events say which part |
| `READY=False`, database never healthy, events mention `orders-db-backup-s3` | Backups are on, and the namespace is not a Project environment, so the organisation's store does not serve it | Set `enableBackup: false`, or create the database in a Project's environment namespace |
| `secret "orders-db-app" not found` | `credentialsSecret` is set, the Deployment is in another namespace, or the database is not ready yet | Unset `credentialsSecret`; check `metadata.namespace`; wait for `READY=True` |
| `argo CD project "adhar" does not allow namespace "orders"` | The deploy used the default `--project adhar`, which allows only the platform project's namespaces | Use `project: default` (`--project default`), or your team's project |
| `adhar application bind` says the deployment was not found | `bind` looks for a Deployment named after the app, in `-n` (default `dev`) | Pass `-n orders`; check `kubectl -n orders get deploy` |
| `bind` worked but the variable is missing | `bind` adds to the first container only | Use `secretKeyRef` lines in the container that needs them |
| App connects, then login fails after a restore or password change | The app kept the old password | `kubectl -n orders rollout restart deploy/orders` |
| Argo CD says `app path does not exist` | The Application points at a folder the repository does not have | Fix `spec.parameters.source.path` (or `--path`) |

## Next steps

- **[Manage Secrets End to End](/docs/guides/manage-secrets)** — credentials a database does not make for you: API keys, tokens, third-party passwords
- **[Promote Across Environments](/docs/guides/promote-across-environments)** — take this service from dev to prod
- **[Onboard a Team](/docs/guides/onboard-a-team)** — a project and environments of the team's own
- **[Backup and Restore](/docs/guides/backup-and-restore)** — before you put real data in it
