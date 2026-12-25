---
title: "Batch Jobs"
section: "Core Concepts"
order: 6
path: "/docs/core-concepts/batch"
---

# Batch Jobs

A **BatchJob** runs a long piece of data work on the platform, such as a nightly import. It can run on a schedule, after other jobs, from a workflow, or when somebody starts it. If a run fails halfway, the next attempt carries on from where it stopped. It does not start over.

The work itself is a **Spring Batch** job. Spring Batch is a Java framework for jobs that read, process and write many records in small groups, called **chunks**. After each chunk it writes down how far it got, in database tables called the **JobRepository**. That record is what lets a failed run carry on.

To build one step by step, follow [Deploy a Batch Job](/docs/guides/deploy-a-batch-job). Every field, condition, event and command is in the [BatchJob API reference](/docs/reference/batch-job-api).

> **Status:** `status:complete` — scheduled and on-demand runs, holds, restarts and backfill; `dependsOn` chains, `sla.finishBy` deadlines and business calendars; the smoke-run gate and workflow steps; execution repair, dead-letter replay and JobRepository clean-up; Volcano queues and partitioned runs; batch node pools; a job's bucket; `adhar.batch` events and the run-summary archive; and in-service jobs on the kit's Quartz engine. Remote chunking (`mode: chunked`) and lineage reporting are `status:in-progress`: built and tested in the kit and the platform, with their first run on a cluster still to come.

## A first BatchJob

This file runs the Spring Batch job `importJob` every night at 01:30 Singapore time:

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: BatchJob
metadata:
  name: importer                    # at most 40 characters
  namespace: prod                   # an environment of your project
spec:
  parameters:
    job: importJob                  # the Spring Batch job's bean name in your code
    image: harbor-core.adhar-system.svc.cluster.local/library/importer:1.0.0
    schedule:
      cron: "30 1 * * *"            # every day at 01:30 ...
      timeZone: Asia/Singapore      # ... Singapore time
    parameters:
      - name: businessDate          # the day this run is for
        type: date
        source: schedule            # filled in from the scheduled time
    resources:
      cpu: "1"
      memory: 1536Mi                # request and limit
    database:
      secretRef: importer-db-app    # where Spring Batch records its progress
    sla:
      maxDuration: 3h               # alert if a run takes longer
```

What each part means:

- **`namespace: prod`.** A **namespace** is like a folder in the cluster. Each environment of a project (dev, test, prod) has its own. A BatchJob must live in one of these.
- **`job`.** The name of the Spring Batch job bean in your application. The run passes it to your code as `ADHAR_BATCH_JOB`.
- **`image`.** Your application's container image. When it is delivered, Kargo replaces the tag with the image's exact digest.
- **`schedule`.** When the job runs by itself: a five-field cron expression, read in `timeZone`. Leave `schedule` out for a job that runs only when started.
- **`parameters`.** The values a run takes. Here `businessDate` is worked out from the scheduled time. So the 01:30 run on 3 November is the run for 3 November.
- **`resources`.** How much CPU and memory one run gets. Memory below 1Gi is too small for a Spring Batch JVM.
- **`database.secretRef`.** The Secret with the JobRepository's database connection. It is usually the one your application's `Database` creates.
- **`sla.maxDuration`.** A run longer than this raises the `BatchRunTooLong` alert.

You rarely write this file from scratch. The **Spring Batch Job** template creates it as `deploy/base/batchjob.yaml`. Commit a change, and Kargo promotes it and Argo CD applies it to each environment. See [Delivery](#delivery).

> **Check:** `kubectl -n prod get batchjobs.platform.adhar.io importer` shows the schedule, the scheduler, the last success and any hold.

## At a glance

| | |
|---|---|
| **The resource** | `BatchJob` in `platform.adhar.io/v1alpha1`. It is a Crossplane composite resource, built by the composition `batchjob-kubernetes` |
| **What runs it** | Kubernetes `Job`s and `CronJob`s. Volcano places them in the production profile, the default scheduler locally |
| **Workload** | Spring Batch on the JVM, built with [adhar-kit's Batch module](/adhar-kit/modules/batch). The JobRepository lives in a PostgreSQL database you provide |
| **Started by** | A schedule, a person, a backfill, the jobs it depends on, a workflow step, or the smoke gate in test. See [Starting runs](#starting-runs) |
| **One run** | One pod by default. Up to 2 retries, a hard stop after `21600` seconds (6 hours) and a 120-second grace period to stop cleanly |
| **Templates** | **Spring Batch Job** (`springboot-batch-service`) and **Spring Batch Partitioned Job** (`springboot-batch-partitioned`) in the Console's Create flow |
| **Delivery** | An `Application` of type `batch`. Argo CD applies its `deploy/envs/<env>` overlays and Kargo promotes its image dev → test → prod |
| **Where you manage it** | Console → **Develop → Batch**; `adhar batch`; `kubectl get batchjobs.platform.adhar.io` |
| **Profiles** | `core/adhar-batch` is on in every profile. It supplies the priority classes, roles, policies, calendars and dashboard that BatchJobs need. See [Local and production](#local-and-production) |

## When to use a BatchJob

A BatchJob, a [Function](/docs/core-concepts/functions) and a service all run your container from Git, through the same build and promotion steps. The difference is the kind of work.

| Choose a **BatchJob** when | Choose something else when |
|---|---|
| The work is a Spring Batch job: read, process and write in chunks, and record progress | The work is an HTTP handler or event consumer: use a [Function](/docs/core-concepts/functions) |
| A run is long, or must carry on from where it stopped | Each piece of work is short and safe to repeat: a Function's cron trigger is lighter |
| It runs every 10 minutes or less often | It runs every few seconds or follows business hours: run it [inside a service on Quartz](#in-service-jobs-on-quartz) |
| Operators need to run, stop, restart, backfill and hold it without a commit | Nobody needs to step in between deployments |

A schedule more often than every 10 minutes is accepted. But every run starts a new JVM, so the `Placement` condition suggests a Function or an in-service job instead.

## How it works

You declare a `BatchJob`. The platform turns it into a schedule and a **run template**: the exact `Job` that every run is made from.

```diagram
nsv-batch-model
```

The composition (the recipe that builds the objects) creates these in the BatchJob's namespace:

| Object | What it is for | When |
|---|---|---|
| ServiceAccount `<name>-batch` | The identity a run pod uses | Unless `serviceAccountName` names an existing one |
| Role and RoleBinding `<name>-batch` | Lets the run read its own Job and pods, and nothing else | Always |
| ConfigMap `<name>-run` | The run template, plus the declared parameters | Always |
| CronJob `<name>` | Starts runs on the schedule, from the same Job | With `schedule` |
| ConfigMap `<name>-calendar` | A copy of the business calendar, mounted into every run | With `schedule.calendar` |
| PrometheusRule `<name>-batch` | The job's alerts | Unless `alerts.enabled: false` |
| ExternalSecret `<name>-s3` | The object-store key for the job's bucket | With `bucket` |

There is no batch server and no shared password store. Every action is a Kubernetes API call made as you, with your own permissions.

The **batch observer** watches every run. It is part of the platform's controller manager. It publishes what happens as events, starts the runs that `dependsOn` asks for, watches the `finishBy` deadline and saves how each run ended. See [Events and history](#events-and-history).

The platform writes the result back onto the BatchJob:

- `status.message` is a one-line summary, such as `scheduled "30 1 * * *" in Asia/Singapore` or `on demand`. Warnings are added to it.
- The conditions `PrerequisitesReady`, `TemplateReady`, `ScheduleReady`, `Held`, `QueueFits`, `SchedulerSwitch` and `Placement` explain anything that is not right. The [reference](/docs/reference/batch-job-api#conditions) lists every reason.

**A BatchJob's health is not a run's health.** Argo CD shows the BatchJob Healthy once it is Ready, even while a run is failing, and while it is held. Failed runs show up in the [alerts](#observability), the Console and Kargo's checks instead.

## Where a batch job runs

**A batch job must live in an environment namespace of its project.** A Project creates one namespace per environment. Each is labelled with its organisation, team, project and environment. The BatchJob takes those four values from the labels. If `spec.parameters` sets one that disagrees, the label wins and `Placement` says so.

So every run counts against its environment's quota, set by `cpuQuota`, `memoryQuota` and `podQuota` on the Project or Environment. The platform refuses:

- a namespace without the `adhar.io/environment` label, and `adhar-system`
- a name longer than 40 characters, because the CronJob and every run add a suffix to it

The default project `adhar` has the namespaces `dev`, `test` and `prod`. One BatchJob in `deploy/base` serves all three: each overlay puts it in a different namespace.

## Starting runs

Every run is made from the same template, so it has the same image, resources and command. What differs is who started it. That is recorded as its **trigger**:

```diagram
nsv-batch-run-paths
```

**A run's name is its identity.** A run made from the template is named `<job>-<hash8>`. `hash8` is the first eight hex characters of a SHA-256 hash of its identifying parameters. Asking for the same run again finds the existing one. It does not start a second. Backfill, dependency and workflow runs follow the same rule, so a retried chain or backfill never runs a date twice.

### On a schedule

A job with `schedule` runs by itself. The schedule is a five-field cron expression, read in `schedule.timeZone` (default `UTC`):

```yaml
schedule:
  cron: "30 1 * * *"
  timeZone: Asia/Singapore
