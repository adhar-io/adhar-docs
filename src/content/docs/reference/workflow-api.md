---
title: "Workflow API Reference"
section: "Reference"
order: 3.5
path: "/docs/reference/workflow-api"
---

# Workflow API Reference

This page lists everything you can write and read for durable workflows: the `DurableWorkflow` document, the three request objects, the `TemporalNamespace` and `DurableWorker` APIs, the step Jobs, the roles, the policies and the commands of `adhar workflow` and `adhar gameday`. It ends with the Argo Workflows step catalogue. Use it when you write or debug a workflow by hand. [Workflows](/docs/core-concepts/workflows) explains how the pieces fit.

> **Status:** `status:complete` — every field and command below is implemented, with two exceptions marked in the tables: the `Last run` printer column and `defaults.timeout`. The `temporal` package that serves the four `workflows.adhar.io` APIs is on in the production profile and off locally.

## At a glance

| Kind | Group / version | Short name | Scope | Served by | Who writes it |
|---|---|---|---|---|---|
| `DurableWorkflow` | `workflows.adhar.io/v1alpha1` | `dwf` | Namespaced | CRD in `application/temporal` | People in dev; Argo CD or Crossplane in test and prod |
| `DurableRun` | `workflows.adhar.io/v1alpha1` | `dwr` | Namespaced | CRD in `application/temporal` | People and ServiceAccounts |
| `DurableApproval` | `workflows.adhar.io/v1alpha1` | `dwa` | Namespaced | CRD in `application/temporal` | People and ServiceAccounts |
| `DurableRunAction` | `workflows.adhar.io/v1alpha1` | `dwx` | Namespaced | CRD in `application/temporal` | People and ServiceAccounts |
| `TemporalNamespace` | `platform.adhar.io/v1alpha1` | `tns` | Namespaced, in `adhar-system` only | XRD; composition `temporalnamespace-local` | The Project composition only |
| `DurableWorker` | `platform.adhar.io/v1alpha1` | `dw` | Namespaced | XRD; composition `durableworker-local` | People, beside their application |

The four `workflows.adhar.io` kinds are in the kubectl categories `adhar` and `workflows`. Turning the package off never deletes them or the objects made from them.

## DurableWorkflow

A `DurableWorkflow` is a workflow in **contract 1**: Argo's DAG vocabulary, run by the interpreter workflow `adhar.interpreter`. The API server checks only the shape below. The interpreter's validator checks everything else, at start and in `adhar workflow lint`.

| Printer column | Path |
|---|---|
| `Contract` | `.spec.contract` |
| `Entrypoint` | `.spec.entrypoint` |
| `Last run` | `.status.lastRun.phase` (not written yet) |

### spec

