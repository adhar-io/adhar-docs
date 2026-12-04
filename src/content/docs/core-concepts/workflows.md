---
title: "Workflows"
section: "Core Concepts"
order: 6.5
path: "/docs/core-concepts/workflows"
---

# Workflows

A **workflow** is a list of steps that run in a set order. One step can wait for another, ask a person to approve, or wait for a timer. "Check the release, ask the team lead, then ship it" is a workflow.

Adhar has two **workflow engines**. An engine is the program that runs the steps and remembers where each run is:

- **Argo Workflows** runs short workflows where every step is a pod: automation, batch chains, platform maintenance and game days.
- **Temporal** runs **durable** workflows. *Durable* means a run survives restarts and can wait for hours, days or months: for an approval, a signal from another system, or a timer.

To build one step by step, follow [Build a Durable Workflow](/docs/guides/build-a-workflow). Every field and object is in the [Workflow API reference](/docs/reference/workflow-api).

> **Status:** `status:in-progress` — Argo Workflows runs, the step catalogue, `adhar workflow` and the Console's Workflows module and visual designer are built. Durable workflows on Temporal run from start to finish through Kubernetes objects: the `temporal` package, the `TemporalNamespace` and `DurableWorker` APIs, the interpreter, the request objects, the step runner and `adhar workflow lint`. The `temporal` package is off by default in both profiles. Durable runs in the Console, the CLI's durable commands, schedules, the kit's Temporal module and the worker template come later.

## Two engines

```diagram
ncc-wf-two-engines
```

| | Argo Workflows | Temporal (durable workflows) |
|---|---|---|
| **What a step is** | A pod | A Kubernetes `Job` for each container, script or HTTP step; timers, approvals and signals use no pod at all |
| **How long a run lasts** | Minutes to hours | Minutes to months |
| **Waiting for people** | Short approvals | Approvals that wait for days, plus signals and timers |
| **Undo on failure** | Exit handlers | Exit handlers and **compensation**: undo steps that run in reverse order when the run fails |
| **What you write** | An Argo `WorkflowTemplate` | A `DurableWorkflow`, which uses the same DAG words as Argo |
| **Where you manage it** | Console → **Platform → Batch & Workflows**, and `adhar workflow` | Kubernetes objects with `kubectl`, and `adhar workflow lint` |
| **Package** | `application/argo-workflows`: on in production, off locally | `application/temporal`: off in both profiles |

### Which one to use

| Use **Argo Workflows** when | Use a **durable workflow** when |
|---|---|
| Every step is a container and the run ends the same day | A run must wait for a person, a signal or a timer for a long time |
| You run BatchJob runs in order, or a game day | A failed run must undo the steps that already worked |
| You want to draw it in the Console's designer and test-run it | A run must survive the engine restarting in the middle |
| You need Kubernetes resource steps, artifacts or volumes | You write workflow code in a service, with a Temporal SDK |

## Argo Workflows

**Argo Workflows** is the platform's orchestration engine. *Orchestration* means running many steps in the right order. A workflow is a **DAG** (a directed acyclic graph): a set of steps where each one names the steps it waits for, and nothing loops back.

You save a workflow as a `WorkflowTemplate` in your namespace. Each run is a `Workflow` object made from it.

### Where it runs

- **Production profile:** on. **Local profile:** off; turn it on in the Console's Marketplace, or with `adhar stack enable argo-workflows` and `adhar upgrade`.
- **Your identity in a run.** When the engine is installed, every environment namespace gets a ServiceAccount called `adhar-workflow`. Steps run as it. It can read the namespace and start Workflows and Jobs there, and nothing in other namespaces.
- **How many at once.** Each environment runs at most `workflowParallelism` workflows at a time: 3 in dev and test and 5 in prod by default. Set it on the Environment.

### The step catalogue

The platform ships ready-made steps as `ClusterWorkflowTemplate`s. You call one with `templateRef` from any namespace:

