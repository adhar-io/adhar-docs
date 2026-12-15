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

> **Status:** `status:in-progress` — both engines run. Argo Workflows, its step catalogue and platform tasks, and durable workflows on Temporal through Kubernetes objects are in use. The newer parts are built and still being proven on running platforms: templates in Git, schedules and triggers, game-day plans, the durable commands of `adhar workflow`, durable runs in the Console, durable schedules, the kit's Temporal module and the worker template. [Status of each part](#status-of-each-part) lists them one by one. Both engines are on in the production profile and off locally.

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
| **What you write** | An Argo `WorkflowTemplate` | A `DurableWorkflow`, which uses the same DAG words as Argo, or workflow code in a service |
| **Where you manage it** | Console → **Platform → Batch & Workflows**, and `adhar workflow` | The same Console pages and `adhar workflow`. Every change to a run is a Kubernetes object |
| **Package** | `application/argo-workflows`: on in production, off locally | `application/temporal`: on in production, off locally |

### Which one to use

| Use **Argo Workflows** when | Use a **durable workflow** when |
|---|---|
| Every step is a container and the run ends the same day | A run must wait for a person, a signal or a timer for a long time |
| You run BatchJob runs in order, or a [game day](#game-days) | A failed run must undo the steps that already worked |
| You want to draw it in the Console's designer and test-run it | A run must survive the engine restarting in the middle |
| You need Kubernetes resource steps, artifacts or volumes | You write workflow code in a service, with a Temporal SDK |

The two engines can call each other. An Argo workflow starts a durable workflow with the `durable-run` step of the [catalogue](#the-step-catalogue). A durable workflow runs an Argo `WorkflowTemplate` as [one of its steps](#what-a-step-can-be).

## Argo Workflows

**Argo Workflows** is the platform's orchestration engine. *Orchestration* means running many steps in the right order. A workflow is a **DAG** (a directed acyclic graph): a set of steps where each one names the steps it waits for, and nothing loops back.

You save a workflow as a `WorkflowTemplate` in your namespace. Each run is a `Workflow` object made from it.

### Where it runs

- **Production profile:** on. **Local profile:** off; turn it on in the Console's Marketplace, or with `adhar stack enable argo-workflows` and `adhar upgrade`.
- **Your identity in a run.** When the engine is installed, every environment namespace and every project's home namespace gets a ServiceAccount called `adhar-workflow`. Steps run as it. It can read the namespace and start Workflows and Jobs there, and nothing in other namespaces. A workflow may not run as the platform's own accounts `adhar-resilience-gate`, `adhar-release` or `adhar-gameday`.
- **Who started it.** The platform records who submitted each run when it is created, and nobody can change it afterwards.
- **How many at once.** Each environment runs at most `workflowParallelism` workflows at a time: 3 in dev and test and 5 in prod by default. Set it on the Environment. The whole cluster runs at most 25.
- **How long.** A run stops after 6 hours unless its template sets another limit, of at most 24 hours.

### Where templates live

In a team's namespace, **a run must start a saved template**. A `Workflow` with its steps written inline is refused. So you save a `WorkflowTemplate`, then run it.

In **dev** you may `kubectl apply` a template, or test-run a draft from the Console's designer. In **test** and **prod**, templates and schedules come only from Git. There are three homes:

| Home | Where in Git | Where it lands |
|---|---|---|
| **App** | `deploy/base/workflows/*.yaml` in the application's repository, listed in that folder's `kustomization.yaml` | Each environment of the app, promoted with it dev → test → prod |
| **Project** | `automation/workflows/` in the project's repository | The project's home namespace, as soon as it is merged |
| **Platform** | The `argo-workflows` package | `adhar-system` |

`adhar workflow template publish` opens a pull request in the home, as you:

```bash
export ADHAR_GITEA_TOKEN=<a Gitea token that may write to the repository>
adhar workflow template publish -f release-check.yaml --home app:acme/shop
adhar workflow template history release-check --home app:acme/shop
adhar workflow template diff release-check --home app:acme/shop -n shop-dev   # Git against the cluster
```

Publishing removes everything the cluster added, adds the file to the home's `kustomization.yaml`, and does nothing when the template has not changed.

> **Example:** The `springboot-web-service` and `python-web-service` templates can ship an app workflow with your service. Tick **Database check workflow** (`withWorkflows`) and the repository gets `deploy/base/workflows/db-migration-check.yaml`: a read-only check that the service's PostgreSQL is reachable, has the tables you name and has no failed migration. Run it in any environment with `adhar workflow submit --from template/<app>-db-migration-check`.

A **draft** is a template the designer saves for a test run. It is named `<name>-draft-<you>`, lives only in dev namespaces and project homes, and is deleted seven days after its last save. What you want to keep, you publish.

### The step catalogue

The platform ships ready-made steps as `ClusterWorkflowTemplate`s. You call one with `templateRef` from any namespace:

| Template | Step | What it does |
|---|---|---|
| `adhar-steps` | `approval` | A person decides. Inputs: `question`, `approvers`, `timeout` (default `4h`) and `forbidSelfApproval` (default `"true"`). The decision is an output: the step succeeds either way, and no decision in time means `reject` |
| `adhar-steps` | `http-check` | Waits until a URL answers as expected |
| `adhar-steps` | `wait-healthy` | Waits until a Deployment, StatefulSet, Rollout or Job in your namespace is healthy |
| `adhar-steps` | `k6-load` | A short k6 load test against a URL, with its results as outputs |
| `adhar-steps` | `durable-run` | Starts a `DurableWorkflow` of the same namespace and waits for it to end. Needs the `temporal` package |
| `adhar-batch-steps` | `run` | Starts a [BatchJob](/docs/core-concepts/batch#running-from-a-workflow) run and waits for it, exactly like `adhar batch run --wait` |
| `adhar-gameday-steps` | `run-gameday` | Starts a [game-day](#game-days) plan and waits for its verdict, so a release can depend on it |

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

**Platform tasks.** The platform runs its own maintenance as Argo workflows: a cluster health report, a storage report, an image inventory, an orphaned-tenant report, an image scan sweep and Harbor clean-up, each on a daily or weekly schedule, plus an Argo CD refresh you start by hand.

### Schedules and triggers

A **schedule** is an Argo `CronWorkflow` in Git that runs a saved template on a cron:

```yaml
apiVersion: argoproj.io/v1alpha1
kind: CronWorkflow
metadata:
  name: nightly-release-check
spec:
  schedules: ["0 2 * * *"]            # a list of cron expressions
  timezone: Asia/Singapore
  concurrencyPolicy: Forbid           # never two runs at once
  workflowSpec:
    workflowTemplateRef: { name: release-check }
```

```bash
adhar workflow cron list
adhar workflow cron run-now nightly-release-check --wait   # one run now, with the schedule's own settings
adhar workflow cron suspend nightly-release-check          # and: resume
```

A **trigger** starts a template when something happens. It is an Argo `WorkflowEventBinding`. There are two kinds:

- **A webhook.** Anything that can send JSON with a bearer token starts the template. `adhar workflow trigger create-webhook` makes the trigger and a ServiceAccount for its sender, and `adhar workflow trigger token` prints the URL and the token.
- **A platform event.** `adhar workflow trigger subscribe` starts a template when the platform publishes an event about your project, such as a finished deployment. You only ever receive events about your own project. Events arrive at least once, so a template that must not run twice should check the event's id. This needs the event bus, which is on in the production profile.

```bash
adhar workflow trigger create-webhook on-push -n shop-dev --template integration-suite \
  --selector 'payload.ref == "refs/heads/main"' --param commit=payload.after
adhar workflow trigger subscribe smoke-on-prod -n shop \
  --event io.adhar.delivery.package.synced --subject shop/checkout-prod --template smoke-test
```

In prod namespaces triggers come from Git: add `--dry-run -o yaml` to print the objects to commit.

### Reusing results, locks and artifacts

- **Reuse a result.** A step with `memoize` reuses the output of an earlier run with the same key. Every environment and project home namespace has the cache it must name: the ConfigMap `adhar-workflow-memo`. `adhar workflow resubmit <run> --memoized` runs a failed workflow again and reuses every step that already succeeded.
- **Locks.** A `synchronization` semaphore or mutex keeps runs or steps from overlapping, and holds across engine restarts. A lock belongs to its own namespace: naming another namespace is refused.
- **Artifacts.** Every environment namespace has a default artifact store: a bucket in the platform's object store, private to your organisation. A step that declares `outputs.artifacts` uploads there with no set-up. Files are kept for 30 days.

### Game days

A **game day** is a planned chaos experiment with a hypothesis, such as "if one checkout pod dies, checkout keeps answering". The platform breaks something on purpose in one of your environments, watches while it runs, stops the moment it hurts more than planned, and writes a report.

You write a **plan**: a `GameDay` object (`platform.adhar.io/v1alpha1`) in your project's home namespace. It names the environment, what "healthy" means (`steadyState`), when to stop (`abortWhen`), and the `stages` of faults to inject. The platform checks the plan and compiles it into a `WorkflowTemplate` called `gameday-<plan>`. Each run is an Argo workflow made from it.

```bash
adhar gameday templates                                   # the plan templates and scenarios you can start from
adhar gameday plan new first-game-day checkout-basics --app checkout --env test > plan.yaml
adhar gameday plan apply -f plan.yaml -n shop             # the platform validates it
adhar gameday plan show checkout-basics -n shop           # validation, estimate and target
adhar gameday run checkout-basics -n shop --wait          # start it and wait for the verdict
```

While it runs, `adhar gameday status <run>` shows the stages, `adhar gameday approve <run>` answers a checkpoint, and `adhar gameday abort <run> --reason "…"` stops it. The Console shows the same under **Deliver → Chaos Engineering**.

- **A blocked plan cannot run.** A plan with an unknown scenario, a fault longer than 10 minutes, or an environment that is not your project's gets no template at all. `plan show` says why.
- **Before anything breaks**, the run checks that the environment is healthy, that no critical alert is firing, and that no other game day is using it. Two game days never overlap on one environment.
- **Checkpoints.** An `attended` plan (the default) pauses between stages and asks a person. No answer in time aborts the run.
- **To abort, stop; never terminate.** Stopping still runs the exit handler that removes the faults. `adhar workflow get` reminds you of this on a game-day run.
- **The safety lever** stops every game day everywhere: `adhar gameday safety engage --reason "…"`. Release it with `adhar gameday safety release`.
- **Production is off by default.** A prod plan runs only when the platform team allows production game days, an approver has approved that exact version of the plan, and the plan is attended with abort conditions.
- **Programs.** An `unattended` plan outside prod can carry `schedule.cron` and run on its own. It stops itself after three failed runs.
- **The report.** Each run ends with a verdict (Passed, Failed, Aborted or Error) and a score from 0 to 100. The last ten reports are kept in the environment's namespace, and the scorecard reads them.

Game days need the `litmus` and `argo-workflows` packages. Both are on in the production profile and off locally.

### In the Console

**Platform → Batch & Workflows → Workflows** has these pages:

| Page | What it shows |
|---|---|
| **Overview** | What is running, what needs you, and what just finished |
| **Catalog** | The templates you can run, with how they have been doing. Start a run from here |
| **Designer** | Build a workflow on a canvas, test-run it in a dev namespace and publish it to Git |
| **Runs** | Every run in your namespaces, live, as a graph of steps. Stop, retry, resubmit, approve and read logs here |
| **History** | Finished runs from the archive, for 60 days |
| **Schedules** | Every schedule of both engines, with its next runs. Suspend, resume or run one now |
| **Triggers** | Webhooks and platform-event subscriptions, and what they started lately |
| **Approvals** | Durable runs that wait for you. Shown when the `temporal` package is installed |
| **Engine** | The controller, the archive and the limits. For platform staff only |

On a platform that runs both engines, an **engine** filter switches the run pages between Argo runs and durable runs.

**The designer** is a drag-and-drop canvas. Drag a step from the palette (container, script, Kubernetes resource, HTTP call, approval, timer, sub-flow, catalogue template, BatchJob run or game-day plan), connect it, and fill in its fields in the inspector. The YAML panel beside it always shows the exact document. The canvas:

- snaps cards to alignment guides while you drag, and **Tidy** lays the whole graph out for you;
- moves cards smoothly, unless your system asks for reduced motion;
- works from the keyboard: `Tab` walks the steps in run order, `/` searches the palette, and `f` fits the graph;
- shows a minimap on large graphs, and draws only the cards in view;
- saves your unsaved work as a private draft and offers it back next time.

**Test run** saves the canvas as your draft in a dev namespace and starts it, as you. **Check only** runs the same checks without saving anything. **Publish** opens a pull request in the template's home in Git, as you.

The Argo Workflows UI itself is at `https://argo-workflows.<host>`, signed in through Keycloak. There it acts as your team in your own environment namespaces. The Console pages remain the main way in.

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

`retry`, `resubmit --memoized`, `approve`, `reject` and the archive commands go through the Console, as you. They use your platform sign-in, so run `adhar auth login` first. The other commands use your kubeconfig.

The full list of verbs is in the [reference](/docs/reference/workflow-api#command-line).

## Durable workflows on Temporal

**Temporal** is an open-source engine that records every step of a run in a **history**. If the engine or a worker restarts, the run picks up exactly where it was. That is what makes a run durable.

You do not write Temporal code to use it. You write a **`DurableWorkflow`**: a document that uses Argo's DAG words (`dag`, `tasks`, `depends`, `template`, `retryStrategy`). A platform program called the **interpreter** reads the document and runs it on Temporal. A run of such a document is called a **canvas** run, because the Console's designer can draw it. A run of workflow code in one of [your services](#workflow-code-in-your-services) is a **code** run.

### How a run works

People never talk to Temporal to change a run. Every action is a Kubernetes object that you create, and the interpreter carries it out. The Console and `adhar workflow` create these same objects for you, as you:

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
| `DurableApproval` (`dwa`) | `workflows.adhar.io/v1alpha1` | "I approve" or "I reject" a waiting approval | You, if you may approve |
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

Start it and decide it from the command line:

```bash
adhar workflow submit --from durable/order-review -n dev -p order=A-2002   # prints the run: temporal:dev/canvas/<id>
adhar workflow approve temporal:dev/canvas/<id> --node approve --comment "Looks right"
```

[Build a Durable Workflow](/docs/guides/build-a-workflow) walks through every step.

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
| **Code workflow** | a task with `workflow: { type: …, taskQueue: … }` | Starts a workflow type that one of your services runs, and waits for its result. `{{…}}` tokens inside the strings of its `input` are filled in for each run |
| **Argo template** | a task with `templateRef` naming one of your `WorkflowTemplate`s | Starts that template as one Argo workflow in your namespace and waits for it. Cancelling the run stops it. Needs Argo Workflows |

And around the steps:

- **`depends`** says when a task may start: `prepare`, `a && b`, `check.Failed`. A task whose `depends` can never come true is **Omitted**.
- **`when`** skips a task unless a condition is true. It is written in CEL, a small safe expression language: `tasks['check'].outputs.result == 'ok'`.
- **`withItems`** runs a task once for each item in a list (up to 100).
- **`retryStrategy`** retries a failed step, with Argo's meaning. Your retries are counted by the workflow, so an engine restart never uses them up.
- **`compensate`** names an undo step. When the run fails or is cancelled, the undo steps of the tasks that succeeded run in reverse order. Only a task that runs a template or an Argo template can have one.
- **`onExit`** names a template that runs at the end, whether the run succeeded, failed or was cancelled.

Argo features that cannot run on this engine, such as `steps` templates, volumes, sidecars and artifacts, are **refused with a reason**, never silently dropped.

### Approvals

An approval step is decided by a `DurableApproval`. Two checks must both pass:

1. **Kubernetes lets you create it.** Anyone with `edit` or `admin` in the namespace may. So may the environment's **approver groups**: set `approverGroups` on the environment in your Project. In a prod environment with none set, the organisation's admins (`org-<org>-admin`) approve.
2. **The run accepts you.** You must be in one of the step's `approvers` groups, as they were when the run started. With `forbidSelfApproval: "true"`, the person who started the run may not approve it.

A refused approval is marked `Refused` with the reason, and changes nothing in the run.

**Approving a code run.** Workflow code in a service can also wait for a person. It declares an **Update** (Temporal's word for a checked message to a running workflow), such as `approveOrder`, in its `DurableWorker`. A `DurableApproval` with `run.scope: code` and that Update's name as `node` is delivered to the workflow with who you are, your decision and your comment. The workflow's own code decides who may approve.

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

**Upgrades do not disturb a run.** Every run stays on the interpreter version it started on. After a platform upgrade, the old version keeps serving its own runs until the last one ends, and new runs start on the new one.

### Schedules

A `DurableWorkflow` can start itself on a schedule. Declare it in `spec.schedules`:

```yaml
spec:
  schedules:
    - name: nightly                      # the schedule is called adhar-<workflow>-nightly
      cron: ["0 2 * * 1-5"]              # or calendar: [{hour: "2"}], or interval: [{every: 6h}]
      timezone: Asia/Singapore           # default: UTC
      overlap: Skip                      # what to do when the last run is still going
      parameters: { order: nightly }     # the workflow parameters of every run
```

The namespace's interpreter keeps one Temporal schedule for each entry. It creates the schedule, updates it when the workflow changes, and deletes it when you remove the entry. `paused: true` pauses one.

```bash
adhar workflow cron list --engine temporal -n dev                  # schedules, with their next run
adhar workflow cron trigger adhar-order-review-nightly -n dev      # one run now, as you
```

### Delivery

In a **dev** namespace you may `kubectl apply` a `DurableWorkflow` yourself. In **test** and **prod**, a `DurableWorkflow` may come only from Git: commit it under your application's `deploy/base/workflows/` folder, and Argo CD applies it as it is promoted. `adhar workflow template publish -f order-review.yaml --home app:<org>/<repo>` opens that pull request for you, with the file named `order-review.durable.yaml`. See [Where templates live](#where-templates-live).

`adhar workflow durable convert -f FILE --to temporal` turns an Argo `WorkflowTemplate` into a `DurableWorkflow`, and `--to argo` goes back. Anything the other engine cannot run is reported, never dropped.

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
    mode: worker                    # or client: only starts, signals and queries workflows
    taskQueue: orders               # default: the application's name
    workflowTypes:                  # what this service can run
      - name: OrderSaga
        signals: [{ name: cancel }]
        updates: [{ name: approveOrder }]
```

- **Its own credential.** It gets a Keycloak client, `temporal-w-<ns>-<name>`, that may write to `<ns>` only, never to `<ns>.adhar`. Its secret is in the Secret `temporal-w-<name>`.
- **Sign-in without a secret.** It also gets a ServiceAccount, `temporal-w-<name>`. A pod that runs as it can sign in to Keycloak with its own short-lived Kubernetes token instead of the secret. The kit tries this first and falls back to the secret.
- **Connection settings.** It creates the ConfigMap `orders-worker-temporal` with the address, namespace, task queue, TLS and sign-in settings. Your Deployment reads it with `envFrom`.
- **Watching and reach.** It adds a metrics scrape (a `PodMonitor`), alerts for a worker that is down or failing its tasks, and a network policy that lets the pods reach Temporal and Keycloak.
- **A catalogue.** `workflowTypes` is the list of what the service runs. A `DurableRun` with `spec.workflow.type` may start only a declared type, its `input` must fit the declared schema, and a `DurableWorkflow` can call one with a `workflow` task.

**`mode: client`** is for a service that runs no workflows itself. It only starts, signals and queries the workflows another service runs. It gets the same credential and settings.

You rarely write any of this by hand:

- **The `springboot-temporal-worker` template** creates a worker service with its `DurableWorker`, a sample order workflow (retries, an approval Update, a cancel signal, timers and compensation), replay tests, and an optional `DurableWorkflow` that smoke-tests it.
- **The `springboot-web-service` template** has the option **Start durable workflows** (`withTemporal`). It adds a `mode: client` `DurableWorker` to an ordinary service.
- **[The kit's Temporal module](/adhar-kit/modules/temporal)**, `adhar-kit-temporal`, reads the connection settings, signs in on every call, reports readiness and shuts workers down cleanly.

A worker service deploys as an `Application` with the label `adhar.io/workload: durable-worker`. It serves no traffic, so it gets the `temporal-jvm` dashboard (workflow and activity outcomes, task slots, pollers and the JVM), and its delivery checks read the worker's metrics instead of a rollout.

### The Console and the CLI

`adhar workflow` works on durable runs with the same verbs as Argo runs. A durable run is named `temporal:<namespace>/<canvas|code>/<workflow id>`. A command given such a name, `--from durable/NAME` or `--engine temporal` talks to the durable engine.

```bash
adhar workflow durable list -n dev                                   # the DurableWorkflows, with their spec hash
adhar workflow submit --from durable/order-review -n dev --wait      # start a run and wait for it
adhar workflow list --engine temporal -n dev                         # durable runs, and what each waits for
adhar workflow get temporal:dev/canvas/order-review-1a2b3c4d         # one run
adhar workflow history temporal:dev/canvas/order-review-1a2b3c4d     # every recorded event
adhar workflow signal temporal:dev/canvas/order-review-1a2b3c4d paid -d '{"amount": 10}'   # a signal the workflow declares
adhar workflow cancel temporal:dev/canvas/order-review-1a2b3c4d --reason "Order was withdrawn"
adhar workflow requests list -n dev                                  # the request objects and what became of them
```

- **Changes are objects.** `submit`, `approve`, `reject`, `signal`, `cancel`, `terminate`, `reset` and `resubmit` create a `DurableRun`, `DurableApproval` or `DurableRunAction` with your kubeconfig, and fill in `spec.actor` and the `specHash` for you.
- **Reads go through the Console.** `list`, `get`, `watch`, `history`, `query`, `cron list` and `cron get` ask the Console, as you. They use your platform sign-in (`adhar auth login`). The CLI never holds a Temporal credential.
- **One namespace at a time.** Durable runs live in one namespace's Temporal namespaces, so there is no `-A`.

**The Console** shows durable runs beside Argo runs in **Platform → Batch & Workflows → Workflows**:

- **Runs and History** list durable runs. A run opens as a graph of its steps, with its history, timeline, inputs and outputs, logs and YAML. Cancel, signal, retry, terminate, reset and approve from there.
- **Approvals** lists the steps that wait for you.
- **Catalog** lists the namespace's `DurableWorkflow`s beside its Argo templates.
- **Designer** draws a `DurableWorkflow` on the canvas, with only the steps the durable engine can run, test-runs it as a draft in dev, and converts a workflow between the two engines.
- **Schedules** shows durable schedules beside Argo ones.
- **Develop → Workers** shows your `DurableWorker`s.

`kubectl` still works on every object. `kubectl get dwr` shows each run's definition, actor and phase.

## Packages

| Package | Profiles | What it provides |
|---|---|---|
| `application/argo-workflows` | On in production, off locally | Argo Workflows, the step catalogue, the platform tasks and the run archive |
| `application/argo-workflows-triggers` | On in production, off locally | The relay that brings platform events to your triggers. Needs the event bus |
| `application/temporal` | On in production, off locally | The Temporal server, its database, the four `workflows.adhar.io` APIs, the admission policies and the roles |
| `application/litmus` | On in production, off locally | The chaos faults that game days inject, and the game-day catalogue |

Turn one on locally in the Console's Marketplace, or with `adhar stack enable <package>` and `adhar upgrade`. `temporal` needs `cnpg`, `crossplane`, `external-secrets`, `keycloak`, `cert-manager` and `kyverno`. In the production profile each Temporal server service runs two copies.

## Status of each part

| Part | Status |
|---|---|
| Argo Workflows, the step catalogue, the platform tasks and the run archive | `status:complete` |
| Durable workflows through `DurableRun`, `DurableApproval` and `DurableRunAction` objects: container, script and HTTP steps, timers, approvals, exit handlers and tenancy | `status:complete` |
| `adhar workflow` for Argo runs, and the Console's Workflows pages and designer | `status:in-progress` |
| Templates in Git: the app and project homes, `adhar workflow template publish`, and publishing from the designer | `status:in-progress` |
| Argo schedule and trigger commands and pages | `status:in-progress` |
| Reusing results, locks and team artifact stores | `status:in-progress` |
| Game-day plans (`GameDay`), `adhar gameday`, the safety lever and reports | `status:in-progress` |
| `adhar workflow` commands that start, approve and act on durable runs | `status:in-progress` |
| Durable runs, history, approvals and signals in the Console | `status:in-progress` |
| Drawing and test-running a `DurableWorkflow` on the designer's canvas, and converting between engines | `status:in-progress` |
| Schedules for durable workflows (`spec.schedules`) | `status:in-progress` |
| Calling Argo from a durable workflow, and the `durable-run` step | `status:in-progress` |
| Approving a step inside a code workflow | `status:in-progress` |
| The kit's Temporal module, the `springboot-temporal-worker` template and the `withTemporal` option | `status:in-progress` |
| Keeping each run on the interpreter version it started on, across upgrades | `status:in-progress` |
| Interpreters that sleep while a namespace has nothing to run | `status:in-progress` |

## Next steps

- **[Build a Durable Workflow](/docs/guides/build-a-workflow)** — write one, start it, approve it and watch it finish
- **[The kit's Temporal module](/adhar-kit/modules/temporal)** — workflow code in a Spring Boot service
- **[Workflow API reference](/docs/reference/workflow-api)** — every field, object, status and command
- **[Batch Jobs](/docs/core-concepts/batch)** — the long data jobs a workflow can start