| Field | Type | Required | What it does |
|---|---|---|---|
| `contract` | integer ≥ 1 | Yes | The document format. Only `1` is supported; any other number is refused at start |
| `entrypoint` | string | Yes | The template a run starts with |
| `templates` | list, at most 400 | Yes | The templates. See [Templates](#templates) |
| `arguments.parameters[]` | list | No | The run's parameters: `name`, `value` or `default`, `enum`, `description`. A parameter with neither `value` nor `default` must be given by the `DurableRun` |
| `defaults.retryStrategy` | object | No | The [retry strategy](#retrystrategy) of every step that sets none |
| `defaults.timeout` | duration | No | Checked as a duration; the interpreter does not use it yet |
| `signals[]` | list | No | The signals a run accepts: `name` (not starting with `adhar.`) and an optional JSON `schema`. See [Signals](#signals) |
| `onExit` | string | No | A template that runs when the run ends: after success, failure or cancellation, not after terminate. It sees the workflow parameters |
| `schedules` | list | No | Schedules that start this workflow. See [Schedules](#schedules) |

Any other field is refused. Durations are Go durations (`90s`, `2h`) or a bare number of seconds.

### Templates

Each template has a `name` (letters, digits, `-` and `_`, at most 128 characters, unique) and **exactly one** of `dag`, `container`, `script`, `http`, `suspend` or `signal`.

| Field | Applies to | What it does |
|---|---|---|
| `inputs.parameters[]` | All | The template's inputs: `name`, `value`, `default`. A task must give every input that has neither |
| `outputs.parameters[]` | `container`, `script` | Output parameters, each read from a file: `name` and `valueFrom.path` (nothing else) |
| `retryStrategy` | `container`, `script`, `http` | See [retryStrategy](#retrystrategy) |
| `activeDeadlineSeconds` | `container`, `script`, `http` | An attempt's time limit, 1 to 604800 seconds. Default `3600` |

**`container`**

| Field | Required | What it does |
|---|---|---|
| `image` | Yes | The image |
| `command`, `args` | `command` is required when the template has outputs | What runs. `{{…}}` tokens are filled in |
| `env[]` | No | See [Environment variables](#environment-variables) |
| `resources.requests` | Yes | Requests, and optional `limits`. Nothing is filled in for you |
| `workingDir` | No | The working directory |

**`script`**

| Field | Required | What it does |
|---|---|---|
| `image` | Yes | The image |
| `source` | Yes | The script, at most 64 KiB. It may not contain `{{`: inputs arrive as `PARAM_<NAME>` variables (upper case, `-` and `.` become `_`) |
| `command` | No | The interpreter that runs the script file. Default `sh` |
| `env[]`, `resources`, `workingDir` | `resources.requests` | As for `container` |

**`http`** — runs from a Job in your namespace, with the platform image

| Field | Default | What it does |
|---|---|---|
| `url` | — | Required, `http://` or `https://`. Tokens are filled in |
| `method` | `GET` | `GET`, `POST`, `PUT`, `PATCH`, `DELETE` or `HEAD` |
| `headers[]` | — | `name` plus `value` or `valueFrom` (a Secret or ConfigMap key) |
| `body` | — | The request body. Tokens are filled in |
| `successCondition` | any 2xx status | CEL over `response`: `statusCode`, `body` (text), `json` (the parsed body) and `headers` (lower-case names). Example: `response.statusCode == 200` |
| `timeoutSeconds` | `30` | 1 to 300 |
| `outputs.headers[]` | — | Response headers to keep, as parameters `header-<name>` |
| `outputs.body` | `false` | Keep the body as parameter `body` |
| `outputs.jsonPath` | — | A map of parameter name to a simple path (`$.a.b[0].c`) into the JSON body |
| `resources` | requests `cpu: 10m`, `memory: 32Mi`; limit `memory: 64Mi` | The step pod's resources |

Every HTTP step returns `statusCode`, and its `result` is the status code. The step sends an `Idempotency-Key` header of `<workflowId>/<node>@<attempt>` unless you set one.

**`suspend`** — `duration` (required, positive): a durable timer. A suspend without a duration is refused; use an approval to wait for a person.

**`signal`** — `name` (declared in `spec.signals`) and optional `timeout`. The run waits for that signal. Its payload becomes the output parameter `payload` (JSON text). With `timeout` and no signal in time, the step fails.

**`dag`**

| Field | Default | What it does |
|---|---|---|
| `tasks[]` | — | 1 to 200 tasks |
| `maxParallel` | `10` | How many container, script, HTTP and code-workflow steps of this DAG run at once, 1 to 100 |

### Tasks

Each task has a `name` (unique in its DAG) and **exactly one** of `template`, `templateRef`, `workflow` or `workflowRef`.

| Field | What it does |
|---|---|
| `template` | A template of this document. A DAG cannot run itself |
| `templateRef` | `{name: adhar-steps, template: approval, clusterScope: true}` is an approval: see [Approval tasks](#approval-tasks). Any other name is an Argo template run as a step: see [Argo template tasks](#argo-template-tasks). The other `adhar-steps` steps are refused |
| `workflow` | A code workflow in `<ns>`: `type` (required), `taskQueue` (set it: the step fails without one), `input` (an object; `{{…}}` tokens inside its strings are filled in), `timeout` (default `24h`) |
| `workflowRef.name` | Another `DurableWorkflow` in the same namespace, run as a child. Nesting is at most 5 deep and may not loop |
| `depends` | When the task may start. See [depends](#depends) |
| `dependencies[]` | The older form: a list of task names, each of which must have Succeeded or been Skipped |
| `arguments.parameters[]` | Values for the template's inputs. These may read `{{tasks.…}}`, `{{item}}` and `{{workflow.parameters.…}}` |
| `when` | A CEL condition. See [when](#when) |
| `withItems` | Run the task once per item, at most 100 items |
| `compensate.template` | An undo step (a `container`, `script` or `http` template) recorded when this task succeeds. Allowed only on a task that runs a `template` or an Argo template; refused on an approval, a `workflow` or a `workflowRef` task |

### Tokens

`{{…}}` tokens are filled in from recorded values. An unknown token is refused; one that cannot be filled in at run time fails the step.

| Token | Where it may appear |
|---|---|
| `{{inputs.parameters.X}}` | A step template's `command`, `args`, `env` values, HTTP `url`, `body` and header values |
| `{{workflow.parameters.X}}` | The same places, task arguments, and `retryStrategy.limit` |
| `{{tasks.T.outputs.parameters.P}}`, `{{tasks.T.outputs.result}}` | Task arguments and the strings of a `workflow` task's `input`, and only for a task `T` that this task depends on |
| `{{item}}`, `{{item.K}}` | Task arguments of a `withItems` task. A string item is used as it is; anything else as JSON |

In a `workflow` task's `input`, a token's value is always inserted as a string. Numbers you write stay numbers, and a parameter cannot change the input's shape.

A step template reads only its inputs and the workflow's parameters. To use another task's output, pass it in as an argument.

### depends

This field uses Argo's grammar: a task name means that the task Succeeded or was Skipped. `T.Succeeded`, `T.Failed`, `T.Errored`, `T.Skipped`, `T.Omitted`, `T.AnySucceeded` and `T.AllFailed` (for `withItems` tasks) read one result. Combine them with `&&`, `||`, `!` and parentheses. `T.Daemoned` is never true.

- A task whose `depends` can no longer come true is **Omitted**.
- A DAG **fails** when one of its tasks Failed or Errored and no other task's `depends` names that failure.
- Ready tasks start in name order.

### when

The condition is a CEL expression over `inputs`, `workflow.parameters`, `tasks` and `item`. `tasks['T']` has `phase`, `outputs.result` and `outputs.parameters`. It must yield a boolean and may not use `{{…}}`.

- **False:** the task is **Skipped**.
- **An error:** the task is **Errored**.

### Approval tasks

A task with `templateRef: {name: adhar-steps, template: approval, clusterScope: true}` waits for a `DurableApproval`. Its arguments:

| Argument | Default | What it does |
|---|---|---|
| `approvers` | — | Required. Comma-separated Keycloak groups. `oidc:` and a leading `/` are ignored |
| `forbidSelfApproval` | `false` | `"true"` stops the person who started the run from deciding it |
| `timeout` | `72h` | With no decision by then, the step fails with `decision=timeout` |

The step's outputs are `decision`, `approver` and `comment`. **`reject` and a timeout fail the step.** Approvers are frozen when the run starts: a group added to the workflow later never counts for that run. These defaults differ from the Argo `approval` step in the [Argo step catalogue](#argo-step-catalogue): there `timeout` is `4h`, `forbidSelfApproval` is `"true"`, and the step succeeds either way.

### Argo template tasks

A task whose `templateRef` names a `WorkflowTemplate` of the same namespace, or a `ClusterWorkflowTemplate` with `clusterScope: true`, hands that step to Argo Workflows.

| Item | Value |
|---|---|
| `templateRef.name` | The template's name. `adhar-steps` is not allowed here |
| `templateRef.template` | Required: the template inside it that the run starts at |
| `arguments.parameters[]` | The Argo run's arguments. Every one needs a `value` |
| The Argo run | One `Workflow` named `da-` and 10 hex characters, made from the run and the task, labelled `adhar.io/launched-by-durable`. A restarted interpreter finds the same one |
| Outputs | The Argo run's output parameters, each at most 3 KiB and 16 KiB together |
| Outcome | Argo `Failed` fails the step; Argo `Error` makes it Errored. Without Argo Workflows on the cluster the step fails |
| Retries | One attempt. `defaults.retryStrategy` does not apply: the Argo template's own retries do |
| Cancel | Cancelling the durable run **stops** the Argo run, so its exit handlers still run |

### Schedules

Each entry of `spec.schedules` becomes one Temporal schedule called `adhar-<workflow>-<name>` in `<ns>.adhar`. The namespace's interpreter creates it, updates it when the workflow's `spec` changes, and deletes it when the entry is removed. An unknown field in an entry is refused.

```yaml
spec:
  schedules:
    - name: nightly
      cron: ["0 2 * * 1-5"]
      timezone: Asia/Singapore
      overlap: Skip
      catchupWindow: 10m
      parameters: { order: nightly }
```

| Field | Default | What it does |
|---|---|---|
| `name` | — | Required. A DNS label, unique in the workflow |
| `cron[]` | — | Cron expressions of 5, 6 or 7 fields, or an `@` macro such as `@daily` |
| `calendar[]` | — | Calendar entries: `second`, `minute`, `hour`, `dayOfMonth`, `month`, `dayOfWeek`, `year` and `comment`. Each is `"*"`, a number, a range (`1-5`), a step (`*/15`) or a comma list. An empty `second`, `minute` or `hour` means `0`; the others mean every value |
| `interval[]` | — | `every` (a duration) and an optional `offset` shorter than `every` |
| `timezone` | `UTC` | An IANA time zone name |
| `overlap` | `Skip` | What happens when the last run is still going: `Skip`, `BufferOne`, `BufferAll`, `CancelOther`, `TerminateOther` or `AllowAll` |
| `catchupWindow` | `10m` | A run missed by more than this is skipped. At least `10s` |
| `jitter` | none | A random delay of up to this long before each run |
| `paused` | `false` | `true` pauses the schedule |
| `parameters` | — | Workflow parameters for every run. Each must be declared in `spec.arguments.parameters` |

A schedule needs at least one of `cron`, `calendar` or `interval`. A scheduled run always uses the parameters of the workflow as it is saved now. If the workflow stops being valid, its schedules stay as they were, each run they start is refused, and the alert `DurableScheduleDefinitionChanged` fires.

### retryStrategy

| Field | Default | What it does |
|---|---|---|
| `limit` | `0` | Retries after the first attempt, at most 100. An integer, or `{{workflow.parameters.X}}` read once at start |
| `retryPolicy` | `OnFailure` | `OnFailure` retries failures; `OnError` retries errors; `OnTransientError` only transient errors; `Always` all three |
| `backoff.duration` | none | The wait before the first retry |
| `backoff.factor` | `1` | Each later wait is multiplied by this, at least 1 |
| `backoff.cap` | none | The longest wait |
| `backoff.maxDuration` | none | No retry starts after this long since the first attempt, and an attempt's deadline is cut to what is left |

What each outcome is:

| Outcome | When |
|---|---|
| **Failed** | The main container exited non-zero, was killed for memory, or passed its deadline |
| **Errored** | The pod was deleted or evicted, or the image could not be pulled for 5 minutes |
| **Transient** | An error with a Kubernetes cause that may pass. Also retried by `OnError` and `Always` |

The workflow counts your retries, so an interpreter restart never uses one up. Infrastructure trouble, such as a lost connection, is retried separately without limit.

### Environment variables

Each `env[]` entry has a `name` and either a `value` or `valueFrom` with exactly one of `secretKeyRef` or `configMapKeyRef` (`name`, `key`) in the step's namespace.

- Names starting with `ADHAR_` are the platform's and are refused.
- A literal `value` on a name that looks like a secret (`secret`, `token`, `password`, `api_key`, `credential`, `private_key`) is refused. Use `secretKeyRef`.
- The values of variables from Secrets are hidden from every output and `result`.

### Signals

`spec.signals[].schema` is a small JSON schema for the payload. The interpreter checks:

- `required` property names;
- each property's `type`: `string`, `number`, `integer`, `boolean`, `object`, `array` or `null`;
- `additionalProperties: false`.

A payload is at most 64 KiB. A signal that is not declared, or does not match, is refused and leaves no trace in the run.

### Limits

| Limit | Value | Checked by |
|---|---|---|
| Templates per document | 400 | API server |
| Tasks per DAG | 200 | Validator and admission |
| `maxParallel` | 1–100, default 10 | Validator and admission |
| Nesting of DAGs and sub-flows | 5 deep | Validator and start |
| Items in `withItems` | 100 | Validator |
| Activities in one run | 2,000 | Validator |
| History events in one run, every retry used | about 8,000 | Validator |
| Script source | 64 KiB | Validator and admission |
| A workflow and its sub-flows, frozen at start | 256 KiB | Start |
| One parameter value | 8 KiB | Start |
| Parameters on a `DurableRun` | 64 | API server |
| A code-first run's `input`, a signal payload | 64 KiB each | Interpreter |

### Fields that only Argo can run

These are refused with `Argo only: … cannot run on the durable engine; convert to Argo or remove it`:

`steps`, `containerSet`, `daemon`, `sidecars`, `volumes`, `volumeMounts`, `podSpecPatch`, `synchronization`, `memoize`, `plugin`, `data`, `serviceAccountName`, `hooks`, `artifacts`, `resource`, `withParam`, `continueOn`, `retryStrategy.expression`, `retryStrategy.affinity`, `initContainers`, `securityContext` and template `metadata`.

## DurableRun

Starts a run. Name **exactly one** of `definition` (a `DurableWorkflow`) or `workflow` (a code-first type).

```yaml
apiVersion: workflows.adhar.io/v1alpha1
kind: DurableRun
metadata:
  name: order-review-1
  namespace: dev
spec:
  actor:
    username: "oidc:alice"
    groups: ["oidc:ws-team-adhar.platform", "system:authenticated"]
  definition:
    name: order-review
    specHash: "sha256:eb6a262dc9a87db9f3b464ae0f91cebac125cd9853f6cc4b5035176c73ded64f"
  parameters:
    order: A-2002
```

| Field | Required | What it does |
|---|---|---|
| `actor.username` | Yes | You, exactly as the API server authenticated you |
| `actor.groups[]` | No | Exactly your groups, all of them, at most 256. Admission compares the set |
| `definition.name` | With `definition` | The `DurableWorkflow` in this namespace |
| `definition.specHash` | With `definition` | `sha256:` and 64 hex characters: the hash of the workflow's `spec` you read. `adhar workflow lint` prints it. A different hash at start fails the run |
| `parameters` | No | String values for `spec.arguments.parameters`, at most 64, each at most 8 KiB. An undeclared name fails the run |
| `workflow.type` | With `workflow` | A workflow type declared by a `DurableWorker` in this namespace |
| `workflow.taskQueue` | No | Must match the declaring worker's queue when set |
| `input` | No | For `workflow` only: an object passed as the workflow's one argument, at most 64 KiB. A canvas run with `input` is refused |

| Printer column | Path |
|---|---|
| `Definition`, `Type`, `Actor` | `.spec.definition.name`, `.spec.workflow.type`, `.spec.actor.username` |
| `Phase` | `.status.phase` |
| `Workflow ID` | `.status.workflowId` (with `-o wide`) |

**Workflow IDs.** A canvas run is `<definition>-<hash8>` in the Temporal namespace `<ns>.adhar`. A code-first run is `<type in lower case>-<hash8>` in `<ns>`, on the worker's task queue. `hash8` is the first eight hex characters of the SHA-256 of the `DurableRun`'s uid, so one object starts one run.

## DurableApproval

Decides a waiting approval: an approval task of a canvas run, or an Update of a code run.

| Field | Required | What it does |
|---|---|---|
| `actor` | Yes | As on `DurableRun` |
| `run.workflowId` | Yes | The run's `status.workflowId` |
| `run.runId` | No | One execution of it |
| `run.scope` | No | `canvas` (default) or `code` |
| `node` | Yes | Canvas: the waiting task's name, or its full node path (such as `main/approve`) when the name is not unique. Code: the name of an Update the workflow type declares in its `DurableWorker`'s `updates[]` |
| `decision` | Yes | `approve` or `reject` |
| `comment` | No | At most 2048 characters; it becomes the step's `comment` output |

**On a canvas run**, the interpreter refuses an approval that is for another run, that names a node that is not waiting, that comes from someone in none of the frozen `approvers`, or that comes from the run's starter under `forbidSelfApproval`. It also refuses any second decision on the same node.

**On a code run**, the interpreter sends the Update named by `node` to the workflow, with one argument: `{actor, decision, comment}`. `actor` is the object's `spec.actor`, which admission checked. The run's workflow type and task queue are read from Temporal, never from the request.

- The run must be running, and a `DurableWorker` in the namespace must declare its type with that Update. Otherwise nothing is sent.
- **Who may approve is decided by the workflow's own code**, in the Update's validator. A refusal there leaves no trace in the run.
- Sending the same object twice delivers one Update.

## DurableRunAction

Acts on a run.

| Field | Required | What it does |
|---|---|---|
| `actor` | Yes | As on `DurableRun` |
| `run.workflowId`, `run.runId`, `run.scope` | `workflowId` | Which run. `scope: code` acts on a code-first run in `<ns>` |
| `action` | Yes | `signal`, `cancel`, `terminate` or `reset` |
| `signal.name` | With `signal` | The signal. On a canvas run it must be declared in `spec.signals`; on a code run, in the workflow type's `signals[]` |
| `signal.payload` | No | An object, at most 64 KiB. Checked against the declared schema |
| `reset.to` | No | `first` (default), `last-completed` or `event` |
| `reset.eventId` | With `to: event` | The history event to reset to, at least 1 |
| `reset.excludeSignals` | No | Do not re-apply signals received after that point |
| `reason` | No | At most 2048 characters, recorded with the action |

| Action | What happens |
|---|---|
| `signal` | Delivers the signal. A waiting `signal` step takes it |
| `cancel` | Stops the run. Running step Jobs are deleted, compensations run, then `onExit` |
| `terminate` | Ends the run at once. Nothing more runs |
| `reset` | Starts the run again from a point in its history |

In a namespace labelled `adhar.io/tier: prod`, only `platform-admin`, `platform-engineer` and `org-<org>-admin` may `terminate` or `reset`.

## Request status

`DurableRun`, `DurableApproval` and `DurableRunAction` share one status, written only by the interpreter. `spec` can never change after creation.

| Field | What it holds |
|---|---|
| `phase` | Empty until the interpreter sees it, then `Accepted`, `Refused` or `Done` |
| `reason`, `message` | Why. The message is at most 2048 characters |
| `workflowId`, `runId`, `temporalNamespace` | The run it touched |
| `settledAt` | When it reached a final state. The object is deleted 7 days later |

| Kind | Phase and reason | Meaning |
|---|---|---|
| `DurableRun` | `Accepted` | The run started |
| `DurableRun` | `Done` + `Succeeded`, `Failed`, `Cancelled`, `Terminated` or `TimedOut` | The run ended. On `Failed`, `message` is the error, such as `the definition changed…` or `DurableWorkflow … is not valid: …` |
| `DurableRun` | `Refused` + `NotDeclared` | No `DurableWorker` in the namespace declares that type |
| `DurableRun` | `Refused` + `InvalidRequest` | A canvas run with `input`, an `input` over 64 KiB, or an `input` that does not fit the schema the `DurableWorker` declares |
| `DurableApproval` | `Accepted` + `Recorded` | The decision is recorded; `message` names the node, or holds the Update's answer on a code run |
| `DurableApproval` | `Refused` + `Refused` | Canvas: not recorded; `message` says why |
| `DurableApproval` | `Refused` + `NotFound` or `RunNotRunning` | Code: there is no such run, or it has ended |
| `DurableApproval` | `Refused` + `NotDeclared` | Code: no `DurableWorker` declares the run's type, or the type declares no such Update |
| `DurableApproval` | `Refused` + `InvalidRequest` | Code: the decision does not fit the Update's declared schema |
| `DurableApproval` | `Refused` + `RejectedByWorkflow` | Code: the workflow's validator refused it. Nothing was recorded |
| `DurableApproval` | `Refused` + `UpdateFailed` | Code: the workflow accepted the Update and its handler then failed |
| `DurableRunAction` | `Accepted` + `Done` | The action was carried out |
| `DurableRunAction` | `Refused` + `Refused` or `InvalidRequest` | Not carried out; `message` says why |
| `DurableRunAction` | `Refused` + `NotDeclared`, `NotFound` or `RunNotRunning` | Code: the signal is not declared, or the run is gone or has ended |

`adhar workflow requests list` shows a request the interpreter has not acted on yet as `Pending`.

## Step Jobs

Every container, script and HTTP step attempt is a `batch/v1` Job in the run's namespace.

| Item | Value |
|---|---|
| Name | `d-` and 10 hex characters, from the workflow ID, node path and attempt. A restarted interpreter finds the same Job |
| Labels | `adhar.io/durable-run`, `adhar.io/durable-node` (hashes), `adhar.io/durable-attempt`, `app.kubernetes.io/managed-by: adhar-interpreter` |
| Annotations | `adhar.io/durable-workflow-id`, `adhar.io/durable-node-path`, `adhar.io/durable-attempt` |
| Job | `backoffLimit: 0`, `activeDeadlineSeconds` from the step, deleted 1 hour after it finishes |
| Identity | ServiceAccount `adhar-durable-step`, no token mounted, no service links |
| Pod security | User and group 65532, non-root, `RuntimeDefault` seccomp, no privilege escalation, every capability dropped |
| Helper | Steps with outputs and scripts get an init container `adhar-wrap` that copies `adhar-step` into a 64 Mi `emptyDir` |

**What comes back.** The helper writes one JSON object to the termination message, at most 4 KiB: `result` (the last 3 KiB of standard output) and the declared output parameters. When it is too big, the longest values are shortened and named in `truncated`.

### The step runner

`adhar-step` is a small binary in the platform image, beside `adhar`:

| Command | What it does |
|---|---|
| `adhar-step install DEST` | The init container: copies itself into the step pod |
| `adhar-step wrap [--output NAME=PATH]… [--redact-env A,B] -- CMD…` | Runs the step's command, then writes `result` and the outputs. Exits with the command's exit code |
| `adhar-step http` | Runs an HTTP step from the step pod |

## The interpreter

| Item | Value |
|---|---|
| Workflow type | `adhar.interpreter`, task queue `adhar-interpreter`, in `<ns>.adhar` |
| Deployment | `interp-<h>` in `adhar-system`, one per namespace (`h` is 10 hex characters of the namespace name's hash). Requests `20m` CPU and `48Mi`, limit `128Mi` |
| Versions | Each run is pinned to the interpreter build it started on. After an upgrade the previous build stays as `interp-<h>-<b8>` and serves only its own runs, until Temporal reports that none is left |
| Activities | `adhar.start`, `adhar.read-approval`, `adhar.verify-parent`, `adhar.step.job`, `adhar.step.codeworkflow`, `adhar.step.argo` |
| Updates and query | `adhar.decide` (approvals), `adhar.signal` (signals), `adhar.state` (the nodes, waiting approvals, waiting signals and compensations) |
| Search attributes | `AdharDefinition`, `AdharSpecHash`, `AdharSubmitter`, `AdharProvenance` (`user`, `serviceaccount`, `parent`), `AdharAwaiting` (the nodes waiting for approval) |
| Metrics, port `9464` | `adhar_durable_requests_total{kind, outcome}`, `adhar_durable_request_errors_total{kind}`, `adhar_durable_schedules_declared`, `adhar_durable_schedule_reconcile_errors_total` |
| Events | On the platform's event bus, topic `adhar.workflow`: `io.adhar.workflow.run.started`, `.succeeded`, `.failed`, `.cancelled` and `.terminated`, and `io.adhar.workflow.approval.requested` and `.decided`, each with `engine: temporal`. For information only: without a bus nothing is sent, and a run is never held up |
| Permissions in your namespace | Jobs, pods and pod logs; the four workflow kinds and their status; `durableworkers`; create, get and patch Argo `workflows`. No Secrets |

## TemporalNamespace

The Temporal side of one Kubernetes namespace that a Project owns. The Project composition creates one per namespace, named `<project>-temporal` (home) or `<project>-temporal-<env>`, in `adhar-system`, once the `temporal` package is installed. Admission refuses any other creator, and the composition checks every parameter against the owning Project and the target namespace's labels.

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: TemporalNamespace
metadata:
  name: adhar-temporal-dev
  namespace: adhar-system
spec:
  parameters:
    namespace: dev
    project: adhar
    projectUID: 0a1b2c3d-aaaa-4bbb-8ccc-000000000001
    organisation: adhar
    team: platform
    environment: dev
    tier: dev
    access: admin
    approverGroups: []
    interpreter: auto
```

| Field | Required | Default | What it does |
|---|---|---|---|
| `namespace` | Yes | — | The Kubernetes namespace, a DNS label of at most 63 characters |
| `project`, `projectUID`, `organisation`, `team` | Yes | — | The owning Project, its uid, organisation and team |
| `tier` | Yes | — | `dev`, `test` or `prod` |
| `environment` | No | `""` | The environment's name; empty for the home namespace |
| `access` | No | `admin` | The team's Kubernetes role there (`admin`, `edit`, `view`). Any of them means Temporal `read` |
| `approverGroups[]` | No | — | Keycloak groups bound to `adhar-durable-approver` in the namespace. From the Project's `environments[].approverGroups`; in prod, `org-<org>-admin` when none are set |
| `retention` | No | `72h` dev, `168h` test, `720h` prod | How long Temporal keeps a finished run, in hours (`^[0-9]+h$`) |
| `archival` | No | on in prod | Archive histories to the object store, when the package says archival is available |
| `rps.frontend`, `rps.visibility` | No | — | Recorded only |
| `interpreter` | No | `auto` | `auto`: deployed once the namespace holds a `DurableWorkflow` or `DurableWorker`, then kept. `"on"`: always. `"off"`: removed once no run is open. Quote `"on"` and `"off"` |

| Status field | What it holds |
|---|---|
| `temporalNamespaces.canvas`, `.code` | `<ns>.adhar` and `<ns>` |
| `provisioned` | Both Temporal namespaces exist |
| `interpreter.deployed`, `.client`, `.blockedBy` | The interpreter, its Keycloak client, and the open runs that stop an `"off"` |
| `message` | A summary |

Printer columns: `NAMESPACE`, `PROVISIONED`, `INTERPRETER`, `READY`.

**What it creates** for namespace `<ns>`:

| Where | Object |
|---|---|
| `adhar-system` | A provisioner Job that creates `<ns>` and `<ns>.adhar` in Temporal, with retention, archival and the search attributes |
| `adhar-system` | A request ConfigMap for Keycloak: the `read` roles of both namespaces for the team and the organisation's admins, and the interpreter's client |
| `<ns>` | ServiceAccounts `adhar-durable-step` and `adhar-durable-resource`; ConfigMap `adhar-temporal-ca` (the server's CA, for your workers); ResourceQuota `adhar-durable-requests` (2000 of each request kind); RoleBinding `adhar-durable-approver`; Role and RoleBinding `adhar-interpreter` |
| `adhar-system` | While the interpreter is wanted: its ServiceAccount, credential, Deployment `interp-<h>`, PodMonitor, network policy and KEDA `ScaledObject` (at least one replica) |
| `adhar-system` | After an upgrade, for each earlier build that still has runs: Deployment `interp-<h>-<b8>` and Job `tns-<h>-drained-<b8>`, which removes it once its last run has ended |

Deleting a Project does not run the composition again. The package's sweeper deprecates the Temporal namespaces and Keycloak removes the roles and clients.

## DurableWorker

A service of yours that runs Temporal workflow code (`mode: worker`) or only starts, signals and queries workflows (`mode: client`). It lives beside the application, in a namespace its Project wired for Temporal.

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: DurableWorker
metadata:
  name: orders-worker
  namespace: dev
spec:
  parameters:
    application: orders
    mode: worker
    taskQueue: orders
    workflowTypes:
      - name: OrderSaga
        description: Reserve, charge, ship, with compensation
        input: { $ref: "#/schemas/OrderRequest" }
        signals: [{ name: cancel }]
        updates: [{ name: approveRefund }]
    schemas:
      OrderRequest:
        type: object
        properties: { orderId: { type: string } }
        required: [orderId]
```

| Field | Required | Default | What it does |
|---|---|---|---|
| `application` | Yes | — | The `adhar.io/application` of the pods that run it |
| `mode` | No | `worker` | `worker` runs workflow code. `client` only starts, signals and queries workflows. Both get the same credential |
| `taskQueue` | No | the application | The task queue it polls |
| `workflowTypes[]` | No | — | The catalogue: `name`, `description`, `input` (a schema), `signals[]` and `updates[]` (each `name` and `schema`) |
| `schemas` | No | — | Shared schemas that `input` can reference |
| `versioning` | No | `autoUpgrade` | The only value |

The name must be a DNS label of at most 50 characters. `interpreter` and any name starting with `interp` are reserved.

| Status field | What it holds |
|---|---|
| `catalog` | The declared catalogue |
| `credentialSecret`, `ready`, `message` | The client secret's name, readiness and a summary |

Printer columns: `APPLICATION`, `QUEUE`, `READY`.

**What it creates** beside it:

| Object | Name | What it is for |
|---|---|---|
| Secret | `temporal-w-<name>` | The generated client secret |
| ServiceAccount | `temporal-w-<name>` | The worker's own identity, with no token mounted by default. See [Signing in without a secret](#signing-in-without-a-secret) |
| ConfigMap | `<name>-temporal` | The connection settings below |
| Role and RoleBinding | `temporal-w-<name>-keycloak-read` | Lets Keycloak's set-up job read that one Secret |
| PodMonitor and PrometheusRule | `<name>-temporal` | Scrapes the pods' `metrics` port; alerts when the worker is down or fails workflow tasks (`DurableWorkerTaskFailures`) |
| CiliumNetworkPolicy | `<name>-temporal` | Adds the Temporal frontend (port `7233`) and Keycloak to what the app may reach. It only allows: it never blocks anything else |
| Keycloak clients | `temporal-w-<ns>-<name>` and `temporal-w-<ns>.<name>` | The first signs in with the secret, the second with the ServiceAccount's token. Both hold `<ns>:write` and nothing else, never `<ns>.adhar` |

**Connecting your service.** Add ConfigMap `<name>-temporal` with `envFrom`. Mount ConfigMap `adhar-temporal-ca` at `/etc/adhar/temporal-ca` and Secret `temporal-w-<name>` at `/etc/adhar/temporal-client`. The ConfigMap sets:

`ADHAR_TEMPORAL_ADDRESS`, `ADHAR_TEMPORAL_NAMESPACE`, `ADHAR_TEMPORAL_TASK_QUEUE`, `ADHAR_TEMPORAL_TLS`, `ADHAR_TEMPORAL_TLS_SERVER_NAME`, `ADHAR_TEMPORAL_CA_FILE`, `ADHAR_TEMPORAL_OIDC_ISSUER`, `ADHAR_TEMPORAL_OIDC_TOKEN_URL`, `ADHAR_TEMPORAL_OIDC_CLIENT_ID`, `ADHAR_TEMPORAL_OIDC_CLIENT_SECRET_FILE`, `ADHAR_TEMPORAL_OIDC_SERVICE_ACCOUNT`, `ADHAR_TEMPORAL_OIDC_CLIENT_ASSERTION_FILE`, `ADHAR_TEMPORAL_OIDC_CLIENT_ASSERTION_AUDIENCE` and `ADHAR_TEMPORAL_MODE`.

[The kit's Temporal module](/adhar-kit/modules/temporal) reads all of them. The `springboot-temporal-worker` template, and the `withTemporal` option of `springboot-web-service` (a `mode: client` worker), write the `DurableWorker` and the mounts for you.

### Signing in without a secret

A pod that runs as the ServiceAccount `temporal-w-<name>` can sign in to Keycloak with its own Kubernetes token, and needs no client secret. Mount a short-lived token for Keycloak at the path in `ADHAR_TEMPORAL_OIDC_CLIENT_ASSERTION_FILE`:

```yaml
spec:
  serviceAccountName: temporal-w-orders-worker
  volumes:
    - name: keycloak-token
      projected:
        sources:
          - serviceAccountToken:
              audience: <the value of ADHAR_TEMPORAL_OIDC_CLIENT_ASSERTION_AUDIENCE>
              expirationSeconds: 600
              path: token
  containers:
    - name: app
      volumeMounts:
        - { name: keycloak-token, mountPath: /var/run/secrets/adhar/keycloak, readOnly: true }
```

The kit tries this token first. Without the file, or when Keycloak refuses it, the kit uses the client secret. The platform cannot add the volume for you, because it does not own your Deployment.

### As an application

A worker service is an `Application` with the label `adhar.io/workload: durable-worker`. `adhar` and the Console set the label when you create an application from a template named `*temporal-worker*`, or one that carries the label itself.

- **It deploys as an ordinary container**, with its `DurableWorker` in `deploy/base/durableworker.yaml`.
- **Its dashboard is `temporal-jvm`**: workflow and activity outcomes and latency, schedule-to-start time, task slots, pollers, the workflow-task failures that mean non-deterministic code, and the JVM.
- **Its delivery checks read the worker's Temporal metrics.** It serves no traffic, so there is no rollout or Service to check.

## Permissions

| ClusterRole | Granted to | What it allows |
|---|---|---|
| `adhar-durable-view` | Added to `view`, `edit` and `admin` | Read all four `workflows.adhar.io` kinds |
| `adhar-durable-edit` | Added to `edit` and `admin` | Create, change and delete `DurableWorkflow`s; create and delete the three request kinds |
| `adhar-durable-approver` | Bound in each namespace to its approver groups | Create `DurableApproval`s; read runs, workflows and approvals |

No role gives a person a `*/status` verb. Only the interpreter's Role writes status.

In Temporal, people hold `read` on their own project's namespaces and nothing more. Platform staff hold read on every namespace. The native Temporal UI is for platform staff only and cannot change anything.

### Policies

| Policy | Kinds | On failure | What it does |
|---|---|---|---|
| `adhar-durable-request-actor` (P5) | The three request kinds | Fail closed | `spec.actor` must equal the caller's username and exact set of groups. In prod, only staff and organisation admins may terminate or reset |
| `adhar-temporal-tenancy-origin` (P6) | `TemporalNamespace` | Fail closed | Only Crossplane may create one, and only in `adhar-system` |
| `adhar-durableworkflow-gitops-only` (P1) | `DurableWorkflow` | Ignore | In test and prod namespaces, only Argo CD or Crossplane may create, change or delete one |
| `adhar-durableworkflow-drafts-dev-only` (P2) | `DurableWorkflow` | Ignore | A draft (label `adhar.io/workflow-draft: "true"`) is allowed only in dev. It must be named `<definition>-draft-<user>` and carry an `adhar.io/draft-expires` time at most seven days ahead |
| `adhar-durable-bounds` (P3) | `DurableWorkflow` | Ignore | A supported contract, at most 200 tasks per DAG, `maxParallel` at most 100, scripts under 64 KiB, resource requests on every step, no literal secret values |
| `adhar-durableworkflow-draft-expiry` (P4) | `DurableWorkflow` | — | Deletes expired drafts |
| `adhar-durable-request-expiry` (P4) | The three request kinds | — | Deletes requests 7 days after `settledAt` |

*Fail closed* means that if Kyverno cannot be reached, the object is refused.

## Command line

`adhar workflow` (aliases `wf`, `workflows`) works on both engines and acts as you. Persistent flags:

| Flag | What it does |
|---|---|
| `-n/--namespace` | The namespace. Default: the kubeconfig context's, then the `dev` environment |
| `-o/--output` | `table` (default), `json` or `yaml` |
| `--token` | Your platform token, for the commands that go through the Console. Default: your `adhar auth login` session. Example: `--token "$(adhar auth token)"` |
| `--console-url` | The Console's address. Default: `$ADHAR_CONSOLE_URL`, else worked out from your sign-in |

**Which engine.** A command uses the durable engine when you give it `--engine temporal`, a run named `temporal:<namespace>/<canvas|code>/<workflow id>`, or `submit --from durable/NAME` or `submit --type`. Otherwise it uses Argo.

### Durable workflows

**Definitions.** These use your kubeconfig, and `lint` and `convert` need no cluster.

| Command | What it does |
|---|---|
| `lint -f FILE`, `durable lint -f FILE` | Runs the interpreter's validator on one `DurableWorkflow` file. Prints each `error` and `warning` with its path, then the activity count, the history-event estimate and the `spec-hash`. Exits `1` when it refuses. `-o json` prints `{"specHash": …, "verdict": {errors, warnings, activities, events}}` |
| `durable list` | The namespace's `DurableWorkflow`s: `NAME`, `SPEC-HASH`, `SCHEDULES`, `AGE` |
| `durable get NAME` | One `DurableWorkflow`, as stored (`-o yaml` or `json`) |
| `durable convert -f FILE --to argo\|temporal` | Rewrites a `WorkflowTemplate` as a `DurableWorkflow`, or back. The document goes to stdout and the report to stderr: `refused` (a field the other engine cannot run; nothing is written, exit `1`), `note` (a stated difference), `invalid` (written, but the interpreter would refuse it as it is; exit `1`) |
| `worker list` | The namespace's `DurableWorker`s: `WORKER`, `TASK QUEUE`, `WORKFLOW TYPES`, `POLLERS`, `READY` |

**Changing a run.** Each of these creates a request object with your kubeconfig, fills in `spec.actor` from the API server, waits up to 30 seconds for the interpreter, and prints what became of it. A refusal is an error.

| Command | Creates | What it does |
|---|---|---|
| `submit --from durable/NAME [-p k=v]… [--parameters-json JSON] [--wait\|--watch] [--timeout D]` | `DurableRun` | Starts a canvas run of the workflow as it is saved now, with its `specHash`. Prints the run's name |
| `submit --type TYPE [--task-queue Q] [-d JSON\|@file.json]` | `DurableRun` | Starts a code run of a type a `DurableWorker` declares, with `-d` as its input |
| `resubmit <run> [-p k=v]…` | `DurableRun` | Starts a new canvas run with the same workflow and parameters |
| `approve <run> --node N [--comment C]`, `reject …` | `DurableApproval` | Decides a waiting approval. `--node` is required: the task of a canvas run, or the Update of a code run |
| `signal <run> NAME [-d JSON\|@file.json] [--reason R]` | `DurableRunAction` | Sends a declared signal |
| `cancel <run> [--reason R]` | `DurableRunAction` | Cancels the run; compensation and the exit handler still run. On an Argo run, `cancel` is `stop` |
| `terminate <run> --yes [--reason R]` | `DurableRunAction` | Ends the run at once, with no compensation or exit handler |
| `reset <run> --to first\|last-completed\|EVENT_ID [--exclude-signals] [--reason R]` | `DurableRunAction` | Starts the run again from a point in its history. Default: `last-completed` |
| `cron trigger ID [--wait]` | `DurableRun` | Starts one run of the workflow that declares schedule `adhar-<workflow>-<name>`, as you, with the schedule's parameters |
| `requests list [--pending]` | — | Lists the namespace's request objects: `KIND`, `NAME`, `PHASE`, `REASON`, `ACTOR`, `AGE`, `MESSAGE` |

`spec.actor` is always the identity of your kubeconfig, never of `--token`.

**Reading a run.** These ask the Console, as you, with your platform sign-in. The CLI holds no Temporal credential. They work on one namespace: there is no `-A`.

| Command | What it does |
|---|---|
| `list --engine temporal [--definition D] [--status S] [--code] [--mine] [--since 7d] [--limit N]` | Lists runs: `RUN`, `STATUS`, `DEFINITION`, `SUBMITTER`, `STARTED`, `WAITING FOR`. `--status` is `Running`, `Completed`, `Failed`, `Canceled`, `Terminated` or `TimedOut`. `--code` lists code runs instead of canvas runs |
| `get <run>` | One run, and the approvals and signals it waits for |
| `watch <run> [--timeout D]` | Prints the run's events until it ends, then exits with its outcome |
| `history <run> [--follow]` | The run's Temporal history, one line per event. `-o json` prints the events as Temporal writes them |
| `query <run> NAME` | Asks the run a query. A canvas run answers `adhar.state`; a code run answers the queries its code declares |
| `cron list --engine temporal`, `cron get ID --engine temporal` | Durable schedules: `SCHEDULE`, `PAUSED`, `NEXT`, `RECENT` |

`adhar workflow interpreter` is the interpreter itself. It is hidden, and only the platform runs it.

### Argo Workflows

A run is `NAME` or `NAMESPACE/NAME`.

| Command | What it does |
|---|---|
| `list [-A] [--template T] [--phase P] [--mine] [--archived] [--since 7d] [--limit N]` | List runs |
| `get <run>` | Show a run as a tree of its steps |
| `watch <run> [--timeout D]` | Follow a run until it ends, then exit with its outcome |
| `submit --from template/NAME\|cluster-template/NAME\|cron/NAME [-p k=v]… [--wait\|--watch] [--timeout D]` | Start a run |
| `logs <run> [--node N] [-c main\|wait\|init] [-f]` | Print step logs |
| `stop <run>` | Stop a run; exit handlers still run |
| `terminate <run> --yes` | End a run at once, without exit handlers |
| `suspend <run>`, `resume <run>` | Pause before the next step, and continue |
| `delete <run>` | Delete a run; its archived copy stays |
| `retry <run> [--restart-successful] [--node-field-selector S] [-p k=v]…` | Re-run a failed run in place |
| `resubmit <run> [--memoized] [-p k=v]…` | Start a new run with the same source and arguments. `--memoized` reuses the steps that already succeeded |
| `approve <run> [--node N] [--comment C]`, `reject …` | Decide an `adhar-steps` approval |
| `archive list [--since 7d] [--template T] [--phase P] [--limit N]`, `archive get <uid>`, `archive retry <uid>`, `archive resubmit <uid> [--memoized]` | Finished runs from the archive. `list` returns at most 100 runs a page |
| `cron list [-A]`, `cron get <cron>`, `cron run-now <cron> [--wait\|--watch]`, `cron suspend <cron>`, `cron resume <cron>` | Schedules (CronWorkflows). `cron` is also spelled `schedule` |
| `template publish -f FILE --home app:ORG/REPO\|project:NAME [--branch B] [--commit] [--dry-run]` | Opens a pull request that adds or changes a definition in its home in Git, as you. `--commit` writes the branch directly; `--dry-run` shows the plan |
| `template history NAME --home … [--kind K] [--limit N]` | The commits that changed a definition, and the open pull requests that would |
| `template diff NAME --home … [-n NS \| --file FILE] [--kind K]` | Compares the definition in Git with the one in the cluster, or with a file. Exits `1` when they differ |
| `trigger list [-A]`, `trigger get <trigger>` | Triggers (WorkflowEventBindings) |
| `trigger create-webhook <name> --template T [--selector EXPR] [--param name=expr]… [--dry-run]` | A webhook that starts a template, with a ServiceAccount `<name>-webhook` for its sender |
| `trigger subscribe <name> --event TYPE [--subject S] --template T [--param name=expr]… [--dry-run]` | Starts a template when a platform event about the project is published |
| `trigger token <trigger>`, `trigger rotate <trigger>` | Prints the webhook's URL and token; replaces the token, and the old one stops working at once |
| `trigger test <trigger> [-d JSON\|@file.json]`, `trigger delete <trigger> --yes` | Posts an event as the sender would; deletes a trigger and its sender's identity |
| `wait --kind K --name N [--for Healthy] [--timeout D]` | Wait until a Deployment, StatefulSet, Rollout or Job is healthy |

- **Git homes.** The `template` commands sign in to Gitea with `--gitea-token`, else `$ADHAR_GITEA_TOKEN`, else `$GITEA_TOKEN`. `--kind` is `template` (default), `cron`, `trigger` or `durable`. A published file is named `<name>.yaml`, `<name>.cron.yaml`, `<name>.trigger.yaml` or `<name>.durable.yaml`.
- **Through the Console.** `retry`, `resubmit --memoized`, `approve`, `reject`, the `archive` commands and `list --archived` go through the Console, as you. The Console checks your Kubernetes permission on the run and, for a decision, the approval step's own rules. The other commands use your kubeconfig.
- **One step at a time.** `retry --node-field-selector` must name exactly one step: `id=<node id>`, or one `name=`, `displayName=` or `templateName=` that matches one step.

**Exit codes** of `watch`, `submit --wait` and `cron run-now --wait`, on both engines: `0` succeeded, `1` failed or timed out, `2` error or refused, `4` stopped, cancelled or terminated. `3` means a command that goes through the Console had no platform sign-in it accepts: run `adhar auth login`.

### Game days

`adhar gameday` (aliases `gamedays`, `gd`) plans and runs [game days](/docs/core-concepts/workflows#game-days). `-n` is the project's home namespace, where its `GameDay` plans live.

| Command | What it does |
|---|---|
| `templates` | Lists the plan templates and scenarios of the catalogue |
| `plan new TEMPLATE NAME [--app A] [--env E] [--database D] [--batch-job B] [--mode M]` | Prints a plan made from a catalogue template. `--env` defaults to `test` |
| `plan apply -f FILE` | Applies a `GameDay` plan as you. The platform validates it |
| `plan show PLAN` | Shows a plan's validation, estimated duration, target namespace and template |
| `run PLAN [--wait] [--timeout D] [--allow-failure] [--out DIR]` | Starts a run as you. `--wait` waits for the verdict (up to `4h` by default) and exits non-zero unless it is Passed |
| `status RUN` | Shows a run: stages, checkpoints, fault verdicts and the outcome |
| `approve RUN [--note N] [--abort] [--node N]` | Answers a waiting checkpoint: proceed, or `--abort` to stop there |
| `abort RUN --reason TEXT` | Aborts a run. Its faults stop, and the revert and the report still run |
| `safety [status\|engage\|release] [--reason R]` | Reads or sets the safety lever. Engaged stops every game day |
| `draft --from-incident FILE --app APP NAME [--env E] [--out FILE]` | Drafts a plan from an incident write-up with the platform's AI model. The draft is attended, a dry run and never for prod. It is written to a file and never run |

## Argo step catalogue

Three `ClusterWorkflowTemplate`s, written only by Argo CD. Call a step with `templateRef: {name: <template>, template: <step>, clusterScope: true}`. Every step runs as the workflow's ServiceAccount, `adhar-workflow` by default.

**`adhar-steps`**

| Step | Inputs (default) | Outputs |
|---|---|---|
| `approval` | `question` (`Approve this run?`), `approvers` (`""`), `timeout` (`4h`), `forbidSelfApproval` (`"true"`) | `decision` (`approve` or `reject`; `reject` on a timeout), `approver`, `comment`. The step succeeds either way: guard the next step with `when: "{{tasks.<approval>.outputs.parameters.decision}} == approve"` |
| `http-check` | `url`, `method` (`GET`; `GET`, `HEAD` or `POST`), `successCondition` (`response.statusCode >= 200 && response.statusCode < 300`), `body` (`""`), `timeout` (`5m`) | — |
| `wait-healthy` | `kind` (`Deployment`, `StatefulSet`, `Rollout` or `Job`), `name`, `timeout` (`10m`) | — |
| `k6-load` | `url`, `vus` (`10`), `duration` (`60s`), `p95Ms` (`500`), `errorRate` (`0.01`), `failOnThresholds` (`"false"`) | `summary` |
| `durable-run` | `definition` (a `DurableWorkflow` in the workflow's namespace), `parameters` (`{}`; a JSON object of strings), `timeout` (`23h`) | `result`: the `DurableRun` as JSON. The step succeeds only when the durable run succeeds. It is never retried, because a retry would start a second run |

**`adhar-batch-steps`**

| Step | Inputs | What it does |
|---|---|---|
| `run` | `batchJob`, `parameters` (a JSON object) | Runs `adhar batch run <batchJob> --wait`. See the [BatchJob reference](/docs/reference/batch-job-api#from-a-workflow) |

**`adhar-gameday-steps`**

The steps a compiled game-day plan runs: `guard`, `preflight`, `checkpoint`, `fault`, `load`, `recover`, `revert` and `collect`. The platform writes these into the plan's template; you do not call them yourself. One step is for your own workflows:

| Step | Inputs | Outputs |
|---|---|---|
| `run-gameday` | `plan`, `namespace` (the plan's home namespace; default: the workflow's own), `timeout` (`4h`), `allow-failure` (`"false"`) | `verdict`, `run` and `score`. Runs `adhar gameday run <plan> --wait`, so a release workflow can depend on a game day |

## Next steps

- **[Workflows](/docs/core-concepts/workflows)** — how the two engines and these objects fit together
- **[Build a Durable Workflow](/docs/guides/build-a-workflow)** — start, approve and watch a run, step by step
- **[BatchJob API reference](/docs/reference/batch-job-api)** — the batch runs a workflow can start
