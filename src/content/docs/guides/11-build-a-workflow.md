---
title: "Build a Durable Workflow"
section: "Guides"
order: 11
path: "/docs/guides/build-a-workflow"
---

# Build a Durable Workflow

A **durable workflow** is a list of steps that can stop and wait, for a person or a timer, and still carry on correctly after the platform restarts. In this guide you build a small one, start it, approve it and watch it finish. Everything you do is a Kubernetes object written in YAML, so each action is checked, recorded and easy to review. The guide writes each object by hand, so you see what it holds, and then shows the `adhar workflow` command that creates the same object for you.

The guide uses the default project `adhar` and its `dev` namespace on a local platform. For the model behind each step, see [Workflows](/docs/core-concepts/workflows). For every field, see the [Workflow API reference](/docs/reference/workflow-api).

> **Status:** `status:in-progress` — durable workflows run end to end from YAML objects, as shown here. The `adhar workflow` commands and the Console pages for durable runs are built and still being proven on running platforms. The `temporal` package is on in the production profile and off locally.

## What you'll build

A workflow called `order-review`. It makes a ticket for an order, waits until somebody approves, then ships the order. A last step always runs at the end, whatever happened:

```diagram
ngb-wf-order-review
```

You drive it with Kubernetes objects. Each one is a request that the platform checks and then carries out:

```diagram
ngb-wf-request-loop
```

## Prerequisites

- **A running platform** from the [Quick Start](/docs/getting-started/quick-start). Check: `adhar get status` shows the platform Ready.
- **`kubectl` signed in as you**, through Keycloak: run `adhar auth login`, then check with `adhar auth whoami`. The platform records who starts and approves each run, so a shared admin certificate is not enough.
- **Your groups.** Approving needs one of the approver groups you name in Step 2. On the default project, the team group is `ws-team-adhar.platform`; platform admins are in `platform-admin`.
- **The `adhar` CLI** on your machine, for `adhar workflow lint` and the other `adhar workflow` commands.

## Step 1 — Turn on the durable engine

The `temporal` package is on in the production profile and off locally. On a local platform, turn it on in the Console's **Marketplace**, or from the CLI:

```bash
adhar stack enable temporal     # flips the switch in the platform stack
adhar upgrade                   # rolls it out
```

It needs `cnpg`, `external-secrets`, `keycloak`, `cert-manager` and `kyverno`, which are on in both profiles, and the Crossplane control plane, which every platform runs.

Once it is running, your Project gives each of its namespaces a `TemporalNamespace`. You never write these; the platform does.

**Check:**

```bash
adhar stack status temporal                                        # Synced and Healthy
kubectl get crd durableworkflows.workflows.adhar.io                # the API exists
kubectl -n adhar-system get temporalnamespaces adhar-temporal-dev  # PROVISIONED true
```

`adhar-temporal-dev` is the Temporal side of the `dev` namespace. It creates two Temporal namespaces: `dev` for services with their own workflow code, and `dev.adhar` for the runs in this guide.

## Step 2 — Write the workflow

Save this as `order-review.yaml`:

```yaml
apiVersion: workflows.adhar.io/v1alpha1
kind: DurableWorkflow
metadata:
  name: order-review
  namespace: dev
spec:
  contract: 1                     # the document format
  entrypoint: main                # the template a run starts with
  onExit: say-done                # always runs at the end
  arguments:
    parameters:
      - name: order               # a run may set it; otherwise A-1001
        default: A-1001
  templates:
    - name: main
      dag:
        tasks:
          - name: prepare
            template: prepare
          - name: approve
            depends: prepare      # starts after prepare succeeds
            templateRef: { name: adhar-steps, template: approval, clusterScope: true }
            arguments:
              parameters:
                - { name: approvers, value: "ws-team-adhar.platform,platform-admin" }
                - { name: timeout, value: 24h }
          - name: ship
            depends: approve      # starts only if the approval says yes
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
          - name: ticket          # read from the file the step wrote
            valueFrom: { path: /tmp/ticket }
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
    - name: say-done
      script:
        image: docker.io/library/busybox:1.37.0
        source: |
          echo "order-review has finished"
        resources:
          requests: { cpu: 10m, memory: 16Mi }
          limits: { memory: 32Mi }
```

What each part does:

- **`main`** is a **DAG**: a set of tasks, where `depends` says which task waits for which.
- **`prepare`** runs a container. It writes `T-A-1001` to a file, and `outputs` turns that file into the parameter `ticket`.
- **`approve`** waits for a person in `ws-team-adhar.platform` or `platform-admin`. If nobody decides within `24h`, the step fails.
- **`ship`** gets the ticket as an input. A script reads its inputs as environment variables, so `ticket` becomes `$PARAM_TICKET`.
- **`say-done`** is the exit handler. It runs whether the run succeeded, failed or was cancelled.
- **`resources.requests`** is required on every container and script step.

Now check it with the interpreter's own rules, on your machine:

```terminal
$ adhar workflow lint -f order-review.yaml
4 activities, ~59 history events at most, spec-hash sha256:eb6a262dc9a87db9f3b464ae0f91cebac125cd9853f6cc4b5035176c73ded64f
```

