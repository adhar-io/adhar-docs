---
title: "Use Adhar AI"
section: "Guides"
order: 13
path: "/docs/guides/use-adhar-ai"
---

# Use Adhar AI

**Adhar AI** is the platform's AI layer: you can ask it about your platform, let it investigate a problem, and let it propose a fix. In this guide you give it a model, check that it is ready, ask a question, diagnose a failing app, let an agent propose a fix as a pull request, set a budget, and read the trace of what happened.

An **agent** is an AI model that works in a loop: it picks a tool (such as "read this pod's log"), reads the result, and repeats until it can answer. Adhar's agents can read the cluster but never change it. A change they want becomes a **pull request** that a person merges. For the full picture, read [Adhar AI](/docs/core-concepts/adhar-ai) first.

> **Status:** `status:complete` — every step works on the production profile, where the AI packages are on. Locally you turn three packages on first (Step 1). Limits are listed in [Adhar AI → Limits](/docs/core-concepts/adhar-ai#limits).

```diagram
ngb-ai-steps
```

## Prerequisites

- **A running platform.** A cloud platform uses the production profile, where Adhar AI is on. Check: `adhar get status` shows the platform Ready.
- **The `adhar` CLI**, signed in as you: `adhar auth login <your-username>`. Check: `adhar auth whoami` lists your groups.
- **The right group.** `platform-developer` may ask, chat, diagnose and explain. Only `platform-admin` may have an agent open a pull request. `platform-viewer` may not use AI at all, because every model call costs money.
- **For a local platform:** free memory for three more packages, and a provider key, because a local platform runs no models of its own by default.

## Step 1 — Give it a model

An agent needs a **model** to think with. You have two choices, and you can have both:

| Choice | When | Key needed |
|---|---|---|
| **The platform's own models** | On a cloud platform, they are on by default. `local/default` answers | No |
| **An external provider** (Anthropic, OpenAI, OpenRouter or any OpenAI-compatible service) | When you want a hosted model, or on a local platform | Yes |

When both are on, the platform's own model is the **primary** and the external one is the **secondary**: Adhar AI asks the secondary only when the primary fails.

### Your own models

On a cloud, there is nothing to do: `config.yaml` turns them on unless you say otherwise.

```yaml
# config.yaml
globalSettings:
  ai:
    models:
      enabled: true          # the default on a cloud; off on Kind
      default: qwen4         # the catalogue entry that answers local/default
```

[Host a Model](/docs/guides/host-a-model) shows how to add more.

### An external provider

**Name the provider in `config.yaml`.** This is the reviewed, declared choice. It never holds the key:

```yaml
# config.yaml
globalSettings:
  ai:
    external:
      enabled: true
      provider: anthropic    # anthropic | openai | openrouter | openai-compatible
      # model: <model id>    # default: the provider's default
      # endpoint: ""         # required for openai-compatible
```

**Then give the key**, never in a file:

- **Before `adhar up`**, put it in your shell. `adhar up` stores it straight in the platform's secrets store:

  ```bash
  export ADHAR_AI_LLM_API_KEY='sk-ant-…'      # the provider is guessed from the key if you did not name one
  adhar up -f config.yaml --env prod
  ```

- **On a running platform**, use `adhar ai key set`. It asks for the key with echo off and sends it to OpenBao, then waits up to two minutes while External Secrets copies it to the gateway. Nothing restarts:

  ```bash
  adhar ai key set --provider anthropic                                   # asks for the key
  adhar ai key set --provider openrouter --model openai/gpt-4o-mini       # an OpenAI-compatible provider
  ADHAR_AI_LLM_API_KEY='sk-…' adhar ai key set --provider openai --from-env   # in CI
  ```

  Setting one provider keeps any other key that is already there.

### On a local platform

The AI packages are off locally. Turn them on together with OpenBao, where the key is kept, then give a key:

```bash
adhar stack export ./stack && export ADHAR_STACK_DIR=$PWD/stack   # an editable copy of the stack
adhar stack enable openbao adhar-ai agentgateway
adhar upgrade
adhar ai key set --provider anthropic
```

**Check:**

```bash
adhar ai key status      # which provider slots hold a key (never the key itself), and which model answers what
```

## Step 2 — Check `adhar ai status`

`adhar ai status` checks each part of the AI layer on its own, because each one can fail on its own and each has a different fix. It reads the cluster only; it does not call a model.

```bash
adhar ai status
```

| Line | Ready means | If not |
|---|---|---|
| `AI data plane (agentgateway)` | The gateway is up and its Service exists | `absent`: turn on `agentgateway` and `adhar-ai` (Step 1) |
| `Provider key` | A key is set, or none is needed because the platform serves its own models | `absent` or `degraded`: `adhar ai key set` |
| `Agent runtime (Console chat)` | The runtime behind the Console assistant is running. The CLI's own agent does not need it | Wait for it, or check `adhar stack status adhar-ai` |
| `MCP tool servers` | The shared tool servers are running | Wait, or check `adhar stack status adhar-ai` |
| `Platform models` | Every platform `Model` is Ready | See [Host a Model](/docs/guides/host-a-model#troubleshooting) |
| `Primary / secondary` | The model each call names first, and its fallback | — |
| `Autonomy ceiling` | The most freedom an agent gets on this platform (Step 5) | — |
| `Platform session` | You are signed in | `adhar auth login <your-username>` |

The last line of the output names the one next step that matters. The order is: install, then key, then sign in.

**Check:** every line is `ready`, except perhaps `Platform models` on a local platform.

## Step 3 — Ask a question

`adhar ai ask` sends one question and prints one answer. It adds a short summary of **this** cluster (its conditions, and which applications are not in sync or not healthy), so the answer is about your platform, not Kubernetes in general.

```bash
adhar ai ask "which applications are not healthy, and what do they have in common?"
```

More ways to ask:

```bash
kubectl -n adhar-system get events | adhar ai ask "explain these events"   # ask about piped text
adhar ai ask "what is a sync wave?" --no-context                           # no cluster summary
adhar ai ask "summarise the platform" --model local/fast                   # a different model
adhar ai ask "list three risks" --raw > risks.md                           # just the answer, for a file
```

For a conversation, use `adhar ai chat`. Inside it, `/model <name>` switches model, `/context` adds a fresh cluster summary, `/clear` starts over, `/save <file>` saves the conversation, and `/exit` leaves.

**Check:** you get an answer. `ask` and `chat` cannot look anything up; when a question needs a log or an event, use Step 4.

## Step 4 — Diagnose a failing app

`adhar ai diagnose` runs an **agent**. It works like an operator: it finds the unhealthy pods, reads their states and restart counts, reads the logs of the container that crashed, reads the events, and checks the Argo CD application. It reads with **your** kubeconfig, so it sees exactly what you can see, and Secret values are hidden even then.

Pick an app that is not healthy:

```bash
adhar stack list --problems        # platform packages that are not Synced and Healthy
adhar get applications             # your own applications
```

Then diagnose it. `--autonomy read-only` makes sure this run cannot even propose a change:

```bash
adhar ai diagnose metabase --autonomy read-only
adhar ai diagnose --autonomy read-only     # no name: whatever the platform reports as not converged
```

What you see:

1. A header line: the model, the autonomy level, how many tools it has, and its step budget.
2. One line for every tool call, as it happens, such as `pod_issues namespace=adhar-system`, with the size of what came back.
3. The answer: the root cause in one sentence, the evidence, and the fix.
4. A summary line: steps, tool calls, time taken and tokens used.

To explain a single object instead, use `adhar ai explain deployment/adhar-console`. To give the agent any task in your own words, use `adhar ai agent "…"`.

**Check:** the tool lines show the agent read the cluster. If the CLI warns `no tools were called`, the answer was not checked against the cluster: small models sometimes guess. Use a larger model with `--model`.

## Step 5 — Let an agent propose a fix

**Autonomy** is how much an agent may do without a person. The platform sets a **ceiling** in Git, and a run may only ask for less:

| Level | The agent may |
|---|---|
| `read-only` | Look and answer |
| `suggest` (the default ceiling) | Propose one change, then stop |
| `approve-to-apply` | Keep working after a proposal; a person still merges every one |
| `scoped` | Run unattended inside a small allow-list, empty until you fill it |

See the ceiling on your platform:

```bash
adhar ai autonomy
```

There are two ways to get a proposal, and they end in different places:

```diagram
ngb-ai-proposal-paths
```

### A real pull request: the Console or the runtime

The **agent runtime** opens the pull request in Gitea for you. You need to be in `platform-admin`.

1. In the Console, press **⌘K** (or open **/ai**) and pick the **Adhar AI** helper.
2. Pick a level in the composer: **Read only**, **Suggest** or **Propose PR** (`approve-to-apply`).
3. Ask, for example: *"metabase keeps restarting with OOMKilled. Find out why and propose a fix."*

The runtime investigates, then opens **one** pull request and stops (at `suggest`). Its reply links the pull request. The level picker is a request: with the shipped ceiling `suggest`, **Propose PR** is lowered to `suggest`, and the reply says which level the runtime actually granted.

The same from a terminal, through the runtime's API:

```bash
curl -s https://agent.<host>/chat \
  -H "Authorization: Bearer $(adhar auth token)" \
  -H 'Content-Type: application/json' \
  -d '{"prompt": "metabase keeps restarting with OOMKilled. Find out why and propose a fix.", "autonomy": "suggest"}' \
  | jq '{kind, text, pull_requests, autonomy}'
```

`kind` is `proposed` when a pull request was opened. Add `-k` to `curl` on a local platform whose certificate your machine does not trust.

**Check:** in Gitea, the `adhar/packages` (or `adhar/environments`) repository has a new pull request with the label `adhar-ai`, a title starting `[adhar-ai]`, from a branch `adhar-ai/…`, opened by `adhar-ai-bot`. Its body says why and which model wrote it. Review it like any pull request. Nothing changes until you merge it; then Argo CD applies it.

### A proposal you push yourself: the CLI

`adhar ai agent` runs on your machine. At `suggest` it may record **one** proposal. It asks you first, and stops after it:

```bash
adhar ai agent "metabase keeps restarting with OOMKilled. Find out why and propose a fix." --autonomy suggest
```

When it wants to record a proposal, it shows the repository, the path and the title, and asks `Record it? [y/N]`. At the end it prints the proposal in full under `proposal(s) — nothing has been applied`. Nothing is pushed. To adopt it, copy the change into a clone of the platform's `packages` repository in Gitea, push a branch and open a pull request.

In a script or CI, the CLI cannot ask you, so it declines every proposal. Pass `--yes` to allow them.

> **Note:** A proposal may only touch the `packages` and `environments` repositories, under `packages/` and `environments/`. A change to your own service's repository is described in the answer instead.

### Raise the ceiling (optional)

The ceiling is part of the stack, so raising it is a reviewed change. In your stack copy (`adhar stack export ./stack`), edit the `adhar-ai-config` ConfigMap in `./stack/packages/ai/adhar-ai/manifests/agent-runtime.yaml`:

```yaml
autonomy:
  default: approve-to-apply     # was: suggest
```

Then run `adhar upgrade`. Asking the CLI for more than the ceiling fails with an error that names it.

## Step 6 — Set a budget

A **budget** stops one person, or one looping agent, from spending too much. The AI gateway counts requests per minute and **tokens** (small pieces of text, about three quarters of a word) per hour, for each kind of caller. A caller over budget gets **429** until the window moves on.

The budget is an `AgentgatewayPolicy` in the stack, in `./stack/packages/ai/agentgateway/manifests/guardrails.yaml`. The first rule that matches the caller sets the limit. To give developers less, change the last rule:

```yaml
apiVersion: agentgateway.dev/v1alpha1
kind: AgentgatewayPolicy
metadata:
  name: agentgateway-budget
  namespace: adhar-system
spec:
  # targetSelectors: leave as shipped (every route that carries model traffic)
  traffic:
    rateLimit:
      conditional:
        # … the rules for platform-admin, PR-Agent and agents come first …
        - condition: "true"          # everyone else let in: platform-developer
          policy:
            local:
              - unit: Minutes
                requests: 60
                burst: 30
              - unit: Hours
                tokens: 50000        # was 100000
```

Run `adhar upgrade` to roll it out. The limits count per gateway replica; the platform runs one.

Two more limits live elsewhere:

- **Per agent run:** `limits.maxSteps` (12) and `limits.maxToolCallsPerOp` (40) in `adhar-ai-config`. `--max-steps` on the CLI can lower the step limit for one run, never raise it.
- **Per agent you deploy:** an [`AgentWorkload`](/docs/reference/ai-api#agentworkload) declares `budget.tokensPerHour`. Going over it raises an alert; the environment's gateway limit is what blocks.

See what is in force:

```bash
adhar ai budget
```

It prints the per-run limits and the autonomy ceiling from `adhar-ai-config`, and the token figures stored with the provider key. The hourly limits the gateway enforces are the ones in `guardrails.yaml` above.

**Check:** when a budget runs out, the CLI says `the platform token budget for this user is exhausted (429)`. Grafana → **AI** → **Gateway & Runtime** shows requests, tokens and 429s per model.

## Step 7 — Read the trace

Every model call through the gateway is recorded as a **trace**: what was asked, what came back, which model answered, how many tokens it used, what it cost and how long it took.

**In Langfuse** (production profile):

1. Open `https://langfuse.<host>` and sign in with Keycloak. You need `platform-admin` or `platform-engineer`.
2. Open the platform's project (`adhar-platform`), then **Traces**.
3. Find your call from Step 3 or 4 by time and model. Open it to see the prompt, the answer, the tokens and the cost.

**In Grafana:**

- **AI → Gateway & Runtime** shows the totals: requests, latency, tokens and cost per model, guardrail hits, and MCP tool calls.
- **Explore → Tempo** shows the same spans next to the rest of the platform's traces, including every MCP tool call. Search by model, for example `{ span.gen_ai.request.model = "local/default" }`.

On a local platform, Langfuse and Tempo are off; the CLI's own tool lines and summary line are your trace.

**Check:** you can find your own question in Langfuse, with its token count.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `the AI data plane requires a platform token and this shell has no session` | You are not signed in | `adhar auth login <your-username>` |
| `the AI data plane refused this call (403)` | You are not in `platform-developer` or `platform-admin` | Ask an admin to add you to a group |
| `the platform token budget for this user is exhausted (429)` | Your group's budget for this hour is used up | Wait, or raise it (Step 6) |
| `autonomy "approve-to-apply" is above the platform ceiling "suggest"` | A run may only ask for less than the ceiling | Use `--autonomy suggest`, or raise the ceiling (Step 5) |
| `declined: not an interactive terminal` | The CLI could not ask before recording a proposal | Pass `--yes` |
| The Console says it granted a lower level than you picked | The ceiling is lower, or you are not in `platform-admin` | Check `adhar ai autonomy` and `adhar auth whoami` |

More in [Troubleshooting → Adhar AI](/docs/reference/troubleshooting#adhar-ai).

## What you learned

- Adhar AI answers from your own models, an external provider, or both. A provider key is kept in OpenBao, never in a file or in Git.
- `ask` and `chat` answer; `diagnose`, `explain` and `agent` look things up with tools first.
- An agent's change is always a pull request a person merges, and its freedom has a ceiling that lives in Git.
- The gateway enforces budgets per kind of caller, and every call can be read back as a trace.

## Next steps

- [Adhar AI](/docs/core-concepts/adhar-ai): every part, and the limits
- [Adhar AI API reference](/docs/reference/ai-api): `AgentWorkload`, `adhar-ai-config` and the endpoints
- [Host a Model](/docs/guides/host-a-model): add a model of your own
- [CLI Reference](/docs/reference/cli#adhar-ai): every `adhar ai` command and flag
