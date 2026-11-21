---
title: "Platform as a Product"
section: "Platform Engineering"
order: 5
path: "/docs/platform-engineering/platform-as-a-product"
---

# Platform as a Product

"Platform as a product" means you build and judge your internal platform the way a company builds something it sells: **with users who choose it, a public plan of what comes next, and real, voluntary use as the proof that it works.**

Think of a lemonade stand at a school fair, with other stands nearby. If kids walk past yours, you do not force them to buy. You ask what they wanted and make better lemonade.

This page lists the duties behind the phrase, and what goes wrong when you skip them. Then it shows which parts Adhar gives you and which stay with you.

## How it works

```diagram
npe-product-loop
```

The loop has four duties:

1. **Discover.** Talk to your users before you build.
2. **Decide.** Publish a roadmap, including what you will not build.
3. **Ship.** Version it, document it, support it.
4. **Measure.** Watch who keeps using it and who leaves, and feed that back into step 1.

## Your users have other options

Your users can always build it themselves. A team that finds your deployment tooling confusing can write its own Helm chart. A team that dislikes your database API can open a cloud console.

Treat that as your best signal, not as disobedience. A team that works around the platform has run a test: for its work, the platform was worse than the alternative. Ask "what did they need that we did not have?" and you get a roadmap item. Complain to their manager, and you learn nothing.

This also keeps the platform small. If your Kubernetes tooling has as many ideas as Kubernetes itself, people who already know Kubernetes have no reason to use it.

## Know who your users are

"Developers" is too broad. A platform serves at least four groups, and they want different things.

| User | Wants | Will accept |
|---|---|---|
| **Application developers** | A short path from commit to production; few concepts; fast feedback | Limits whose reason they can see |
| **SREs and operators** | Consistency, standard monitoring, predictable failures | Some developer freedom, within limits |
| **Security and compliance** | Controls they can check, proof of where things came from, a change history | Automated controls instead of manual ones, if nothing is missed |
| **Engineering leaders** | Faster delivery, visible costs, less duplicated work | Spending on the platform, if the return is clear |

Product thinking does not make these conflicts go away. It makes you decide them in public and explain why. The [paved road](/docs/platform-engineering/paved-road) is one such decision: it meets security needs with built-in checks, not approval steps.

## Earn use, do not order it

**If a platform has to be made compulsory, it has failed as a product.** If it were the best way to production, teams would use it without being told.

Ordering people to use it also hides the truth. Before the order, use measures value. After it, use only measures obedience.

```diagram
pv-pe-adoption-vs-mandate
```

Some rules really are non-negotiable: signed images, no plain-text secrets, keeping audit logs. Keep two things apart:

- **Require the outcome** that law or risk demands.
- **Compete for use of the path** that delivers it. A team that meets the rule another way is following it, not breaking it.

## Product habits that matter

| Habit | What it means |
|---|---|
| **Discovery** | Interviews, watching people work, and usage data before you build. Ask what their last bad week looked like, not which features they want |
| **Roadmap** | A public list of what is coming and what is not. A roadmap nobody outside the team can see is just a to-do list |
| **Versioning** | Interfaces have versions. A breaking change gets a new one |
| **Deprecation policy** | A written notice period, a way to migrate, and tools to do it |
| **Release notes** | Every change users will notice, written for them |
| **Documentation** | A feature with no docs does not exist. Docs ship with the change |
| **Support and on-call** | A staffed channel with a known response time, and a pager for the platform itself |
| **A reliability target for the platform** | Published uptime targets for the control plane, the registry and the build system |

Two are often skipped and should not be. **On-call** makes the platform safe to depend on. **A deprecation policy** makes it safe to adopt early.

## The platform product manager

A platform product manager mostly decides what *not* to build. The job covers user research, the roadmap, settling disputes between the groups above, the deprecation calendar, and saying no to the one-off request that would break the design.

Without this role, the platform becomes a pile of every request anyone ever made. The person needs both technical depth and product skill: someone who can tell a real limit from a preference.

## Common mistakes

| Mistake | What happens | What to do instead |
|---|---|---|
| **Built from the platform team's tastes** | Neat and well built, but aimed at nobody. No one asked users first | Start from how a user works today |
| **"If we build it, they will come"** | A long build in private, a launch announcement, then silence | Bring real users in while you build. A few early users beat none at launch |
| **The abstraction that breaks on a bad day** | It hides Kubernetes until a pod will not start, and then the developer debugs generated YAML they have never seen | Make generated output readable, write errors in the user's words, and document the escape hatch |
| **The platform you cannot leave** | Leaving means rewriting every service, so teams avoid joining | Use standard formats and portable settings. If leaving is cheap, joining is cheap |
| **The gatekeeper team** | A rule becomes a review, and a review becomes a queue | Treat every repeated approval as a bug with a deadline |

## How Adhar does this

Adhar is a product you run yourself, not a service you buy. It gives you the foundation and the tools. The product work (talking to your developers, your deprecation notices, your pager) stays with your platform team.

| Duty | What Adhar gives you | Read more |
|---|---|---|
| **No lock-in** | Apache 2.0 throughout, with no paid tier. No paid edition holds back a feature you will need | [Roadmap](/docs/reference/roadmap) |
| **Start small** | Packages are opt-in. The local profile turns on a small core; the production profile turns on most of the catalogue. Each package has an `enabled` switch in the platform stack. `adhar stack list` shows what your profile turns on next to each package's live state; `adhar stack enable <pkg>` turns one on | [Customization](/docs/operations/customization) |
| **Easy to leave** | Workloads stay normal Kubernetes resources, images stay standard OCI images in [Harbor](/docs/core-concepts/platform-services), and settings stay YAML in Git that Argo CD applies | [Architecture](/docs/core-concepts/architecture) |
| **Abstractions you can see through** | When something misbehaves, you can inspect the generated objects with `kubectl` | [Control Plane](/docs/core-concepts/control-plane) |
| **A public roadmap** | Every capability is listed with a status: complete, in progress, blocked or planned | [Roadmap](/docs/reference/roadmap) |
| **Signals about use** | Scorecards grade every service from live signals; see what they measure and what they do not | [Measuring Platform Success](/docs/platform-engineering/measuring-success) |

## Next steps

- [Measuring Platform Success](/docs/platform-engineering/measuring-success): the adoption funnel, DORA, and what not to measure.
- [Golden Paths](/docs/platform-engineering/golden-paths): the route you are asking teams to choose.
- [The Paved Road to Production](/docs/platform-engineering/paved-road): safety checks built in, not a gate.