- **`4 activities`** is the number of steps that do work: three Jobs and one approval read.
- **`~59 history events at most`** is the most the run could record, with every retry used. The limit is 8,000.
- **`spec-hash`** is a fingerprint of the workflow. You need it in Step 4. If you changed anything in the file, your hash is different: use yours.

If something is wrong, `lint` prints one `error` line per problem, with where it is, and exits `1`.

## Step 3 — Save it in dev

```bash
kubectl apply -f order-review.yaml
```

In a dev namespace you may apply a `DurableWorkflow` yourself. In test and prod it must come from Git: commit it under your application's `deploy/base/workflows/` folder instead. `adhar workflow template publish -f order-review.yaml --home app:<org>/<repo>` opens that pull request for you.

The first `DurableWorkflow` in a namespace also brings up that namespace's **interpreter**, the program that runs durable workflows. It runs in `adhar-system`, and stays from then on.

**Check:**

```bash
kubectl -n dev get durableworkflows                                # order-review, CONTRACT 1
kubectl -n adhar-system get temporalnamespaces adhar-temporal-dev  # INTERPRETER true
adhar workflow durable list -n dev                                 # order-review, with its spec hash
```

## Step 4 — Start a run

A run starts when you create a `DurableRun`. It must say who you are, exactly as the API server knows you. Read that first:

```bash
kubectl auth whoami -o yaml
```

Copy `status.userInfo.username`, and **every** group in `status.userInfo.groups`, into `spec.actor`. Save this as `run.yaml`:

```yaml
apiVersion: workflows.adhar.io/v1alpha1
kind: DurableRun
metadata:
  name: order-review-1
  namespace: dev
spec:
  actor:                                   # exactly what kubectl auth whoami printed
    username: "oidc:alice"
    groups:
      - "oidc:ws-team-adhar.platform"
      - "system:authenticated"
  definition:
    name: order-review
    specHash: "sha256:eb6a262dc9a87db9f3b464ae0f91cebac125cd9853f6cc4b5035176c73ded64f"   # from lint
  parameters:
    order: A-2002                          # overrides the default
```

The names above are examples: use your own. Then:

```bash
kubectl create -f run.yaml
```

What happens next:

1. **Kyverno checks the actor.** If `username` or the set of `groups` is not exactly you, the API server refuses the object. Nothing is created.
2. **The interpreter starts the run** and sets `status.phase` to `Accepted`, with the run's `workflowId`.
3. **The start step checks the workflow.** It compares the `specHash` with the saved workflow, validates it, and freezes a copy for this run. Editing `order-review` from now on does not change this run.

**Check:**

```bash
kubectl -n dev get durableruns -o wide     # PHASE Accepted, and the WORKFLOW ID
```

The workflow ID is `order-review-` followed by eight characters. You need it in Step 6.

> **Tip:** One command does all of Step 4. It reads who you are from the API server, computes the `specHash` of the saved workflow, and creates the `DurableRun`:
>
> ```bash
> adhar workflow submit --from durable/order-review -n dev -p order=A-2002
> ```
>
> It prints the run's name, `temporal:dev/canvas/order-review-<8 characters>`. The other `adhar workflow` commands take that name. Add `--wait` to wait for the run to end: the exit code is `0` when it succeeded, `1` when it failed and `4` when it was cancelled or terminated.

## Step 5 — Watch it run

Each container and script step is a Kubernetes `Job` in `dev`, made by the interpreter:

```bash
kubectl -n dev get jobs -l app.kubernetes.io/managed-by=adhar-interpreter
kubectl -n dev logs job/<job-name>         # prints "prepared"
```

Each Job is named `d-` and ten characters. Its annotation `adhar.io/durable-node-path` says which step it is, such as `main/prepare`.

After `prepare`, the run waits at `approve`. No pod runs while it waits, so a run can wait for days at no cost.

To follow the run itself:

```bash
kubectl -n dev get durablerun order-review-1 -w
```

`adhar workflow requests list -n dev` lists every request object in the namespace with its phase. The commands that read the run from Temporal go through the Console, so sign in first with `adhar auth login`:

```bash
adhar workflow get temporal:dev/canvas/order-review-1a2b3c4d       # the run, and what it waits for
adhar workflow history temporal:dev/canvas/order-review-1a2b3c4d   # every recorded event
```

## Step 6 — Approve it

An approval is one more object. It names the run, the step, and your decision. Save this as `approve.yaml`, with the workflow ID from Step 4:

```yaml
apiVersion: workflows.adhar.io/v1alpha1
kind: DurableApproval
metadata:
  name: order-review-1-approve
  namespace: dev
spec:
  actor:                                   # you, as in Step 4
    username: "oidc:alice"
    groups:
      - "oidc:ws-team-adhar.platform"
      - "system:authenticated"
  run:
    workflowId: order-review-1a2b3c4d      # status.workflowId of your DurableRun
  node: approve                            # the task that is waiting
  decision: approve                        # or reject
  comment: Looks right
```

```bash
kubectl create -f approve.yaml
```

