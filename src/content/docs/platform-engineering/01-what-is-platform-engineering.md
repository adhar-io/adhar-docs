---
title: "What is Platform Engineering?"
section: "Platform Engineering"
order: 1
path: "/docs/platform-engineering/what-is-platform-engineering"
---

# What is Platform Engineering?

**Platform engineering means building one shared set of tools that every team uses to build, ship and run its software.** That set of tools is called an *internal developer platform* (IDP). Teams use it themselves, without filing tickets or waiting for anyone.

Think of a school kitchen. Every class could bring its own stove, pots and fridge. Or the school could run one good kitchen that every class uses. Platform engineering builds the shared kitchen.

This page explains the idea, the problem it solves, and how Adhar does it. It is the first of six pages; the reading order is at the end.

## The problem it solves

Each product team should own its service from start to finish. *Team Topologies* (Skelton and Pais) calls this a **stream-aligned** team: it works on one product or one part of the business.

But owning a service brings a second job that has nothing to do with the product. Someone has to decide how the service is built, signed, deployed and promoted. It needs secrets, TLS, a database, monitoring and an audit trail. Every team answers these questions again, and then keeps its answers working for as long as the service lives.

| What you see | Why it happens |
|---|---|
| Seven services, seven different CI pipelines | Each team solved building on its own |
| A security fix in a base image takes weeks | There is no single place to change it; someone must find every copy |
| Nobody can answer "which services run as root?" | The answer is spread over seven repositories in seven formats |
| Moving to another team means learning delivery again | Each team keeps its own delivery knowledge |
| Fixing an incident depends on who is awake | The knowledge stayed in people's heads |

This does not happen because the engineers are weak. It happens because every team is asked to solve the same problem alone.

## Cognitive load: the core idea

**Cognitive load** is how much a team has to keep in its head. A team carrying too much does not fail loudly. It slows down, skips maintenance, and stops doing the thinking you hired it for.

*Team Topologies* splits the load three ways:

| Kind of load | Example | What a platform does with it |
|---|---|---|
| **Intrinsic** | The product, its data, its language: the real work | Leaves it with the team |
| **Extraneous** | Which secrets path to use, hand-edited manifests, a flaky shared build step | Takes it away |
| **Germane** | Designing a service boundary, learning how your database fails | Makes room for it |

```diagram
pv-pe-cognitive-load
```

Use one test for every platform feature: **does it take load away, or does it only move it and add one more thing to learn?** A shortcut that a team has to debug through is still extra load.

## What makes something a platform

A wiki page of rules, a shared cluster, or a pile of tools is not a platform. A platform is a product, and it has five properties:

```diagram
npe-platform-properties
```

| Property | What it means |
|---|---|
| **Interface** | One stable way to ask for things: an API, a CLI, a template, a web console. What sits behind it can change without users noticing |
| **Self-service** | The common case needs no human. If a person must approve every request, it is still a ticket queue |
| **Opinionated defaults** | One well-supported route, a [golden path](/docs/platform-engineering/golden-paths), instead of many settings to learn first |
| **Operation** | Someone upgrades it, writes release notes and is on call for it |
| **Exit** | A team can leave the default route if it chooses. It costs more, and that cost is visible |

## What a platform team does, and must not do

| Does | Must not become |
|---|---|
| Builds and runs the shared pieces: build and release, runtime, infrastructure, identity, secrets, monitoring | **A ticket queue.** If getting a database means asking a person, it is the old operations team with a new name |
| Looks after the golden paths through those pieces | **A gatekeeper.** Rules belong in the pipeline, not in a review board. See [The Paved Road to Production](/docs/platform-engineering/paved-road) |
| Treats teams as users: talks to them, measures use, publishes a roadmap. See [Platform as a Product](/docs/platform-engineering/platform-as-a-product) | **An ivory tower.** A platform built from guesses has clever features and no users |
| Does the upgrade and migration work once, so each team does not repeat it | **The owner of the services.** If the platform team gets paged for a product team's slow query, ownership has drifted back to the centre |

## When you need one

