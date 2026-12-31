---
title: "BatchJob API Reference"
section: "Reference"
order: 3
path: "/docs/reference/batch-job-api"
---

# BatchJob API Reference

This page lists everything you can set on a `BatchJob` and everything it reports back: fields, conditions, created objects, run names, events, alerts, policies and `adhar batch` commands. Use it when you write or debug a `BatchJob` by hand. [Batch Jobs](/docs/core-concepts/batch) explains how they work.

## At a glance

| | |
|---|---|
| **Group / version / kind** | `platform.adhar.io` / `v1alpha1` / `BatchJob` |
| **Plural** | `batchjobs`: `kubectl get batchjobs.platform.adhar.io` |
| **Scope** | Namespaced, and only in an environment namespace |
| **Definition** | XRD `batchjobs.platform.adhar.io` (Crossplane v2) |
| **Composition** | `batchjob-kubernetes` (the default; labels `feature: batchjob`, `provider: kubernetes`), a pipeline of `function-go-templating` and `function-auto-ready` |
| **Printer columns** | `Schedule` (`.spec.parameters.schedule.cron`), `Scheduler` (`.status.scheduler`), `Last-Success` (`.status.lastSuccessfulTime`), `Held` (`.status.held.reason`) |
| **Required** | `spec.parameters.job`, `spec.parameters.image`, `spec.parameters.database.secretRef` |

## A complete example

This job imports a file every night at 01:30 Singapore time. Leave out `schedule` for a job that runs only when somebody starts it.

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: BatchJob
metadata:
  name: importer
  namespace: dev                          # an environment namespace decides org, team, project, environment
spec:
  parameters:
    displayName: Nightly importer
    job: importJob                        # the Spring Batch job's bean name
    image: harbor-core.adhar-system.svc.cluster.local/library/importer:1.0.0
    schedule:
      cron: "30 1 * * *"
      timeZone: Asia/Singapore
    parameters:
      - name: businessDate
        type: date
        source: schedule                  # worked out from the scheduled time, in timeZone
      - name: source
        default: inbound/records.csv
        pattern: "^[a-zA-Z0-9/._-]+$"
      - name: dryRun
        type: boolean
        identifying: false                # not part of the run's identity
        default: "false"
    resources:
      cpu: "1"
      memory: 1536Mi
    database:
      secretRef: importer-db-app          # CNPG's Secret for the application's Database
    envFrom:
      - secretRef: { name: importer-inbound-bucket }
    sla:
      maxDuration: 3h
      finishBy: "06:00"                   # business deadline, in schedule.timeZone
    dependsOn:
      - batchJob: fx-rates                # start after fx-rates succeeds for the same businessDate
    smoke:
      parameters:                         # the check run in test
        businessDate: "2026-01-02"
        source: inbound/sample.csv
