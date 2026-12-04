---
title: "Workflow API Reference"
section: "Reference"
order: 3.5
path: "/docs/reference/workflow-api"
---

# Workflow API Reference

This page lists everything you can write and read for durable workflows: the `DurableWorkflow` document, the three request objects, the `TemporalNamespace` and `DurableWorker` APIs, the step Jobs, the roles, the policies and the commands. It ends with the Argo Workflows step catalogue. Use it when you write or debug a workflow by hand. [Workflows](/docs/core-concepts/workflows) explains how the pieces fit.

> **Status:** `status:in-progress` — every field below is implemented, except those marked `status:planned`. The `temporal` package that serves the four `workflows.adhar.io` APIs is off by default in both profiles.

## At a glance

| Kind | Group / version | Short name | Scope | Served by | Who writes it |
|---|---|---|---|---|---|
| `DurableWorkflow` | `workflows.adhar.io/v1alpha1` | `dwf` | Namespaced | CRD in `application/temporal` | People in dev; Argo CD or Crossplane in test and prod |
| `DurableRun` | `workflows.adhar.io/v1alpha1` | `dwr` | Namespaced | CRD in `application/temporal` | People and ServiceAccounts |
| `DurableApproval` | `workflows.adhar.io/v1alpha1` | `dwa` | Namespaced | CRD in `application/temporal` | People and ServiceAccounts |
| `DurableRunAction` | `workflows.adhar.io/v1alpha1` | `dwx` | Namespaced | CRD in `application/temporal` | People and ServiceAccounts |
| `TemporalNamespace` | `platform.adhar.io/v1alpha1` | `tns` | Namespaced, in `adhar-system` only | XRD; composition `temporalnamespace-local` | The Project composition only |
| `DurableWorker` | `platform.adhar.io/v1alpha1` | `dw` | Namespaced | XRD; composition `durableworker-local` | People, beside their application |

The four `workflows.adhar.io` kinds are in the kubectl categories `adhar` and `workflows`. Turning the package off never deletes them, or the objects made from them.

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
| `schedules` | list | No | Kept as written. `status:planned`: nothing runs them yet |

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