The interpreter checks that you are in one of the step's `approvers` groups, then records the decision.

The same from the CLI, which fills in `spec.actor` for you:

```bash
adhar workflow approve temporal:dev/canvas/order-review-1a2b3c4d --node approve --comment "Looks right"
```

`adhar workflow reject` takes the same arguments.

**Check:**

```bash
kubectl -n dev get durableapprovals         # PHASE Accepted
```

`status.message` says `decision recorded on node main/approve`. If the approval is `Refused`, `status.message` says why, for example that you are in none of the approver groups. A refused approval changes nothing, so you can fix it and create a new one.

> **Note:** To try a rejection, start a second run and create an approval with `decision: reject`. The `approve` step fails, `ship` never starts, `say-done` still runs, and the run ends `Failed`.

## Step 7 — See it finish

`ship` runs next, then `say-done`.

**Check:**

```bash
kubectl -n dev get durablerun order-review-1 -o jsonpath='{.status.phase} {.status.reason}{"\n"}'
```

It prints `Done Succeeded`. The logs of the `ship` Job say `shipping T-A-2002`: the ticket came from `prepare`, through the approval, to `ship`.

## Step 8 — Cancel a run

To stop a run, create a `DurableRunAction`. Start a third run, then:

```yaml
apiVersion: workflows.adhar.io/v1alpha1
kind: DurableRunAction
metadata:
  name: order-review-3-cancel
  namespace: dev
spec:
  actor:
    username: "oidc:alice"
    groups:
      - "oidc:ws-team-adhar.platform"
      - "system:authenticated"
  run:
    workflowId: order-review-5e6f7a8b      # the run to cancel
  action: cancel                           # signal, cancel, terminate or reset
  reason: Order was withdrawn
```

`cancel` stops the run, deletes the step's Job if one is running, and still runs `say-done`. The `DurableRun` ends `Done` with reason `Cancelled`. `terminate` ends the run at once and runs nothing more; in a prod namespace only platform staff and the organisation's admins may terminate or reset.

The same from the CLI:

```bash
adhar workflow cancel temporal:dev/canvas/order-review-5e6f7a8b --reason "Order was withdrawn"
```

`adhar workflow terminate <run> --yes` and `adhar workflow reset <run> --to first` create the other actions.

## In the Console

**Platform → Batch & Workflows → Workflows** shows durable runs beside Argo runs once the `temporal` package is installed:

- **Runs** lists the run. Open it to see its steps as a graph, its history and its logs, and to cancel it.
- **Approvals** lists the `approve` step while it waits for you. Approving there creates the same `DurableApproval`, as you.
- **Designer** opens `order-review` on the canvas, and can test-run a changed copy as a draft in dev.

These pages are `status:in-progress`.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `kubectl create` says `spec.actor.username must be the caller` | The actor is not exactly you | Copy `username` from `kubectl auth whoami -o yaml` |
| `kubectl create` says `spec.actor.groups must be exactly the caller's groups` | A group is missing or extra | Copy every group, including `system:authenticated` |
| `kubectl create` is forbidden | You may not create that kind in this namespace | Starting needs `edit` or `admin` there. Approving needs that, or an approver group of the environment |
| `kubectl create` fails because Kyverno cannot be reached | The request policies fail closed | Wait for Kyverno, or ask a platform admin |
| The `DurableRun` has no status | The interpreter is not running yet | `kubectl -n adhar-system get temporalnamespaces` should show `INTERPRETER true` |
| `adhar workflow submit` says the request was created but the interpreter has not acted on it yet | The same: the interpreter is not running yet, or is busy | `adhar workflow requests list -n dev --pending` shows it until it is picked up |
| `adhar workflow get` or `history` asks for a platform sign-in | Reads go through the Console, as you | `adhar auth login` |
| The run ends `Done Failed` at once, with `the definition changed` | The workflow changed after you read its hash | Run `adhar workflow lint` again and use the new `specHash` |
| The run ends `Done Failed` with `is not valid` | The workflow breaks a rule | `adhar workflow lint -f order-review.yaml` lists every problem |
| The approval is `Refused`: `in none of this approval's approver groups` | You are not in an `approvers` group | Ask someone in one of them, or change `approvers` and start a new run |
| The approval is `Refused`: `node "…" is not waiting for an approval` | The run has not reached the step yet, or it was already decided | Check the run, then create a new approval |
| A step's Job never starts | The namespace's quota is full, or the image is not allowed | `kubectl -n dev describe resourcequota`; use a pinned image from an allowed registry |

## Clean up

```bash
kubectl -n dev delete durableworkflow order-review
```

Settled `DurableRun`, `DurableApproval` and `DurableRunAction` objects are deleted by the platform a week after they settle. Finished runs leave Temporal after 72 hours in dev.

## Next steps

- **[Workflows](/docs/core-concepts/workflows)** — both engines, approvals, schedules, tenancy and the status of each part
- **[Workflow API reference](/docs/reference/workflow-api)** — signals, timers, retries, compensation, sub-flows and every field
- **[Batch Jobs](/docs/core-concepts/batch)** — long data jobs, which Argo Workflows can start
