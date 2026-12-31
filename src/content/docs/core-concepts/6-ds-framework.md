---
title: "The 6 D's Framework"
section: "Core Concepts"
order: 3
path: "/docs/core-concepts/ds-framework"
---

# The 6 D's Framework

The 6 D's are the six stages of building and running software: **Define, Design, Develop, Deliver, Discover, Decide**. Each stage has an owner, a result it hands to the next stage, and platform tools that help. Use this page to find which part of Adhar helps at each stage, and what "done" means there.

## How it works

The stages form a loop, not a line: what you learn in Decide feeds the next Define.

```diagram
cc-lifecycle-loop
```

The framework does two jobs:

- **It sorts the catalogue.** Adhar has over a hundred packages. "Which do I need?" is hard to answer from a list of tools, and easy from a list of goals. Every package serves at least one D, so a D with no packages is a gap in the platform.
- **It names the handoffs.** Most delivery trouble happens between two stages: a design nobody wrote down, a deployment nobody can trace to a commit, a dashboard nobody reads. In Adhar, **every handoff is a file in Git that someone can review**, not a document or a conversation.

```diagram
cc-handoff-artifacts
```

## At a glance

| Stage | The question it answers | Usually owned by | What it produces |
|---|---|---|---|
| **Define** | What are we building, and who owns it? | Product owner and tech lead | Catalogue entry, `Project`, API contract |
| **Design** | How will it be built, and within which limits? | Architects with platform engineering | XRDs, Compositions, Kyverno policies, quotas |
| **Develop** | Does the code work on the real platform? | The application team | Source, tests and a preview environment |
| **Deliver** | How does a commit reach production safely? | Shared: the team owns the commit, the platform owns the path | Signed image, Argo CD Application, promotion |
| **Discover** | What is it really doing in production? | The on-call team, with SRE | Metrics, logs, traces, cost, scorecards |
| **Decide** | What should we do next, and why? | Engineering and product leaders | Budgets, roadmap changes, new Define inputs |

## The six phases

### 1. Define — what are we building, and who owns it

Define settles scope and ownership before any code exists. That means service boundaries, the data model, API contracts, and needs such as speed, uptime and where data may live. These later limit Design.

In Adhar, Define is not a document. Ownership belongs to a **project**, and a project is a real object:

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Project
metadata:
  name: payments-api
  namespace: team-payments
spec:
  crossplane:
    compositionSelector:
      matchLabels:
        provider: local             # picks the project-local Composition
  parameters:
    organisation: acme
    team: payments
    name: payments-api
    description: Payment capture and settlement service
    tier: dev                       # dev | test | prod
    cpuQuota: "4"                   # becomes each namespace's ResourceQuota (default: 16)
    memoryQuota: 8Gi
    podQuota: 30
    createRepository: true          # make a Gitea repo for the project