| Template | Step | What it does |
|---|---|---|
| `adhar-steps` | `approval` | A person decides. Inputs: `question`, `approvers`, `timeout` (default `4h`) and `forbidSelfApproval` (default `"true"`). The decision is an output: the step succeeds either way, and no decision in time means `reject` |
| `adhar-steps` | `http-check` | Waits until a URL answers as expected |
| `adhar-steps` | `wait-healthy` | Waits until a Deployment, StatefulSet, Rollout or Job in your namespace is healthy |
| `adhar-steps` | `k6-load` | A short k6 load test against a URL, with its results as outputs |
| `adhar-batch-steps` | `run` | Starts a [BatchJob](/docs/core-concepts/batch#running-from-a-workflow) run and waits for it, exactly like `adhar batch run --wait` |

Here is a release check. The `ship` step runs only when the approval says `approve`:

```yaml
apiVersion: argoproj.io/v1alpha1
kind: WorkflowTemplate
metadata:
  name: release-check
  namespace: dev
spec:
  entrypoint: main
  templates:
    - name: main
      dag:
        tasks:
          - name: approve
            templateRef: { name: adhar-steps, template: approval, clusterScope: true }
            arguments:
              parameters:
                - { name: question, value: "Ship this release?" }
          - name: import
            depends: approve
            when: "{{tasks.approve.outputs.parameters.decision}} == approve"
            templateRef: { name: adhar-batch-steps, template: run, clusterScope: true }
            arguments:
              parameters:
                - { name: batchJob, value: importer }
                - { name: parameters, value: '{"businessDate": "2026-11-03"}' }
```

- **Platform tasks.** The platform runs its own maintenance as Argo workflows: a cluster health report, a storage report, an image inventory, an orphaned-tenant report, an image scan sweep and Harbor clean-up, each on a daily or weekly schedule, plus an Argo CD refresh you start by hand.
- **Game days.** A game day in **Deliver → Chaos Engineering** runs as an Argo workflow. To abort one, **stop** it, never terminate it: stopping still runs the exit handlers that remove the faults. `adhar workflow get` reminds you of this on a game-day run.

### In the Console

**Platform → Batch & Workflows → Workflows** has six tabs:

| Tab | What it shows |
|---|---|
| **Overview** | What is running, what needs you, and what just finished |
| **Catalog** | The templates you can run, with how they have been doing. Start a run from here |
| **Designer** | Build a workflow on a canvas and test-run it in a dev namespace |
| **Runs** | Every run in your namespaces, live, as a graph of steps. Stop, retry, resubmit, approve and read logs here |
| **History** | Finished runs from the archive, for 60 days |
| **Engine** | The controller, the archive and the limits. For platform staff only |

**The designer** is a drag-and-drop canvas. Drag a step from the palette (container, script, Kubernetes resource, HTTP call, approval, timer, sub-flow, catalogue template, BatchJob run or game-day plan), connect it, and fill in its fields in the inspector. The YAML panel beside it always shows the exact document. The canvas:

- snaps cards to alignment guides while you drag, and **Tidy** lays the whole graph out for you;
- moves cards smoothly, unless your system asks for reduced motion;
- works from the keyboard: `Tab` walks the steps in run order, `/` searches the palette, and `f` fits the graph;
- shows a minimap on large graphs, and draws only the cards in view;
- saves your unsaved work as a private draft and offers it back next time.

**Test run** saves the canvas as your draft in a dev namespace and starts it, as you. **Check only** runs the same checks without saving anything.

### From the command line

`adhar workflow` (alias `wf`) works on the same objects, as you:

```bash
adhar workflow list -A --phase Failed                       # failed runs you can see
adhar workflow submit --from template/release-check --watch  # start a run and follow it
adhar workflow get release-check-x7k2p                       # the run as a tree of steps
adhar workflow approve release-check-x7k2p --node approve --comment "LGTM"
adhar workflow stop release-check-x7k2p                      # exit handlers still run
adhar workflow retry release-check-x7k2p                     # re-run the failed steps
```

The full list of verbs is in the [reference](/docs/reference/workflow-api#command-line).

## Durable workflows on Temporal

**Temporal** is an open-source engine that records every step of a run in a **history**. If the engine or a worker restarts, the run picks up exactly where it was. That is what makes a run durable.

You do not write Temporal code to use it. You write a **`DurableWorkflow`**: a document that uses Argo's DAG words (`dag`, `tasks`, `depends`, `template`, `retryStrategy`). A platform program called the **interpreter** reads the document and runs it on Temporal.

### How a run works

People never talk to Temporal to change a run. Every action is a Kubernetes object that you create, and the interpreter carries it out:

```diagram
ncc-wf-durable-path
```

1. **You create a `DurableRun`** in your namespace. It names the workflow and who you are.
2. **Kyverno checks it.** Kyverno is the platform's admission checker. A policy refuses the object unless `spec.actor` is exactly you, as the API server signed you in. If Kyverno is down, no request is admitted.
3. **The interpreter starts the run.** Each namespace has its own interpreter, which runs in `adhar-system` so your team cannot change it.
4. **The start step freezes the workflow.** It reads the `DurableWorkflow`, checks it has not changed since you looked, validates it, and stores a frozen copy in the run's history. Editing the workflow later never changes a run that already started.
5. **Steps run as Jobs in your namespace.** Each container, script or HTTP step is a Kubernetes `Job`. Approvals, timers and signals are waits inside Temporal, with no pod.
6. **The interpreter writes back.** The `DurableRun`'s `status` says `Accepted` when the run starts and `Done` when it ends, with the reason.

### The objects

| Object | API | What it is | Who writes it |
|---|---|---|---|
| `DurableWorkflow` (`dwf`) | `workflows.adhar.io/v1alpha1` | The workflow: its steps and how they connect | You, in dev; Argo CD from Git, in test and prod |
| `DurableRun` (`dwr`) | `workflows.adhar.io/v1alpha1` | "Start this workflow now, with these parameters" | You |
| `DurableApproval` (`dwa`) | `workflows.adhar.io/v1alpha1` | "I approve" or "I reject" a waiting approval step | You, if you may approve |
| `DurableRunAction` (`dwx`) | `workflows.adhar.io/v1alpha1` | Signal, cancel, terminate or reset a run | You |
| `TemporalNamespace` (`tns`) | `platform.adhar.io/v1alpha1` | The Temporal side of one of your namespaces | The platform only, from your Project |
| `DurableWorker` (`dw`) | `platform.adhar.io/v1alpha1` | A service of yours that runs Temporal workflow code | You, beside your application |

The three request objects (`DurableRun`, `DurableApproval`, `DurableRunAction`) cannot be edited after you create them, and only the interpreter writes their `status`. A request is deleted a week after it settles.

### A first durable workflow

This workflow makes a ticket, waits for a person to approve, then ships:

```yaml
apiVersion: workflows.adhar.io/v1alpha1
kind: DurableWorkflow
metadata:
  name: order-review
  namespace: dev
spec:
  contract: 1                              # the document format; 1 is the only one
  entrypoint: main                         # the template the run starts with
  arguments:
    parameters:
      - name: order
        default: A-1001
  templates:
    - name: main
      dag:
        tasks:
          - name: prepare
            template: prepare
          - name: approve                  # waits for a DurableApproval
            depends: prepare
            templateRef: { name: adhar-steps, template: approval, clusterScope: true }
            arguments:
              parameters:
                - { name: approvers, value: "ws-team-adhar.platform,platform-admin" }
                - { name: timeout, value: 24h }
          - name: ship
            depends: approve
            template: ship
            arguments:
              parameters:
                - { name: ticket, value: "{{tasks.prepare.outputs.parameters.ticket}}" }
    - name: prepare
      container:
        image: docker.io/library/busybox:1.37.0
        command: [sh, -c, 'echo "T-{{workflow.parameters.order}}" > /tmp/ticket; echo prepared']
        resources:
          requests: { cpu: 10m, memory: 16Mi }
          limits: { memory: 32Mi }
      outputs:
        parameters:
          - name: ticket
            valueFrom: { path: /tmp/ticket }   # the file the step writes
    - name: ship
      inputs:
        parameters:
          - name: ticket
      script:
        image: docker.io/library/busybox:1.37.0
        source: |
          echo "shipping $PARAM_TICKET"
        resources:
          requests: { cpu: 10m, memory: 16Mi }
          limits: { memory: 32Mi }
```

- **`templates`.** Each template is one kind of step. `main` is a `dag`: it lists **tasks** and what each one `depends` on.
- **`prepare`** is a container step. It writes a file, and `outputs` turns the file into the output parameter `ticket`.
- **`approve`** is the approval step. Only people in one of the `approvers` groups may decide.
- **`ship`** is a script step. Its input `ticket` reaches the script as the environment variable `PARAM_TICKET`. Inputs are never pasted into the script's text.
- **`resources.requests`** is required on every container and script step. Nothing is filled in for you.

> **Check:** `adhar workflow lint -f order-review.yaml` runs the interpreter's own checks on your machine, with no cluster. It prints the problems, or the step count, the history size estimate and the `spec-hash`.

### What a step can be

| Step | How you write it | What happens |
|---|---|---|
| **Container** | a template with `container` | A Job runs your image. Declared output files become output parameters |
| **Script** | a template with `script` | A Job runs your `source` with `command` (default `sh`) |
| **HTTP call** | a template with `http` | A small Job in your namespace makes the call, so it reaches only what your namespace may reach |
| **Timer** | a template with `suspend: { duration: 2h }` | The run waits. Nothing runs while it waits |
| **Wait for a signal** | a template with `signal: { name: … }` | The run waits until somebody sends that signal. Its data becomes the output `payload` |
| **Approval** | a task with `templateRef: adhar-steps/approval` | The run waits for a `DurableApproval` from one of the `approvers` groups |
| **Sub-flow** | a task with `workflowRef: { name: … }` | Runs another `DurableWorkflow` from the same namespace as a child run |
| **Code workflow** | a task with `workflow: { type: …, taskQueue: … }` | Starts a workflow type that one of your services runs, and waits for its result |

And around the steps:

- **`depends`** says when a task may start: `prepare`, `a && b`, `check.Failed`. A task whose `depends` can never come true is **Omitted**.
- **`when`** skips a task unless a condition is true. It is written in CEL, a small safe expression language: `tasks['check'].outputs.result == 'ok'`.
- **`withItems`** runs a task once for each item in a list (up to 100).
- **`retryStrategy`** retries a failed step, with Argo's meaning. Your retries are counted by the workflow, so an engine restart never uses them up.
- **`compensate`** names an undo step. When the run fails or is cancelled, the undo steps of the tasks that succeeded run in reverse order.
- **`onExit`** names a template that runs at the end, whether the run succeeded, failed or was cancelled.

Argo features that cannot run on this engine, such as `steps` templates, volumes, sidecars and artifacts, are **refused with a reason**, never silently dropped.

### Approvals

An approval step is decided by a `DurableApproval`. Two checks must both pass:

1. **Kubernetes lets you create it.** Anyone with `edit` or `admin` in the namespace may. So may the environment's **approver groups**: set `approverGroups` on the environment in your Project. In a prod environment with none set, the organisation's admins (`org-<org>-admin`) approve.
2. **The run accepts you.** You must be in one of the step's `approvers` groups, as they were when the run started. With `forbidSelfApproval: "true"`, the person who started the run may not approve it.

A refused approval is marked `Refused` with the reason, and changes nothing in the run.

> **Important:** In a durable workflow, **rejecting fails the approval step**, and so does no decision before `timeout` (default `72h`). The steps after it do not run, unless their `depends` asks for `approve.Failed`. This is different from Argo's approval step, where the decision is an output and the step succeeds either way. `forbidSelfApproval` is also off by default here, and on by default in Argo's.

### Steps run in your namespace

Every container, script and HTTP step is a Kubernetes `Job` in your namespace:

```diagram
ncc-wf-step-pod
```

- **A fixed identity.** Steps run as the ServiceAccount `adhar-durable-step`, with no API token. A workflow cannot pick another one.
- **Locked down.** Pods run as a non-root user (65532), cannot gain privileges and drop every Linux capability.
- **One Job per attempt.** If the interpreter restarts in the middle of a step, it finds the same Job instead of starting a second one.
- **What comes back.** A small helper, `adhar-step`, runs your command. When it ends, the helper reports the last 3 KiB of standard output as `result` and the declared output files as parameters. That report is all of a step that reaches the history.
- **Secrets stay out.** Pass a secret with `valueFrom.secretKeyRef`. Its value is hidden from every output. A literal value on a variable whose name looks like a secret, such as `API_TOKEN`, is refused.
- **Time limit.** A step stops after `activeDeadlineSeconds`, one hour by default.

### Tenancy

**Tenancy** is how the platform keeps teams apart. Each Kubernetes namespace your Project owns gets **two** Temporal namespaces:

```diagram
ncc-wf-tenancy
```

- **`<ns>.adhar`** holds durable workflow runs. Only the interpreter of that namespace may write there.
- **`<ns>`** is for your own services that run Temporal workflow code (see [Workflow code in your services](#workflow-code-in-your-services)).

Your Project creates a `TemporalNamespace` for its home namespace and each environment, once the `temporal` package is installed. You never write one: the platform refuses any other creator. People hold **read** access in Temporal only, and only on their own project's namespaces. Runs are kept for 72 hours in dev, 7 days in test and 30 days in prod after they end.

The interpreter of a namespace appears the first time the namespace holds a `DurableWorkflow` or a `DurableWorker`, and stays from then on.

### Delivery

In a **dev** namespace you may `kubectl apply` a `DurableWorkflow` yourself. In **test** and **prod**, a `DurableWorkflow` may come only from Git: commit it under your application's `deploy/` folder, and Argo CD applies it as it is promoted.

### Workflow code in your services

Some teams write workflows as code, with a Temporal SDK, inside a service. A **`DurableWorker`** connects such a service to the platform:

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: DurableWorker
metadata:
  name: orders-worker
  namespace: dev
spec:
  parameters:
    application: orders             # the adhar.io/application of the pods that run it
    taskQueue: orders               # default: the application's name
    workflowTypes:                  # what this service can run
      - name: OrderSaga
        signals: [{ name: cancel }]
```

- **Its own credential.** It gets a Keycloak client that may write to `<ns>` only, never to `<ns>.adhar`.
- **Connection settings.** It creates the ConfigMap `orders-worker-temporal` with the address, namespace, task queue, TLS and sign-in settings. Your Deployment reads it with `envFrom`.
- **A catalogue.** `workflowTypes` is the list of what the service runs. A `DurableRun` with `spec.workflow.type` may start only a declared type, and a `DurableWorkflow` can call one with a `workflow` task.

### The Console and the CLI

- **`adhar workflow lint -f FILE`** validates a `DurableWorkflow` exactly as the interpreter will, without a cluster. It exits `1` when it refuses.
- **The Console's designer** opens a `DurableWorkflow` read-only, with a note, and keeps its YAML exactly as written. The Runs, History and Catalog tabs show Argo runs only.
- **Everything else** is `kubectl` on the objects above. `kubectl get dwr` shows each run's definition, actor and phase.

## Packages

| Package | Profiles | What it provides |
|---|---|---|
| `application/argo-workflows` | On in production, off locally | Argo Workflows, the step catalogue, the platform tasks and the run archive |
| `application/temporal` | Off in both | The Temporal server, its database, the four `workflows.adhar.io` APIs, the admission policies and the roles |

Turn `temporal` on in the Console's Marketplace, or with `adhar stack enable temporal` and `adhar upgrade`. It needs `cnpg`, `crossplane`, `external-secrets`, `keycloak`, `cert-manager` and `kyverno`.

## What comes later

| Not built yet | Status |
|---|---|
| Durable runs, history, approvals and signals in the Console | `status:planned` |
| Drawing and test-running a `DurableWorkflow` on the designer's canvas | `status:planned` |
| `adhar workflow` commands that start, approve and act on durable runs | `status:planned` |
| Schedules for durable workflows (`spec.schedules` is kept but not run) | `status:planned` |
| The kit's Temporal module and a `springboot-temporal-worker` template | `status:planned` |
| Approving a step inside a code workflow | `status:planned` |
| Publishing a workflow from the designer to Git, and Argo schedule and trigger pages | `status:planned` |
| Game-day plans compiled into workflow templates | `status:planned` |

## Next steps

- **[Build a Durable Workflow](/docs/guides/build-a-workflow)** — write one, start it, approve it and watch it finish
- **[Workflow API reference](/docs/reference/workflow-api)** — every field, object, status and command
- **[Batch Jobs](/docs/core-concepts/batch)** — the long data jobs a workflow can start
