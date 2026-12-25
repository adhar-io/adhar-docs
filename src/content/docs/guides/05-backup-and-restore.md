---
title: "Backup and Restore"
section: "Guides"
order: 5
path: "/docs/guides/backup-and-restore"
---

# Backup and Restore

A backup is only useful if you can restore it. This guide shows what Adhar backs up by itself, which tool does it, and where the copies go. Then you practise two restores: a whole namespace with Velero, and a PostgreSQL database to an exact moment in time with CloudNativePG (CNPG). It is for the platform engineer who owns recovery.

> **Warning:** A healthy Velero does not prove you have a backup. Velero and its Argo CD Application can both say Healthy while every backup fails. Only the `Backup` objects, and a real restore, tell you the truth.

## What you'll build

```diagram
hb-backup-coverage
```

- A Velero backup of one app namespace, taken now and checked.
- A restore of that namespace into a **scratch namespace** (a throwaway copy), looked at and then deleted. The live namespace is not touched.
- A restore of a CNPG database to a moment in time, into a new database, checked with a marker row.
- The regular checks that keep proving your backups work.

## Prerequisites

- A running platform with the `velero` package on. It is on in the production profile and off locally. Check with `kubectl -n adhar-system get deploy velero`. On a laptop, run `adhar stack enable velero`, then `adhar upgrade` (see [Customization](/docs/operations/customization)).
- `kubectl` pointed at the platform cluster: `kubectl config current-context`.
- The `adhar` CLI: `adhar version`.
- An app namespace to practise on. This guide uses `orders`.
- A `Database` to practise on. This guide uses `payments-db` in `payments-dev`, an environment namespace of the `payments` project in organisation `adhar` (see [Onboard a Team](/docs/guides/onboard-a-team)).

## What is backed up, and by what

Two tools do two jobs.

| Tool | Backs up | How | Kept |
|---|---|---|---|
| **Velero** | Cluster objects: everything in namespaces, custom resources, and cluster-wide objects | Two schedules (below), plus file copies of pod volumes you opt in | Per schedule |
| **CloudNativePG** | Database data, for every PostgreSQL the platform runs (its own and yours) | A constant stream of the database's change log (the **WAL**, write-ahead log), plus a full copy every day at 01:30 UTC through a `ScheduledBackup` | 7 days (`retentionPolicy`) on a `Database` you request |

The platform comes with two Velero schedules, both on:

| Schedule | When (UTC) | What | Kept |
|---|---|---|---|
| `adhar-platform-daily` | 02:00 daily | `adhar-system` plus cluster-wide objects | 30 days (`720h`) |
| `adhar-cluster-weekly` | Sunday 03:00 | Every namespace plus cluster-wide objects | 90 days (`2160h`) |

Both write to the `default` backup location with `snapshotVolumes: false`.

**Volume files are opt-in.** Velero copies a pod volume's files only when the pod has the `backup.velero.io/backup-volumes` annotation. Gitea's `data` volume is opted in already, because it holds the GitOps repositories and every user repository. Keep it opt-in: if Velero copied every volume, it would copy the object store's own volume into the object store and fill it.

**A `Database` gets backups by default.** The local composition adds a 7-day `retentionPolicy`, compressed (gzip) WAL, and a daily `<name>-daily` ScheduledBackup.

**Some things are not backed up, on purpose:**

- Git content is the source of truth. You recover it from Git; you don't restore it.
- Crossplane state rebuilds itself from the objects declared in Git.
- Caches (scanner databases, registry layers, the Prometheus data) are rebuilt.

### One bucket, separate folders

Both tools share one bucket, `adhar-backups`, on the in-cluster object store RustFS by default. Each writes to its own folder, with its own login:

| Who | Folder | Login |
|---|---|---|
| Velero | `velero/` | RustFS's root login (`root-creds`) |
| Platform databases (in `adhar-system`) | `cnpg/<cluster>/` | `root-creds` |
| Team databases | `<organisation>/cnpg/<cluster>/` | The organisation's own object-store user, copied in as `<cluster>-backup-s3`. It can write only under its organisation's folder |

