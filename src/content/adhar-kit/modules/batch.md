---
title: "Batch"
section: "Modules"
order: 27
path: "/adhar-kit/modules/batch"
---

# Batch

`adhar-kit-batch` helps you write Spring Batch jobs that run safely on Adhar. A **batch job** is a program that works through a lot of data and then stops, such as "import yesterday's records". The module declares a job's parameters, builds steps that can restart where they left off, and stores job progress in your own PostgreSQL. It runs the job in a Kubernetes pod the way the platform's [BatchJob](/docs/core-concepts/batch) expects: one run, one exit code, one summary at the end.

Why use it instead of plain Spring Batch? A run on the platform must never do the same work twice, must carry on after a crash, and must tell the platform clearly how it ended. The kit does that part for you.

Use it for any Spring Batch job you deploy as a BatchJob, or for a small job that runs inside a service on the built-in scheduler. Underneath it is plain Spring Batch: your jobs, steps, readers and writers are ordinary beans.

> **Status:** `status:complete` — declared parameters, restart-safe steps, readers and writers, partitioning, the Kubernetes runner, calendars, control totals, safe restarts, clean-up, ops commands and the in-service scheduler. Remote chunking and lineage reporting are `status:in-progress`: built and tested, first run on a cluster pending. See [Remote chunking and lineage](#remote-chunking-and-lineage).

## At a glance

| | |
|---|---|
| **Artifact** | `com.adhar.kit:adhar-kit-batch` |
| **Facade** | `BatchFacade` (`adhar.getBatch()` through the starter) |
| **Active when** | The application defines at least one `Job` bean. A service without jobs gets none of the module's beans |
| **Needs** | A PostgreSQL `DataSource` for the JobRepository. An in-memory repository is refused, unless you set `adhar.batch.repository.allow-in-memory: true` for tests |
| **Configuration** | `adhar.batch.*` |
| **Templates** | **Spring Batch Job** (`springboot-batch-service`) and **Spring Batch Partitioned Job** (`springboot-batch-partitioned`) |
| **Platform side** | [Batch Jobs](/docs/core-concepts/batch) and the [BatchJob API](/docs/reference/batch-job-api) |

The **JobRepository** is the set of database tables where Spring Batch records every run and how far it got. It is what makes a restart possible.

## Add it

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-batch</artifactId>
    <version>0.1.0</version>
</dependency>
```

With `adhar-kit-bom` imported, leave out the version. You also need the PostgreSQL JDBC driver.

> **Warning:** Do not add `@EnableBatchProcessing`. On Spring Boot it turns off Spring Boot's batch auto-configuration, and the kit's along with it.

## How it works

```diagram
nsv-kit-batch-layers
```

The module runs in one of two modes, set by `adhar.batch.mode` (default `auto`):

| Mode | When | What runs the job |
|---|---|---|
| `kubernetes` | `auto` picks it when the platform names a job (`ADHAR_BATCH_JOB`) | The **runner**. It runs that one job once, then the process exits with the run's exit code |
| `embedded` | `auto` picks it otherwise | Your service. Jobs start from the built-in scheduler or from your code |

On the platform, every run pod uses `kubernetes` mode. The runner decides what the pod does:

```diagram
nsv-kit-batch-runner
```

## Declare a job

Put `@AdharBatchJob` on the job's `@Bean` method. Its `@JobParam`s list the parameters a run accepts:

```java
@Bean
@AdharBatchJob(description = "Imports inbound records into Postgres", parameters = {
    @JobParam(name = "businessDate", type = ParamType.DATE, source = ParamSource.SCHEDULE),
    @JobParam(name = "source", defaultValue = "inbound/records.csv", pattern = "^[a-zA-Z0-9/._-]+$"),
    @JobParam(name = "dryRun", type = ParamType.BOOLEAN, identifying = false, defaultValue = "false")})
Job importJob(JobRepository jobRepository, Step importStep) {
    return new JobBuilder("importJob", jobRepository).start(importStep).build();
}
```

The **identifying** parameters say which run this is. Spring Batch calls one such identity a **JobInstance**: "importJob for 3 November" is one JobInstance, however many times it is retried.

| `@JobParam` attribute | Default | Meaning |
|---|---|---|
| `name` | — | **Required** |
| `type` | `STRING` | `STRING`, `LONG`, `DOUBLE`, `BOOLEAN`, `DATE` or `DATETIME` |
| `identifying` | `true` | Part of the JobInstance's identity and of the run's name |
| `required` | `false` | |
| `defaultValue` | — | Used when a run gives no value |
| `pattern`, `allowed` | — | A regular expression, or the only values accepted |
| `source` | `INPUT` | `SCHEDULE` takes the value from the scheduled time, in the schedule's time zone |
| `sensitive` | `false` | Hidden in logs, events and the end-of-run summary |
| `description` | — | Shown in the Console's run form |

- **The same parameters live in two places.** The runner checks a run against `@AdharBatchJob`. The Console and the CLI check against the BatchJob's `spec.parameters.parameters`. [`BatchContractAssertions`](/adhar-kit/modules/test-commons) fails your build when the two differ.
- **Names that look like credentials are refused.** Parameters are stored as plain text in the JobRepository. Read secrets from the environment instead.
- **A `JobParametersIncrementer` is refused** unless `allowIncrementer = true`. An incrementer makes Spring Batch ignore the parameters you pass, so a failed run could never be restarted.

## Build steps

A job is made of **steps**. Most steps are **chunked**: read some items, process them, write them, commit, repeat. Inject `AdharSteps` instead of using `new StepBuilder(...)`. Every step it builds uses the JobRepository's transaction manager, so your data and the progress record commit together. It also adds the kit's listeners and metrics:

```java
@Bean
Step importStep(AdharSteps steps, ItemReader<InputRecord> reader,
                RecordProcessor processor, ItemWriter<Record> writer) {
    return steps.<InputRecord, Record>chunk("importStep")    // size from adhar.batch.chunk.size
        .reader(reader).processor(processor).writer(writer)
        .faultTolerance(FaultTolerance.transientInfrastructure()
            .skip(ValidationException.class, 100)             // skip up to 100 invalid items
            .deadLetter())                                    // and keep them
        .build();
}
```

`AdharSteps` also builds `tasklet(name, tasklet)` steps (a single piece of work, not chunked) and gives you a plain `step(name)` builder. A chunk step can also check its [control totals](#control-totals).

### Fault tolerance

`FaultTolerance` says what to do when an item fails. It never changes in place: every method returns a new value.

| Method | Effect |
|---|---|
| `none()` | No retry, no skip |
| `transientInfrastructure()`, `transientHttp()` | Ready-made retry rules for connection and short-lived database errors, or for short-lived HTTP errors |
| `retryOn(types…)`, `alsoRetryOn(types…)` | Retry these exceptions |
| `maxAttempts(n)`, `backoff(initial, max)` | Override `adhar.batch.retry.*` for this step |
| `skip(type, limit)`, `skip(limit, types…)`, `skipPolicy(policy)` | Skip failing items, up to a limit |
| `deadLetter()` | Save every skipped item to the dead-letter table |

> **Note:** Retry happens per item, inside the chunk's transaction. In PostgreSQL, one failed statement breaks the whole transaction. So retrying a database *write* in the same chunk cannot work. Instead, the run continues from its last commit when it restarts. Retry is useful for reads, for processors that call other systems, and for getting a connection.

### Dead letters

A **dead letter** is an item that was skipped and saved for later inspection. With `deadLetter()`, a skipped item goes to the `ADHAR_BATCH_DEAD_LETTER` table in the JobRepository's database, in the same transaction as its chunk. The count appears in the end-of-run summary (`deadLettered`), in the `adhar.batch.items.dead.lettered` meter, and in `adhar batch dlq`. Values that are too long are cut short instead of failing the chunk.

## Read and write

The kit's readers and writers are restart-safe: a restarted step continues exactly where the last commit left it.

| Builder | Use it for |
|---|---|
| `KeysetPagingItemReaderBuilder` | Reading a table page by page using a unique key (`WHERE key > last ORDER BY key`), never by offset. It refuses a key that no primary key or unique index covers. Page size from `adhar.batch.page.size` |
| `JdbcItemReaderBuilder`, `JpaItemReaderBuilder` | Ordinary JDBC and JPA readers with the kit's page size |
| `PostgresUpsertItemWriterBuilder` | `INSERT … ON CONFLICT (keys) DO UPDATE`. Writing an item twice still leaves one row, so a chunk's output is written exactly once, even after a restart |
| `JdbcItemWriterBuilder` | Plain JDBC batch writes |
| `CsvItemReaderBuilder`, `CsvItemWriterBuilder` | CSV files |
| `JsonItemReaderBuilder`, `JsonItemWriterBuilder`, `JsonLinesItemReaderBuilder`, `JsonLinesItemWriterBuilder` | JSON arrays and JSON Lines |
| `S3ItemReaderBuilder`, `S3ItemWriterBuilder` | One object in an S3 bucket, or every object under a prefix, in key order |

```java
JdbcPagingItemReader<InputRecord> reader = KeysetPagingItemReaderBuilder.of(dataSource, InputRecord.class)
        .from("public.inbound_records")
        .where("business_date = :businessDate")
        .parameter("businessDate", businessDate)
        .key("record_key")
        .build();

JdbcBatchItemWriter<Record> writer = PostgresUpsertItemWriterBuilder.<Record>into(dataSource, "public.records")
        .columns("record_key", "amount", "business_date")
        .conflictOn("record_key")
        .build();
```

**S3 on the platform is RustFS.** When `spring-cloud-aws-starter-s3` is on the classpath, the kit points it at the platform's object store for every key you have not set:

- the endpoint (`ADHAR_S3_ENDPOINT`, else the in-cluster RustFS service), with path-style access;
- the region (`ADHAR_S3_REGION`, else `us-east-1`);
- the bucket (`ADHAR_S3_BUCKET`);
- the credentials (`ADHAR_S3_ACCESS_KEY`, `ADHAR_S3_SECRET_KEY`).

Set `bucket` on the BatchJob and the platform gives all five to every run; see [A job's bucket](/docs/core-concepts/batch#a-jobs-bucket). Your own `spring.cloud.aws.*` setting always wins, so an application that talks to AWS sets its own.

An S3 reader fails the step when it finds no objects, because a missing input is much more often a wrong path than an empty day. Set `strict(false)` to allow it.

## Partition a job

**Partitioning** splits one big job into parts that run at the same time. A partitioned run is one **manager** pod and several **worker** pods. The manager splits the input and sends one request per part to the workers, through a table in your own database (the `jdbc` channel). A restart re-runs only the parts that did not finish, each from its own last commit.

```java
@Bean
@AdharBatchJob(parameters = @JobParam(name = "businessDate", type = ParamType.DATE, source = ParamSource.SCHEDULE))
Job importJob(JobRepository jobRepository, RemotePartitioning partitioning, DataSource dataSource) {
    return new JobBuilder("importJob", jobRepository)
        .start(partitioning.manager("importManager", "importStep",
            SqlKeyRangePartitioner.of(dataSource, "public.inbound_records", "id").build()))
        .build();
}

@Bean
@ConditionalOnBatchRole(BatchRole.WORKER)
Step importStep(AdharSteps steps, JdbcPagingItemReader<Record> rangeReader, ItemWriter<Record> writer) {
    return steps.<Record, Record>chunk("importStep").reader(rangeReader).writer(writer).build();
}
```

- **`SqlKeyRangePartitioner`** splits a table into key ranges. It can split by equal row counts (`NTILE`, the default) or by equal-width number ranges (`MIN_MAX`). It always makes exactly `gridSize` parts, so their names stay the same across a restart. Each part's context carries `minKey` and `maxKey`.
- **`ObjectPrefixPartitioner`** makes one part per "folder" under an S3 prefix (or per object, with `perObject()`). Here the input decides the number of parts, not the grid size. `AdharRangePartitioner` splits a plain number range.
- **The role** comes from `ADHAR_BATCH_ROLE` (`single`, `manager`, `worker` or `indexed`). `@ConditionalOnBatchRole` creates a bean only in that role. The platform sets the role, the grid size and the manager's timeout; you do not.
- **Add two dependencies** for remote partitioning: `org.springframework.batch:spring-batch-integration` and `org.springframework.integration:spring-integration-jdbc`. A worker without them exits `2` with reason `unsupported`.
- **A worker that dies does not hold up the run.** The manager notices the worker's pod is gone, marks its part failed and lets the others finish. The run then exits `5`, and the retry runs only that part again, from its last commit.
- **The plan is kept.** The first attempt records how the input was split. Every restart reuses that split, so a part is never lost or read twice.
- **On the platform**, set `mode: partitioned` and `workers` on the BatchJob. It runs as a Volcano gang (all pods start together) in the production profile, and as an Indexed Job on plain Kubernetes. See [Volcano and partitioned jobs](/docs/core-concepts/batch#volcano-and-partitioned-jobs).

**In one pod.** To run parts at the same time inside a single pod, use `LocalPartitioning.of(gridSize, threads)`:

```java
@Bean
Step importManager(JobRepository jobRepository, DataSource dataSource, Step importStep) {
    return LocalPartitioning.of(8, 4).step("importManager", jobRepository,
        SqlKeyRangePartitioner.of(dataSource, "public.inbound_records", "id").build(), importStep);
}
```

It makes 8 parts and runs 4 at a time. A restart re-runs only the parts that did not finish.

## Run in a service

For a job that belongs inside a long-running service, turn on the built-in scheduler. It has two engines:

| Engine | Use it for |
|---|---|
| `simple` (default) | A few cron schedules, on the service's own threads. A lock row per job makes sure only one replica runs each time slot |
| `quartz` | Schedules more often than once a minute, business-hours schedules, and runs that must continue on another replica if one dies. Uses a clustered Quartz JDBC job store in the `batch` schema |

Turn it on in `application.yaml`:

```yaml
adhar:
  batch:
    scheduler:
      enabled: true
      engine: quartz
      time-zone: Asia/Singapore
    quartz:
      misfire: latest                    # after downtime: skip | latest | all
      max-catch-up: 24                   # the most missed slots `all` runs after an outage
      triggers:
        importJob:                       # the job's name
          - name: nightly
            kind: cron                   # cron | interval | daily
            expression: "0 30 1 ? * *"   # Quartz syntax, seconds first: 01:30 every day
```

With `quartz`, a trigger can name a business calendar (the same `calendar.yaml` the platform mounts into a BatchJob's runs). It then never fires on a day the calendar excludes. The service writes its schedules to the ConfigMap `<scheduler-name>-batch-schedules` in its namespace, where `adhar batch schedules` and the Console read them.

Both engines name a time slot the same way the platform does. So a job keeps its JobInstances, restart points and run names if it changes engine or moves to a BatchJob.

With `engine: quartz`:

- **`spring.application.name` must be set.** It is the scheduler's owner. Two services that share one scheduler name on one database refuse to start, so they never run or delete each other's jobs.
- **`adhar.batch.scheduler.lock` must stay `jdbc`.**
- **Your `simple` cron schedules still work.** They are converted to Quartz and checked at start. A conversion that would fire at different times fails the start. A schedule in an hour that a clock change repeats or skips, such as 01:30 in London, starts with one warning instead.
- **`BatchTriggers`** starts a run from your own code: `fireNow(job, params)` or `fireAt(job, instant, params)`. Asking twice for the same parameters runs once.

From code, the facade schedules and inspects jobs in embedded mode:

```java
BatchFacade batch = BatchFacade.getInstance();      // or adhar.getBatch()
batch.scheduleJob("nightlyReport", "0 0 2 * * *");
BatchJobStats stats = batch.getJobStats("nightlyReport");
```

`BatchOperator` (`batch.getOperator()`) starts, restarts, stops, abandons and recovers runs, and looks up history.

## Restart and recovery

- **A restart is Spring Batch's.** It is a new execution of the same JobInstance, and finished steps do not run again. The runner restarts on its own when the last execution of a run's identity is `FAILED` or `STOPPED`.
- **A run whose pod died is recovered.** Each running execution holds a lease and renews it every `adhar.batch.recovery.heartbeat-interval`. A pod may find an execution still `STARTED` whose heartbeat is older than `stale-after`, and whose owner pod is gone. It then marks it `FAILED` and restarts it. If the owner pod is still shutting down, it waits up to `max-wait`.
- **A clean stop.** SIGTERM stops the job at the next chunk boundary and records `STOPPED` within `adhar.batch.shutdown.timeout`. Keep that lower than the BatchJob's `terminationGracePeriodSeconds`.
- **Already done.** A run whose identity already completed exits `0` as skipped. Set `adhar.batch.exit.already-complete: fail` to exit `3` instead.

The runner's exit codes are the platform's: see [Exit codes](/docs/reference/batch-job-api#exit-codes).

## Safety checks

Around your job, the runner makes a few checks. Each one either lets the job run as written, or stops it with an exit code that says why:

```diagram
nkc-batch-safety-checks
```

### Business calendars

When the BatchJob names a `schedule.calendar`, the platform mounts it and sets `ADHAR_BATCH_CALENDAR` (`adhar.batch.calendar`). Then:

- **A run for a day off does nothing.** If the business date is not a business day, a run started by the `schedule`, a `dependency` or a `backfill` exits `0` as skipped, with reason `calendar`.
- **A person's run always runs.** A `manual`, `restart` or `smoke` run never reads the calendar.
- **A broken calendar fails loudly.** A missing or invalid file exits `2` with reason `calendar-file`. A calendar run with no business date exits `2` with reason `business-date`.

### Control totals

**Control totals** check that a step's counts add up when it ends. Add them to a chunk step:

```java
steps.<InputRecord, Record>chunk("importStep")
    .reader(reader).processor(processor).writer(writer)
    .controlTotals(ControlTotals.balanced()                      // every item read was written, filtered or skipped
        .expectRead(step -> step.getExecutionContext().getLong("trailer.records")))   // and the file's trailer agrees
    .build();
```

- **`balanced()`** checks that every item read was written, filtered or skipped.
- **`expect(count, …)`, `expectRead(…)` and `expectWritten(…)`** compare a count with a number the job knows, such as a record count in the file's last line.
- **A mismatch fails the run** with exit `3`, reason `control-totals`. The summary says which count was wrong.
- **Restarts are counted in full.** The totals cover everything the job instance did, across restarts. A chunk that was rolled back is never counted.
- **Partitioned steps** check each part on its own counts.

### Safe restarts after a code change

Spring Batch restarts a failed run by step name. If a new image renamed or removed a step, a restart would skip work or start a step from scratch. So before a restart, the runner checks that every step the earlier execution ran still exists.

- **If one is missing**, the run exits `2` with reason `definition-changed`. It names the missing steps and both image digests, and changes nothing.
- **What to do:** restart on the image that ran it, or [abandon](#ops-commands) the execution and run the identity anew.
- **To restart anyway**, set `adhar.batch.restart.definition-check: warn`. The runner then logs a warning and restarts.

### Clean-up of the JobRepository

After a completed run, the runner deletes old records from the JobRepository. The platform passes the BatchJob's `retention` as `ADHAR_BATCH_RETENTION_DAYS` and `ADHAR_BATCH_RETENTION_KEEP_LAST`.

- It deletes job instances whose last activity is older than `days`.
- It keeps the newest `keep-last` instances, the newest `FAILED` or `STOPPED` one that can be restarted, and anything still running.
- Dead letters are kept.
- A clean-up that fails is logged and counted (`adhar.batch.housekeeping`), and never changes the run's exit code.

## Ops commands

An **ops command** acts on one execution in the job's own JobRepository, with the job's own credentials. The platform starts one when `ADHAR_BATCH_COMMAND` and `ADHAR_BATCH_EXECUTION_ID` are set on a run. You use them through `adhar batch abandon`, `recover` and `dlq --replay`, never by setting the variables yourself.

| Command | What it does | Exit and reason |
|---|---|---|
| `abandon` | Marks an ended execution `ABANDONED`. Its identity can then run anew | `0` `abandoned` or `already-abandoned` |
| `recover` | Marks an execution that a dead pod left `STARTED` as `FAILED`, so it can run or restart | `0` `recovered` or `nothing-to-recover` |
| `stop` | Asks a running execution to stop at its next chunk boundary | `0` `stopped`, `stop-requested` or `not-running` |
| `status` | Reports the execution, changing nothing | `0`, with the status |
| `housekeeping` | Runs the [clean-up](#clean-up-of-the-jobrepository) now | `0` `housekept`; `5` when it fails |
| `dlq-replay` | Sends that execution's dead letters through their step's processor and writer again, each in its own transaction | `0` `replayed` or `nothing-to-replay`; `3` `rejected` while any remain |

- **Only one pod acts.** In a partitioned run, only the manager does the work; a worker exits `0`.
- **A live owner is never touched.** If the pod that holds the execution may still be running, the command exits `2` with reason `owner-alive`.
- **Each item is written once.** A restart can set the same item aside twice, under two executions. A replay writes it once and counts the other as a duplicate.

## Remote chunking and lineage

`status:in-progress` — built and tested with real RabbitMQ, PostgreSQL and a lineage receiver; first run on a cluster pending.

### Remote chunking

A BatchJob with `mode: chunked` runs one manager pod and worker pods. The manager reads and sends each chunk to the request queue. The workers process and write it in their own transaction, and answer on the reply queue. Use it when a job is bound by processing or writing, not reading, and cannot be split by key; otherwise partition it. Add `spring-batch-integration` and `spring-integration-amqp`, and build the step with `RemoteChunking`:

```java
@Bean
@AdharBatchJob(parameters = @JobParam(name = "businessDate", type = ParamType.DATE, source = ParamSource.SCHEDULE))
Job scoreJob(JobRepository jobRepository, RemoteChunking chunking, ItemReader<Account> reader,
             ItemProcessor<Account, Score> scorer, ItemWriter<Score> upsert) {
    return new JobBuilder("scoreJob", jobRepository).start(chunking.<Account, Score>step("scoreStep")
            .reader(reader).processor(scorer).writer(upsert).build()).build();
}
```

Define the job the same way in every role. The pod's role decides what `build()` returns: the manager gets a step that reads and sends chunks, a worker serves the processor and writer, and anything else (a local run, a test, `mode: partitioned`) gets Spring Batch's local chunking on one thread per CPU.

- **Nothing is lost.** A worker acknowledges a chunk only after its transaction commits. A worker that dies mid-chunk has its chunk delivered again, so writers must be idempotent (the kit's upsert writer is).
- **A poison chunk stops.** A chunk that fails is retried once, then sent to the request queue's dead-letter queue with the reason, and the step fails.
- **Stale replies are ignored.** A reply from an earlier execution of the same job is discarded and not counted.
- **It fails closed.** A pod whose queue variables are missing or unusable exits `2` with reason `chunking-connection` before any step runs. No pod runs the job on its own instead.

### Lineage

With `OPENLINEAGE_URL` set (a BatchJob with `lineage.enabled`) and `io.openlineage:openlineage-java` on the class path, the kit sends START when a job execution begins and COMPLETE, FAIL or ABORT when it ends. The job is named `<ADHAR_BATCH_NAME>.<job>`, in `OPENLINEAGE_NAMESPACE`. Inputs and outputs are the tables (`postgresql://<host>:<port>/<db>.<schema>.<table>`) and S3 prefixes the kit's readers and writers touch. `OPENLINEAGE_API_KEY` is sent as a Bearer token.

Events go out from a bounded queue on their own thread. A receiver that is down, slow or refuses the token never changes the run's exit code; the run waits at most `adhar.batch.lineage.flush-timeout` (5s) for unsent events when it stops. `adhar.batch.lineage.events{result=sent|failed|dropped|unsent}` counts what happened. On a chunked run only the manager sends events.

The partition channel is always `jdbc`. `kafka` and `amqp` are reserved: a run that names one exits `2` with reason `unsupported`.

## Observability

Spring Batch's own meters (`spring.batch.job`, `spring.batch.step`, `spring.batch.item.read`, `spring.batch.chunk.write` and others) stay. The kit adds only what they do not tell you:

| Meter | Type | Tags | Meaning |
|---|---|---|---|
| `adhar.batch.run` | Gauge | `job`, `trigger` | `1` while a run is in progress |
| `adhar.batch.last.commit` | Gauge | `job`, `step` | Time of the step's last committed chunk, in epoch seconds. A stuck step is a gauge that stops moving |
| `adhar.batch.items.dead.lettered` | Counter | `job`, `step` | Items the step dead-lettered |

On the platform, run pods push these over OTLP, and the `BatchNoProgress` and `BatchDeadLetterGrowing` alerts read them. Every log line of a run carries the job, instance, execution, step, partition, business date and Kubernetes Job in its MDC. That includes your own log lines and the partition workers'.

**Events inside your application.** The kit publishes a Spring `BatchRunEvent` at each point of a run: `Started`, `Completed`, `Failed`, `Stopped`, `Skipped` and `Recovered`. Listen for them with `@EventListener`, for example to send a business notification when a run fails. They stay inside the JVM. The platform's `adhar.batch` events come from the batch observer instead, so they are sent even when a pod dies without a word. `BatchJobFailedEvent` is still published, for older listeners.

## Configuration

A typical `application.yaml` only changes a few sizes and timeouts:

```yaml
adhar:
  batch:
    chunk:
      size: 200              # items per commit for AdharSteps.chunk(name)
    page:
      size: 1000             # rows per page for the kit's paging readers
    retry:
      max-attempts: 5        # used by the FaultTolerance retry presets
    shutdown:
      timeout: 60s           # keep below the BatchJob's terminationGracePeriodSeconds
```

| Property | Default | Meaning |
|---|---|---|
| `adhar.batch.enabled` | `true` | The module also needs at least one `Job` bean |
| `adhar.batch.mode` | `auto` | `auto`, `kubernetes` or `embedded` |
| `adhar.batch.repository.schema` | `batch` | The JobRepository's PostgreSQL schema |
| `adhar.batch.repository.table-prefix` | `BATCH_` | Becomes `spring.batch.jdbc.table-prefix` (`batch.BATCH_`) |
| `adhar.batch.repository.migrate` | `true` | Run the kit's Flyway migrations for that schema |
| `adhar.batch.recovery.heartbeat-interval` | `30s` | How often a running execution renews its lease |
| `adhar.batch.recovery.stale-after` | `2m` | A `STARTED` execution with an older heartbeat is recovered |
| `adhar.batch.recovery.max-wait` | `10m` | How long a run waits for an owner pod that is shutting down |
| `adhar.batch.shutdown.timeout` | `90s` | Time to stop a running job cleanly on shutdown |
| `adhar.batch.exit.already-complete` | `success` | `success` (exit 0) or `fail` (exit 3) |
| `adhar.batch.calendar` | `ADHAR_BATCH_CALENDAR` | The calendar file. Unset, every day is a business day |
| `adhar.batch.restart.definition-check` | `refuse` | `refuse` (exit 2, `definition-changed`) or `warn` |
| `adhar.batch.retention.days`, `keep-last` | `ADHAR_BATCH_RETENTION_DAYS`, `_KEEP_LAST` (`30`) | Clean-up after a completed run. Unset `days`, no clean-up |
| `adhar.batch.chunk.size` | `100` | Chunk size for `AdharSteps.chunk(name)` |
| `adhar.batch.page.size` | `500` | Page size for the kit's paging readers |
| `adhar.batch.retry.max-attempts` | `3` | `FaultTolerance` retry presets |
| `adhar.batch.retry.initial-backoff`, `max-backoff` | `1s`, `30s` | |
| `adhar.batch.dead-letter.enabled` | `true` | `deadLetter()` writes to the JDBC table |
| `adhar.batch.telemetry.trace-items` | `false` | One span per item. Off by default: a million items would be a million spans |
| `adhar.batch.partition.transport` | `jdbc` | The partition channel. `kafka` and `amqp` are reserved and refused |
| `adhar.batch.partition.grid-size` | `ADHAR_BATCH_PARTITION_GRIDSIZE` (`4`) | Parts per run. The platform passes 4 × `workers` |
| `adhar.batch.partition.timeout` | `ADHAR_BATCH_PARTITION_TIMEOUT` | How long the manager waits for every part. The platform passes the deadline minus 5 minutes, or half the deadline if that is longer |
| `adhar.batch.partition.poll-interval` | `5s` | How often the manager and idle workers check the repository |
| `adhar.batch.distribution` | `ADHAR_BATCH_DISTRIBUTION` (`partitioned`) | `partitioned` or `chunked` ([remote chunking](#remote-chunking)) |
| `adhar.batch.chunking.timeout` | `ADHAR_BATCH_CHUNKING_TIMEOUT` | How long the manager waits for replies. Unset: until the pod's deadline |
| `adhar.batch.chunking.throttle-limit` | `6` | Chunks in flight per manager |
| `adhar.batch.lineage.flush-timeout` | `5s` | The longest the run waits for unsent lineage events when it stops |
| `adhar.batch.scheduler.enabled` | `false` | The built-in scheduler |
| `adhar.batch.scheduler.engine` | `simple` | `simple` or `quartz` (needs `spring-boot-starter-quartz`) |
| `adhar.batch.scheduler.time-zone` | `UTC` | |
| `adhar.batch.scheduler.lock` | `jdbc` | `jdbc` or `none`; `none` is refused with `quartz` |
| `adhar.batch.quartz.scheduler-name` | `${spring.application.name}` | One per service. With `quartz`, `spring.application.name` is required |
| `adhar.batch.quartz.misfire`, `max-catch-up` | `latest`, `24` | What happens to missed slots after downtime |
| `adhar.batch.quartz.calendars.<name>.file` | — | A `calendar.yaml`, re-read every `adhar.batch.quartz.calendars.refresh-interval` (`5m`) |

In `kubernetes` mode, the platform passes the job, role, parameters, partition settings, calendar, retention and the JobRepository's connection through environment variables. Do not set them yourself.

## Test it

Add [`adhar-kit-test-commons`](/adhar-kit/modules/test-commons) and check that the manifest and the code agree:

```java
@AdharBatchTest
class BatchJobContractTest {
    @Test
    void theManifestMatchesTheCode(@Autowired ApplicationContext context) {
        BatchContractAssertions.assertContract(context, BatchContractAssertions.DEFAULT_MANIFEST);
    }
}
```

It checks three things in `deploy/base/batchjob.yaml`: it declares exactly the parameters `@AdharBatchJob` declares, the memory is at least `1Gi`, and the grace period is longer than `adhar.batch.shutdown.timeout`. Every difference is reported at once. The templates include this test, plus an integration test against a Testcontainers PostgreSQL.

## Limits

| Not provided | What to do instead |
|---|---|
| An in-memory JobRepository outside tests | Use PostgreSQL. Without `adhar.batch.repository.allow-in-memory: true`, the application refuses to start, and the runner exits with `2` |
| Iceberg datasets in lineage | The kit has no Iceberg reader or writer; tables written through Trino or the Iceberg API do not appear as datasets |
| Kafka or AMQP partition channels | The `jdbc` channel |
| Staged S3 writes (write to a staging prefix, then publish) | Use object keys that are safe to write twice. Let readers wait for the run to succeed |
| Kafka, fixed-width and XML reader and writer presets | Configure Spring Batch's own classes in the job |
| Iceberg and Parquet readers and writers | Write files to the job's bucket with the S3 writers, and load them with Trino |
| Starting a BatchJob run from your service's code | `adhar batch run`, the Console, a workflow step, or an in-service trigger with `BatchTriggers` |

## Next steps

- **[Deploy a Batch Job](/docs/guides/deploy-a-batch-job)**: from the template to a scheduled run in prod.
- **[Batch Jobs](/docs/core-concepts/batch)**: the platform side: schedules, holds, dependencies and deadlines.
- **[Test Commons](/adhar-kit/modules/test-commons)**: `@AdharBatchTest` and the contract checks.
