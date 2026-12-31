---
title: "Platform Engineering vs DevOps"
section: "Platform Engineering"
order: 2
path: "/docs/platform-engineering/vs-devops"
---

# Platform Engineering vs DevOps

**Platform engineering keeps the ideas of DevOps working when you have many teams. It does not replace DevOps.** DevOps says the team that builds a service should also run it. It does not say what happens when fifty teams each have to run a full cloud stack on their own. Platform engineering fills that gap.

Think of a town where every family must grow its own food. "Feed your own family" is a fine rule. But it works better with a shared market, so each family does not also have to run a farm.

This page covers what DevOps got right, where it struggled, where SRE fits, and how Adhar keeps ownership with the product team.

## Three disciplines, three questions

```diagram
npe-three-disciplines
```

| | DevOps | SRE | Platform engineering |
|---|---|---|---|
| **What it covers** | How the whole organisation delivers software | How reliable services are in production | The shared product that delivery runs on |
| **Who owns what** | The team that builds a service runs it | Reliability is shared, with an agreed target | Product teams own services; the platform team owns the tools they use |
| **Unit of work** | A better practice or pipeline | A reliability target, an error budget, a manual task removed | A capability or golden path, shipped to users |
| **Success looks like** | Good delivery performance (the four DORA metrics) | Targets met while changes keep flowing | Teams choose the paved route |
| **How it goes wrong** | A "DevOps team" becomes the silo it was meant to remove | Targets nobody enforces, or a veto with a new name | Nobody uses the platform, or it becomes a gatekeeper with a backlog |

## What DevOps got right

Before DevOps, developers were judged on shipping change and operations on keeping things stable. Code was thrown "over the wall". The people who wrote it were not the ones woken up when it broke.

DevOps knocked down that wall. What it got right:

- **Shared ownership.** "You build it, you run it": the team that writes a service answers for it in production.
- **Automated releases.** Slow, manual deployment is a problem, not caution.
- **Fast feedback.** Small, frequent changes, with production signals reaching the author.
- **Blameless incident reviews.** An incident teaches you about the system, not about a person.
- **Measurement.** The DORA metrics gave everyone shared words for delivery performance. See [Measuring Platform Success](/docs/platform-engineering/measuring-success).

Platform engineering keeps all of these. A platform that breaks one of them is a bad platform.

## Where it struggled

"You build it, you run it" says who owns the service. It does not limit how much that team has to own. On a cloud-native stack, each team quietly carries all of this:

| Area | What the team carries |
|---|---|
| Build and supply chain | Container builds, base images, a registry, scanning, signing |
| Deploy | Manifests or charts, moving between environments, autoscaling, resource requests |
| Network and identity | Ingress, TLS, service-to-service login, handing out and rotating secrets |
| Operate | Metrics, logs, traces, dashboards, alerts, on-call |
| Data and governance | Creating databases, backup and restore, cost tracking, audit evidence |

Three things make it worse:

- **It multiplies.** Twelve teams times fifteen concerns is 180 decisions, each kept alive for the life of a service.
- **Each concern needs deep skill.** Few organisations can staff every team with experts in Kubernetes networking, supply-chain security and databases.
- **It is extra load.** Almost none of it is the team's real work. See [What is Platform Engineering?](/docs/platform-engineering/what-is-platform-engineering).

Teams do not refuse to own their services. They own them slowly. Conventions drift, base images go stale, and knowledge leaves with one person.

## The trap: the "DevOps team"

The usual fix is to create a DevOps team. Done carelessly, it rebuilds the wall:

1. The new team is the only one that understands the pipeline and clusters, so all work goes to it.
2. Routing work needs a queue, and a queue needs tickets.
3. The team gets blamed when things break, so it starts reviewing what others deploy.

Two warning signs:

- **Work arrives as tickets.** An engineer who needs a database files a request and waits for a person.
- **The team's power is saying no.** It blocks changes at the end, instead of building something people choose at the start.

Platform engineering exists largely to prevent this. It produces a self-service product with users, not a help desk. See [Platform as a Product](/docs/platform-engineering/platform-as-a-product).

## Where SRE fits

Site Reliability Engineering (SRE) treats **reliability as an engineering problem with a clear target**. It is not another word for DevOps, and not an old name for platform engineering. Its main tools:

- **SLIs and SLOs.** A *service level indicator* measures what users experience, such as how many requests succeed. A *service level objective* is the agreed target for it, such as 99.9%.
- **Error budgets.** The gap between the target and 100% is a budget you can spend on change. Spend it all and you slow releases down. Never spend it and you are being too cautious.
- **Toil reduction.** Repetitive manual work is tracked and automated away.

A healthy split: the platform ships the dashboards and sensible defaults. SRE decides what "good enough" means for each service, and for the platform itself.

## The boundary moves, the ownership does not

```diagram
pv-pe-ownership-boundary
```

Teams still carry the pager for their own services. What changes is that the road to production is built once and shared, not rebuilt by every team.

## Common misunderstandings

| Claim | Why it is wrong |
|---|---|
| "Platform engineering means going back to a central ops team." | A central ops team takes ownership away from product teams. A platform leaves ownership where it is and makes it cheaper. The test: is work a ticket, or something teams use without asking? |
| "DevOps is dead." | Its ideas still stand. What aged is the idea that each team builds its own delivery stack |
| "We'll rename the ops team." | A new name changes nothing. What changes things is a product with users, measured adoption, and no human in the common case |
| "SRE and platform engineering are the same job." | One answers for reliability targets. The other answers for a product that engineers choose to use |

## How Adhar does this

Adhar keeps ownership with the product team and removes the reasons to hand it back.

| Instead of | Adhar gives you | Read more |
|---|---|---|
| A ticket for infrastructure | Databases, caches, buckets, repositories and clusters as Kubernetes resources a team writes in YAML in its own namespace. Crossplane builds them, under normal Kubernetes permissions (RBAC) | [Control Plane](/docs/core-concepts/control-plane) |
| A review gate for compliance | A Tekton pipeline builds with Cloud Native Buildpacks, scans, signs with Cosign and pushes to Harbor. Kyverno refuses unsigned images from Harbor's `library/*` project in workload namespaces | [The Paved Road](/docs/platform-engineering/paved-road) |
| Manual changes that drift | Argo CD keeps the platform matching an in-cluster Gitea, with self-heal on. A `kubectl edit` on a managed object is put back. A Git commit is the only lasting change | [Architecture](/docs/core-concepts/architecture) |
| Every team setting up monitoring | The platform installs the monitoring stack, so SRE work has data from day one | [Observability](/docs/operations/observability) |
| A hand-off to onboard a team | Each organisation gets its own Git organisation, registry project, buckets, secret store and telemetry. Each team gets its own namespaces, permissions and a default-deny rule for incoming traffic | [Onboard a Team](/docs/guides/onboard-a-team) |

## Next steps

- [Golden Paths](/docs/platform-engineering/golden-paths): the supported default route, and how it avoids becoming mandatory.
- [The Paved Road to Production](/docs/platform-engineering/paved-road): safety checks built into the road, not a gate at the end.
- [Measuring Platform Success](/docs/platform-engineering/measuring-success): DORA, developer experience, and what not to measure.
