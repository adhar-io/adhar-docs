---
title: "Golden Paths"
section: "Platform Engineering"
order: 3
path: "/docs/platform-engineering/golden-paths"
---

# Golden Paths

A *golden path* is **the supported, fastest way to do a task your teams do again and again**: start a new service, add a database, get a change to production. It is a recommended route, not a rule. Other routes stay allowed, but this is the one the platform team built, watches and promises to keep working.

Think of a marked trail in a park. You can walk anywhere you like. But the marked trail is cleared, signposted and looked after, so most people take it.

This page explains what makes a golden path more than a template, and shows the paths Adhar ships.

## How it works

```diagram
gd-golden-path-escape-hatch
```

Three words define it:

| Word | What it means | What goes wrong without it |
|---|---|---|
| **Supported** | Someone owns the path, answers questions, fixes it and upgrades it | A template that goes stale after the first day |
| **Opinionated** | It picks one database, one build system, one way to deploy. Its value is the choices it removes | A framework with a setting for every decision |
| **Fastest** | It gets the same result quicker than doing it yourself | Teams go around it, and they are right to |

The deal: you get fewer choices, and someone else handles the wiring. Ten teams stop solving login, ingress, CI, secrets and dashboards in ten slightly different ways.

The golden path is the route a team picks. The [paved road](/docs/platform-engineering/paved-road) is the pipeline every route runs on, with its safety checks.

## A path is more than a template

A *scaffolder* creates a new project from a template. That is the cheapest part of a service's life. A path also covers everything that comes after.

| | First deploy | First incident | Months later |
|---|---|---|---|
| **With a path** | A running service with a URL, a pipeline and a dashboard | Alerts already exist; rollback works | A security fix in a dependency arrives from the platform; the base image is updated underneath |
| **With only a template** | The same, plus whatever the template forgot | You find out what was forgotten | A copy of an old mistake that nobody is paid to fix |

Four properties make the difference:

1. **It is faster than building your own**, compared with a skilled engineer doing it by hand.
2. **It stays supported and upgraded.** When base images, libraries and policies change, existing services get the change without each team copying it by hand.
3. **It covers the whole life of a service**: the second deploy, the first incident, the dependency upgrade, the compliance question.
4. **It has an escape hatch.** A service with a real reason to be different can leave without asking permission. The only cost is less support.

## Golden path or golden cage

A path turns into a cage in three ways. Each one is the platform team's failure, not the fault of the teams complaining.

| Failure | What you see | Cause | Fix |
|---|---|---|---|
| **Made mandatory** | Teams follow it on paper, then build their own stack on the side | The path was losing on its merits, so it was ordered | Drop the order. Treat low use as a product bug and find the part that is slower than doing it by hand |
| **Not maintained** | Generated services are stuck on old versions nobody dares to change | Funded as a project, not staffed as a product | Give it an owner and a published support promise, or retire it |
| **No way off** | A team needs one exception and the answer is no | The path and the policy were mixed up | Keep them apart: policy belongs to the [paved road](/docs/platform-engineering/paved-road); the path is one supported way to meet it |

> **Note:** Ordering people to use a path also hides the truth. When teams are free to leave, how many stay tells you how good the path is. When they are not, it tells you nothing. See [Platform as a Product](/docs/platform-engineering/platform-as-a-product).

## Choose which paths to build

Start from what teams already do often and badly. Signs to look for, most reliable first:

1. **Copy-paste.** The same `Dockerfile`, CI config and ingress block in many repositories, slowly drifting apart.
2. **The ticket queue.** Any request a person handles by following a runbook is a path waiting to be built.
3. **Repeated incidents with one cause**, such as a timeout that never had a default.
4. **Questions in chat.** Asked once, it is support. Asked every week, it is a design gap.

Build a few paths and make them good. Two that cover most new work beat nine that each cover a slice.

## Design one

1. **Name the task, not the technology.** "Ship an HTTP service that uses Postgres", not "a Spring Boot template".
2. **Start from the best version already running** in your organisation. Teams trust a path built from real production code.
3. **Remove choices on purpose.** Write down what the path decides and what it leaves open. Keep both lists short.
4. **Separate owned from managed.** Teams freely edit what they *own*: business logic, service settings. Keep what is *managed* (pipeline wiring, policies, base images) behind a reference, such as a shared pipeline or a chart version. Then it upgrades without a merge conflict in every repository.
5. **Write the escape hatch before you ship.** Track who started, who stayed and who left. The people who left are your roadmap.

