---
title: "The Paved Road to Production"
section: "Platform Engineering"
order: 4
path: "/docs/platform-engineering/paved-road"
---

# The Paved Road to Production

The *paved road* is the path from a commit to a running production service. It is built so that **the safety checks are part of the road itself, not people standing at gates**. A checklist that depends on someone remembering it is not a real control.

Think of a real road. Guardrails, lane lines and traffic lights keep you safe without a police officer at every corner. You are protected even when you are not paying attention.

This page explains the idea, the stages, and how to add rules without breaking teams. Then it shows the road Adhar builds.

A [golden path](/docs/platform-engineering/golden-paths) is the route a team picks. The road is the pipeline every route runs on. A team can leave a golden path, but if its code reaches production, it still travels the road.

## How it works

Each stage adds a promise the next stage relies on. By the time a workload is allowed to run, the cluster knows where the image came from, what is in it, who built it, and that nobody changed it since.

```diagram
paved-road
```

Two details people often miss:

- **The road carries a digest, not a tag.** A *digest* is a fingerprint of the exact image contents. A tag such as `app:v1.4.2` can point to a different image tomorrow. Sign and allow images by digest.
- **Promotion moves the same image; it does not rebuild it.** If staging and production each build from source, they test different things. Build once, promote the digest, and change only the configuration.

A road is not a fence. It does not stop you driving across the field. It makes the road faster and better lit, so most traffic chooses it. And when someone goes off-road, everyone can see it.

## Guardrails, not gates

There are two ways to make a rule hold. You can put a person in the way of every change. Or you can build the rule into the system, so breaking it is not possible.

| | Gate (a person checks) | Guardrail (the system checks) |
|---|---|---|
| **How it works** | A human reviews and approves | The pipeline or the cluster refuses |
| **Under pressure** | Fails open: the check gets skipped | Fails closed: the deploy does not happen |
| **Grows with** | Number of people | Computer power |
| **Proof** | A ticket saying someone looked | A signature, a digest, an admission record |
| **Cost to the developer** | Waiting | Nothing, until the rule is broken |
| **Catches later changes** | No: the image can change after approval | Yes: the check runs on the image being deployed |

Human review is right for judgement: is this the right change, is this design sound? It is wrong for anything a machine can check.

> **Tip:** Picture everyone tired and shipping a hotfix late at night. If the rule still holds, it is a guardrail. If not, it is a gate pretending to be a policy.

## Make the safe way the default

"Shift left" means moving checks earlier. It fails when platform work becomes developer homework: new scanners, a policy language to learn, a linter that fails the build with an error nobody can act on.

It works when **the safe thing happens even if a developer does nothing special**:

- The platform picks and patches the base images.
- The standard deployment gets secrets from a secrets manager, so writing a secret into a file is the awkward way.
- Network rules, resource limits and running as non-root come from the template and the cluster's admission checks.
- Monitoring is on by default.

The test: did this add steps to a developer's day, or remove them?

## Report first, then block

A policy engine can either report rule breaks or reject them. The order in which you use these two modes matters more than the rule.

| Mode | What it does | What it is for |
|---|---|---|
| **Audit** | Records the break, lets the resource through | Learning what you have today and how much needs fixing |
| **Enforce** | Rejects the resource | Making the rule real, once breaks are close to zero |

If you enforce first, you block a deploy nobody expected, usually in the middle of an incident. Teams then see the platform as an obstacle, and someone gets a permanent exemption.

Roll a rule out in this order:

1. **Turn it on in audit mode** and leave it until you have seen a normal range of deploys.
2. **Share the findings with each team**, with the fix. Not as a scoreboard.
3. **Fix the common cases in the golden path**, so most teams comply just by upgrading.
4. **Enforce for new workloads first.** Give existing ones a deadline.
5. **Enforce everywhere**, with the exception process already written down.

The audit period also tests the rule itself. A rule that would have blocked many good deploys is a bad rule, and a report is the cheap place to find that out.

## Exceptions

Sometimes a workload has a real reason to break a rule: a vendor image you cannot rebuild, an old service that needs special access. Without an approved way to handle this, the team gets a blanket waiver or builds a hidden setup you cannot see.

A good exception is:

| Property | Meaning |
|---|---|
| **Narrow** | Limited to one namespace, one workload or one rule. Never "this team is exempt" |
| **Time-limited** | An exception with no end date is a policy change made by whoever asked loudest |
| **Visible** | A security engineer can read it without filing a request |
| **Easy to ask for, harder to renew** | Renewal is when you talk about fixing the real problem |