Every HTTP step returns `statusCode` and its `result` is the status code. The step sends an `Idempotency-Key` header of `<workflowId>/<node>@<attempt>` unless you set one.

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
| `templateRef` | Only `{name: adhar-steps, template: approval, clusterScope: true}`. See [Approval tasks](#approval-tasks) |
| `workflow` | A code workflow in `<ns>`: `type` (required), `taskQueue` (set it: the step fails without one), `input` (an object), `timeout` (default `24h`) |
| `workflowRef.name` | Another `DurableWorkflow` in the same namespace, run as a child. Nesting is at most 5 deep and may not loop |
| `depends` | When the task may start. See [depends](#depends) |
| `dependencies[]` | The older form: a list of task names, each of which must have Succeeded or been Skipped |
| `arguments.parameters[]` | Values for the template's inputs. These may read `{{tasks.…}}`, `{{item}}` and `{{workflow.parameters.…}}` |
| `when` | A CEL condition. See [when](#when) |
| `withItems` | Run the task once per item, at most 100 items |
| `compensate.template` | An undo step (a `container`, `script` or `http` template) recorded when this task succeeds |

### Tokens

`{{…}}` tokens are filled in from recorded values. An unknown token is refused; one that cannot be filled in at run time fails the step.

| Token | Where it may appear |
|---|---|
| `{{inputs.parameters.X}}` | A step template's `command`, `args`, `env` values, HTTP `url`, `body` and header values |
| `{{workflow.parameters.X}}` | The same places, task arguments, and `retryStrategy.limit` |
| `{{tasks.T.outputs.parameters.P}}`, `{{tasks.T.outputs.result}}` | Task arguments only, and only for a task `T` that this task depends on |
| `{{item}}`, `{{item.K}}` | Task arguments of a `withItems` task. A string item is used as it is; anything else as JSON |

A step template reads only its inputs and the workflow's parameters. To use another task's output, pass it in as an argument.

### depends

Argo's grammar: a task name means it Succeeded or was Skipped. `T.Succeeded`, `T.Failed`, `T.Errored`, `T.Skipped`, `T.Omitted`, `T.AnySucceeded` and `T.AllFailed` (for `withItems` tasks) read one result. Combine them with `&&`, `||`, `!` and parentheses. `T.Daemoned` is never true.

- A task whose `depends` can no longer come true is **Omitted**.
- A DAG **fails** when one of its tasks Failed or Errored and no other task's `depends` names that failure.
- Ready tasks start in name order.

### when

CEL over `inputs`, `workflow.parameters`, `tasks` and `item`. `tasks['T']` has `phase`, `outputs.result` and `outputs.parameters`. It must yield a boolean and may not use `{{…}}`.

- **False:** the task is **Skipped**.
- **An error:** the task is **Errored**.

### Approval tasks

A task with `templateRef: {name: adhar-steps, template: approval, clusterScope: true}` waits for a `DurableApproval`. Its arguments:

| Argument | Default | What it does |
|---|---|---|
| `approvers` | — | Required. Comma-separated Keycloak groups. `oidc:` and a leading `/` are ignored |
| `forbidSelfApproval` | `false` | `"true"` stops the person who started the run from deciding it |
| `timeout` | `72h` | With no decision by then, the step fails with `decision=timeout` |

The step's outputs are `decision`, `approver` and `comment`. **`reject` and a timeout fail the step.** Approvers are frozen when the run starts: a group added to the workflow later never counts for that run.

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

Decides a waiting approval task of a canvas run.

| Field | Required | What it does |
|---|---|---|
| `actor` | Yes | As on `DurableRun` |
| `run.workflowId` | Yes | The run's `status.workflowId` |
| `run.runId` | No | One execution of it |
| `run.scope` | No | `canvas` (default) or `code`. `code` is refused: `status:planned` |
| `node` | Yes | The waiting task's name, or its full node path (such as `main/approve`) when the name is not unique |
| `decision` | Yes | `approve` or `reject` |
| `comment` | No | At most 2048 characters; it becomes the step's `comment` output |

The interpreter refuses an approval for another run, for a node that is not waiting, from someone in none of the frozen `approvers`, from the run's starter under `forbidSelfApproval`, and any second decision of the same node.

## DurableRunAction

Acts on a run.

| Field | Required | What it does |
|---|---|---|
| `actor` | Yes | As on `DurableRun` |
| `run.workflowId`, `run.runId`, `run.scope` | `workflowId` | Which run. `scope: code` acts on a code-first run in `<ns>` |
| `action` | Yes | `signal`, `cancel`, `terminate` or `reset` |
| `signal.name` | With `signal` | The signal. On a canvas run it must be declared in `spec.signals` |
| `signal.payload` | No | An object. Checked against the declared schema on a canvas run |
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
| `DurableRun` | `Refused` + `InvalidRequest` | A canvas run with `input`, or an `input` over 64 KiB |
| `DurableApproval` | `Accepted` + `Recorded` | The decision is recorded; `message` names the node |
| `DurableApproval` | `Refused` + `Refused` or `NotSupported` | Not recorded; `message` says why |
| `DurableRunAction` | `Accepted` + `Done` | The action was carried out |
| `DurableRunAction` | `Refused` + `Refused` or `InvalidRequest` | Not carried out; `message` says why |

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
| Activities | `adhar.start`, `adhar.read-approval`, `adhar.verify-parent`, `adhar.step.job`, `adhar.step.codeworkflow` |
| Updates and query | `adhar.decide` (approvals), `adhar.signal` (signals), `adhar.state` (the nodes, waiting approvals, waiting signals and compensations) |
| Search attributes | `AdharDefinition`, `AdharSpecHash`, `AdharSubmitter`, `AdharProvenance` (`user`, `serviceaccount`, `parent`), `AdharAwaiting` (the nodes waiting for approval) |
| Metrics, port `9464` | `adhar_durable_requests_total{kind, outcome}`, `adhar_durable_request_errors_total{kind}` |
| Permissions in your namespace | Jobs, pods and pod logs; the four workflow kinds and their status; `durableworkers`. No Secrets |

## TemporalNamespace

The Temporal side of one Kubernetes namespace a Project owns. The Project composition creates one per namespace, named `<project>-temporal` (home) or `<project>-temporal-<env>`, in `adhar-system`, once the `temporal` package is installed. Admission refuses any other creator, and the composition checks every parameter against the owning Project and the target namespace's labels.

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
| `mode` | No | `worker` | `worker` or `client`. Both get the same credential |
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

**What it creates** beside it: a generated client secret `temporal-w-<name>`; ConfigMap `<name>-temporal`; a Role that lets Keycloak read that one Secret; a PodMonitor and alert rules; a network policy that adds the Temporal frontend and Keycloak to what the app may reach; and a request for the Keycloak client `temporal-w-<ns>-<name>`, holding `<ns>:write` and nothing else.

**Connecting your service.** Add ConfigMap `<name>-temporal` with `envFrom`. Mount ConfigMap `adhar-temporal-ca` at `/etc/adhar/temporal-ca` and Secret `temporal-w-<name>` at `/etc/adhar/temporal-client`. The ConfigMap sets:

`ADHAR_TEMPORAL_ADDRESS`, `ADHAR_TEMPORAL_NAMESPACE`, `ADHAR_TEMPORAL_TASK_QUEUE`, `ADHAR_TEMPORAL_TLS`, `ADHAR_TEMPORAL_TLS_SERVER_NAME`, `ADHAR_TEMPORAL_CA_FILE`, `ADHAR_TEMPORAL_OIDC_ISSUER`, `ADHAR_TEMPORAL_OIDC_TOKEN_URL`, `ADHAR_TEMPORAL_OIDC_CLIENT_ID`, `ADHAR_TEMPORAL_OIDC_CLIENT_SECRET_FILE` and `ADHAR_TEMPORAL_MODE`.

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
| `adhar-durableworkflow-drafts-dev-only` (P2) | `DurableWorkflow` | Ignore | A draft (label `adhar.io/workflow-draft: "true"`) only in dev, named `<definition>-draft-<user>`, with an `adhar.io/draft-expires` time at most seven days ahead |
| `adhar-durable-bounds` (P3) | `DurableWorkflow` | Ignore | A supported contract, at most 200 tasks per DAG, `maxParallel` at most 100, scripts under 64 KiB, resource requests on every step, no literal secret values |
| `adhar-durableworkflow-draft-expiry` (P4) | `DurableWorkflow` | — | Deletes expired drafts |
| `adhar-durable-request-expiry` (P4) | The three request kinds | — | Deletes requests 7 days after `settledAt` |

*Fail closed* means that if Kyverno cannot be reached, the object is refused.

## Command line

### Durable workflows

```bash
adhar workflow lint -f order-review.yaml          # the interpreter's validator, offline
adhar workflow lint -f order-review.yaml -o json  # {"specHash": …, "verdict": {errors, warnings, activities, events}}
```

`lint` reads one YAML file, runs the same validator as the start step, and prints each `error` and `warning` with its path, then the activity count, the history-event estimate and the `spec-hash`. It exits `1` when it refuses. It needs no cluster.

`adhar workflow interpreter` is the interpreter itself. It is hidden, and only the platform runs it.

`status:planned`: commands that start, approve, signal, cancel and list durable runs. Until then, create the request objects with `kubectl`.

### Argo Workflows

`adhar workflow` (aliases `wf`, `workflows`) runs and operates Argo Workflows runs, as you. A run is `NAME` or `NAMESPACE/NAME`; the namespace defaults to `-n`, then the kubeconfig context's, then the `dev` environment.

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
| `resubmit <run> [--memoized] [-p k=v]…` | Start a new run with the same source and arguments |
| `approve <run> [--node N] [--comment C]`, `reject …` | Decide an `adhar-steps` approval |
| `archive list [--since 7d] [--template T] [--phase P] [--limit N]`, `archive get <uid>`, `archive retry <uid>`, `archive resubmit <uid>` | Finished runs from the archive |
| `cron list [-A]`, `cron suspend <cron>`, `cron resume <cron>` | Schedules (CronWorkflows) |
| `wait --kind K --name N [--for Healthy] [--timeout D]` | Wait until a Deployment, StatefulSet, Rollout or Job is healthy |

Persistent flags: `-n` namespace, `-o table|json|yaml`, and `--token` for argo-server actions (retry, memoized resubmit, approve and reject, the archive) when your kubeconfig has no bearer token: `--token "$(adhar auth token)"`.

Exit codes of `watch` and `submit --wait`: `0` succeeded, `1` failed, `2` error, `4` stopped or terminated, `3` an argo-server action without a usable token.

## Argo step catalogue

Two `ClusterWorkflowTemplate`s, written only by Argo CD. Call a step with `templateRef: {name: <template>, template: <step>, clusterScope: true}`. Every step runs as the workflow's ServiceAccount, `adhar-workflow` by default.

**`adhar-steps`**

| Step | Inputs (default) | Outputs |
|---|---|---|
| `approval` | `question` (`Approve this run?`), `approvers` (`""`), `timeout` (`4h`), `forbidSelfApproval` (`"true"`) | `decision` (`approve` or `reject`; `reject` on a timeout), `approver`, `comment`. The step succeeds either way: guard the next step with `when: "{{tasks.<approval>.outputs.parameters.decision}} == approve"` |
| `http-check` | `url`, `method` (`GET`; `GET`, `HEAD` or `POST`), `successCondition` (`response.statusCode >= 200 && response.statusCode < 300`), `body` (`""`), `timeout` (`5m`) | — |
| `wait-healthy` | `kind` (`Deployment`, `StatefulSet`, `Rollout` or `Job`), `name`, `timeout` (`10m`) | — |
| `k6-load` | `url`, `vus` (`10`), `duration` (`60s`), `p95Ms` (`500`), `errorRate` (`0.01`), `failOnThresholds` (`"false"`) | `summary` |

**`adhar-batch-steps`**

| Step | Inputs | What it does |
|---|---|---|
| `run` | `batchJob`, `parameters` (a JSON object) | Runs `adhar batch run <batchJob> --wait`. See the [BatchJob reference](/docs/reference/batch-job-api#from-a-workflow) |

## Next steps

- **[Workflows](/docs/core-concepts/workflows)** — how the two engines and these objects fit together
- **[Build a Durable Workflow](/docs/guides/build-a-workflow)** — start, approve and watch a run, step by step
- **[BatchJob API reference](/docs/reference/batch-job-api)** — the batch runs a workflow can start