## Change it without stranding anyone

- **Record which version of the path each service came from.** Without that, you cannot reason about all your services.
- **Let small, safe changes flow out automatically**: a new default alert, a patch release.
- **Give breaking changes a new version and a migration note**: a new major runtime, a different way to deploy.
- **Do the migration for people where you can.** A bot that opens a pull request on every service moves everyone. A guide alone leaves many behind.
- **Retire old versions with a date and a named replacement.**

## How Adhar does this

Adhar keeps its golden paths in **one collection with two ways in**: the CLI and the Console. The templates are Backstage scaffolder templates in the `adhar/adhar-templates` repository. The platform's Gitea keeps a mirror (a synced copy) of that repository from GitHub, so new templates arrive without a platform release.

```diagram
npe-golden-path-flow
```

**Start a service from the terminal.** Creating a project from a template has no YAML form, so this is a command:

```bash
adhar application templates                             # list the paths your platform offers
adhar application templates <name>                      # show the settings one accepts
adhar application deploy <app> --template <name>        # create the app's Gitea repo from it, then deploy
```

**Or from the Console:** the create flow reads the same collection and creates the same repository.

The collection includes these families. The live list comes from the mirror, so check `adhar application templates`.

| Family | Templates |
|---|---|
| Web services | `go-web-service`, `nodejs-web-service`, `python-web-service`, `quarkus-web-service`, `springboot-web-service`, `springboot-hexagon-service`, `springboot-gateway-service` |
| Frontends | `react-spa-app`, `angular-spa-app`, `tanstack-start-fullstack-app` |
| Functions | `function-go-service`, `function-nodejs-service`, `function-python-service`, `function-java-service`, `function-deno-service` |
| Batch | `springboot-batch-service`, `springboot-batch-partitioned` |
| Durable workflows | `springboot-temporal-worker` |
| AI agents | `agent-service` |

**What the new service gets.** This is what makes the templates paths, not just starter code:

| The service is | Thanks to |
|---|---|
| Reachable by URL | The Gateway API, run by Cilium. Web-service and frontend templates ship an `HTTPRoute`, served at `<name>.<environment>.<host>` |
| Monitored | The shared monitoring stack. Web-service templates send telemetry over OTLP and can ship a `PrometheusRule`; the platform builds a Grafana dashboard per application |
| Built, scanned and signed | The `app-ci` Tekton pipeline, on every push. See [The Paved Road](/docs/platform-engineering/paved-road) |
| Checked by policy | The cluster's Kyverno policies, including signature checks on images from Harbor |
| Kept in sync | Argo CD, from Git, with self-heal on. A `kubectl edit` on a managed object is put back |
| Previewable | A pull request labelled `preview` gets its own namespace, image and hostname. See [Preview Environments](/docs/guides/preview-environments) |

**Infrastructure works the same way.** Crossplane offers `Database`, `Cache`, `Bucket`, `Cluster` and more as Kubernetes resources. A team asks for a bucket in the same place, and in the same YAML style, as a Deployment. See [Control Plane](/docs/core-concepts/control-plane).

**What the path does not do:**

- The templates do not register a Keycloak (OIDC) login client for each service. Per-service identity is not wired in.
- The generated repository belongs to the team. Later template improvements do not flow into it automatically. Platform features do: they are upgraded as packages of the platform stack, not as pull requests on every repository.

**The escape hatch** is the platform itself. Everything a template creates is plain Kubernetes and plain Git. A team can stop using the template, own the manifests, and keep everything the platform provides underneath.

## Next steps

- [Your First Service](/docs/getting-started/first-service): walk an Adhar golden path from start to finish.
- [The Paved Road to Production](/docs/platform-engineering/paved-road): the pipeline and safety checks a path runs on.
- [Platform as a Product](/docs/platform-engineering/platform-as-a-product): why earning use beats ordering it.
- [Measuring Platform Success](/docs/platform-engineering/measuring-success): adoption funnels and service scorecards.