The `velero/` folder matters: Velero refuses a store whose top level has folders it did not make (`Backup store contains invalid top-level directories: [cnpg]`).

> **Warning:** In production, point both tools at object storage outside the cluster. A backup kept inside the cluster it protects is lost with that cluster. A full in-cluster store also stops WAL backups for **every** database at once. That fills the PostgreSQL disks and takes single sign-on down. See [Moving backups off-cluster](#moving-backups-off-cluster) and [Production](/docs/operations/production).

### Recovery targets

These are the platform's goals. **RPO** is how much recent data you may lose. **RTO** is how long recovery may take. Prove them with the drills below; they are not promises.

| Scenario | RPO | RTO |
|---|---|---|
| Package or app misconfiguration | 0 (Git revert) | Minutes |
| Platform service data loss | ≤ 15 min (WAL) | ≤ 1 h |
| Workload cluster loss (T3) | 0 for config; app data per its own backups | ≤ 1 h (rebuild + resync) |
| Management cluster loss | ≤ 1 h | ≤ 4 h |

## Step 1 — Confirm the backup store is reachable

Velero checks its storage location (BackupStorageLocation, or BSL) before every backup. If the store is `Unavailable`, every backup ends in `FailedValidation`. So check it first.

```diagram
ngb-backup-validation
```

```bash
adhar restore config                                     # storage locations: provider, phase, bucket, default
kubectl -n adhar-system get backupstoragelocation default
kubectl -n adhar-system get schedules.velero.io
```

**Check:** `default` says `Available` for bucket `adhar-backups`, and both `adhar-platform-daily` and `adhar-cluster-weekly` are listed. If the store is `Unavailable`, make sure the ExternalSecret has made its Secret:

```bash
kubectl -n adhar-system get externalsecret velero-s3-credentials
```

> **Note:** `adhar backup` and `adhar restore` look for Velero's Deployment in `adhar-system`, then in the usual `velero` namespace. Set `ADHAR_VELERO_NAMESPACE` to choose another.

## Step 2 — Opt in the volumes whose files matter

Velero restores objects. It restores a volume's **files** only if that volume was opted in when the backup ran. If your namespace keeps data outside a CNPG database, such as uploads on a disk, add this annotation to the pod template in Git:

```yaml
# deploy/deployment.yaml (in your app repo)
spec:
  template:
    metadata:
      annotations:
        # Comma-separated pod VOLUME names (not PVC names) whose files go into the backup.
        backup.velero.io/backup-volumes: uploads
```

Leave database volumes out. CNPG backs them up, and can restore to a moment in time, which Velero cannot.

The platform's default storage can be on the node's own disk, which no snapshot tool can snapshot. For that data, file copies are Velero's only option.

**Check:** once Argo CD has applied the change, the pod has the annotation.

```bash
kubectl -n orders get pod -l app=orders-api -o jsonpath='{.items[0].metadata.annotations}'
```

## Step 3 — Take and check an on-demand backup

Take a fresh backup of the namespace, so the drill restores something you know about. This file asks Velero for one:

```yaml
# orders-drill-backup.yaml
apiVersion: velero.io/v1
kind: Backup
metadata:
  name: orders-drill
  namespace: adhar-system            # Velero's namespace on this platform
  annotations:
    adhar.io/description: restore drill
spec:
  includedNamespaces: [orders]       # only this namespace
  ttl: 24h0m0s                       # Velero deletes the backup after a day
```

```bash
kubectl create -f orders-drill-backup.yaml
```

Give drill backups a short `ttl` so Velero cleans them up. The shortcut `adhar backup create orders-drill --include-namespaces orders --ttl 24h --description "restore drill"` makes the same object (its `--ttl` default is `720h`, 30 days).

Then watch it finish and check it:

```bash
adhar backup status orders-drill        # repeat until the phase stops changing
adhar backup verify orders-drill        # fails unless the phase is Completed
```

`adhar backup verify` prints warnings and errors, and fails on any phase other than `Completed`. So you can use it in CI.

**Check:** `Phase: ● Completed` with `Errors: 0`. `PartiallyFailed` means some items failed. See which with:

```bash
kubectl -n adhar-system describe backup.velero.io orders-drill
```

## Step 4 — Restore into a scratch namespace

Restore the backup into a new namespace next to the live one, so you can look inside without risk.

```diagram
hb-restore-drill
```

> **Warning:** Do not test a backup by restoring over the live namespace. Velero skips objects that already exist, so it proves almost nothing. Argo CD also resets that namespace from Git anyway.

The `adhar restore` commands can't restore into a different namespace, so write the Velero `Restore` yourself:

```yaml
# orders-drill-restore.yaml
apiVersion: velero.io/v1
kind: Restore
metadata:
  name: orders-drill-restore
  namespace: adhar-system          # Velero's namespace on this platform
spec:
  backupName: orders-drill
  namespaceMapping:
    orders: orders-drill           # restore next to the live namespace, never over it
  restorePVs: true                 # bring back opted-in volume files
  excludedResources:
    # A restored HTTPRoute uses the SAME hostname as the live one and would
    # start getting some real traffic. Leave routes out of a drill.
    - httproutes.gateway.networking.k8s.io
```

```bash
kubectl create -f orders-drill-restore.yaml
adhar restore status orders-drill-restore
adhar restore verify orders-drill-restore   # fails unless Completed
```

Then look at what came back, not only the phase:

```bash
kubectl -n orders-drill get deploy,svc,cm,secret,pvc
kubectl -n orders-drill rollout status deploy/orders-api --timeout=5m
kubectl -n orders-drill exec deploy/orders-api -- ls /data/uploads | head   # opted-in volume files
```

**Check:** `orders-drill` has the same Deployments, Services, ConfigMaps, Secrets and PVCs as `orders`. Pods become Ready, and opted-in volumes have their files.

## Step 5 — Clean up the drill

Delete the scratch copy so it doesn't use resources or confuse anyone.

```bash
kubectl delete namespace orders-drill
kubectl -n adhar-system delete restore.velero.io orders-drill-restore
```

Leave the `orders-drill` Backup alone. After its 24-hour `ttl`, Velero deletes both the object and its data in the store.

**Check:** `kubectl get namespace orders-drill` says `NotFound`.

## Step 6 — Recover a database to a point in time

Velero can restore a CNPG `Cluster` object and its disks; `adhar restore database <backup> --namespace payments-dev` does that. But Velero only restores volume data that was file-copied, and it cannot pick a moment in time. To get **data** back as it was at a given minute, use CNPG's own recovery. It starts from the daily full copy and replays the WAL from the bucket up to the time you choose.

```diagram
hb-cnpg-recovery
```

### 6a. Confirm the database is archiving

Recovery needs the WAL to be reaching the bucket, so check that first.

```bash
kubectl -n payments-dev get clusters.postgresql.cnpg.io payments-db \
  -o jsonpath='{.status.lastSuccessfulBackup}{"\n"}{.status.lastFailedBackup}{"\n"}'
kubectl -n payments-dev get clusters.postgresql.cnpg.io payments-db \
  -o jsonpath='{.status.conditions[?(@.type=="ContinuousArchiving")].status}{"\n"}'
kubectl -n payments-dev get scheduledbackup,backups.postgresql.cnpg.io
```

**Check:** a recent `lastSuccessfulBackup`, no `lastFailedBackup`, and `ContinuousArchiving` is `True`.

Recovery needs a full backup taken before the moment you want. If there is none yet, take one now:

```yaml
# payments-db-predrill.yaml
apiVersion: postgresql.cnpg.io/v1
kind: Backup
metadata:
  name: payments-db-predrill
  namespace: payments-dev
spec:
  cluster:
    name: payments-db              # the database to back up
```

Apply it with `kubectl apply -f payments-db-predrill.yaml`.

### 6b. Write a marker, note the time, then change the data

The marker row shows exactly which moment you got back. The commands assume the `Database` has `databaseName: payments`. If you left the default, the database is called `app`.

```bash
kubectl -n payments-dev exec payments-db-1 -c postgres -- \
  psql -d payments -c "create table if not exists drill(at timestamptz); insert into drill values (now()); select now();"
```

Write down the time it prints. Wait a little, then make the mistake you want to undo:

```bash
kubectl -n payments-dev exec payments-db-1 -c postgres -- psql -d payments -c "delete from drill;"
```

**Check:** `select * from drill;` on `payments-db-1` now returns no rows.

### 6c. Recover into a new cluster

Create a new database next to the original, with a new name and **no** `backup` section. CNPG refuses to back up into a folder that already holds another database's WAL. The folder and login below are the ones the platform's composition gives a team database, so the recovery reads from the same place.

```yaml
# payments-db-restore.yaml
apiVersion: postgresql.cnpg.io/v1
kind: Cluster
metadata:
  name: payments-db-restore
  namespace: payments-dev
spec:
  instances: 1
  storage:
    size: 20Gi                      # at least the original's size
  bootstrap:
    recovery:
      source: payments-db           # the externalClusters entry below
      recoveryTarget:
        targetTime: "<timestamp>"   # after the marker, before the delete, in the form "YYYY-MM-DD HH:MM:SS+00"
  externalClusters:
    - name: payments-db             # must be the ORIGINAL database name (the name in the archive)
      barmanObjectStore:
        # <bucket>/<organisation>/cnpg/<original name>. A platform database in
        # adhar-system has no organisation folder: s3://adhar-backups/cnpg/<name>
        destinationPath: s3://adhar-backups/adhar/cnpg/payments-db
        endpointURL: http://rustfs.adhar-system.svc.cluster.local:9000
        s3Credentials:              # the original's backup login; in adhar-system use root-creds (rootUser / rootPassword)
          accessKeyId: {name: payments-db-backup-s3, key: accessKey}
          secretAccessKey: {name: payments-db-backup-s3, key: secretKey}
        wal:
          compression: gzip
```

Leave out `recoveryTarget` to replay all the WAL there is. Do that when the whole database is lost.

```bash
kubectl apply -f payments-db-restore.yaml
kubectl -n payments-dev get clusters.postgresql.cnpg.io payments-db-restore -w
kubectl -n payments-dev exec payments-db-restore-1 -c postgres -- \
  psql -d payments -c "select * from drill;"
```

**Check:** the new database is healthy and the marker row is back, even though you deleted it on the original.

Delete `payments-db-restore` when the drill is done:

```bash
kubectl -n payments-dev delete clusters.postgresql.cnpg.io payments-db-restore
```

> **Note:** To move a live app onto a recovered database, change its connection Secret and Service name (`payments-db-restore-rw`). The platform does not do this switch for you, so practise it in staging.

## Keep proving it works

A drill you did once goes stale. Make these checks regular:

| How often | What | Command or signal |
|---|---|---|
| All the time | Alert on any CNPG database with a `lastFailedBackup`, and on object-store disk use above 80% | kube-prometheus has a Velero dashboard; see [Observability](/docs/operations/observability) |
| Daily, in CI | Fail the pipeline if last night's platform backup did not complete | `adhar backup list --detailed --limit 5`, then `adhar backup verify <name>` |
| Monthly | Namespace drill (Steps 3–5) and a point-in-time drill (Step 6), not in production | — |
| Monthly | Rebuild drill: on the 1st, the platform creates a drill `Cluster` and records how long it takes to be Ready, against a 1-hour goal | Needs Crossplane's `--enable-operations`. Read the result, then `kubectl -n adhar-system delete clusters.platform.adhar.io drill-reconstructability` |
| Quarterly | Full management-cluster restore into a separate network (VPC) | Runbook in [Production](/docs/operations/production) |

To run the rebuild drill now, run its template once. This copies the template from the scheduled job (CronOperation) into a one-off Operation:

```bash
kubectl get cronoperation adhar-reconstructability-drill -o jsonpath='{.spec.operationTemplate}' | \
  jq '{apiVersion:"ops.crossplane.io/v1alpha1",kind:"Operation",metadata:{generateName:"drill-manual-"},spec:.spec}' | \
  kubectl create -f -
kubectl get operations -o jsonpath='{range .items[*]}{.status.pipeline[*].output.verdict}{"\n"}{end}'   # pass
```

## Schedules for your own namespaces

The weekly schedule already covers every namespace's objects. To lose less data from a team namespace, add a daily Schedule in Velero's namespace:

```yaml
apiVersion: velero.io/v1
kind: Schedule
metadata:
  name: orders-daily
  namespace: adhar-system           # Velero only uses Schedules in its own namespace
spec:
  schedule: "30 2 * * *"            # five-field cron, UTC: 02:30 every day
  template:
    includedNamespaces: [orders]    # only this namespace
    snapshotVolumes: false
    defaultVolumesToFsBackup: false # keep volume file copies opt-in
    storageLocation: default
    ttl: 336h0m0s                   # keep each backup 14 days
```

Apply it with `kubectl apply -f orders-daily.yaml`. Three things to know:

- **`adhar backup schedule create` covers everything.** `adhar backup schedule create orders-daily --interval daily --time 02:30` also makes a Schedule, but with an empty template, which means every namespace. Use the file for a schedule limited to one namespace.
- **Cron formats differ.** Velero cron has five fields. A CNPG `ScheduledBackup` has **six**, and the first is seconds. CNPG accepts five fields, but then runs at a different time than it seems to say.
- **A `BackupPolicy` adds a restore test and alerts.** See the next section.

### A schedule with a restore test: `BackupPolicy`

`status:in-progress` — built and tested against the Velero 1.18 and Prometheus Operator schemas and a real API server; its first run on a cluster is pending.

A `BackupPolicy` is a Velero Schedule plus what a schedule alone does not give you: its own storage location, a weekly **restore test**, and **alerts** when a backup fails or is overdue. It is a platform object, so it lives in `adhar-system`:

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: BackupPolicy
metadata:
  name: orders-nightly
  namespace: adhar-system           # refused anywhere else
spec:
  parameters:
    schedule: "30 2 * * *"
    retentionDays: 14
    storageLocation:
      provider: minio               # the platform's RustFS, with its own credential
      bucket: adhar-backups
      prefix: orders                # Velero owns this prefix
    includedNamespaces: [orders]
    verification:
      enabled: true                 # restores into orders-nightly-verify every Sunday 05:00
    notifications:
      enabled: true                 # alerts in the Console; add channels for Slack, email or a webhook
```

| Part | What it does |
|---|---|
| Storage | A `BackupStorageLocation` named after the policy, in `adhar-system`. `minio` is the platform's RustFS through Velero's AWS plugin; `aws`, `gcp` and `azure` need `credentialsSecretRef`, a Secret in `adhar-system` |
| Schedule | A Velero `Schedule` with your namespaces, filters, hooks and `retentionDays`. `snapshotVolumes` is off by default: no snapshot location is installed and the default StorageClass is node-local |
| Encryption | Asks the store to encrypt: SSE on AWS (or SSE-KMS with `kmsKeyId`), a Cloud KMS key on GCP. RustFS and Azure encrypt at rest themselves. A customer key Secret is refused |
| Restore test | A CronJob restores the latest **completed** backup into namespaces it owns (`<restoreNamespace>`, or `-0`, `-1`… for several namespaces), checks that Velero restored items with no errors, and deletes them. Only ConfigMaps, ServiceAccounts, RBAC, Deployments and StatefulSets (scaled to zero) and CronJobs (suspended) come back, so nothing starts, claims a hostname or touches data. It runs as `adhar-backup-verify`, which the API server lets create and delete only namespaces labelled `adhar.io/backup-verify` |
| Alerts | `BackupPolicyBackupFailed`, `BackupPolicyBackupOverdue` (no success for two days) and `BackupPolicyVerificationFailed`, plus `BackupPolicyBackupSucceeded` with `onSuccess: true`. They reach the Console's notification centre. Each channel adds an Alertmanager route: `slack` (`apiURLSecret`, the Secret holding the webhook URL), `webhook` (`urlSecret`) or `email` (`to`) |

`kubectl -n adhar-system get backuppolicies` shows the phase: `Active`, `Paused`, or `Failed` when Velero cannot reach the storage location. The full example is [`examples/backup-policy.yaml`](https://github.com/adhar-io/adhar/blob/main/examples/backup-policy.yaml).

## Moving backups off-cluster

| Tool | Where to change it | Note |
|---|---|---|
| Velero | `platform/stack/packages/core/velero/values.yaml` → `configuration.backupStorageLocation` (`bucket`, `prefix`, `config.s3Url`, `config.region`, `credential`), then `./generate-manifests.sh` and `adhar upgrade` | Keep `prefix: velero`. Provide a Secret with an AWS-style credentials file under the key `cloud` |
| Team databases | The `Database` parameter `backupBucket` changes only the bucket | The local composition always uses the in-cluster RustFS address, so a different address means changing `compositions/database/local-cnpg.yaml` |
| Platform databases | Each database's `barmanObjectStore` | Same `destinationPath` / `endpointURL` / `s3Credentials` fields as in Step 6c |

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Every backup is `FailedValidation`; Velero itself looks Healthy | The storage location is `Unavailable`, usually because its login Secret is missing | Check `kubectl -n adhar-system get bsl default` and the `velero-s3-credentials` ExternalSecret |
| Storage location `Unavailable: invalid top-level directories: [cnpg]` | The Velero `prefix` was removed, so Velero sees CNPG's folders at the top | Put back `prefix: velero` in the package values |
| `namespaces "velero" not found` from `adhar backup` | An older CLI expects Velero's usual namespace | Upgrade the CLI, or set `ADHAR_VELERO_NAMESPACE=adhar-system` |
| Every CNPG database logs `barman-cloud-wal-archive: exit status 4` | The object store is full, so WAL backups stop everywhere at once | Grow the store's disk, keep `retentionPolicy: 7d`, move off-cluster |
| A backup is `PartiallyFailed` and the object store is filling | File copies are on for all volumes (`defaultVolumesToFsBackup: true`) | Keep it `false`; opt volumes in with the annotation |
| Restore `Completed` but volumes are empty | The volume was not opted in, or it is on the node's own disk, which cannot be snapshotted | Add `backup.velero.io/backup-volumes`; use CNPG for databases |
| Restore `Completed` but objects missing in place | Velero skips objects that already exist | Restore into a mapped namespace, or delete the objects first |
| Drill pods get live traffic | A restored HTTPRoute uses the live hostname | Exclude `httproutes.gateway.networking.k8s.io` from drill restores |
| Recovered database fails its WAL archive check | The new database has a `backup` section pointing at a folder that already has data | Recover with no `backup` section, or a new `destinationPath` |
| Full backups run at an odd hour | A five-field cron in a CNPG `ScheduledBackup` | Use six fields: `"0 30 1 * * *"` |

## Next steps

- [Production](/docs/operations/production) — layout, hardening and the management-cluster recovery runbook.
- [Upgrade the Platform](/docs/guides/upgrade-the-platform) — take a checked backup before every upgrade.
- [Run a Multi-Cluster Fleet](/docs/guides/run-a-fleet) — workload clusters you rebuild from Git instead of restoring.
- [Deploy a Database-Backed Service](/docs/guides/deploy-a-database-backed-service) — the `Database` whose backups you just practised.