| Ready | Not ready |
|---|---|
| Several teams solve the same delivery problem separately | One or two teams: a written convention is enough |
| You can name the repeated work exactly | The real problem is one unreliable service |
| One named person owns the platform as a product | You plan to rename the operations team and change nothing else |
| Leaders accept it as ongoing work, not a project with an end date | The main goal is control: a platform built as a control gets bypassed |

With one team, there is no repeated work to remove. Pick one way to build, one way to deploy and one way to get a database, and write them down.

## How platforms fail

| Failure | Why it happens | What to do instead |
|---|---|---|
| Nobody uses it | Built from guesses; teams were ordered to use it | Start with one real team and one real pain. Make the platform the fastest route |
| The abstraction leaks | It hid the complexity instead of owning it | Keep the objects underneath visible and easy to inspect |
| The platform team is the bottleneck | The common case still needs a human | Automate the common case first; handle rare cases as clear exceptions |
| The golden path becomes a cage | The default became mandatory | Keep the exit open and be honest about its cost |
| It never ships | Built for every case before serving any | Ship something small and real; grow it from what people use |

## How Adhar does this

Adhar is an open-source internal developer platform. It ships all five properties by default.

**Self-service in practice.** A team gets a PostgreSQL database by writing a short file. No ticket, no waiting:

```yaml
# database.yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Database
metadata:
  name: orders-db          # the database's name
  namespace: orders        # the team's own namespace (its "folder" in the cluster)
spec:
  crossplane:
    compositionSelector:
      matchLabels:
        provider: local    # in-cluster PostgreSQL; aws | gcp | azure on a cloud
        feature: database
        engine: postgresql
  parameters:
    engine: postgresql
    engineVersion: "16"    # required
    storageSize: 5Gi       # disk size
    databaseName: orders   # the database created inside PostgreSQL
    credentials:
      masterUsername: orders   # its password lands in the Secret orders-db-app
```

Commit it to the team's repository so Argo CD applies it, or run `kubectl apply -f database.yaml`. The platform builds the database in the team's namespace. The full walk-through is in [Deploy a Database-Backed Service](/docs/guides/deploy-a-database-backed-service).

| Property | In Adhar | Read more |
|---|---|---|
| Interface | The `adhar` CLI, the Adhar Console, and Kubernetes resources such as `Database`, `Cache`, `Bucket` and `Cluster` | [CLI Reference](/docs/reference/cli) |
| Self-service | Crossplane builds each request in the team's own namespace, under normal Kubernetes permissions (RBAC). No ticket | [Control Plane](/docs/core-concepts/control-plane) |
| Opinionated defaults | Golden-path templates in the `adhar/adhar-templates` repository. `adhar application templates` lists them; `adhar application deploy <app> --template <name>` and the Console's create flow use the same set | [Golden Paths](/docs/platform-engineering/golden-paths) |
| Guardrails in the road | A Tekton pipeline builds with Cloud Native Buildpacks, scans, signs with Cosign and pushes to Harbor. Kyverno refuses unsigned images from Harbor's `library/*` project in workload namespaces | [The Paved Road](/docs/platform-engineering/paved-road) |
| Operation | The platform is a set of packages. Argo CD keeps them matching an in-cluster Gitea, and puts back any manual change (self-heal). A Git commit is the only lasting way to change them; `adhar upgrade` moves the platform forward | [Upgrade the Platform](/docs/guides/upgrade-the-platform) |
| Exit | Everything generated is plain Kubernetes and Git. A team can stop using a template and keep the cluster | [Customization](/docs/operations/customization) |

## Next steps

Read this section in order. It is one argument across six pages.

1. [Platform Engineering vs DevOps](/docs/platform-engineering/vs-devops): what DevOps got right, where it struggled, and where SRE fits.
2. [Golden Paths](/docs/platform-engineering/golden-paths): the supported default route, and how to keep it from becoming a cage.
3. [The Paved Road to Production](/docs/platform-engineering/paved-road): from commit to production, with the safety checks built in.
4. [Platform as a Product](/docs/platform-engineering/platform-as-a-product): users, adoption and feedback.
5. [Measuring Platform Success](/docs/platform-engineering/measuring-success): DORA, developer experience, and what not to measure.

To see how the platform works first, start with [Architecture](/docs/core-concepts/architecture), then [Your First Service](/docs/getting-started/first-service).