```

- **A late start is skipped** if it is more than `startingDeadlineSeconds` late (default `3600`), for example while the cluster was down. `BatchScheduleMissed` reports it.
- **Runs do not overlap.** `concurrencyPolicy` defaults to `Forbid`: the next start is skipped while a run is still going. `Allow` lets them overlap. `Replace` is refused, because it would stop a healthy run every time the next start comes round.
- **`schedule.suspend: true` pauses the schedule from Git.** Use it for an environment that should not run by itself, such as dev. To pause a job without a commit, [hold](#holding-a-job) it.

A job without `schedule` gets no CronJob, and its `ScheduleReady` condition reads `OnDemand`.

### By hand

Starting a run is an action, not a setting, so there is no YAML for it.

**In the Console**, open **Develop → Batch**, pick the job and choose **Run now**. The form is built from the declared parameters. It checks types, patterns and allowed values before anything starts. It refuses parameter names that look like secrets.

**From the CLI**, `adhar batch run` makes the same checks. This starts the run for 3 November and follows its logs:

```bash
adhar batch run importer --env prod -p businessDate=2026-11-03 --wait --follow
```

**With `kubectl`**, you create the Job from the template yourself. Nothing checks the parameters on this path, so the job itself has to reject bad input:

```bash
kubectl -n dev get configmap reconciler-run -o jsonpath='{.data.template\.yaml}' \
  | yq '.metadata.name = "reconciler-manual-1"
        | (.spec.template.spec.containers[0].env[] | select(.name == "ADHAR_BATCH_PARAMS")).value
            = "{\"businessDate\":\"2026-11-03\"}"' \
  | kubectl -n dev create -f -
