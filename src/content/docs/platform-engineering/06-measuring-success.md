---
title: "Measuring Platform Success"
section: "Platform Engineering"
order: 6
path: "/docs/platform-engineering/measuring-success"
---

# Measuring Platform Success

Most of a platform's value is in things that did not happen: **the outage that never came, the wiring nobody had to do, the mistake that never reached production.** None of those produces a number by itself, so platform teams are tempted to measure whatever is easiest to count.

Think of a doctor checking a child's health. One number, like height, says very little. The doctor looks at several signs together, over time, and also asks how the child feels.

This page covers four kinds of measurement that work together, what not to measure, and the tools Adhar gives you.

## How it works

```diagram
npe-measurement-families
```

| Kind | What you look at | Measured per |
|---|---|---|
| **Delivery** | The four DORA metrics | The delivery system |
| **Developer experience** | The SPACE dimensions; flow and waiting | The team |
| **Adoption** | A funnel that ends in production services on the paved road | The service |
| **Feedback** | Surveys, office hours, support themes | The theme |

Two rules apply to all four:

- **Record a starting point before you ship.** You cannot rebuild it afterwards.
- **Watch the trend over time.** Do not try to credit one win to one feature.

Always measure the system, the team or the service, never the individual person.

## The four DORA delivery metrics

The DORA research programme (reported in *Accelerate* and the State of DevOps reports) found four metrics that together show how fast and how stable delivery is.

| Metric | What it means | What it reveals |
|---|---|---|
| **Deployment frequency** | How often you successfully release to production | How big changes are, and how much friction the release path has |
| **Lead time for changes** | Time from a code commit to that code running in production | Delays in the pipeline, including waiting and approvals |
| **Change failure rate** | Share of production deploys that cause a problem needing a fix (rollback, hotfix or fix-forward) | Whether speed is being paid for with breakage |
| **Failed deployment recovery time** (formerly *time to restore service*) | How long it takes to recover after a deploy breaks production | How fast you notice, find and undo a bad change |

Read them in pairs. Speed (frequency, lead time) and stability (failure rate, recovery time) pull against each other. A change that improves one and wrecks the other is not an improvement.

Three warnings:

- **They measure the delivery system, not people.** Lead time depends on queues, approvals, free environments and test time.
- **People game them once they affect performance reviews.** Frequency goes up when one change is split into five commits. Failure rate goes down when failures are renamed "planned maintenance".
- **Do not merge them into one score.** One number hides the trade-off between speed and stability.

Use the definitions. Be careful with anyone who sets a universal target for them.

## Developer experience

Delivery metrics show how fast changes move. They do not show what it costs the people making them. The SPACE framework (Forsgren et al.) says productivity has several sides, and any one alone misleads.

| Dimension | What it covers |
|---|---|
| **Satisfaction and wellbeing** | How fulfilling the work is, how the tools feel, risk of burnout |
| **Performance** | Results of the work: reliability, quality, impact |
| **Activity** | Counts of actions: commits, builds, deploys, reviews |
| **Communication and collaboration** | How easy things are to find, how reviews flow, how knowledge spreads |
| **Efficiency and flow** | Uninterrupted work, hand-offs, waiting |

Pick metrics from several dimensions, including at least one about how people feel.

Activity is the easiest to collect and the most misleading. Build counts go up when builds are flaky. Deploy counts go up when deploys are split. Lots of activity can mean great flow or a broken toolchain.

For a platform team, the most useful measures are about flow, because improving them is clearly the platform's job:

- how long a new engineer takes to get a first change into production
- how long people wait for a build or an environment
- how many separate systems someone must touch to ship

## Adoption as a funnel

A single "teams onboarded" number hides everything interesting. A funnel shows where people drop off.

```diagram
pv-pe-adoption-funnel
```

| Pattern | What it points to |
|---|---|
| Many know about it, few try it | An onboarding or documentation problem |
| Many try it, few come back | People tried it, understood it, and chose not to return. Internal marketing will not fix that |
| Many use it often, but little runs in production | Pilots and side projects. If no production service depends on it, it has been sampled, not adopted |

**The voluntary adoption rate is the most useful single number a platform team has.** It is the share of eligible teams that use the platform when they had a real alternative and nobody forced them. Ordering people to use it destroys this number: after that, it only measures obedience. See [Platform as a Product](/docs/platform-engineering/platform-as-a-product).

Pair it with churn: how many teams started and then left, and what they moved to.

## Feedback from people

Numbers tell you that something changed. They rarely tell you why.