```

Two things must exist first:

- **The namespace the request lives in.** Nothing creates `team-payments` for you. Create it, or put a `Namespace` object at the top of `project.yaml`.
- **Its owners.** The `Organisation` `acme` and the `Team` `payments` must exist in `adhar-system`. Until they do, the project reports `TenancyReady=False` and waits. The Console creates both when an organisation signs up; [Onboard a Team](/docs/guides/onboard-a-team) walks through it.

Apply the file, then check the request and the guardrails it made:

```bash
kubectl create namespace team-payments
kubectl apply -f project.yaml
kubectl get projects.platform.adhar.io -n team-payments       # READY True
kubectl get resourcequota,limitrange,networkpolicy -A | grep payments-api
```

`adhar project create` makes the same object, but always in `adhar-system`, so look there if you used the CLI. Kargo also has a kind called `Project`; use the full name `projects.platform.adhar.io`.

A `Project` creates:

- a home namespace named after the project (`payments-api`), plus one per environment (by default `payments-api-dev`, `payments-api-test` and `payments-api-prod`)
- guardrails on each: a ResourceQuota, a LimitRange and a NetworkPolicy that blocks incoming traffic by default
- RBAC that gives the team's Keycloak group (`ws-team-<organisation>.<team>`) `admin` in those namespaces (`view` in prod), and gives the organisation's admin group `org-<organisation>-admin` `admin`
- an Argo CD AppProject and a Kargo project for promotion
- a Gitea repository, when `createRepository` is true

**What Adhar provides:**

- the Adhar Console software catalogue (Backstage), to find services and their owners
- the `Organisation → Team → Project → Application` hierarchy behind `adhar project create`
- golden-path templates (`adhar application templates`), so "what shape of service is this?" becomes a pick from a short list
- OpenMetadata, a catalogue of data assets and where their data comes from

**Done when** the service has an owner, namespaces with limits, a repository and a catalogue entry.

### 2. Design — how it will be built, and within which limits

Design turns needs into a plan you can build: the parts, the security model, where things run, how releases are promoted, and how services connect.

Adhar turns **design rules into code**. Instead of a review that a service passes or fails, the platform enforces the decision:

- A self-service infrastructure contract is a Crossplane **XRD** (an API definition). Each way of fulfilling it is a **Composition**. The control plane ships more than 40 XRDs (`kubectl get xrd` lists them on your cluster). See [Control Plane](/docs/core-concepts/control-plane).
- An architecture rule is a **Kyverno** policy. Policies use Kyverno's CEL types, such as `ValidatingPolicy`. In the production profile, `adhar-kyverno-policies` holds the baseline (the Pod Security Standards Baseline rules, in Audit mode). `adhar-policy-packs` holds more packs you can turn on, and is off by default. When an Enforce-mode policy rejects a workload, the message names the policy.
- A limit between teams is a quota. `adhar-tenant-quotas` (production profile) caps a team's total across its projects. Each limit is keyed `<organisation>.<team>`, such as `acme.payments`.

A rule written this way is a normal manifest. The `CompliancePolicy` API lets you request Kyverno rules, in audit or enforce mode, the same way you request a database. Its default Composition is `compliancepolicy-local`, and `examples/compliance-policy.yaml` in the platform repo is a working request. Look at the API before you write one:

```bash
kubectl explain compliancepolicies.platform.adhar.io.spec.parameters   # the fields you can set
kubectl get compositions -l feature=compliance --show-labels          # the engines behind it
```

**Done when** every check a reviewer would do by hand is a Composition, a policy or a quota.

### 3. Develop — does the code work on the real platform

Develop is the inner loop: create, change, test, repeat. The problem is the gap between a laptop and the place the code will really run.

`adhar dev` closes that gap by running the inner loop on the cluster:

1. It creates a dev namespace for each developer.
2. It runs your working copy there.
3. It syncs again on every save. There is no image build, registry push or commit in the loop.

Your code runs next to the platform's own Postgres, Kafka, object store and sign-in, with the same service names, network policies and admission rules as production.

```bash
adhar dev api --port 8080      # run your working copy on the cluster, synced on save
adhar push api --git-url https://github.com/acme/api   # deploys library/api:latest; app-ci builds it (see First Service)
```

**What Adhar provides:**

- `adhar dev` and `adhar push`
- Coder for hosted development environments
- the Adhar Kit Java modules and `adhar-libraries` pipelines, which publish shared Maven and npm packages to Nexus
- short-lived preview environments, with quotas and limits added by Kyverno (`adhar-preview-environments`, on in production and off locally)
- k6 for load tests written as Kubernetes resources

**Done when** a pull request exists and the change has run against real platform services.

### 4. Deliver — how a commit reaches production, safely

Deliver is the outer loop, and the stage Adhar automates most: build, scan, sign, store, admit, deploy, promote.

```diagram
cc-deliver-chain
```

Deployment is a file, not a command. `adhar application deploy --repo …` and the Console's create wizard both make the same `Application` object (`platform.adhar.io/v1alpha1`).

An application is deployed to every environment of its `Project`. With the default Composition, `application-multienv`, the project's Kargo stages promote each new piece of **freight** (a versioned bundle of build outputs) into `dev` and `test` automatically. Promotion into `prod` is manual:

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Application
metadata:
  name: payments-api
  namespace: team-payments
spec:
  crossplane:
    compositionSelector:
      matchLabels:
        provider: local
  parameters:
    project: default                # the Project it belongs to; default is the platform project, adhar
    source:                         # where the deploy manifests live
      repoURL: https://gitea.cloud.adhar.io/adhar/payments-api.git
      path: deploy
      targetRevision: main
    destination:
      namespace: team-payments
    # Environments come from the Project, not from this object.
    # provider: local selects application-local-argocd: one Argo CD
    # Application, no Kargo. Omit the selector to get the default,
    # application-multienv, which wires in Kargo promotion.
```

A promotion is also an object: a `Release` moves one piece of freight into one environment. So a list of commits and `Release` objects answers "what is in production, and how did it get there?"

> **Note:** Nothing is deployed by hand. Argo CD self-heals, so it reverts a change made directly on the cluster.