```

**A run cannot differ from the template.** The Kyverno policy `adhar-batch-run-integrity` checks every run that the CronJob did not create. Only these may differ: its name, its trigger label and the variables `ADHAR_BATCH_PARAMS`, `ADHAR_BATCH_TRIGGER`, `ADHAR_BATCH_RESTART_OF`, `ADHAR_BATCH_COMMAND` and `ADHAR_BATCH_EXECUTION_ID`. To change a run's image, resources or command, change the BatchJob in Git.

### Backfill

A **backfill** runs a job once for each business date in a range. Use it when a feed arrived late or a job was added after the fact. There is no YAML for it; use the CLI or the Console's **Backfill** action. This runs 1 to 7 November, two dates at a time:

```bash
adhar batch backfill importer --env prod --from 2026-11-01 --to 2026-11-07 --parallel 2 --wait
```

- **Each date is its own run**, named for its identity. Running the same backfill again starts nothing twice.
- **On plain Kubernetes**, every date's Job is created paused and released in date order. Never more than `--parallel` (default `1`) run at a time. If the command is interrupted, the rest stay paused; run it again to release them. **On Volcano**, the job's queue decides how many start.
- **Each date goes into `businessDate`** (or the first date parameter its schedule supplies). `-p` sets the others. A job with neither is refused. A backfill covers at most 366 dates.

### Parameters and a run's identity

`spec.parameters.parameters` lists the job's parameters: their type, whether they are required, a default, a pattern and allowed values. Three settings change how a run behaves:

- **`identifying`** (default `true`) makes a parameter part of the run's identity: its Spring Batch JobInstance and its name. Set `identifying: false` on options like `dryRun`, so they do not count as a different run.
- **`source: schedule`** fills the value from the scheduled time, in the job's time zone. That is how a nightly job gets its business date. The default, `input`, takes the value from whoever starts the run.
- **`sensitive: true`** hides the value in logs, events and the termination summary. Never pass passwords as parameters: read them from a Secret through `envFrom`.

## Business dates: calendars, dependencies and deadlines

Nightly batch work is planned around a **business date**: the day a run is *for*, not the day it happens to run. Three settings build on it:

```diagram
nsv-batch-business-date
```

### Dependencies

`dependsOn` lists jobs that must succeed first. Once each of them has a successful run for a business date, the batch observer starts this job once for that date, with trigger `dependency`:

```yaml
dependsOn:
  - batchJob: extract              # same namespace unless `namespace` is set
  - batchJob: fx-rates
    sameBusinessDate: false        # wait only for its latest run to have succeeded
```

- **The job needs a date parameter**: `businessDate`, or a `date` its schedule supplies, because the date is the dependency run's identity. A job that depends on itself is refused.
- **It works without the event bus.** The decision is made from the run objects in the cluster, so it keeps working while the bus is off or down.
- **A run refused by a full quota is retried** with growing waits, for up to 26 hours, until it starts.
- **Up to 16 dependencies**, in the job's own namespace or another.

> **Note:** The batch observer runs in the platform's long-running controller manager. Cloud and on-prem platforms always have it. On Kind, start the platform with `adhar up --in-cluster`, or nothing acts on `dependsOn` and `finishBy`.

### Deadlines

`sla.finishBy` is the time of day by which a run must have succeeded. It is read in `sla.timeZone` (default: the schedule's zone, or UTC):

```yaml
sla:
  maxDuration: 3h                  # BatchRunTooLong past this
  finishBy: "06:00"                # the business deadline
```

The observer predicts when each run will end: its start (or its scheduled time) plus the p90 of the job's last 20 run times. (The p90 is the time that 9 in 10 runs finished within.)

- **If the prediction passes `finishBy`**, it publishes `deadline.endangered` **before** the deadline, while there is still time to act.
- **If `finishBy` passes** with no success for that business date, it publishes `deadline.missed`.
- The `BatchDeadlineEndangered` and `BatchDeadlineMissed` alerts follow the same signals.

### Business calendars

`schedule.calendar` names a business calendar. On a day that is not a business day, a `schedule`, `dependency` or `backfill` run exits `0` as skipped, with reason `calendar`. A run a person starts always runs.

A calendar is a ConfigMap labelled `adhar.io/batch-calendar: "true"` with a `calendar.yaml`. Commit it next to your job:

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: sg-business
  namespace: prod
  labels:
    adhar.io/batch-calendar: "true"
data:
  calendar.yaml: |
    name: sg-business
    timeZone: Asia/Singapore        # optional; the job's schedule.timeZone otherwise
    weekendDays: [SATURDAY, SUNDAY]
    holidays: [2026-12-25, 2027-01-01]
    businessDays: [2026-12-19]      # a working Saturday
```

The platform looks for the calendar in the job's namespace first, then in `adhar-system`. `adhar-system` ships `weekdays`: Saturday and Sunday off, no holidays. The calendar found is copied into `<name>-calendar` and mounted into every run. If none is found, the job reports `PrerequisitesReady=False` with reason `CalendarUnresolvable`, and its schedule is paused. A calendar file the run cannot read fails the run with exit `2`. It never runs on a guess.

## Operating a job

Each action is one change to a Kubernetes object. The Console and `adhar batch` send the same change, with the same permission check.