```

This job runs on its schedule. Because of `dependsOn`, the batch observer *also* starts it once for a business date after `fx-rates` succeeds for that date. For a job that should run only after its dependencies, leave out `schedule`.

Commit the file to your repository's `deploy/` folder and Argo CD applies it.

## spec.parameters

### Identity and image

| Field | Type | Default | What it does |
|---|---|---|---|
| `displayName` | string | the object's name | The name people see in the Console |
| `application` | string, a DNS label of at most 63 characters | the object's name | The application the job belongs to. It is stamped as `adhar.io/application` on every run, so checks, dashboards and cost reports find it. Set it when one application owns several BatchJobs |
| `job` | string, matching `^[A-Za-z][A-Za-z0-9_.-]*$`, at most 128 characters | — | **Required.** The Spring Batch job's bean name, passed to the run as `ADHAR_BATCH_JOB` |
| `image` | string | — | **Required.** The application image. Kargo replaces it with the exact digest in `deploy/envs/<env>` |
| `imagePullSecrets` | list of strings | `[harbor-dockercfg]` | Secrets used to download the image. An empty list names none |
| `serviceAccountName` | string | the created `<name>-batch` | Run as an existing ServiceAccount instead. It is still bound to the job's Role |
| `mode` | `single`, `partitioned` or `chunked` | `single` | `single` runs the job in one pod. `partitioned` runs one manager and `workers` workers that share the input's parts through the JobRepository database. `chunked` runs one manager that reads and `workers` workers that process and write, through two RabbitMQ queues: see [Remote chunking](#remote-chunking) |
| `workers` | integer, `1`–`64` | `2` | Worker pods in a partitioned or chunked run, besides the manager. Ignored in single mode. A default partitioned run (1 manager and 2 workers) asks for 3 CPU and 3 × 1536Mi at once |
| `gridSize` | integer, `1`–`1024` | 4 × `workers` | How many parts the manager splits a partitioned run into. Refused with `mode: chunked` |
| `scheduler` | `auto`, `kubernetes` or `volcano` | `auto` | `kubernetes` is plain Kubernetes. `auto` uses Volcano where it is installed and the team's queue is open, and plain Kubernetes otherwise. `volcano` insists: without Volcano or the queue, the job reports `PrerequisitesReady=False` and its schedule is paused |

The `volcano` and `adhar-batch-volcano` packages are on in the production profile and off locally. So `auto` means `volcano` on a cloud or on-prem platform, and `kubernetes` on Kind.

### Schedule

Leave `schedule` out for a job that runs only when started.

| Field | Type | Default | What it does |
|---|---|---|---|
| `schedule.cron` | string, five fields | — | **Required when `schedule` is set.** When the job runs, read in `timeZone` |
| `schedule.timeZone` | string, an IANA zone | `UTC` | The time zone of the schedule and of the business date |
| `schedule.startingDeadlineSeconds` | integer, at least `60` | `3600` | A start that is later than this is skipped. `BatchScheduleMissed` fires sooner, once a start is 600 seconds late |
| `schedule.concurrencyPolicy` | `Forbid` or `Allow` | `Forbid` | Whether runs may overlap. `Replace` is refused |
| `schedule.suspend` | boolean | `false` | Pauses the schedule from Git. To pause without a commit, use a [hold](#holds) |
| `schedule.calendar` | string, a DNS subdomain | — | The [business calendar](#business-calendars) the runs follow |

### Job parameters

`parameters` is a list of at most 32 entries, one per `name`. It builds the Console's run form and decides the run's identity.

| Field | Type | Default | What it does |
|---|---|---|---|
| `name` | string, matching `^[A-Za-z][A-Za-z0-9_.]*$`, at most 64 characters | — | **Required** |
| `type` | `string`, `long`, `double`, `boolean`, `date` or `datetime` | `string` | How the value is read |
| `identifying` | boolean | `true` | Whether the value is part of the run's identity: its JobInstance and its name |
| `required` | boolean | `false` | Whether a value must be given |
| `default` | string | — | The value used when none is given. Always a string; `type` says how it is read |
| `pattern` | string | — | A regular expression the value must match |
| `allowed` | list of strings | — | The only values accepted |
| `source` | `input` or `schedule` | `input` | `schedule` works out the value from the scheduled time, in the job's time zone |
| `sensitive` | boolean | `false` | Hides the value in logs, events and the termination summary |
| `description` | string | — | Shown in the run form |

### Resources and JVM

| Field | Type | Default | What it does |
|---|---|---|---|
| `resources.cpu` | quantity | `"1"` | The CPU request |
| `resources.memory` | quantity | `1536Mi` | The memory request **and** limit. Below 1Gi a Spring Batch JVM does not start reliably |
| `resources.cpuLimit` | quantity | the CPU request | The CPU limit of every run pod. A value below a CPU request is refused |
| `resources.workerCpu` | quantity | `resources.cpu` | The CPU request of a partitioned run's workers. `resources.cpu` then sizes the manager alone |
| `resources.workerMemory` | quantity | `resources.memory` | The memory of a partitioned run's workers, request and limit |
| `resources.tmpSize` | quantity | `1Gi` | The size limit of `/tmp` (an `emptyDir`) |
| `jvm.threads` | integer, at least `1` | `50` | `BPL_JVM_THREAD_COUNT` for the Paketo memory calculator |
| `jvm.codeCache` | string | `64M` | `-XX:ReservedCodeCacheSize` |
| `jvm.options` | string | — | Added to the end of `JAVA_TOOL_OPTIONS` |

### Retries, timeouts and history

| Field | Type | Default | What it does |
|---|---|---|---|
| `retry.backoffLimit` | integer, `0`–`10` | `2` | How many times a failed pod is replaced on plain Kubernetes. See [Exit codes](#exit-codes) for what counts |
| `retry.maxRetry` | integer, `0`–`10` | `3` | How many times Volcano restarts a partitioned run's whole gang after a pod fails or is evicted |
| `timeouts.activeDeadlineSeconds` | integer, at least `300` | `21600` | The hard stop for one run |
| `timeouts.terminationGracePeriodSeconds` | integer, `30`–`900` | `120` | How long a stopping run has to finish its chunk. Must be shorter than `activeDeadlineSeconds` |
| `history.successfulJobsHistoryLimit` | integer, at least `0` | `3` | How many successful scheduled runs the CronJob keeps |
| `history.failedJobsHistoryLimit` | integer, at least `0` | `3` | How many failed scheduled runs the CronJob keeps |
| `history.ttlSecondsAfterFinished` | integer, at least `0` | `604800` | How long any finished run's `Job` stays, however it started |

### Capacity

| Field | Type | Default | What it does |
|---|---|---|---|
| `priority` | `standard` or `critical` | `standard` | Uses PriorityClass `adhar-batch`, or `adhar-batch-critical` (prod only). Neither pushes other pods aside. On Volcano, a run uses `adhar-batch-volcano` or `adhar-batch-volcano-critical`. With those, Volcano may push aside other batch runs only |
| `disruption` | `avoid` or `allow` | `avoid` | `avoid` stops the node autoscaler from emptying a node a run is on. `allow` lets it; the run stops cleanly and restarts from its last commit |
| `scaleUp` | boolean | `false` | Whether a run waiting for room may make the node autoscaler add a node. Prod only |

### Database and environment

| Field | Type | Default | What it does |
|---|---|---|---|
| `database.secretRef` | string | — | **Required.** The Secret holding `jdbc-uri`, `username` and `password` for Spring Batch's JobRepository. Usually the CNPG Secret of the application's own `Database` |
| `database.schema` | string, matching `^[a-z_][a-z0-9_]*$` | `batch` | The database schema of the JobRepository's tables |
| `env` | map of strings | — | Extra environment variables. The runner's own names are refused: anything starting with `ADHAR_BATCH_`, plus `ADHAR_ENVIRONMENT`, `POD_NAME`, `POD_UID`, `NODE_NAME`, `JOB_COMPLETION_INDEX` and `SPRING_DATASOURCE_URL`, `_USERNAME`, `_PASSWORD`. `OPENLINEAGE_*` names are refused while lineage is on |
| `envFrom` | list | — | Secrets and ConfigMaps given to the run as environment variables, as on any container. A `prefix` that could produce an `ADHAR_BATCH_` name (such as `ADHAR_`), or `OPENLINEAGE_` while lineage is on, is refused |
| `bucket` | string, a DNS label | — | A `Bucket` in the job's namespace. Every run pod gets its endpoint, region, bucket name and key as `ADHAR_S3_*`, which the kit turns into Spring Cloud AWS settings. The key is the organisation's own and reaches only its buckets, whose real names are `<organisation>.<name>`. `ADHAR_S3_` names in `env` are then refused |
| `lineage.enabled` | boolean | `false` | Gives every run pod the OpenLineage client's settings. The kit sends START and COMPLETE/FAIL/ABORT for each job execution when `io.openlineage:openlineage-java` is on the application's class path |
| `lineage.url` | string, `http(s)://…` | the platform's OpenMetadata | Send lineage to another OpenLineage receiver |
| `lineage.endpoint` | string, a path | `/api/v1/openlineage/lineage` with the default receiver | The receiver's path |
| `lineage.credentialsSecretRef.name`, `.key` | string | key `token` | The Secret holding the receiver's API key, passed as `OPENLINEAGE_API_KEY` |

### SLA and alerts

| Field | Type | Default | What it does |
|---|---|---|---|
| `sla.maxDuration` | duration, such as `3h` or `90m` | `timeouts.activeDeadlineSeconds` | A run longer than this raises `BatchRunTooLong`. `activeDeadlineSeconds` stays the hard stop |
| `sla.finishBy` | `HH:MM` | — | The time of day by which a run must have succeeded. The batch observer publishes `deadline.endangered` when the predicted end passes it, and `deadline.missed` when that time passes with no success |
| `sla.timeZone` | string, an IANA zone | `schedule.timeZone`, else `UTC` | The time zone of `finishBy` |
| `alerts.enabled` | boolean | `true` | `false` creates no PrometheusRule |
| `alerts.staleAfter` | duration | `26h` | `BatchNoRecentSuccess` fires when the last success is older than this. Set it longer than the time between runs |
| `alerts.severity` | `auto`, `warning` or `critical` | `auto` | `auto` is critical in prod and warning elsewhere |

### Placement

| Field | Type | What it does |
|---|---|---|
| `organisation`, `team`, `project` | string | Never needed. The namespace's labels decide, and a value that disagrees is reported on `Placement` |
| `environment` | `dev`, `test` or `prod` | The same |

### Dependencies

`dependsOn` lists at most 16 jobs that must succeed first. Once each has, the batch observer starts this job once for that business date, with trigger `dependency`. It decides from the run objects in the cluster, not from the event bus.

| Field | Type | Default | What it does |
|---|---|---|---|
| `dependsOn[].batchJob` | string, a DNS label of at most 40 characters | — | **Required.** The BatchJob that must succeed first |
| `dependsOn[].namespace` | string | this job's namespace | Its namespace |
| `dependsOn[].sameBusinessDate` | boolean | `true` | Whether it must have succeeded for the **same** business date. `false` waits only for its latest run to have succeeded |

- **The job needs a business-date parameter:** `businessDate`, or a `date` its schedule supplies.
- **A run refused by a full ResourceQuota is retried**, waiting 30 seconds at first and doubling up to 10 minutes, for up to 26 hours.
- **A refusal that cannot clear by itself**, such as run integrity or a LimitRange, becomes a Warning Event on the BatchJob.

### Retention

| Field | Type | Default | What it does |
|---|---|---|---|
| `retention.days` | integer, `1`–`3650` | `90` | After a completed run, delete JobRepository records older than this. Passed as `ADHAR_BATCH_RETENTION_DAYS` |
| `retention.keepLast` | integer, `0`–`10000` | `30` | Always keep this many of the newest job instances, and the newest `FAILED` or `STOPPED` one that can be restarted. Passed as `ADHAR_BATCH_RETENTION_KEEP_LAST` |

