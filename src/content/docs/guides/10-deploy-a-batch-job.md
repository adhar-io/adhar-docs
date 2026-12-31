---
title: "Deploy a Batch Job"
section: "Guides"
order: 10
path: "/docs/guides/deploy-a-batch-job"
---

# Deploy a Batch Job

A **batch job** is a program that runs, does a fixed piece of work, and stops: for example, importing yesterday's records every night. In this guide you take a Spring Batch job from the template to a scheduled run in prod. You create the job, run it by hand in dev, give it a deadline and a test run, promote it, and re-run a week of past dates.

The guide uses the default project `adhar` on a local platform. On a cloud platform only the host name changes. For the model behind each step, see [Batch Jobs](/docs/core-concepts/batch). For every field and command, see the [BatchJob API reference](/docs/reference/batch-job-api).

## What you'll build

A job called `importer` that reads input in *chunks* (small groups of items), transforms each item and writes it out. It keeps its progress records (Spring Batch's *JobRepository*) in its own PostgreSQL database, so a failed run can resume where it stopped:

```diagram
nsv-batch-guide
```

## Prerequisites

- **A running platform** from the [Quick Start](/docs/getting-started/quick-start). Check: `adhar get status` shows the platform Ready.
- **Batch, CI and promotion packages:** `adhar-batch`, `tekton`, `adhar-supply-chain`, `harbor`, `kargo`, `argo-rollout` and `cert-manager`. All are on in both profiles. Check: `adhar stack status adhar-batch` and `adhar stack status kargo`.
- **Permission to create from templates** in the Console, or the `adhar` CLI signed in (`adhar auth whoami`).
- **`git`** on your machine, and Gitea credentials to clone the repository: `adhar get secrets -p gitea`.

## Step 1 — Create the job

The template makes the repository, the build and the delivery setup in one step. **In the Console**, open **Create**, pick **Spring Batch Job (Adhar Kit)** and fill in:

| Field | Value |
|---|---|
| Name | `importer` |
| Execution model | `cron` |
| Cron schedule | `30 1 * * *` (01:30 every day) |
| Time zone | `Asia/Singapore` |
| Maximum run duration | `180` minutes |

**Or from the CLI**, with the same values:

```bash
adhar application deploy importer --template springboot-batch-service \
  --param batchMode=cron --param schedule="30 1 * * *" --param timeZone=Asia/Singapore --wait
```

The template creates the repository `adhar/importer` in Gitea, registers an `Application` of type `batch`, and starts the first build.

**Check:**

```bash
kubectl -n adhar-system get applications.platform.adhar.io importer    # READY True
```

## Step 2 — Look at what you got

The repository holds the Java job, its tests, and the files that describe how it runs:

```text
importer/
├── src/main/java/io/adhar/service/
│   └── BatchConfiguration.java       # the job: a partitioned, chunk-oriented step
├── src/test/java/io/adhar/service/
│   ├── BatchJobContractTest.java     # checks the code and batchjob.yaml declare the same parameters
│   └── EnterpriseJobIT.java          # runs the whole job against a test PostgreSQL
└── deploy/
    ├── base/
    │   ├── batchjob.yaml             # the BatchJob: job, image, schedule, parameters, SLA
    │   ├── database.yaml             # its PostgreSQL, which also holds the JobRepository
    │   └── kustomizeconfig.yaml      # lets Kargo pin the image into the BatchJob
    └── envs/
        ├── dev/                      # schedule suspended: runs only when you start one
        ├── test/                     # the real schedule
        └── prod/                     # adds priority: critical
```

`deploy/base/batchjob.yaml` is the main file. Here it is, with short comments:

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: BatchJob
metadata:
  name: importer
  labels:
    app.kubernetes.io/name: importer
    adhar.io/application: importer
    adhar.io/workload: batch
spec:
  parameters:
    displayName: importer
    application: importer
    job: enterpriseJob                # the Spring Batch job's bean name in BatchConfiguration
    image: harbor-core.adhar-system.svc.cluster.local/library/importer:latest   # Kargo swaps in a signed digest
    schedule:
      cron: "30 1 * * *"              # when it runs by itself
      timeZone: Asia/Singapore        # the zone of the cron and of the business date
    parameters:                       # the run's inputs; together they are its identity
      - name: businessDate
        type: date
        source: schedule              # taken from the scheduled time; give it yourself on a manual run
        description: The day this run processes.
      - name: source
        type: string
        default: file
        allowed: [file, database, list]
        description: Where this run reads from.
    resources:
      cpu: "1"
      memory: 1536Mi                  # request and limit; a Spring Batch JVM needs at least 1Gi
    sla:
      maxDuration: 180m               # a longer run raises the BatchRunTooLong alert
    database:
      secretRef: importer-db-app      # the connection Secret of database.yaml
      schema: batch
```

The two parameters are the run's identity. A run for `businessDate=2026-11-03` with `source=file` is one specific run, and it never runs twice. `BatchConfiguration.java` declares the same two parameters on `@AdharBatchJob`, and `BatchJobContractTest` fails the build if they ever disagree. See [the kit's Batch module](/adhar-kit/modules/batch).

## Step 3 — Watch the first build reach dev

Every push runs `app-ci`. It builds the image, runs the tests (the contract test among them), then scans and signs the image. Kargo, the promotion tool, then moves the signed image into `dev`, and Argo CD syncs `deploy/envs/dev`.

```bash
tkn -n adhar-system pipelinerun list | grep importer           # the build, with the Tekton CLI
kubectl -n dev get batchjobs.platform.adhar.io importer         # READY True
adhar batch describe importer                                   # dev is the default namespace
```

**Check:** `describe` shows the schedule `30 1 * * *` in `Asia/Singapore`, the two parameters, and the conditions `TemplateReady=True` and `ScheduleReady=True` with reason `SuspendedInGit`. Dev never runs on its own.

## Step 4 — Run it in dev

Dev's schedule is suspended, so start a run by hand for one business date and follow it:

```bash
adhar batch run importer -p businessDate=2026-11-03 --wait --follow
```

The run is named `importer-<hash8>`, built from its identifying parameters. `--wait` exits with the run's exit code.

**Check:**

```bash
adhar batch runs importer          # one run: succeeded, trigger manual, exit 0
```

Now ask for the same date again:

```bash
adhar batch run importer -p businessDate=2026-11-03 --wait
```

**Check:** the CLI finds the existing run instead of starting a second one. Same parameters, same run. A different `businessDate`, or `-p source=list`, is a different run.

## Step 5 — Operate it

Try each operation once. The Console's **Develop → Batch** page has the same actions, behind the same permissions.

```bash
adhar batch logs importer-<hash8>                       # the run's pod logs
adhar batch hold importer --reason "trying holds"       # pause the schedule, no commit needed
adhar batch describe importer                           # Held=True, with the reason
adhar batch release importer                            # un-pause it
```

`hold` is for operators who need to pause a job right now; it is recorded. To pause a job for good, set `schedule.suspend: true` in Git instead, as the dev overlay does.

When a run fails, fix the cause and restart it. The restart is `<run>-r1`, with the same identity. Spring Batch re-runs only the steps that did not finish:

```bash
adhar batch runs importer --status failed
adhar batch restart importer-<hash8> --wait
```

**Check:** `adhar batch runs importer` lists the restart with trigger `restart`.

## Step 6 — Add a deadline and a smoke run

A deadline tells the platform when the business needs the result. A *smoke run* is a small test run that must pass in test before a build may reach prod. Add both to `deploy/base/batchjob.yaml`:

```yaml
spec:
  parameters:
    # …everything from Step 2…
    sla:
      maxDuration: 180m
      finishBy: "06:00"             # the business deadline, in the schedule's time zone
    smoke:
      parameters:                   # the inputs of the test run; the rest take their defaults
        businessDate: "2026-01-02"
        source: list                # a small, fixed input
```

Clone, edit, commit and push:

```bash
git clone https://gitea.adhar.localtest.me:8443/adhar/importer.git && cd importer   # https://gitea.<host> on a cloud
# edit deploy/base/batchjob.yaml
git commit -am "Add a deadline and a smoke run" && git push
```

**Check:** once the new build reaches dev, `adhar batch describe importer` shows `finishBy 06:00` and the smoke parameters. Neither changes how dev runs.

## Step 7 — Promote to test and prod

**Test** takes the new build automatically once dev is checked. Because the BatchJob sets `smoke`, test's check runs `importer-smoke-<sha7>` and waits for it:

```bash
adhar batch runs importer --env test     # importer-smoke-<sha7>, trigger smoke, exit 0
adhar batch list --env test              # the real schedule, not suspended
```

**Check:** the smoke run succeeded, and the build is marked verified in test. A build whose smoke run fails stops here and never reaches prod.

**Prod** takes a build only through a `Release`: a recorded, manual approval naming one verified build (Kargo calls it *Freight*). Find its name with `kargo get freight --project adhar` (the long hash, not the alias), then write:

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Release
metadata:
  name: importer-prod-1             # a new Release for every promotion
  namespace: adhar                  # the project's namespace
spec:
  parameters:
    project: adhar                  # the project that owns the environments
    application: importer
    environment: prod               # dev | test | prod
    freight: <freight name>         # the 40-character hash test verified
    reason: "Deadline and smoke run" # recorded on the promotion
```

Commit it to the repository your platform team syncs for these objects, or `kubectl apply -f` it if your role allows. [Promote Across Environments](/docs/guides/promote-across-environments) covers Releases in depth.

**Check:**

```bash
adhar batch describe importer --env prod     # scheduled, priority critical
```

From now on the job runs every night at 01:30 Singapore time. If a run looks likely to miss 06:00, the batch observer warns early (`BatchDeadlineEndangered`). If it does miss it, you get an alert (`BatchDeadlineMissed`).

## Step 8 — Backfill a week

A *backfill* re-runs the job for past dates. Say the files for the first week of November arrived late. Run one job per date, two at a time:

```bash
adhar batch backfill importer --env test --from 2026-11-01 --to 2026-11-07 --parallel 2 --wait
```

**Check:** `adhar batch runs importer --env test` lists seven runs, trigger `backfill`, one per date. Running the same backfill again starts nothing for a date that succeeded or is still running. A date that failed is restarted as its next `-r<n>`.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| The build fails in `BatchJobContractTest` | `@AdharBatchJob` and `deploy/base/batchjob.yaml` declare different parameters | Change both together; the failure lists every difference |
| `kubectl get batchjobs` shows `SYNCED False` | The platform refused the definition | Read the message: `kubectl -n dev describe batchjobs.platform.adhar.io importer`. The [reference](/docs/reference/batch-job-api#validation) lists every refusal |
| `PrerequisitesReady=False`, `PriorityClassMissing` | `adhar-batch` is not installed | `adhar stack status adhar-batch` |
| A run exits `2` | Bad request: a parameter failed validation, or the job name is unknown | `adhar batch logs <run>` names the parameter. A scheduled run needs its `businessDate` to come from the schedule |
| A restart exits `2` with reason `definition-changed` | The new image no longer has a step the failed run ran | Restart on the old image, or `adhar batch abandon <run>` and run the date again. See [Safe restarts](/adhar-kit/modules/batch#safe-restarts-after-a-code-change) |
| A run exits `3` with reason `control-totals` | A step's counts do not add up | `adhar batch runs importer -o json` shows the summary with the counts. Fix the input or the job, then restart |
| A manual run is refused when it starts | The run differs from the run template | Start runs with `adhar batch run` or the Console, never by editing a Job. The message lists the fields that differ |
| A run stays `pending` | The environment's quota or the cluster has no room | `kubectl -n dev describe resourcequota`; `BatchRunStuckPending` fires after 15 minutes |
| The smoke run never appears in test | `smoke` is not set on the BatchJob, or the new image has not reached the run template yet | `adhar batch describe importer --env test`; the check waits until the template has the new image |
| `adhar batch history` is empty, or says the archive was not read | Locally there is no event bus, so history is the run-summary archive alone. The batch observer fills the archive only when the platform runs its controller manager in the cluster (`adhar up --in-cluster`). Reading it needs read access to `adhar-system/root-creds` | Use `adhar batch runs` for recent runs, or ask a platform admin for archive access |

## Clean up

Delete the Application. Crossplane and Argo CD then remove everything it made in every environment, BatchJobs included.

```bash
adhar application delete importer
```

**Check:** `kubectl get batchjobs.platform.adhar.io -A | grep importer` prints nothing.

## Next steps

- **[Batch Jobs](/docs/core-concepts/batch)** — dependencies between jobs, calendars, events and Volcano
- **[The kit's Batch module](/adhar-kit/modules/batch)** — writing steps, fault tolerance, readers, writers and partitioning
- **[BatchJob API reference](/docs/reference/batch-job-api)** — every field, condition and command
- **[Promote Across Environments](/docs/guides/promote-across-environments)** — Freight, Stages and Releases in depth