| Action | CLI | Without the CLI | What happens |
|---|---|---|---|
| Run now | `adhar batch run <job>` | Console, or [`kubectl create`](#by-hand) from the template | A `Job` is made from `<name>-run`, named for its identifying parameters |
| Stop | `adhar batch stop <run>` | On plain Kubernetes, set `spec.suspend: true` on the run's Job | The run finishes its current chunk and records `STOPPED` |
| Resume | `adhar batch resume <run>` | On plain Kubernetes, set `spec.suspend: false` | The run carries on from its last commit |
| Restart | `adhar batch restart <run>` | Console only | A failed run gets a new attempt, `<run>-r<n>`, with the same identity. Spring Batch runs again only the steps that did not finish. At most 99 restarts |
| Backfill | `adhar batch backfill <job>` | Console only | One run per business date in a range. See [Backfill](#backfill) |
| Hold / Release | `adhar batch hold <job> --reason <why>` / `release <job>` | The annotation `adhar.io/batch-hold` | The schedule is paused or resumed. See below |

### Holding a job

A **hold** stops a job from starting new runs, without a commit. Use it for a freeze, an incident or a migration. A hold is one annotation on the BatchJob, and its value is the reason:

```yaml
metadata:
  annotations:
    adhar.io/batch-hold: "quarter-end freeze"   # remove it to release the hold
```

Set it from the Console's **Hold** action, from the CLI, or with `kubectl annotate`. These two do the same thing:

```bash
adhar batch hold importer --env prod --reason "quarter-end freeze"
kubectl -n prod annotate batchjobs.platform.adhar.io importer adhar.io/batch-hold="quarter-end freeze"
```

To release it, run `adhar batch release importer --env prod`, or remove the annotation (`kubectl annotate … adhar.io/batch-hold-`).

- **A hold pauses the CronJob.** A run already in progress carries on.
- **The job reports `Held=True`**, and `status.held` records the reason and when the hold began.
- **Argo CD leaves it alone**, because the annotation is not in Git. The Kyverno policy `adhar-batch-hold-only` lets people change only this annotation on a BatchJob.
- **To pause a job in Git instead**, set `schedule.suspend: true` and commit it.

### Repairing an execution

Some repairs change a Spring Batch **execution** (the record of one attempt) in the job's own JobRepository. No platform component reads that database, and the CLI never touches it. Instead, the CLI starts an **ops Job** from the deployed run template, named `<job>-ops-<verb>-<executionId>`. The kit's runner does the work with the job's own credentials. These exist only as commands:

| Command | Use it when |
|---|---|
| `adhar batch recover <run>` | A pod died and left an execution `STARTED`, so the job cannot run again |
| `adhar batch abandon <run>` | You want to give up on an execution, so the same identity can run again from scratch |
| `adhar batch dlq <job> --replay` | Some items were set aside as failed (**dead-lettered**) and the cause is fixed: process only that execution's items again |

`adhar batch dlq <job>` without `--replay` lists the dead-lettered counts per execution, from the runs' termination summaries and the `adhar.batch` events. A replay writes each item once, even when a restart set the same item aside twice.

## Inside a run

```diagram
nsv-batch-run-lifecycle
```

### Retries, deadlines and stopping

| Setting | Default | What it does |
|---|---|---|
| `retry.backoffLimit` | `2` | How many times Kubernetes replaces a failed pod. Each new pod carries on from the last commit |
| `timeouts.activeDeadlineSeconds` | `21600` | The hard stop for one run, whatever it is doing |
| `timeouts.terminationGracePeriodSeconds` | `120` | How long a stopping run has to finish its chunk and record `STOPPED`. Must be shorter than the deadline |
| `history.ttlSecondsAfterFinished` | `604800` | How long a finished run's `Job`, and so its record in the Console, is kept |

The exit code says whether trying again could help:

- **Retried:** `1` (the JVM failed before the run started), `5` (failed, and a retry may work), and a kill (`137`, `143`).
- **Failed at once:** `2` (invalid request), `3` (failed, and retrying will not help), `4` (stopped on request), `6` (abandoned) and `7` (the JobRepository's state is unknown).
- **Not counted:** a pod moved off a node that is being emptied is replaced without using up a retry.

`0` means completed, or skipped (already complete, a duplicate, or not a business day). The [reference](/docs/reference/batch-job-api#exit-codes) has the full table.

Two of the kit's checks are worth knowing here:

- **A restart after a code change is checked.** If the new image no longer has a step that the failed execution ran, the restart exits `2` with reason `definition-changed` and changes nothing. Restart on the old image, or abandon the execution and start again.
- **Control totals.** A step can declare that its counts must add up, such as "every record read was written or skipped". A mismatch fails the run with exit `3`, reason `control-totals`.

Both are set up in your code. See [the kit's Batch module](/adhar-kit/modules/batch#safety-checks).

### The runner contract

The kit's **runner**, the code that starts your Spring Batch job, reads its instructions from environment variables. It reports the result through its exit code. The main variables:

| Variable | Contents |
|---|---|
| `ADHAR_BATCH_JOB` | The Spring Batch job's bean name, from `spec.parameters.job` |
| `ADHAR_BATCH_PARAMS` | The run's parameters as a JSON object. `{}` for a scheduled run |
| `ADHAR_BATCH_TRIGGER` | `schedule`, `manual`, `restart`, `backfill`, `dependency`, `workflow`, `smoke` or `ops` |
| `ADHAR_BATCH_TIME_ZONE` | The schedule's time zone |
| `ADHAR_BATCH_CALENDAR` | The mounted business calendar, with `schedule.calendar` |
| `SPRING_DATASOURCE_URL`, `_USERNAME`, `_PASSWORD` | The JobRepository database, from the keys `jdbc-uri`, `username` and `password` of `database.secretRef` |

These names belong to the runner. Setting any of them, or anything starting with `ADHAR_BATCH_`, in `env` is refused. The [reference](/docs/reference/batch-job-api#the-run-pod) lists every variable.

When it exits, the runner writes a one-line JSON **termination summary** to `/dev/termination-log` and stdout. It holds the job, instance and execution ids, status, exit code, outcome and reason, trigger, business date, item counts (read, written, skipped, dead-lettered) and steps. The Console, `adhar batch runs` and the batch observer read it.

### Sizing

A run pod asks for 1 CPU and 1536Mi of memory by default.

- **The memory request always equals the limit.** Under memory pressure, the system first kills pods that use more than they asked for. Below 1Gi, a Spring Batch JVM does not start reliably.
- **The CPU limit equals the CPU request**, unless you set `resources.cpuLimit`. It may not be lower than the request.
- **The JVM's fixed memory areas are trimmed** to 50 threads and a 64M code cache, leaving more room for the heap. Change them under `jvm`, and add JVM options with `jvm.options`.

### Retention

The JobRepository grows with every run. `retention` tells the runner what to delete after a completed run:

- metadata older than `days` (default `90`)
- but always keep the newest `keepLast` job instances (default `30`)
- and always keep the newest `FAILED` or `STOPPED` one that can be restarted, so a restart still has something to carry on from

Dead-lettered items are kept. A clean-up that fails is logged and never changes the run's exit code.

## Capacity and priority

Batch work never pushes a service aside.

- **Priority.** Runs use the PriorityClass `adhar-batch`, below ordinary workloads. `priority: critical` uses `adhar-batch-critical`, in prod only. Neither class pushes other pods off a node.
- **Emptying nodes.** With `disruption: avoid` (the default), the node autoscaler will not empty a node a run is on. `disruption: allow` lets it; the run stops cleanly and restarts from its last commit.
- **Adding nodes.** A waiting run makes the node autoscaler add a node only if the job sets `scaleUp: true`, which only prod accepts. A dev or test backlog waits for room instead.

## Scheduler

`scheduler` chooses what places a run's pods on nodes:

| `scheduler` | Behaviour |
|---|---|
| `auto` (default) | Volcano where it is installed and your team's queue is open; plain Kubernetes otherwise |
| `kubernetes` | Always plain Kubernetes |
| `volcano` | Needs Volcano. Without it, the job reports `PrerequisitesReady=False` and its schedule stays paused |

**Volcano**, a scheduler built for batch work, is on in the production profile and off locally. So `auto` means Volcano on a cloud or on-prem platform, and plain Kubernetes on Kind. `status.scheduler` shows which one a job uses.

### Volcano and partitioned jobs

The `volcano` and `adhar-batch-volcano` packages are on together in the production profile. To use them locally, run `adhar stack enable volcano adhar-batch-volcano` and then `adhar upgrade`. Every BatchJob on `scheduler: auto` then moves onto Volcano at its next update, with no change to the job. Turning `adhar-batch-volcano` off moves it back to plain Kubernetes, and leaves the Volcano scheduler itself running.

**The Volcano Dashboard**, at `https://volcano.<host>`, shows every queue, Volcano job, PodGroup and pod. It is read-only, and only `platform-admin` can sign in, because it lists pods in every namespace. Teams see their own queues in the Console instead.

**Queues.** Each team gets three queues under the root `adhar-batch`, one per tier: `<organisation>-<team>-dev`, `-test` and `-prod`.

- A run uses the queue of its namespace's tier, and Kyverno refuses any other.
- Dev and test queues have no guaranteed share. The prod queue has one. So a prod run can take capacity back from dev or test runs, which stop at their next chunk and resume later.
- The `QueueFits` condition warns when a run does not fit its queue.

**Partitioned jobs.** `mode: partitioned` splits the input into parts. It runs one manager pod and `workers` worker pods (default `2`), which share the parts through the JobRepository. A default partitioned run asks for 3 CPU and 3 × 1536Mi at once. For a bigger run, raise `workers` and the environment's quota together.

| | Plain Kubernetes | Volcano |
|---|---|---|
| `mode: single` | A `Job` | The same `Job`, placed by Volcano in your queue |
| `mode: partitioned` | An Indexed `Job`: index 0 is the manager, the rest are workers | A Volcano Job whose manager and workers start all together or not at all (a *gang*) |
| PriorityClass | `adhar-batch` / `adhar-batch-critical` | `adhar-batch-volcano` / `adhar-batch-volcano-critical` |
| Stop / Resume | The Job is paused or unpaused (`spec.suspend`) | A Volcano `AbortJob` or `ResumeJob` command |

A partitioned job whose pods together need more than the namespace's quota is refused when you declare it, not when it runs. On Volcano, batch runs can push each other aside, but never a service.

## Scaling and data

### A batch node pool

A **node pool** is a group of machines in the cluster. A cluster can give batch work a pool of its own, so a nightly backlog never squeezes the platform's pods. You declare it per environment in the platform's `config.yaml`, not on the BatchJob:

```diagram
nsv-batch-node-pool
```

```yaml
environments:
  prod:
    batchPool:
      machineType: c6i.2xlarge   # empty: the provider's worker size
      minNodes: 1                # at least 1; the pool starts with this many
      maxNodes: 4                # at least minNodes
    autoscaling:
      enabled: true              # without this, the pool stays at minNodes
```

- **Pool nodes are marked** with the label `adhar.io/node-pool: batch` and the taint `adhar.io/batch=true:NoSchedule`, so nothing else lands there. (A **taint** keeps pods off a node unless they say they accept it.)
- **Runs move there with no change.** While a pool node exists, the Kyverno policy `adhar-batch-node-pool` gives every run pod permission for the pool and a *preference* for it. When the pool is full, runs still use a general node.
- **The autoscaler grows the pool, never the general nodes**, for a waiting run that may add nodes (`scaleUp: true`, prod only). It removes idle pool nodes down to `minNodes`. The floor is one node, because a run started while no pool node exists does not get the pool's permission.
- **A pool that lost every node comes back at its own size.** New pool nodes copy the size of the pool's other nodes. When none is left, they take `machineType`, on AWS, Azure, GCP, DigitalOcean and Civo alike.
- **One block for many environments.** `batchPool` can also go in an `environmentTemplates` entry. An environment's own block replaces its template's.

**Seeing it.** `adhar get status` shows the pool under **Node Autoscaling**, next to the general workers. The `AdharPlatform` holds the same view in `status.autoscaling.batchPool`.

**Scaling it by hand.** `adhar cluster scale` resizes the pool like any node group:

```bash
adhar cluster scale <cluster> --node-group batch --workers 3 -f config.yaml --env prod
```

`--env` names the environment whose `batchPool` sets the machine type. Without it, the command looks for the one environment whose cluster has that name. If it finds none, it warns that new nodes of an empty pool take the general worker size.

**Where it applies.** `batchPool` is refused on `kind` and `custom`, which build no node groups, and with `clusterMode: provided`. The name `batch` is kept for the pool, so `nodeGroups` may not use it. On a provided cluster, label and taint the nodes yourself (`adhar.io/node-pool=batch`, `adhar.io/batch=true:NoSchedule`). Runs are placed there all the same, but nothing grows or shrinks those nodes.

### A job's bucket

To give a job object storage, name a `Bucket` in its namespace. You do not need to wire up its Secret yourself:

```yaml
spec:
  parameters:
    job: importJob
    image: harbor-core.adhar-system.svc.cluster.local/library/importer:1.4.0
    database: { secretRef: importer-db-app }
    bucket: inbound          # a Bucket in this namespace
```

- **Every run pod gets five variables**, whatever its role and however it started. `ADHAR_S3_ENDPOINT`, `ADHAR_S3_REGION` and `ADHAR_S3_BUCKET` come from the Bucket's Secret `<bucket>-bucket`. `ADHAR_S3_ACCESS_KEY` and `ADHAR_S3_SECRET_KEY` come from `<job>-s3`, which the platform creates for it.
- **The key is your organisation's.** It reaches only your organisation's buckets. That is why the bucket's real name in the object store is `<organisation>.<name>`, and that is the value of `ADHAR_S3_BUCKET`. The organisation comes from the namespace's labels, which a team cannot change.
- **The kit turns them into Spring Cloud AWS settings**, so the job's [S3 readers and writers](/adhar-kit/modules/batch#read-and-write) need no configuration. Anything the application sets under `spring.cloud.aws.*` still wins.
- **A missing Bucket** pauses the schedule with `PrerequisitesReady=False` (`BucketUnavailable`).
- **No overrides.** An `env` entry starting `ADHAR_S3_` next to `bucket` is refused. A run that points one of the variables at another Secret is refused by run integrity.

### Remote chunking

`status:in-progress` — built and tested; its first run on a cluster is pending.

**Remote chunking** keeps one reader, the manager, and spreads the *processing and writing* over `workers` pods, over two RabbitMQ queues. It is meant for input that cannot be split by key, such as one file or one stream. If the input can be split by key, use `mode: partitioned`: it scales further and restarts more precisely.

The BatchJob takes `mode: chunked` with `chunking.requestQueue` and `chunking.replyQueue`, checks that both `Queue`s exist, and builds the manager and workers. In the application, build the step with the kit's `RemoteChunking.step(...)` and add `spring-batch-integration` and `spring-integration-amqp`. How it behaves:

- A worker acknowledges a chunk only after its transaction commits, so a worker that dies mid-chunk loses nothing: the chunk is delivered again. Writers must be idempotent.
- A chunk that fails twice goes to the request Queue's dead-letter queue, and the step fails. So the request Queue must keep `deadLetter.enabled`; the job reports one without it as a missing prerequisite.
- A pod that cannot reach its queues exits `2` with reason `chunking-connection` before any step runs. No pod runs the job alone instead.

The [reference](/docs/reference/batch-job-api#remote-chunking) lists the fields.

### Lineage

`status:in-progress` — built and tested; its first run on a cluster is pending.

**Lineage** is a record of which jobs read and wrote which data. `lineage.enabled: true` gives every run pod the OpenLineage client's settings (`OPENLINEAGE_URL`, `OPENLINEAGE_ENDPOINT`, `OPENLINEAGE_NAMESPACE` and `OPENLINEAGE_API_KEY`), pointed at the platform's OpenMetadata or at `lineage.url`.

With `io.openlineage:openlineage-java` in the application, the kit sends a START event when a job execution begins and COMPLETE, FAIL or ABORT when it ends. The job is named `<batch job name>.<Spring Batch job>`. Its inputs and outputs are the tables and S3 prefixes the kit's readers and writers touch. Sending happens in the background: a receiver that is down or refuses the token never changes a run's result, and the run waits at most 5 seconds for unsent events when it stops.

## Delivery

A batch job reaches production like any other application:

1. Create it from the **Spring Batch Job** or **Spring Batch Partitioned Job** template in the Console. The template writes the job, its tests and a `deploy/` folder, and registers an `Application` with `type: batch`.
2. The `deploy/envs/<env>` overlays place the BatchJob in each environment. Dev runs only when started (its schedule is suspended), test runs the real schedule, and prod adds `priority: critical`.
3. Kargo promotes the image dev → test → prod, and Argo CD applies each overlay.

Kargo writes the promoted image into `spec/parameters/image`. Kustomize knows where that field is because the template's `deploy/base/kustomizeconfig.yaml` says so. If you write the BatchJob by hand, add this file yourself:

```yaml
# kustomizeconfig.yaml, listed under `configurations:` in the kustomization
images:
  - path: spec/parameters/image
    group: platform.adhar.io
    kind: BatchJob
```

**The check passes on silence and fails on evidence.** Before Kargo promotes a batch application onward:

- its BatchJob must be Healthy
- no run that started during the check may have failed
- no run pod may have been killed for running out of memory

A check window with no run at all passes.

### The smoke gate

Silence proves little for a job that runs once a night. Add `smoke`, and every build must prove itself with a real run in test before it can reach prod:

```yaml
smoke:
  parameters:                      # values for the test run
    businessDate: "2026-01-02"
    source: inbound/sample.csv
```

```diagram
nsv-batch-smoke-gate
```

- **In each test-tier environment**, Kargo's check runs `<job>-smoke-<sha7>`, with the smoke parameters and the declared defaults. `sha7` is the first seven hex characters of the image digest.
- **A build whose smoke run fails is never passed**, so it never reaches prod.
- **Checking the same build again** finds its run. It does not start another.

## Running from a workflow

An Argo Workflows step can start a BatchJob run and wait for it. It uses the platform's `ClusterWorkflowTemplate` `adhar-batch-steps`:

```yaml
- name: import
  templateRef: { name: adhar-batch-steps, template: run, clusterScope: true }
  arguments:
    parameters:
      - { name: batchJob, value: importer }
      - { name: parameters, value: '{"businessDate": "2026-11-03"}' }
```

The step runs `adhar batch run <job> --wait`, so it behaves exactly like the CLI:

- A completed run of that identity passes without running again.
- A run still in progress is waited for.
- A failed one is restarted as the next `-r<n>`.

The step's exit code is the run's. It also hands back the run's name, status, exit code, execution id and termination summary as outputs. The run is labelled with trigger `workflow` and runs as the workflow's ServiceAccount, which Kyverno records as who started it. `argo-workflows` is on in the production profile. The [reference](/docs/reference/batch-job-api#from-a-workflow) lists every input and output.

For the workflow engines themselves, the step catalogue and durable workflows, see [Workflows](/docs/core-concepts/workflows).

## In-service jobs on Quartz

Some jobs belong inside a long-running service, not in a pod of their own. They run every few seconds, follow business hours, or must carry on on another copy of the service when one dies. For those, adhar-kit's built-in scheduler has a second engine, **Quartz**. You set it up in the service's `application.yaml`:

```yaml
spring:
  application:
    name: payments                   # required with engine: quartz
adhar:
  batch:
    scheduler:
      enabled: true
      engine: quartz                 # simple | quartz
      time-zone: Asia/Singapore
    quartz:
      misfire: latest                # skip | latest | all (at most max-catch-up slots)
      triggers:
        importJob:
          - name: nightly
            kind: cron               # cron | interval | daily
            expression: "0 30 1 ? * *"   # Quartz syntax, seconds first
```

- **Each slot runs once, across all copies.** Quartz keeps its triggers in the service's own PostgreSQL, in the `batch` schema next to the JobRepository. Every copy of the service runs the scheduler, and each slot fires once.
- **Same identity as the platform.** A slot's business date is its planned time in the trigger's zone. A run is named by the same rule as a BatchJob run, so a slot that already completed is skipped.
- **Missed slots** follow `misfire`: `latest` (the default) runs the newest missed slot once, `all` runs each in order, and `skip` waits for the next.
- **One service per scheduler.** The service needs `spring.application.name`. Two services that share one scheduler name on one database refuse to start, so they never run each other's jobs.

An in-service run is not a Kubernetes object, so it has no Run now, Stop, Restart or Hold. A job that needs those belongs in a BatchJob. `adhar batch schedules` lists the schedules services report. The [kit's Batch module](/adhar-kit/modules/batch#run-in-a-service) has every setting.

## Events and history

The **batch observer** turns what happens to runs into the platform's `adhar.batch` CloudEvents (a standard format for event messages):

```diagram
nsv-batch-observer
```

| Event | When |
|---|---|
| `run.requested` | A run appeared with a trigger other than `schedule`; the event names who asked |
| `run.started`, `run.succeeded`, `run.failed`, `run.skipped` | The run's lifecycle. `skipped` replaces `succeeded` when the run had nothing to do |
| `run.stopped`, `run.resumed` | Each stop and resume. A backfill run still held back is queued, not stopped, so it publishes neither |
| `run.lost` | An attempt ended with no summary: killed for memory, node lost or pod vanished |
| `schedule.held`, `schedule.released`, `schedule.missed` | Holds, and a scheduled time that passed with no run |
| `deadline.endangered`, `deadline.missed` | The `finishBy` prediction and outcome |

- **Names.** Each type starts with `io.adhar.batch.`.
- **Once per change.** An event is published once for each change. Events are for information only: if the bus is down, they are lost, but what runs never changes.
- **Kept 90 days**, longer than the Jobs themselves. Read them with:

```bash
adhar batch history importer --env prod --since 7d
```

The event bus is Kafka, on in the production profile. `dependsOn` never needs it.

### Run history beyond 90 days

When a run ends, the batch observer also saves how it ended. It writes the run's final event to the platform's object store, in the `adhar-batch-archive` bucket:

```diagram
nsv-batch-history
```

```text
s3://adhar-batch-archive/<namespace>/<batchJob>/<businessDate>/<run>.json
```

- **What it keeps.** The same CloudEvent the bus carried: outcome, exit code, counts, execution, business date, trigger, who started it and how long it took. Sensitive parameters, and any whose name looks like a credential, are hidden. A run seen twice overwrites its own file, so there is one answer per run.
- **Reading it.** `adhar batch history` reads the bus and the archive together. It shows an event both hold once, and marks archived rows `archive`. Without a bus, as on a local platform, the history is the archive alone. On Kind the archive is written only when the platform runs with `adhar up --in-cluster`; without it, history stays empty and `adhar batch runs` shows recent runs instead.
  - Reading the archive needs read access to `adhar-system/root-creds`. Without it you get the bus's history and a note.
  - `--archive=false` skips the archive, and `--archive-url` reads a store you reach yourself.
  - The Console's **History** view offers **Last 12 months (archive)**, for the namespaces you may see.
- **Only the end of each run.** Requests, stops, holds, missed slots and deadlines stay on the bus only.
- **Never in the way, and kept until you decide.** Saving never delays a run. A failing store fires `BatchArchiveWritesFailing`. Nothing expires by default: add a lifecycle rule to the bucket in RustFS to set how long to keep files.

## In the Console

**Develop → Batch** lists every batch job you can see, grouped by application. The page is open to the roles platform-admin, platform-engineer and developer.

- **Jobs** shows each job's schedule, next run, last run, last success and SLA, with totals for running, failed, held and late jobs.
- **Runs** shows each run's status, trigger, who started it, business date, attempts, duration and exit code.
- **Queues** shows each team's Volcano queues. It appears only on a cluster that runs Volcano.
- **Backfill** on a job starts one run per business date in a range, like `adhar batch backfill`.
- **A job's panel** has its overview, parameters, run history against `sla.maxDuration`, alerts, delivery and settings. **A run's panel** has its termination summary, pods and logs, events and CPU and memory use.

Every action runs as you, and the Console hides any action your permissions would refuse:

| Action | Permission needed |
|---|---|
| **Run now**, **Restart** | create `jobs`, get `configmaps` |
| **Stop**, **Resume** | patch `jobs` |
| **Hold**, **Release** | patch `batchjobs` |
| **Logs** | get `pods/log` |

## Security

- **Operators can only run what is deployed.** Because of the run-integrity and hold-only policies, a prod operator can run, stop and hold the job. They can never run a different image or add environment variables.
- **Roles.** `adhar-batch-view` and `adhar-batch-edit` are added to the built-in `view`, `edit` and `admin` roles. In each prod environment, the Environment gives the team's group `adhar-batch-operator`. Set `batchOperations: none` on the Project or the Environment to hold it back.
- **Pod rules are enforced.** Every run must have its memory request equal to its limit, `restartPolicy: Never`, a batch PriorityClass, a deadline, a TTL and no persistent volume. A schedule that breaks them is refused when you define it, not when it fires.
- **If Kyverno is down, manual runs stop but scheduled runs do not.** The run-integrity policy refuses runs from people and tools when it cannot check them. It does not apply to runs the CronJob creates.
- **A refusal names one rule.** The batch policies are Kyverno CEL policies. When a run breaks several rules, the message names the first one. Fix it and try again.
- **Run pods** run as non-root, cannot gain privileges, drop every capability and use the default seccomp profile. `/tmp` is a size-limited `emptyDir`.
- **Credentials stay inside the organisation.** A job's `bucket` key reaches only the organisation's own buckets. A `Queue`'s password is the organisation's own RabbitMQ user, which reaches only the organisation's virtual host.

The [reference](/docs/reference/batch-job-api#permissions) lists every role's permissions and every policy.

## Observability

**Alerts.** Each job gets its own PrometheusRule. Severity follows `alerts.severity`: by default, critical in prod and warning elsewhere.

| Alert | Fires when |
|---|---|
| `BatchRunFailed` | The latest run failed. It clears when a newer run exists |
| `BatchRunTooLong` | A run has been going longer than `sla.maxDuration` (by default, the deadline) |
| `BatchRunStuckPending` | A run pod has been waiting to start for 15 minutes |
| `BatchRunOOMKilled` | A run pod was killed for running out of memory in the last 24 hours |
| `BatchScheduleMissed` | A scheduled start is more than 10 minutes late, the schedule is not paused, and nothing is running (scheduled jobs only) |
| `BatchNoRecentSuccess` | The last success is older than `alerts.staleAfter` (default `26h`; scheduled jobs only) |

Five more alerts use data that exists only in Mimir, so the Mimir ruler checks them, in the production profile. Each organisation has its own Mimir space (a **tenant**), and these rules are loaded into every one of them:

| Alert | Fires when |
|---|---|
| `BatchNoProgress` | A running run has committed nothing for 30 minutes: a step is stuck on a lock, a remote call or a full disk |
| `BatchDeadLetterGrowing` | A step keeps setting items aside as failed for 15 minutes |
| `BatchDeadlineEndangered` | The predicted end of a business date's run passes `sla.finishBy` |
| `BatchDeadlineMissed` | `sla.finishBy` passed with no success for that business date |
| `BatchArchiveWritesFailing` | Run summaries have failed to reach the archive for 30 minutes; critical for prod's runs |

- **Dashboards.** Grafana's **Delivery → Batch** dashboard shows active, failed and waiting runs and paused schedules across the platform, in every profile. Each batch application also has its own `batch-jvm` dashboard: runs, JVM metrics, resources, logs and traces.
- **Cost.** OpenCost splits cost by run, job and team. The **Observability → Cost** dashboard has a Batch row with spend by team.
- **Telemetry.** Runs push metrics and traces over OTLP to Alloy, so even a very short run is measured. Their logs go to Loki like every other pod's.

## Local and production

A BatchJob is the same file in both profiles. What changes is what runs it and what watches it:

```diagram
nsv-batch-profiles
```

| | Local (Kind) | Production (cloud, on-prem) |
|---|---|---|
| BatchJobs, runs, holds, restarts, backfill, calendars, per-job alerts | On | On |
| Scheduler | Plain Kubernetes (Volcano is off) | Volcano queues and gangs |
| Batch observer (`dependsOn`, `finishBy`, events, archive) | Only with `adhar up --in-cluster` | Always |
| `adhar.batch` events | None: no Kafka | On |
| Workflow steps (`adhar-batch-steps`) | None: Argo Workflows is off | On |
| OTLP metrics and the five Mimir alerts | None: Alloy and Mimir are off | On |
| `Queue`s (needed by `mode: chunked`) | None: RabbitMQ is off | On |
| A run pod's CPU request | Lowered to 20m, so the platform fits on one machine. Limits stay | As declared |

You can turn on Volcano, Argo Workflows and others locally from the Console's marketplace or with `adhar stack enable`. One Kind node may not have room for them.

## Packages

| Package | Profiles | What it provides |
|---|---|---|
| `core/adhar-batch` | On everywhere | The priority classes, roles, policies, the `weekdays` calendar and the dashboard. Without it, a BatchJob reports `PrerequisitesReady=False` and its schedule is paused |
| `core/volcano` and `core/adhar-batch-volcano` | On in production | The Volcano scheduler, and its queue policies with the setting that tells BatchJobs to use it. Turn both on together. To go back to plain Kubernetes, turn `adhar-batch-volcano` off |
| `application/argo-workflows` | On in production | The workflow engine, with the `adhar-batch-steps` template that starts BatchJob runs |
| `data/kafka-operator` | On in production | The event bus behind `adhar.batch` events and `adhar batch history` |
| `data/rustfs` | On everywhere | The object store holding the `adhar-batch-archive` bucket and every job's `bucket` |
| `observability/mimir` | On in production | The ruler behind the five Mimir alerts |

## Limits

| Not provided | What to do instead |
|---|---|
| Changing a run's image or resources without a commit | Change the BatchJob in Git |
| A NetworkPolicy or persistent storage per job | Reach other services through Secrets; use `bucket` for object storage |
| Remote chunking (`mode: chunked`) | Use `mode: partitioned` |
| Sending lineage to OpenMetadata | Nothing is sent yet |
| Iceberg and Parquet readers and writers | Write files to the job's `bucket` with the S3 writers, and load them with Trino |
| Starting a BatchJob run from a service's own code | `adhar batch run`, the Console, a schedule, `dependsOn`, a workflow step or an in-service trigger |
| Kueue, Karmada placement, Volcano fair share between namespaces | Use the team queues described in [Volcano and partitioned jobs](#volcano-and-partitioned-jobs) |

## Next steps

- **[Deploy a Batch Job](/docs/guides/deploy-a-batch-job)** — from the template to a scheduled run in prod, step by step
- **[BatchJob API reference](/docs/reference/batch-job-api)** — every field, condition, event, alert, policy and `adhar batch` command
- **[The kit's Batch module](/adhar-kit/modules/batch)** — writing the job: steps, readers, writers, partitioning and safety checks
- **[Functions](/docs/core-concepts/functions)** — for short, event-driven work
- **[Promote Across Environments](/docs/guides/promote-across-environments)** — Freight, Stages and Releases in depth
- **[Observability](/docs/operations/observability)** — logs, metrics and traces