Neither can be changed for one run: the run-integrity policy compares them with the template.

### Smoke run

| Field | Type | Default | What it does |
|---|---|---|---|
| `smoke.parameters` | map of strings | — | Values for declared parameters; the rest use their defaults. Setting `smoke` at all turns on the [smoke gate](/docs/core-concepts/batch#the-smoke-gate) in test-tier environments |

A promotion into a test environment passes only once `<name>-smoke-<sha7>` succeeds there. `sha7` is the first seven hex characters of the image digest. Checking the same build again reuses its run.

### Business calendars

`schedule.calendar` names a ConfigMap labelled `adhar.io/batch-calendar: "true"` with a `calendar.yaml`:

| Key | Default | Meaning |
|---|---|---|
| `name` | — | The calendar's name: the ConfigMap's name |
| `timeZone` | the job's `schedule.timeZone` | The zone business dates are read in |
| `weekendDays` | `[SATURDAY, SUNDAY]` | Days that are never business days |
| `holidays` | `[]` | ISO dates that are not business days |
| `businessDays` | `[]` | ISO dates that **are** business days, even on a weekend, such as a working Saturday |

- **Where it is looked up.** The job's namespace first, then `adhar-system`, which ships `weekdays`.
- **How runs get it.** The calendar is copied into `<name>-calendar` and mounted read-only at `/etc/adhar/batch/calendar/calendar.yaml`.
- **On a non-business day**, a `schedule`, `dependency` or `backfill` run exits `0` as skipped, with reason `calendar`.
- **A missing or broken file** is exit `2`, never a silent run.

### Remote chunking

The manager reads and sends chunks over the request Queue; the workers process and write them and answer on the reply Queue. The application builds the step with the kit's `RemoteChunking.step(...)`. A pod that cannot reach its queues exits `2` with reason `chunking-connection` before any step runs.

With `mode: chunked`, `chunking` names two `Queue` objects (`platform.adhar.io`) in the job's namespace, one per direction:

| Field | Type | What it does |
|---|---|---|
| `chunking.requestQueue` | string, a DNS label | **Required.** The Queue the manager sends chunks on, and the workers read. It must keep `deadLetter.enabled`: a chunk that fails twice goes to its dead-letter queue |
| `chunking.replyQueue` | string, a DNS label | **Required.** The Queue the workers answer on, and the manager reads. Must differ from `requestQueue` |

- **Shape.** A chunked run has the partitioned shape: one manager plus `workers` pods, with the same quota check. `gridSize` is refused, and `workers` must be at least 1.
- **Queues.** `chunking` without `mode: chunked` is refused. A missing Queue, or a request Queue with `deadLetter.enabled: false`, reports `PrerequisitesReady=False` (`ChunkQueueUnavailable`) and pauses the schedule.
- **Credentials.** The broker password reaches the run from ExternalSecret `<name>-batch-broker`. It is the organisation's own RabbitMQ user, which reaches only the organisation's virtual host.

## Holds

A **hold** pauses a job's schedule without a commit. It is the annotation `adhar.io/batch-hold` on the BatchJob, and its value is the reason:

```yaml
metadata:
  annotations:
    adhar.io/batch-hold: "quarter-end freeze"   # an empty value reads "no reason given"
```

- **While it is set**, the CronJob is paused and `status.held` is present. Removing the annotation releases the hold.
- **How to set it.** Use the Console's **Hold**, `adhar batch hold` and `release`, or `kubectl annotate`. All send the same change.
- **People may change only this annotation** on a BatchJob; see [Policies](#policies). To pause a job in Git instead, set `schedule.suspend`.

## Status

| Field | What it tells you |
|---|---|
| `scheduler` | The scheduler the job's runs use: `kubernetes` or `volcano` |
| `queue` | The Volcano queue the runs go to, when they run on Volcano |
| `runTemplate` | The ConfigMap runs are made from: `<name>-run` |
| `cronJob` | The CronJob, when the job has a schedule |
| `calendar` | The calendar ConfigMap (`<namespace>/<name>`) that `schedule.calendar` found |
| `lastScheduleTime`, `lastSuccessfulTime` | From the CronJob |
| `activeRuns` | The names of the runs in progress, from the CronJob |
| `held.reason`, `held.since` | Present while the job is held. `since` is set once and kept |
| `message` | A one-line summary: `on demand`, `scheduled "<cron>" in <zone>`, `held: <reason>` or a missing prerequisite, followed by any warnings: a queue that does not fit, a scheduler change that waits, and a missing lineage receiver |

### Conditions

A condition is a yes/no/unknown flag with a reason. Crossplane supplies `Synced` and `Ready`. A BatchJob adds:

| Type | Status | Reason | Meaning |
|---|---|---|---|
| `PrerequisitesReady` | True | `Met` | The job's PriorityClass exists, and its calendar was found. The message says where the calendar came from |
| | False | `PriorityClassMissing` | The `core/adhar-batch` package is not installed. The schedule is paused until it is |
| | False | `SchedulerUnavailable` | `scheduler: volcano` was asked for, and Volcano is not installed |
| | False | `QueueUnavailable` | `scheduler: volcano` was asked for, and the team's queue is missing or closed |
| | False | `BucketUnavailable` | The `bucket` does not exist, or publishes a Secret other than `<bucket>-bucket`. The schedule is paused |
| | False | `ChunkQueueUnavailable` | A `chunking` Queue does not exist, or the request Queue has `deadLetter.enabled: false`; the message names it. The schedule is paused |
| | False | `CalendarUnresolvable` | No calendar ConfigMap with the `schedule.calendar` name exists in the job's namespace or `adhar-system`. The schedule is paused |
| `TemplateReady` | True | `Published` | Runs are made from `<name>-run` |
| | Unknown | `Creating` | The run template is not created yet |
| `ScheduleReady` | True | `OnDemand` | No schedule; the job runs when started |
| | True | `Scheduled` | The CronJob is running the schedule |
| | True | `Held` | Scheduled, but paused by a hold |
| | True | `SuspendedInGit` | Scheduled, but `schedule.suspend` is set |
| | False | `PrerequisitesMissing` | Paused because a prerequisite is missing |
| | False | `SwitchPending` | A change of scheduler waits for the run in progress |
| | Unknown | `Creating` | The CronJob is not created yet |
| `Held` | True | `OnHold` | `held: <reason>` |
| | False | `NotHeld` | Not held |
| `QueueFits` | True | `NativeScheduler` | The job runs on plain Kubernetes, which has no queues |
| | True | `Fits` | The run fits its Volcano queue |
| | False | `LeafQueueUnavailable` | The team's queue is missing, closed or another team's. On `scheduler: auto` the job runs on plain Kubernetes until it is fixed |
| | False | `ExceedsCapability` | A run asks for more than the queue's whole capacity. Volcano never starts it |
| | False | `ExceedsDeserved` | A prod run asks for more than the queue's guaranteed share. It starts only on spare capacity |
| `SchedulerSwitch` | True | `Settled` | The schedule matches the chosen scheduler |
| | False | `WaitingForRuns` | A partitioned job's change of scheduler waits for the run in progress. Hold the job first, so another run does not start |
| `Placement` | True | `EnvironmentNamespace` | The namespace decided the placement, as expected |
| | True | `ParameterOverridden` | A placement parameter disagreed with the namespace and was ignored |

- **`QueueFits` is only a warning.** Argo CD does not read it.
- **`Placement`'s message** reads `environment <env> of project <project> (team <team>, organisation <org>)`, followed by any notes, such as a warning that the schedule fires more often than every ten minutes.

### In Argo CD

| Health | When |
|---|---|
| Progressing | No conditions yet |
| Degraded | `Synced=False` with `ReconcileError`, or `PrerequisitesReady=False` |
| Healthy | `Ready=True`, including while the job is held |

A failed run never makes the BatchJob, or its Application, unhealthy.

## Composed objects

These are the objects the platform creates for a BatchJob, all in its namespace.

| Object | Name | When | Contents |
|---|---|---|---|
| ServiceAccount | `<name>-batch` | `serviceAccountName` unset | — |
| Role | `<name>-batch` | Always | `get` on `jobs` (`batch` and `batch.volcano.sh`) and on `pods` |
| RoleBinding | `<name>-batch` | Always | The Role, bound to the run's ServiceAccount |
| ConfigMap | `<name>-run` | Always | The run template, below |
| CronJob | `<name>` | With `schedule` | `schedule`, `timeZone`, `startingDeadlineSeconds`, `concurrencyPolicy`, the history limits, and `suspend` when the schedule is paused in Git, the job is held or a prerequisite is missing. Its job template is the run template's Job, with the trigger `schedule`. A partitioned job on Volcano gets a `batch.volcano.sh/v1alpha1` CronJob instead |
| PrometheusRule | `<name>-batch` | `alerts.enabled` | The [alerts](#alerts) |
| ConfigMap | `<name>-calendar` | `schedule.calendar` is found | A copy of the calendar, annotated `adhar.io/batch-calendar-source: <namespace>/<name>`. Kept while its source is missing |
| ExternalSecret | `<name>-s3` | `bucket` | Makes Secret `<name>-s3` with `ADHAR_S3_ACCESS_KEY` and `ADHAR_S3_SECRET_KEY`: the organisation's object-store key, through the organisation's secret store `tenant-<organisation>` |
| ExternalSecret | `<name>-batch-broker` | `mode: chunked` | Makes Secret `<name>-batch-broker` with the organisation's RabbitMQ password, through the same store |

The batch observer also writes ConfigMap `<name>-observer`, owned by the BatchJob. It records what the observer has already published, so each change is announced once. It is internal; do not edit it.

### The run template

The ConfigMap `<name>-run` holds:

| Key | Contents |
|---|---|
| `template.yaml` | The complete run object, with no name and the trigger `manual`. People and the CLI read this one |
| `template.json` | The same object as JSON. The run-integrity policies read this one |
| `parameters.json` | The declared parameters, with every default filled in |
| `kind` | `Job` for `mode: single`. For `mode: partitioned` or `chunked`, `IndexedJob` on plain Kubernetes or `VolcanoJob` on Volcano |
| `naming` | `v1`: the Console names a run `<name>-` plus the first eight hex characters of a SHA-256 hash of the identifying parameters' canonical JSON |

A run made from it may change only its name, its `adhar.io/batch-trigger` label, `spec.suspend`, and the variables `ADHAR_BATCH_PARAMS`, `ADHAR_BATCH_TRIGGER`, `ADHAR_BATCH_RESTART_OF`, `ADHAR_BATCH_COMMAND` and `ADHAR_BATCH_EXECUTION_ID`.

### The run Job

For `mode: single`:

| Field | Value |
|---|---|
| `parallelism`, `completions` | `1` |
| `backoffLimit` | `retry.backoffLimit` |
| `activeDeadlineSeconds` | `timeouts.activeDeadlineSeconds` |
| `ttlSecondsAfterFinished` | `history.ttlSecondsAfterFinished` |
| `podReplacementPolicy` | `Failed` |
| `podFailurePolicy` | `Ignore` when the pod has the condition `DisruptionTarget`; `FailJob` when the `batch` container exits `2`, `3`, `4`, `6` or `7` |

- **A partitioned run on plain Kubernetes** is an Indexed Job with `completions` and `parallelism` of `workers` + 1. Index 0 is the manager, and the run ends when it succeeds.
- **On Volcano** it is a Volcano Job with the tasks `manager` (1 pod) and `worker` (`workers` pods), and `minAvailable` of `workers` + 1. So all of its pods start together or none do.

### The run pod

| Field | Value |
|---|---|
| `restartPolicy` | `Never` |
| `schedulerName` | `default-scheduler`, or `volcano` |
| `priorityClassName` | `adhar-batch` or `adhar-batch-critical`. On Volcano, `adhar-batch-volcano` or `adhar-batch-volcano-critical` |
| `terminationGracePeriodSeconds` | `timeouts.terminationGracePeriodSeconds` |
| `enableServiceLinks` | `false` |
| `securityContext` | `runAsNonRoot: true`, `seccompProfile: RuntimeDefault` |
| Volumes | `tmp`, an `emptyDir` limited to `resources.tmpSize`, mounted at `/tmp`. With `schedule.calendar`, `calendar`, the calendar copy, mounted read-only at `/etc/adhar/batch/calendar` |
| Annotations | `adhar.io/batch-actor` (filled in by Kyverno); `cluster-autoscaler.kubernetes.io/safe-to-evict: "false"` with `disruption: avoid` |
| Container `batch` | `allowPrivilegeEscalation: false`, every capability dropped. Requests `resources.cpu` and `resources.memory`. Limits `resources.memory`, and `resources.cpuLimit` or else the CPU request |

The container's environment:

| Variable | Value |
|---|---|
| `ADHAR_BATCH_JOB` | `job` |
| `ADHAR_BATCH_NAME` | The BatchJob's name |
| `ADHAR_BATCH_ROLE` | `single`. In a partitioned run: `indexed` on plain Kubernetes, `manager` or `worker` on Volcano |
| `ADHAR_BATCH_PARTITION_TRANSPORT`, `_GRIDSIZE`, `_TIMEOUT` | Partitioned runs only: `jdbc`, `gridSize`, and the deadline minus 300 seconds (or half the deadline, if that is longer) |
| `ADHAR_BATCH_TRIGGER` | `schedule` on the CronJob's runs. A client sets `manual`, `restart`, `backfill`, `dependency`, `workflow`, `smoke` or `ops` |
| `ADHAR_BATCH_PARAMS` | `{}`, replaced with the run's parameters on a manual run |
| `ADHAR_BATCH_TIME_ZONE` | `schedule.timeZone` |
| `ADHAR_BATCH_REPOSITORY_SCHEMA` | `database.schema` |
| `ADHAR_BATCH_CALENDAR` | `/etc/adhar/batch/calendar/calendar.yaml`, with `schedule.calendar` |
| `ADHAR_BATCH_RETENTION_DAYS`, `ADHAR_BATCH_RETENTION_KEEP_LAST` | `retention.days` and `retention.keepLast`, or their defaults |
| `ADHAR_BATCH_RESTART_OF`, `ADHAR_BATCH_COMMAND`, `ADHAR_BATCH_EXECUTION_ID` | Set by a client on a restart or an ops run |
| `ADHAR_S3_ENDPOINT`, `ADHAR_S3_REGION`, `ADHAR_S3_BUCKET` | With `bucket`: from the Bucket's Secret `<bucket>-bucket` |
| `ADHAR_S3_ACCESS_KEY`, `ADHAR_S3_SECRET_KEY` | With `bucket`: from the Secret `<name>-s3`, which the platform creates |
| `ADHAR_BATCH_DISTRIBUTION`, `ADHAR_BATCH_CHUNKING_TIMEOUT` | Chunked runs: `chunked`, and the longest a chunk's round trip may take. A chunked run gets no `ADHAR_BATCH_PARTITION_*`. The kit exits `2` (`chunking-connection`) when a chunked pod's queue variables are missing or unusable |
| `ADHAR_BATCH_CHUNKING_REQUESTS_*`, `ADHAR_BATCH_CHUNKING_REPLIES_*`, `ADHAR_BATCH_CHUNKING_PASSWORD` | Chunked runs: each Queue's connection Secret, and the broker password |
| `OPENLINEAGE_URL`, `OPENLINEAGE_ENDPOINT`, `OPENLINEAGE_NAMESPACE`, `OPENLINEAGE_API_KEY` | With `lineage.enabled`. The namespace is `adhar/<organisation>/<team>[/<project>]/<environment>`. The kit's lineage sender reads them |
| `ADHAR_BATCH_SHUTDOWN_TIMEOUT` | The grace period minus 30 seconds, at least 10 seconds: `90s` by default |
| `ADHAR_BATCH_K8S_JOB` | The Job's name, from the label `batch.kubernetes.io/job-name` |
| `ADHAR_BATCH_ACTOR` | The user who created the run, from the annotation `adhar.io/batch-actor` |
| `POD_NAME`, `POD_UID`, `NODE_NAME` | From the downward API |
| `ADHAR_ENVIRONMENT` | The environment |
| `SPRING_DATASOURCE_URL`, `_USERNAME`, `_PASSWORD` | The keys `jdbc-uri`, `username` and `password` of `database.secretRef` |
| `OTEL_SERVICE_NAME`, `OTEL_RESOURCE_ATTRIBUTES` | The job's identity |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | `http://alloy.adhar-system.svc.cluster.local:4318`, with `OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf` and `OTEL_METRICS_EXPORTER=otlp` |
| `BPL_JVM_THREAD_COUNT` | `jvm.threads` |
| `JAVA_TOOL_OPTIONS` | `-XX:ReservedCodeCacheSize=<jvm.codeCache>`, then `jvm.options` |

Entries in `env` replace the `OTEL_*`, `BPL_*` and `JAVA_TOOL_OPTIONS` defaults. `OTEL_RESOURCE_ATTRIBUTES` is combined instead: the platform's attributes are added after yours.

### Labels

Every created object carries:

| Label | Value |
|---|---|
| `app.kubernetes.io/name` | The BatchJob's name |
| `adhar.io/organisation`, `adhar.io/team`, `adhar.io/project`, `adhar.io/environment` | From the namespace |
| `adhar.io/application` | `application`, or the BatchJob's name |
| `adhar.io/plane` | `workload` |
| `adhar.io/workload` | `batch` |
| `adhar.io/batch-job` | The BatchJob's name |

Runs and their pods also carry:

- `adhar.io/batch-role` (the value of `ADHAR_BATCH_ROLE`), `adhar.io/batch-trigger` (the trigger) and `adhar.io/component: app`
- `adhar.io/scale-up: "true"` when `scaleUp` is set
- the annotation `adhar.io/batch-workflow: <workflow>` on a workflow's run, and `adhar.io/batch-queued: backfill` on a backfill run that is still held back

## Run names

A run's name is its identity. Asking for a name that already exists finds that run instead of starting another.

| Trigger | Started by | Name |
|---|---|---|
| `schedule` | The CronJob | `<name>-<timestamp>`, chosen by the CronJob |
| `manual`, `backfill`, `dependency`, `workflow` | A person, `adhar batch backfill`, the batch observer, an Argo Workflows step | `<name>-<hash8>`: the first eight hex characters of a SHA-256 hash of the identifying parameters' canonical JSON (naming `v1`) |
| `restart` | `adhar batch restart`, the Console | `<run>-r<n>`, with the same identity, at most 99 times |
| `smoke` | Kargo's check in test | `<name>-smoke-<sha7>`, the first seven hex characters of the template's image digest |
| `ops` | `adhar batch recover`, `abandon`, `dlq --replay` | `<name>-ops-<verb>-<executionId>`, shortened to fit 63 characters with its retries |

The CLI, the Console, the kit and the observer all work out the same name from the same rule.

## Exit codes

| Code | Meaning | Counts toward `backoffLimit` |
|---|---|---|
| `0` | Completed, or skipped: `already-complete`, `duplicate` or `calendar` | — |
| `1` | The JVM failed before the run started | Yes |
| `2` | Invalid request. Reasons include `parameters`, `unknown-job`, `business-date`, `calendar-file` (the calendar cannot be read), `definition-changed` (a restart into steps the new image no longer has), `chunking-connection` (a chunked pod that cannot reach its queues) and `owner-alive` (an ops command on an execution still held by its pod) | No: the run fails at once |
| `3` | Failed, and retrying will not help: a non-retryable error, a skip limit, `control-totals` (a step's counts do not add up), or `rejected` (a dead-letter replay left items unprocessed) | No: the run fails at once |
| `4` | Stopped on request | No: the run fails at once |
| `5` | Failed, and a retry may work | Yes |
| `6` | Abandoned | No: the run fails at once |
| `7` | The JobRepository's state is unknown | No: the run fails at once |
| `137` | Killed | Yes |
| `143` | Stopped by SIGTERM | Yes |

A pod lost to a disruption, such as a node being emptied, does not count either way: it is replaced.

When it exits, the runner writes a one-line JSON **termination summary** (`"v":1`) to `/dev/termination-log` and stdout. It holds the job, instance and execution ids, status, exit code, outcome and its reason, trigger, business date, item counts (`read`, `written`, `skipped`, `deadLettered`, `filtered`) and steps. Treat every field as optional.

## Validation

The platform refuses to build these. The BatchJob reports `Synced=False` with the message shown.

| Refused | Message |
|---|---|
| A name that is not a DNS-1035 label of at most 40 characters | `BatchJob name … must be a DNS-1035 label of at most 40 characters` |
| A BatchJob in `adhar-system` | `a BatchJob may not live in adhar-system: runs belong in an environment namespace of their project, inside its quota` |
| A namespace without the `adhar.io/environment` label | `namespace … is not an environment namespace` |
| `priority: critical` outside prod | `priority critical is for prod only` |
| `scaleUp: true` outside prod | `… a dev or test backlog never buys a node` |
| `schedule.concurrencyPolicy: Replace` | `… is refused: it would SIGTERM a healthy run whenever the next fire arrives; use Forbid or Allow` |
| A grace period not shorter than the deadline | `timeouts.terminationGracePeriodSeconds … must be shorter than timeouts.activeDeadlineSeconds …` |
| An empty `job`, `image` or `database.secretRef` | `parameters.job, parameters.image and parameters.database.secretRef must all be set` |
| A runner-owned name in `env` | `env … is owned by the runner's contract` |
| `resources.cpuLimit` below a CPU request | The message names both values |
| `mode: partitioned` whose pods together need more than the namespace's ResourceQuota `<namespace>-quota` | The message names every quota key that is over |
| `smoke.parameters` naming a parameter the job does not declare | The message names the parameter |
| `mode: chunked` without `chunking`, with `gridSize`, or with the same Queue twice; `chunking` without `mode: chunked` | The message names the rule |
| An `env` name starting `ADHAR_S3_` next to `bucket` | The message names the variable |
| An `env` name starting `OPENLINEAGE_` while `lineage.enabled` is on | The message names the variable |
| An `envFrom` prefix that could produce an `ADHAR_BATCH_` name, or `OPENLINEAGE_` while lineage is on | The message names the prefix |
| `dependsOn` naming the job itself | The message names the job |
| `dependsOn` on a job with no business-date parameter | `dependsOn …: the batch observer starts this job for a business date, and the job declares no businessDate parameter …` |
| A smoke or dependency run that cannot fill a required parameter: one with no default, one from the schedule that is not a date, or a value outside `allowed` or of the wrong `type` | The message names the parameter |

The API server also checks the schema's types, patterns and ranges.

## Alerts

The PrometheusRule `<name>-batch` labels each alert with `severity`, `team`, `adhar_batch_job`, `adhar_application` and `adhar_environment`.

| Alert | Fires when | For | Scheduled jobs only |
|---|---|---|---|
| `BatchRunFailed` | The latest run failed. It clears when a newer run exists | 1m | |
| `BatchRunTooLong` | A run is older than `sla.maxDuration` | — | |
| `BatchRunStuckPending` | A run pod is waiting to start (Pending) | 15m | |
| `BatchRunOOMKilled` | A run pod under 24 hours old was killed for running out of memory | — | |
| `BatchScheduleMissed` | A start is more than 600 seconds late, the CronJob is not paused, and nothing is running | — | Yes |
| `BatchNoRecentSuccess` | The last success is older than `alerts.staleAfter`, and the CronJob is not paused | — | Yes |

- **Where the data comes from.** These alerts read run labels from kube-state-metrics, which the platform's `kube-prometheus` package is set up to export.
- **Partitioned jobs on Volcano** also get `BatchGangQueueRejected` (the queue has not admitted the run for 30m) and `BatchGangPending` (admitted, but the cluster has had no room for all its pods for 30m). They get no `BatchScheduleMissed`.

Five alerts read data that exists only in Mimir: the kit's OTLP metrics and the batch observer's deadline gauges. They are in the `observability/mimir` package's PrometheusRule `adhar-batch-app`, in the production profile. Each organisation has its own Mimir tenant, and a run's metrics go to its organisation's tenant. So the rules are loaded into every organisation's tenant, and the platform's, each copy labelled with its organisation. They go through the platform Alertmanager like the rest:

| Alert | Fires when | For |
|---|---|---|
| `BatchNoProgress` | A running run has committed no chunk for 30 minutes | — |
| `BatchDeadLetterGrowing` | A step has set items aside as failed in every 10-minute window | 15m |
| `BatchDeadlineEndangered` | The predicted end of a business date's run passes `sla.finishBy` | — |
| `BatchDeadlineMissed` | `sla.finishBy` passed with no success for that business date. Clears once the date succeeds | — |
| `BatchArchiveWritesFailing` | Run summaries have failed to reach the archive (`adhar_batch_archive_writes_total{result="failed"}` or `"dropped"`). Critical for prod's runs | 30m |

Their severity is critical in prod and warning elsewhere.

The `core/adhar-batch` package adds two platform-wide alerts:

- `BatchRunAdmittedUnchecked`: the API server let a run in without asking the run-integrity policy.
- `BatchRunIntegrityUnenforced`: Kyverno's admission controller is gone.

## Events

The batch observer, in the platform's long-running controller manager, publishes what happens to runs as CloudEvents on the topic `adhar.batch`, which keeps them for 90 days. The kit never publishes events itself. So a run that dies without a word (out of memory, SIGKILL, a lost node) still produces an event.

| Type | When |
|---|---|
| `io.adhar.batch.run.requested` | A run appeared with a trigger other than `schedule`; `data.run.actor` is who asked |
| `io.adhar.batch.run.started` | The run's first attempt is Running |
| `io.adhar.batch.run.succeeded` | The run completed, with its item counts |
| `io.adhar.batch.run.failed` | The run failed; `data.outcome` has the exit code and reason (`BackoffLimitExceeded`, `DeadlineExceeded` or the kit's reason) |
| `io.adhar.batch.run.skipped` | Exit 0 with outcome `skipped` (`already-complete`, `duplicate`, `calendar`), **instead of** `succeeded` |
| `io.adhar.batch.run.stopped`, `run.resumed` | Each stop and resume |
| `io.adhar.batch.run.lost` | One attempt ended with no summary (`OOMKilled`, `NodeLost`, `PodVanished`), or the run was deleted before it ended (`Vanished`) or while no observer ran (`Unobserved`, which satisfies no `dependsOn`) |
| `io.adhar.batch.schedule.held`, `schedule.released` | The hold annotation was added or removed |
| `io.adhar.batch.schedule.missed` | A scheduled time passed 10 minutes ago with no run |
| `io.adhar.batch.deadline.endangered` | The predicted end (start or scheduled time, plus the p90 of the last 20 run times) passes `sla.finishBy`, before the deadline |
| `io.adhar.batch.deadline.missed` | `sla.finishBy` passed without a success |

- **Subject and order.** `subject` is `<namespace>/<batchjob>`, the record key, so one job's events stay in order. `adharcorrelationid` is the run's UID, or the BatchJob's for a hold or a missed slot.
- **Hierarchy.** Organisation, team, project and environment come from the namespace's labels, never from the run.
- **Data.** `batchJob`, `namespace`, `application`; `run` (name, kind, uid, trigger, actor, scheduler, queue); `springBatch` (job, instance and execution ids, status, business date, identifying parameters, with sensitive values hidden); `counts`; `start`, `end`, `durationSeconds`; `outcome`; and, by type, `pod`, `schedule`, `deadline` or `dependency`. Treat every field as optional.
- **Once per change, at most.** The observer writes down what it has said, in ConfigMap `<name>-observer`, before handing events to the publisher. A crash between the two can lose an event, but never send one twice.
- **For information only.** Publishing never blocks or fails anything. With no bus (the local profile) or a bus outage, events are lost. `dependsOn` and deadlines carry on, because they are decided from cluster objects.

### Run-summary archive

When a run ends (succeeded, failed, skipped or lost), the observer also saves its final event to the platform's object store, at `s3://adhar-batch-archive/<namespace>/<batchJob>/<businessDate>/<run>.json`.

- **The file** is the same CloudEvent, with the same `id`. Sensitive parameters, and any whose name looks like a credential, are hidden.
- **Filing.** A run without an ISO business date goes under `undated`. A run seen twice overwrites its own file.
- **Only the end of each run** is saved.
- **Nothing expires by default.** Add a lifecycle rule to the bucket in RustFS to set how long files are kept.

The observer also serves two gauges, which the Mimir ruler reads for the deadline alerts:

- `adhar_batch_deadline_seconds_remaining`: `finishBy` minus now, per business date not yet succeeded. Negative once passed.
- `adhar_batch_deadline_projected_slack_seconds`: `finishBy` minus the predicted end.

Both carry `k8s_namespace_name`, `adhar_batch_job`, `adhar_application`, `adhar_environment`, `adhar_team` and `business_date`.

### Cost

The `adhar-cost-governance` package records what batch runs cost. It uses OpenCost's own figures (the larger of request and usage, at the node's price). It does not use requests alone, because a finished run's pod keeps reporting its requests until its TTL:

| Series | Per |
|---|---|
| `adhar:batch_run_cost_usd:hourly` | Run |
| `adhar:batch_job_cost_usd:hourly`, `:hourly_total` | BatchJob |
| `adhar:batch_team_cost_usd:hourly_total` | Organisation and team |

The Observability → Cost dashboard shows them in its Batch row.

## Permissions

| ClusterRole | Allows | Bound to |
|---|---|---|
| `adhar-batch-view` | get, list, watch `batchjobs`; Volcano `jobs`, `cronjobs` and `podgroups` | Added to `view`, `edit`, `admin` |
| `adhar-batch-edit` | patch `batchjobs`; create, delete, patch Volcano `jobs`; create Volcano `commands` | Added to `edit`, `admin` |
| `adhar-batch-operator` | get, list, watch, patch `batchjobs`; get, list, watch, create, delete, patch `batch` `jobs`; get `pods/log` and `configmaps`; get, list, watch, create Volcano `jobs`; create Volcano `commands`; read Volcano `cronjobs` and `podgroups` | RoleBinding `<env>-team-batch-operator` to the group `oidc:ws-team-<org>.<team>`, in each prod environment |

`batchOperations` on a `Project` or an `Environment` (`team` by default, or `none`) decides whether a prod environment gets the operator binding.

`core/adhar-batch` also gives Kyverno's admission controller read access to nodes (`adhar-batch-kyverno-nodes`), so `adhar-batch-node-pool` can see whether a pool node exists. Where Volcano is on, Kyverno's reports controller may read Volcano Jobs and CronJobs (`adhar-batch-kyverno-volcano-reports`).

### Policies

Every batch policy is a Kyverno **CEL policy** (`policies.kyverno.io/v1`): a `ValidatingPolicy` that enforces (refuses what breaks the rule), or a `MutatingPolicy` that fills something in. "Fails closed" means it refuses when Kyverno cannot check; "fails open" means it allows.

When an object breaks several rules of one policy, the refusal names the first. Fix it and try again to see the next.

| Policy | Kind | Rule |
|---|---|---|
| `adhar-batch-run-integrity` | Validating, fails closed | A `batch/v1` Job labelled `adhar.io/batch-job`, created by anyone but the CronJob controller, must match `<batch-job>-run`, apart from the fields a run may change. The message lists the fields that differ. An image pinned to a digest is accepted |
| `adhar-batch-prod-jobs-name-a-batchjob` | Validating, fails open | In prod, a Job a person creates must carry `adhar.io/batch-job`. Anyone bound to the `cluster-admin` ClusterRole is exempt |
| `adhar-batch-actor` | Mutating, fails open | Writes the creating user into `adhar.io/batch-actor` on the Job and its pod template |
| `adhar-batch-critical-prod-only` | Validating, fails open | `adhar-batch-critical`, `adhar-batch-volcano-critical` and `adhar.io/scale-up: "true"` only in prod namespaces |
| `adhar-batch-volcano-classes` | Validating, fails open | The two Volcano priority classes only on pods that set `schedulerName: volcano` |
| `adhar-batch-hold-only` | Validating, fails open | Anyone but Argo CD and Crossplane may change only `adhar.io/batch-hold` on a BatchJob |
| `adhar-batch-node-pool` | Mutating, fails open | While a node labelled `adhar.io/node-pool=batch` exists, gives every run pod the pool's toleration and a preference for it |
| `adhar-batch-pod-standards` | Validating, fails open | Memory request equals limit, `restartPolicy: Never`, a batch PriorityClass, no PVC, a deadline and a TTL. Checked on Jobs, and on CronJobs whose job template is a run, so a bad schedule is refused when it is defined. An update is refused only when it makes an object that followed the rules stop following them, so runs let in earlier can still be stopped and resumed |

The `adhar-batch-volcano` package adds the Volcano versions, where Volcano is enabled:

| Policy | Kind | Rule |
|---|---|---|
| `adhar-batch-queue-default` | Mutating | Puts a Volcano run on its namespace's queue, `<organisation>-<team>-<tier>` |
| `adhar-batch-queue-binding` | Validating, fails closed | Refuses any other queue, another team's queue, and any Volcano Job plugin except `env` |
| `adhar-batch-run-integrity-volcano` | Validating, fails closed | A Volcano Job labelled `adhar.io/batch-job` and created by a person must match the run template in every task |
| `adhar-batch-volcano-prod-jobs-name-a-batchjob` | Validating, fails open | In prod, a Volcano Job a person creates must name a BatchJob |
| `adhar-batch-volcano-prod-only` | Validating, fails open | `adhar.io/scale-up: "true"` and `adhar-batch-volcano-critical` only in prod namespaces |
| `adhar-batch-volcano-pod-standards` | Validating, fails open | Holds Volcano runs and Volcano CronJobs to the pod standards and the Volcano classes |

## Batch node pool

A batch node pool is set in the platform's `config.yaml`, not on the BatchJob. It goes under `environments.<name>.batchPool`, or under `environmentTemplates.<name>.batchPool` for every environment that uses the template. An environment's own block replaces its template's.

| Field | Type | Default | What it does |
|---|---|---|---|
| `machineType` | string | The provider's worker size | The instance type, VM size or droplet size of pool nodes |
| `minNodes` | integer, at least `1` | — | The pool's floor, and how many nodes it starts with |
| `maxNodes` | integer, at least `minNodes` | — | The most nodes the autoscaler may add |

- **What it builds.** A node group named `batch`. Its nodes carry the label `adhar.io/node-pool: batch` and the taint `adhar.io/batch=true:NoSchedule`. `nodeGroups` may not use the name `batch`.
- **When it grows.** Only when the environment's `autoscaling.enabled` is `true`. The node autoscaler then adds pool nodes for waiting runs that may add nodes (`scaleUp: true` in prod, or their Volcano gang), and removes idle ones down to `minNodes`. Without autoscaling, the pool stays at `minNodes`.
- **Refused** on the `kind` and `custom` providers, and with `clusterMode: provided`.
- **Status.** `status.autoscaling.batchPool` on the `AdharPlatform`, and the **Node Autoscaling** section of `adhar get status`.

`adhar cluster scale <cluster>` resizes the pool by hand:

| Flag | Default | What it does |
|---|---|---|
| `--workers` | — | **Required.** The node count to scale to |
| `--node-group` | `workers` | The node group. Use `batch` for the pool |
| `-f/--file` | — | The platform's `config.yaml` |
| `-e/--env` | The one environment whose cluster has this name | The environment whose `batchPool.machineType` sizes new nodes when the pool has none left |
| `-p/--provider` | Every configured provider is searched | The provider hosting the cluster |

## Command line

`adhar batch` (aliases `batchjob`, `batchjobs`) runs and operates batch jobs. Every command acts as you, on the same objects the Console uses.

The job's definition belongs in Git: change the BatchJob file and commit it. The commands below are for actions on runs, which have no YAML form. The one exception is a hold, which is the annotation shown in [Holds](#holds).

### Inspect

| Command | What it does | Flags |
|---|---|---|
| `list` (alias `ls`) | Lists BatchJobs: `NAME`, `APPLICATION`, `MODE`, `SCHEDULE`, `NEXT RUN`, `LAST RUN`, `LAST SUCCESS`, `HELD`, `STATUS`. `-A` adds `NAMESPACE` | `-A/--all-namespaces` |
| `describe <job>` | Shows a job's definition, parameters, schedule, conditions and last runs. The mode shows its workers and queues. A `note` line repeats each warning the job reports, such as a missing lineage receiver; `-o json` has them as `notes` | |
| `runs <job>` | Lists a job's runs: `RUN`, `STATUS`, `TRIGGER`, `ACTOR`, `BUSINESS DATE`, `STARTED`, `DURATION`, `EXIT`, `OUTCOME`. A `MODE` column appears for partitioned or chunked runs, and a `GANG` column for Volcano gangs | `--status` (`pending`, `running`, `stopping`, `stopped`, `succeeded`, `failed`), `--limit` (default `20`, `0` for all) |
| `logs <run>` | Prints the run's pod logs | `-f/--follow`, `--role` (`manager`, `worker`), `--index` |
| `history <job>` | Shows the job's events from `adhar.batch` and the run-summary archive together. An event that both hold is shown once, and archived rows are marked `archive`. Without a bus, it shows the archive alone | `--since` (`30d`, `12h`, `90m`), `--limit` (default `200`, `0` for all), `--archive` (default `true`; needs read access to `adhar-system/root-creds`), `--archive-url`, `--bridge` |
| `queues` | Lists the Volcano queues with their share and usage | `--team <org>-<team>` |
| `schedules` | Lists the in-service schedules that services report (Quartz engine) | `-A/--all-namespaces` |

### Run

| Command | What it does | Without the CLI | Flags |
|---|---|---|---|
| `run <job>` | Starts a run from the run template, named for its identifying parameters. If a run of that name exists, shows it instead; with `--wait`, a failed one is restarted as the next `-r<n>` | Console's **Run now**, or [`kubectl create` from the template](/docs/core-concepts/batch#by-hand) | `-p/--param key=value` (repeatable), `--wait`, `--follow` (implies `--wait`), `--smoke`, `--timeout` (default: `activeDeadlineSeconds` plus ten minutes) |
| `backfill <job>` | Starts one run per business date from `--from` to `--to`, both included, at most 366. On plain Kubernetes, never more than `--parallel` at once; on Volcano, the queue decides | Console's **Backfill** | `--from`, `--to` (`yyyy-mm-dd`), `--parallel` (default `1`), `-p/--param`, `--wait` (exit `1` when any run failed), `--timeout` |
| `stop <run>` | Stops a run at its next chunk boundary | On plain Kubernetes, `spec.suspend: true` on the run's Job | |
| `resume <run>` | Resumes a stopped run from its last commit | On plain Kubernetes, `spec.suspend: false` | |
| `restart <run>` | Restarts a failed run as `<run>-r<n>` with the same identifying parameters | Console's **Restart** | |
| `hold <job>` | Pauses a job's schedule without a commit | The annotation `adhar.io/batch-hold: <reason>` | `--reason` (required) |
| `release <job>` | Ends a hold | Remove the annotation | |

`run --smoke` starts the job's smoke run, `<job>-smoke-<sha7>`, with `smoke.parameters`. It is the same run the smoke gate uses. Run it yourself to check a build before promoting it.

### Repair an execution

These exist only as commands.

| Command | What it does | Flags |
|---|---|---|
| `dlq <job>` | Shows dead-lettered (set-aside) item counts per execution, from the runs' summaries and the `adhar.batch` events. `--replay` processes them again, one ops Job per execution | `--replay`, `--execution <id>`, `--wait`, `--no-events`, `--timeout`, `--bridge` |
| `recover <run>` | Recovers an execution left `STARTED` by a pod that died | `--execution <id>` (default: the one the run's summary names), `--wait`, `--timeout` |
| `abandon <run>` | Marks an execution `ABANDONED`, so its identity can run again from scratch | `--execution <id>`, `--wait`, `--timeout` |

An ops Job is the deployed run template with `ADHAR_BATCH_COMMAND` and `ADHAR_BATCH_EXECUTION_ID` set and trigger `ops`. So run integrity lets it in like any run. With `--wait`, a failed ops Job is retried as `-r<n>`.

### Persistent flags

| Flag | Default | What it does |
|---|---|---|
| `-n/--namespace` | The `dev` environment's namespace | The job's namespace |
| `--env` | — | The environment (`dev`, `test`, `prod`) whose namespace to use, looked up from the Project. Do not combine it with `-n` |
| `--project` | `adhar` | The Project whose environments `--env` names |
| `-o/--output` | `table` | `table`, `json` or `yaml` |

With `--wait`, `adhar batch run` exits with the run's exit code: `0` includes skipped, and `4` means stopped.

Some everyday commands, in order: list jobs, run one date, backfill a week, find failed runs, read a week of events, hold a job:

```bash
adhar batch list --env prod
adhar batch run importer --env prod -p businessDate=2026-11-03 --wait --follow
adhar batch backfill importer --env prod --from 2026-11-01 --to 2026-11-07 --parallel 2 --wait
adhar batch runs importer --env prod --status failed
adhar batch history importer --env prod --since 7d -o json | jq -r '.[].type'
adhar batch hold importer --env prod --reason "quarter-end freeze"
```

`kubectl` reads the same objects:

```bash
kubectl get batchjobs.platform.adhar.io -A                     # SCHEDULE, SCHEDULER, LAST-SUCCESS, HELD
kubectl -n prod describe batchjobs.platform.adhar.io importer  # status and conditions
kubectl -n prod get jobs -l adhar.io/batch-job=importer        # its runs
```

### From a workflow

The `ClusterWorkflowTemplate` `adhar-batch-steps`, template `run`, starts a run from an Argo Workflows step and waits for it. It runs exactly `adhar batch run <batchJob> -n <namespace> --wait -o json`, from the platform's own image.

| Input | Default | What it does |
|---|---|---|
| `batchJob` | — | The BatchJob to run |
| `namespace` | The workflow's namespace | The BatchJob's namespace |
| `parameters` | `{}` | The job's parameters, as a JSON object such as `{"businessDate":"2026-11-03"}` |
| `wait` | `"true"` | `"false"` only starts the run and does not wait |
| `timeout` | `0s` | How long to wait. `0s` means the job's `activeDeadlineSeconds` plus ten minutes. The run itself keeps going |

| Output | Contents |
|---|---|
| `run` | The run's name: `<batchJob>-<hash8>`, or its `-r<n>` restart |
| `status` | `Succeeded`, `Failed` or `Stopped` (`Running` when `wait` is `"false"`) |
| `exitCode` | The run's exit code |
| `executionId` | The Spring Batch execution id, when the run reported one |
| `summary` | The run's termination summary, as JSON |

What the step does with the run of that name:

| The run of that name | The step |
|---|---|
| Completed | Succeeds; nothing runs again |
| Still running | Waits for it |
| Failed | Restarts it as the next `-r<n>`. A retry of the step itself reports the failure, instead of restarting a run this workflow started |
| Stopped | Fails, exit `4` |

- **Exit code.** The step's exit code is the run's, and its stdout is the `-o json` document (`outputs.result`).
- **Retries.** Argo retries the step up to twice, only when its pod is lost. A run's exit code is never retried.
- **Identity.** It runs as the workflow's ServiceAccount (`adhar-workflow` by default). That account needs create, get, list, watch and delete on `jobs`, and get on `batchjobs`, `configmaps` and `pods`, in the job's namespace.
- **Deadline.** The workflow's own deadline still applies. A job that runs longer needs a longer workflow deadline.

## Next steps

- **[Batch Jobs](/docs/core-concepts/batch)** — how these fields fit together
- **[Functions](/docs/core-concepts/functions)** — for short, event-driven work
- **[Control Plane](/docs/core-concepts/control-plane)** — how XRDs and Compositions work