**Done when** you can rebuild production from Git alone, and a rollback is a revert.

### 5. Discover — what it is really doing in production

Discover is watching: metrics, logs, traces, profiles, network flows and cost, plus alerts that tell someone to act. Adhar collects all of it automatically. Once a package is on, Grafana sees it, with no extra setup per service.

**What Adhar provides:**

- kube-prometheus and Mimir for metrics
- Loki for logs
- Tempo for traces (OTLP)
- Alloy, the collector that finds pods, nodes and services
- Faro for monitoring real users' browsers
- Hubble for live network flows
- OpenCost for spend per namespace and per workload
- Grafana OnCall for routing alerts
- `adhar-scorecards`, which scores every service 0–100 from signals in the cluster
- Litmus, for chaos experiments that cause failures on purpose

**Done when** you can answer "is it healthy, how fast is it, what does it cost, and who gets paged?" without adding instrumentation.

### 6. Decide — what to do next, and why

Decide closes the loop. It turns what Discover found into commitments: what to invest in, what to retire, what a team may spend, and which needs go back into Define.

**What Adhar provides:**

- Metabase for reports over the platform's databases
- PostHog for product analytics
- `adhar-cost-governance`, which turns OpenCost metrics into budgets with alerts at 80% and 100%. `adhar cost` reads these budgets, so the spend reports sent to teams (showback) and the alerts use the same number.
- `adhar compliance export`, which writes your control status as Markdown or JSON evidence
- the scorecard summary, a view of production readiness across all services
- the lakehouse stack (Trino, MLflow, OpenMetadata), when decisions need more than dashboards

**Done when** a decision has changed a budget, a roadmap item or a requirement, and the team that will build it can see that change.

## Each phase, mapped to the platform

| Stage | Adhar capabilities | Packages and commands |
|---|---|---|
| **Define** | Catalogue, ownership, tenancy, golden paths | `adhar-console`, `Project`, `open-metadata`, `adhar project create`, `adhar application templates` |
| **Design** | Self-service contracts, policy, quotas | `crossplane` (XRDs + Compositions), `kyverno`, `adhar-kyverno-policies`, `adhar-policy-packs`, `adhar-tenant-quotas`, `keycloak` |
| **Develop** | Inner loop, hosted IDEs, previews, shared libraries | `adhar dev`, `adhar push`, `coder`, `adhar-libraries`, `nexus`, `adhar-preview-environments`, `k6` |
| **Deliver** | Build, sign, admit, deploy, promote | `tekton`, `buildpack`, `adhar-supply-chain` (signs with the cosign tool; the separate `cosign` package is retired), `harbor`, `adhar-supply-chain-policies`, Argo CD, `argo-rollout`, `kargo`, `argo-events`, `keda` |
| **Discover** | Metrics, logs, traces, flows, cost, readiness | `kube-prometheus`, `mimir`, `loki`, `tempo`, `alloy`, `faro`, `hubble`, `opencost`, `oncall`, `adhar-scorecards`, `headlamp`, `litmus` |
| **Decide** | Reports, product analytics, budgets, evidence | `metabase`, `posthog`, `adhar-cost-governance`, `adhar cost`, `adhar compliance export`, `trino`, `mlflow` |

Not every package is on in every profile. See [Platform Services](/docs/core-concepts/platform-services#enabled-by-default-and-opt-in) for what the local and production profiles turn on, and how to turn on the rest.

## Common pitfalls

| Symptom | Cause | Fix |
|---|---|---|
| The same design decision is argued again in every review | The rule lives in a document, not in the platform | Write it as a Composition, a Kyverno policy or a quota |
| Deployments nobody can trace to a change | Someone changed the cluster directly | Revert it (Argo CD already has), then make the change in Git |
| Dashboards exist but no decision ever comes from them | Discover produces signals, but no Decide step uses them | Attach a budget, a scorecard threshold or a review to the signal |
| `no matches for kind "CompositeProject"` | The `Composite*` kinds were renamed and have no aliases | Use `kind: Project` (likewise `Application`, `Database`) |
| A service reaches production with no owner | Define was skipped: the namespace existed before the project | Create the `Project`; the namespaces, quotas and repository follow |

## Next steps

- [Architecture](/docs/core-concepts/architecture) — the layers and bootstrap behind the framework
- [Your First Service](/docs/getting-started/first-service) — Develop and Deliver, end to end
- [Platform Services](/docs/core-concepts/platform-services) — the catalogue behind every stage
- [Observability](/docs/operations/observability) — the Discover stage in depth