> **Note:** An empty exception list does not mean there are no exceptions. It means they are happening where you cannot see them.

## How Adhar does this

Adhar builds the road as a supply chain inside the cluster. The rules are enforced when a workload is admitted to the cluster, not in a review step.

```diagram
npe-adhar-road
```

| Stage | Adhar component | What it does |
|---|---|---|
| Build | Tekton `app-ci` with Cloud Native Buildpacks | A Gitea webhook starts the pipeline on every push. Buildpacks make base images and their patches the platform's job |
| Scan | Tests, gitleaks, Trivy, Syft | Scans the source and the image, and produces an SBOM (a list of everything inside the image) |
| Sign and store | Cosign, Harbor | The pipeline signs the digest and pushes it to Harbor. The signature proves this digest came out of that build, not that a person approved it |
| Admit | Kyverno | Checks the signature before the workload may run. See the two layers below |
| Roll out | Argo CD, Argo Rollouts | Argo CD applies the change from Git; a rollout can shift traffic step by step |
| Promote | Kargo | Moves the same image between environments. Production waits for approval, and every promotion is a Git commit. See [Promote Across Environments](/docs/guides/promote-across-environments) |
| Observe | Prometheus and Grafana; Loki, Tempo and Mimir in the production profile | Monitoring without per-service setup. See [Observability](/docs/operations/observability) |

### Admission in two layers

| Layer | Profile | Package | What it enforces |
|---|---|---|---|
| Signature check | Every profile | `adhar-supply-chain` (policy `verify-supply-chain-images`) | Enforce mode for images from Harbor's `library/*` project in workload namespaces. An unsigned image pushed there by hand does not run. Images from upstream registries are not matched |
| Supply-chain packs | Production only | `security/adhar-supply-chain-policies` | A list of allowed registries, no `:latest` tags, and signature checks for workload namespaces. Both the audit pack and the enforce pack are on in production; both are off locally |

How tightly the road is closed depends on which layers you turn on. The allowed-registry list, for example, is production-only.

### Report first, then block, as configuration

The supply-chain rules ship twice, with identical policies: once as an audit pack and once as an enforce pack. Each is a package entry in the platform stack with an `enabled` switch. This is how they look in the production profile:

```yaml
- name: "adhar-supply-chain-policies"          # the audit pack: reports, never blocks
  enabled: "true"                              # "true" = on, "false" = off (a quoted string)
  namespace: "adhar-system"
  category: "security"
  manifestPath: "security/adhar-supply-chain-policies/manifests/audit"
- name: "adhar-supply-chain-policies-enforce"  # the enforce pack: same rules, blocks
  enabled: "true"
  namespace: "adhar-system"
  category: "security"
  manifestPath: "security/adhar-supply-chain-policies/manifests/enforce"
```

```diagram
npe-audit-then-enforce
```

1. Turn on the audit pack.
2. Read its PolicyReports (Kyverno's list of findings).
3. Fix what they show.
4. Turn on the enforce pack.

`adhar stack enable <package>` flips the switch for you, then `adhar upgrade` rolls it out. See [Customization](/docs/operations/customization#enable-or-disable-a-package).

Adhar's Pod Security Standards policies (`adhar-kyverno-policies`) work the same way: they ship in Audit mode for you to promote. Optional CIS- and SOC2-style packs also ship in Audit mode.

Exceptions follow the rules above. Kyverno honours a `PolicyException` only in `adhar-system`, so each exception is a reviewed file in the platform stack, in one place a security engineer can read. An exception placed in a team namespace does nothing.

Check where you stand with two read-only commands:

```bash
adhar stack list                 # which packs your profile turns on, and their live state
adhar compliance --failures-only # failing policy results across the cluster
```

### The road puts itself back

Argo CD keeps the platform matching the in-cluster Gitea, with self-heal on. A `kubectl edit` on a managed object is put back.

The cluster does not ask people to avoid manual changes, and it does not report them later. It restores what Git says. So changing what Argo CD runs means changing Git, and that route goes through the pipeline.

### What Adhar does not provide

There is no SPIFFE/SPIRE workload identity. Identity comes from Keycloak (OIDC) at the application level, and secrets come from OpenBao through External Secrets. If you need cryptographic proof of identity between services, you must add that yourself.

## Next steps

- [Golden Paths](/docs/platform-engineering/golden-paths): the supported route this road carries.
- [Security Best Practices](/docs/security/security-best-practices): the policies and hardening options.
- [Production](/docs/operations/production): the production profile and what it turns on.
- [Measuring Platform Success](/docs/platform-engineering/measuring-success): DORA metrics and service scorecards.