| Source | How to use it |
|---|---|
| **Surveys** | Short, regular, comparable over time. One open question is worth asking: "What is the most frustrating part of shipping a change here?" Group the answers into themes; do not score them |
| **Office hours** | People say things in conversation they never write down. Their questions show where your tools confuse people |
| **Support requests** | Each one shows exactly where the platform let someone down. Tag them by cause, review the tags regularly, and treat a repeating theme as a platform bug |

The question is never "why did they not read the docs?" It is "why did the system make this the natural mistake?"

## What not to measure

Each of these makes behaviour worse once people know it is counted.

| Do not measure | Why it fails |
|---|---|
| **Lines of code** | Rewards wordy code and punishes deleting code |
| **Ticket counts** | Rewards splitting work and closing tickets over fixing causes |
| **Story points** | A planning aid. Turned into a target, points inflate |
| **Packages or features shipped** | Measures size, not value |
| **Any per-person metric** | It measures the system a person works in and blames the person. It invites gaming and hurts teamwork |

The ban on per-person metrics applies to DORA as much as to commit counts, whatever the intention. "We only use it for coaching" does not survive the first promotion round.

> **Tip:** Before adopting a metric, ask: what is the laziest way to improve it? If you would not want that result, the metric is unsafe as a target.

## How Adhar does this

Adhar gives you the instruments. The judgement above stays with you. Adhar does not compute DORA metrics or any per-person metrics.

| What you need | What Adhar provides | Profile | Read more |
|---|---|---|---|
| A production-readiness grade per service | **Scorecards** (`application/adhar-scorecards`) | Production | [Observability](/docs/operations/observability) |
| Live data from the first deploy | Prometheus and Grafana | Local and production | [Observability](/docs/operations/observability) |
| Logs, traces and long-term metrics | Loki, Tempo and Mimir | Production | [Observability](/docs/operations/observability) |
| Spend per workload and namespace | OpenCost; `adhar cost` and `adhar cost breakdown` | Production | [CLI Reference](/docs/reference/cli) |
| What is turned on and settled | `adhar stack list`, `adhar stack status` | Local and production | [CLI Reference](/docs/reference/cli) |
| Policy results | `adhar compliance`, from Kyverno PolicyReports | Wherever Kyverno runs | [Security Best Practices](/docs/security/security-best-practices) |

### Scorecards

The scorecards package grades every service from 0 to 100, and turns that into a letter from A to F. It reads signals inside the cluster, for example:

- Argo CD health and sync
- health probes, and resource requests and limits
- no `:latest` image tags
- Kyverno policy results
- `HTTPRoute` exposure
- backups

A CronJob refreshes the grades every 30 minutes, and the Console shows them.

The weights and the grade cut-offs are plain settings in a ConfigMap in the package, so you can tune them. Here is part of it:

```yaml
# application/adhar-scorecards/manifests/scorecard-crd-and-samples.yaml (in the platform stack)
apiVersion: v1
kind: ConfigMap
metadata:
  name: adhar-scorecard-config
  namespace: adhar-system
data:
  weight_reliability: "35"   # relative weight of each category; they do not need to add up to 100
  weight_security: "25"
  weight_observability: "15"
  grade_a: "90"              # a score of 90 or more is an A
  grade_b: "80"
  grade_c: "70"
  grade_d: "60"              # below this is an F
```

Change it in your stack copy and run `adhar upgrade`; the next scoring run uses the new values. See [Customization](/docs/operations/customization).

The grade describes **how ready a service is for production**, never how well its authors perform. Look at the spread across all services as a sign of platform health. A check that scores low everywhere is a platform gap, not a lot of careless teams.

### Why default monitoring matters here

You can only record a starting point if data collection begins before the thing you want to measure. Teams skip per-service monitoring setup under deadline, so the platform installs it for them.

### Building your DORA view

The events the four metrics need already exist on the [paved road](/docs/platform-engineering/paved-road): pipeline runs in Tekton, syncs in Argo CD, and promotions in Kargo, each tied to a Git commit. Build the dashboard from those, using your own definitions.

## Next steps

- [Platform as a Product](/docs/platform-engineering/platform-as-a-product): why voluntary adoption is the signal to protect.
- [The Paved Road to Production](/docs/platform-engineering/paved-road): the road whose adoption you are measuring.
- [Observability](/docs/operations/observability): the metrics, logging and tracing stack.
- [The 6 D's Framework](/docs/core-concepts/ds-framework): where Discover and Decide sit in the lifecycle.
