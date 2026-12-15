---
title: "Adhar AI"
section: "Core Concepts"
order: 6.8
path: "/docs/core-concepts/adhar-ai"
---

# Adhar AI

**Adhar AI is the platform's built-in AI layer.** You can ask it questions about your platform, let it investigate a problem, and let it suggest a fix. It looks at the real cluster to answer, and it can never change the cluster by itself: every change it wants becomes a **pull request** that a person reviews and merges.

A few words first:

- An **LLM** (large language model) is a program that reads text and writes text back, such as Claude, GPT or an open model like Qwen. In Adhar every LLM is reached by its **model name**, for example `local/default` or `claude-opus-4-5-20251101`.
- A **prompt** is the text you send to a model. A **token** is a small piece of text, about three quarters of a word. Models are measured and paid for in tokens.
- A **tool** is a small, named action a model may ask to run, such as "list the pods in this namespace" or "read this log".
- An **agent** is a model that works in a loop: it decides which tool to call, reads the result, and repeats until it can answer. A plain chat just answers from what it was told.
- **MCP** (Model Context Protocol) is the open standard for offering tools to an agent. Any MCP-aware program, such as an IDE assistant, can use the same tools.
- A **guardrail** is a check on what goes into or comes out of a model, for example "hide anything that looks like a password".

Adhar AI works on your own models or on an external provider. See [Self-Hosted Models](/docs/core-concepts/models) for running models inside the cluster. To try it step by step, follow [Use Adhar AI](/docs/guides/use-adhar-ai).

> **Status:** `status:in-progress` — the AI gateway, the agent runtime, the eight MCP tool servers, the Console assistant, the `adhar ai` commands, k8sgpt, PR-Agent, `AgentWorkload` and Langfuse tracing are built and on in the production profile. Reads scoped to each person and budgets per person come later. Known issues are listed under [Limits](#limits).

## Why it is built this way

An AI agent with a cluster-admin login and a `kubectl apply` tool is a back door. A cleverly worded log line, an issue description or a web page could steer it into changing production, and nobody would have reviewed the change.

So Adhar gives the agent exactly what a careful new colleague gets, and no more:

- **It reads, it does not apply.** Its own account can only look at the cluster. No tool anywhere can apply, patch, delete, restart or sync anything.
- **Its changes are pull requests.** The only write is opening a pull request in the platform's Gitea. It follows the same path as yours: review, CI, merge, then Argo CD.
- **One door for all AI traffic.** Every model call and every shared tool call passes one gateway. It checks who is calling, hides secrets, counts the cost and records a trace.
- **One key, kept on the server.** An external provider key lives in the secrets store. Your laptop never holds it.

## How the parts fit together

```diagram
ncc-ai-surfaces
```

| Package | What it does | Production profile | Local profile |
|---|---|---|---|
| `agentgateway` | The **AI gateway**: one door for model calls and shared tools | On | Off |
| `adhar-ai` | The **agent runtime** and the **eight MCP tool servers** | On | Off |
| `adhar-models` | The platform's own models. See [Self-Hosted Models](/docs/core-concepts/models) | On | Off |
| `k8sgpt` | Scans the cluster for broken objects and explains each one | On | Off |
| `pr-agent` | Reviews every pull request in Gitea | On | Off |
| `langfuse` | Shows every model call as a trace | On | Off |

All of them run on the control plane. Data planes need no AI parts. Nothing else on the platform depends on them, so the platform runs normally when they are off or have no model to use.

## Ways to use it

| Way in | What it does | Can it use tools? |
|---|---|---|
| `adhar ai ask "…"` | One question, one answer. A short summary of this cluster is sent with it | No |
| `adhar ai chat` | A conversation that remembers what was said | No |
| `adhar ai diagnose <app>` | An agent finds what is broken: unhealthy pods, their logs and events, the Argo CD application. It ends with the cause, the evidence and the fix | Yes: reads, and one proposal at `suggest` |
| `adhar ai explain <kind/name>` | An agent explains one live object and whether it needs attention | Yes: reads, and one proposal at `suggest` |
| `adhar ai agent "…"` | An agent does a task you describe | Yes: reads, and one proposal at `suggest` |
| The Console assistant | Press **⌘K** anywhere, or open **/ai** for a full page. Pick a helper (Reliability, Delivery, Security, FinOps, Platform guide, Review, Design) or **Adhar AI**, which hands the work to the agent runtime and is the one that can open pull requests | Yes |
| Event-driven helpers | The runtime reacts to events: `alert-triage` (an Alertmanager alert), `drift-explain` (an Argo CD notification), `cost-advisor` (a schedule), `upgrade-preflight` (on request) and `build-failure` (a failed Tekton run) | Yes |
| PR-Agent | Comments on every Gitea pull request: a description, a review and suggested improvements. Write `/review`, `/describe`, `/improve` or `/ask "…"` in a comment to ask again | Reads the change |
| k8sgpt | Every ten minutes, 22 checks walk the cluster (pods, Services that select nothing, stuck volume claims, unattached routes and more). It writes one `Result` object per problem: `kubectl -n adhar-system get results.core.k8sgpt.ai` | No |
| Your own MCP client | Point an IDE assistant or Claude Code at `https://mcp.<host>/mcp` with your platform token. It gets the same tools, under the same rules. See [Connect your own MCP client](/docs/reference/mcp-servers#connect-your-own-mcp-client) | Yes |
| Your own code | Send an OpenAI-style request to `https://ai.<host>/v1/chat/completions`. An agent you build runs as an [`AgentWorkload`](/docs/reference/ai-api#agentworkload) | Your choice |

The runtime also has **chores**: scheduled jobs such as `certificate-expiry` or `cost-outliers`. Every chore ships turned off, and in "report only" mode once you turn it on.

## What an agent does

An agent runs a loop:

1. It reads your task and the list of tools it may use.
2. It asks the model what to do next. The model either calls a tool or answers.
3. A tool call runs, and its result goes back to the model.
4. It repeats until the model answers, or the step budget runs out.

The budgets come from the cluster: at most **12 steps** and **40 tool calls** per run by default. A run that hits them is asked to answer with what it found.

There are two loops, and they differ in where they run:

| | `adhar ai agent`, `diagnose`, `explain` | The agent runtime (Console, helpers, the runtime's `/chat`) |
|---|---|---|
| **Runs** | On your machine | In the cluster, as `adhar-ai-runtime` |
| **Reads with** | Your own kubeconfig: it sees what you can see | The shared `adhar-ai` account (see [Identity](#identity-and-access)) |
| **Tools** | Nine built-in reads: `kube_get`, `kube_list`, `pod_issues`, `pod_logs`, `k8s_events`, `argo_apps`, `platform_status`, `docs_search`, `package_info`. Add `--mcp` to also offer the shared MCP tools | The MCP tools, split among specialist agents: `incident`, `platform`, `delivery`, `release`, `security`, `cost`, `data`, `guide` |
| **A proposed change** | `propose_change` records it and prints it at the end. You commit and push it yourself | Opens a Gitea pull request |
| **Model calls** | Through the AI gateway, with your platform token | Through the AI gateway, with your token, or the runtime's own when nobody is signed in |

Every tool call is printed as it happens in the CLI, and recorded in the runtime, so you can follow how an answer was reached.

## MCP tools, by area

The `adhar-ai` package runs one **MCP tool server** per area. The gateway joins all eight into one endpoint, `https://mcp.<host>/mcp`, so a client needs one address and one token. Each tool name gets its server's name in front, for example `cluster_list_pods` or `gitops_propose_change`.

| Server | Read tools | Write tools (open a pull request) |
|---|---|---|
| `cluster` | `list_pods`, `describe`, `get_events`, `logs`, `list_resources`, `resource_health`, `insights` (k8sgpt's findings), `models` | — |
| `observability` | `promql`, `logql`, `traceql`, `slo_burn`, `correlate`, `model_metrics` | — |
| `cost` | `cost_by`, `budget_status`, `showback` | — |
| `delivery` | `pipeline_runs`, `pipeline_run`, `builds`, `build_logs`, `promotions`, `previews` | — |
| `gitops` | `app_status`, `sync_status`, `app_diff` | `propose_change` |
| `provision` | `list_xrs`, `xr_status` | `propose_xr` |
| `security` | `findings`, `policy_explain`, `posture` | `propose_exception` |
| `catalog` | `search_packages`, `template_params` | `scaffold` |

That is 37 tools, and four of them write. Each write tool does one thing: it makes a branch in Gitea, commits files and opens a pull request.

Who may call which server is decided by your Keycloak group:

| Group | Model calls | `cluster`, `observability`, `cost`, `delivery` | `gitops`, `provision`, `security`, `catalog` |
|---|---|---|---|
| `platform-admin` | Yes | Yes | Yes |
| `platform-developer` | Yes | Yes | No |
| `platform-viewer`, or no group | No | No | No |

A viewer gets nothing, because every model call costs money.

Every tool's arguments, results and limits, the errors, the audit trail, and how to connect Claude Code, Cursor, VS Code or Claude Desktop are in the [MCP Servers reference](/docs/reference/mcp-servers).

## Autonomy levels

**Autonomy** is how much an agent may do without a person. Adhar has four levels:

```diagram
ncc-ai-autonomy
```

| Level | What the agent may do |
|---|---|
| `read-only` | Look and answer. It is not even shown a write tool, and one called anyway is refused |
| `suggest` (the default) | Propose **one** change. The run stops there, so a person reads one proposal, not a chain of them |
| `approve-to-apply` | Keep working after a proposal, for example to check it. A person still merges every pull request |
| `scoped` | Run unattended, but only inside a smaller allow-list, `writePolicy.scoped`. That list is empty when shipped, so this level can write nothing until an operator fills it in |

**Authority only gets smaller.** The level in the cluster is a **ceiling**. Each step can lower it, and nothing can raise it:

1. The `adhar-ai-config` ConfigMap sets the ceiling. It is part of the stack, so changing it is a reviewed commit, not a switch.
2. Each event-driven helper and each specialist agent may have a lower ceiling of its own.
3. One run may ask for less: `--autonomy read-only` in the CLI, or the level picker in the Console.
4. A caller who is not in `platform-admin`, or who sent no token, is held at `read-only` by the runtime.

Asking the CLI for more than the ceiling is an error that names the ceiling. It is never quietly lowered, so you never believe a run had more freedom than it did.

```yaml
# adhar-ai-config, key config.yaml (stack/packages/ai/adhar-ai/manifests/agent-runtime.yaml)
autonomy:
  default: suggest              # the ceiling for every run
limits:
  maxSteps: 12
  maxToolCallsPerOp: 40
writePolicy:
  allowedRepos: [packages, environments]
  allowedPathPrefixes: ["packages/", "environments/"]
  scoped:                       # what `scoped` may touch; empty = nothing
    allowedRepos: []
    allowedPathPrefixes: []
```

Every field is in the [Adhar AI API reference](/docs/reference/ai-api#adhar-ai-config).

### Why changes go only through pull requests

```diagram
ncc-ai-write-path
```

- **There is no other write.** No tool in the CLI or the runtime can apply, patch, delete, scale, restart or sync. No wording in a prompt can create a tool that does not exist.
- **Its account cannot change the cluster.** The `adhar-ai` ServiceAccount can only get, list and watch. It cannot read Secrets, apart from its own two (the model key entry and the Gitea bot token).
- **The pull request is the review.** It is opened by the `adhar-ai-bot` Gitea account, on a branch `adhar-ai/<title>-<id>`, with the title prefix `[adhar-ai]` and the label `adhar-ai`. Its body says why, which model wrote it and an audit id. Only the `packages` and `environments` repositories, under the allowed paths, can be targets.
- **A policy watches for mistakes.** The Kyverno policy `adhar-ai-guardrails` reports any change made directly by the agent's account. It is in Audit mode: it reports, and the missing permissions are what actually block.

A change is undone the way any change is: revert the commit.

> **Important:** The autonomy ladder is enforced by the agent runtime and the CLI. A program that calls the shared MCP write tools directly skips the ladder. What still holds for it is the `platform-admin` group check at the gateway and the repository and path allow-list in the tool server.

## Identity and access

The gateway always knows **who** is calling. It checks every request's token: a Keycloak login for people, or a Kubernetes ServiceAccount token made for the gateway for programs. Then your group decides what you may call, as in the table above, and your calls count against your group's budget.

What the agent **reads** depends on the loop:

| | Reads as | So it sees |
|---|---|---|
| `adhar ai agent`, `diagnose`, `explain` | **You**: your kubeconfig | Exactly what you can see. Secret values are hidden even then: only their key names and sizes reach the model |
| The agent runtime and the shared MCP tools | The shared `adhar-ai` ServiceAccount | The whole cluster, read-only, except Secrets. Every allowed caller sees the same |

Writes are the same everywhere: only `platform-admin` can drive one, and it is always a pull request by `adhar-ai-bot`.

Programs have their own identities, each with a narrow grant: the runtime itself (Keycloak client `adhar-ai`), k8sgpt, PR-Agent, and each `AgentWorkload` (its ServiceAccount in `<name>-<environment>`). A ServiceAccount with no grant is refused.

## The AI gateway

**What.** `agentgateway` is the one door for AI traffic. It speaks the OpenAI chat format for models and MCP for tools.

**Why.** One place answers "what happens to an AI request": who sent it, whether they may, what was hidden, what it cost, and where it went. Callers name a model and never learn a provider or a key, so moving from a hosted model to your own is a change of name, not a redeploy.

**How.**

```diagram
ncc-ai-gateway
```

| Address | What it is |
|---|---|
| `https://ai.<host>/v1/chat/completions` | Model calls, OpenAI format. Also `/v1/embeddings` and `/v1/models` |
| `https://mcp.<host>/mcp` | All eight MCP tool servers as one endpoint |
| `http://adhar-ai-gateway.adhar-system.svc.cluster.local:8080/v1` | The same model endpoint from inside the cluster |
| `https://agent.<host>` | The agent runtime itself (`/chat`, `/tasks`, `/findings`). It does not pass the gateway; it checks tokens itself |

**Routing by model name.** The gateway reads `model` from the request and picks where it goes:

| Model name | Goes to | Needs |
|---|---|---|
| A name a platform `Model` serves (`local/default`, `local/fast`, `local/embedding`, …) | That model, inside the cluster | Nothing |
| `claude-*`, `anthropic/*` | Anthropic | An Anthropic key |
| `gpt-*`, `o1-*`, `chatgpt-*`, `openai/*` | OpenAI, or any OpenAI-compatible provider such as OpenRouter | An OpenAI-slot key |
| Any other `local/*` or `vllm/*` | The opt-in `llm-d` router | `llm-d` turned on, else 503 |
| Anything else, including no `model` at all | `local/default` when your own models are on and the external provider is off; otherwise the OpenAI-compatible provider | — |

`adhar ai models --routes` prints this table from your CLI.

**Fallback.** The gateway sends a request to one place and does not retry elsewhere. The agent runtime does: it has a **primary** and a **secondary** model, and when the primary still fails after its retries (provider down, an error, no key), it asks the secondary. A budget or permission refusal is never retried.

**Which model answers.** It depends on where your own models run, because a model on a CPU node can take minutes to read a long prompt:

| Your own models | External key | Primary (Console, agents, `adhar ai`) | Secondary |
|---|---|---|---|
| On GPU nodes | Set | `local/default` | The external model |
| On a CPU node | Set | The external model | `local/default` |
| On, either kind of node | None | `local/default` | `local/fast`, when served |
| Off | Set | The external model | None |

Background work (embeddings, the knowledge re-index and k8sgpt) stays on your own models in every row where they are on. The setting `globalSettings.ai.models.serve` can force either behaviour. See [Self-Hosted Models → Which model answers what](/docs/core-concepts/models#which-model-answers-what).

**Guardrails.** They ship lenient on purpose, so they show you what happens before they block anything:

| Check | On the prompt | On the answer |
|---|---|---|
| Secrets: AWS keys, `sk-` keys, JWTs, private keys, bearer headers, database URLs, `password=…` | **Masked**: replaced with `<masked>` before the prompt leaves the cluster | Masked |
| Personal data: card numbers, social security numbers, emails, phone numbers | **Audited**: counted and logged, not changed | Card and social security numbers audited |

Each check says in `stack/packages/ai/agentgateway/manifests/guardrails.yaml` which one field to change to make it block.

**Budgets.** The gateway limits requests per minute and tokens per hour for each kind of caller:

| Caller | Requests per minute (burst) | Tokens per hour |
|---|---|---|
| `platform-admin` | 120 (60) | 250,000 |
| PR-Agent | 60 (30) | 250,000 |
| An `AgentWorkload` in `prod` | 120 (60) | 250,000 |
| Any other ServiceAccount (dev and test agents, k8sgpt) | 60 (30) | 50,000 |
| Everyone else let in (`platform-developer`, and the runtime's own calls) | 60 (30) | 100,000 |

A caller over budget gets **429**. These limits are shared by everyone in the same row, and they count per gateway replica: exact today because the gateway runs one replica. [Use Adhar AI](/docs/guides/use-adhar-ai#step-6--set-a-budget) shows how to change them.

## API keys

You need a provider **API key** only to use an external model. On a cloud, the platform's own models answer without one. When those models run on a CPU node, a key also makes the Console and the agents fast: they then use the external model, and your own model becomes the fallback.

The key lives in one place: the secrets store (OpenBao) at `secret/adhar-ai/llm`. External Secrets copies it into the Secret `adhar-ai-llm` in `adhar-system`, and only the gateway reads it. It is never in Git, never on your laptop, never in a prompt, and no command can print it back.

There are three ways to give it, and none of them writes the key to a file:

| When | How |
|---|---|
| Declared in config | `globalSettings.ai.external` in `config.yaml` says **which** provider and model. It never holds the key. See the [Model API reference](/docs/reference/model-api) |
| Before `adhar up` | `export ADHAR_AI_LLM_API_KEY=…` (and optionally `ADHAR_AI_LLM_PROVIDER`, `_MODEL`, `_ENDPOINT`). `adhar up` keeps it in a cluster-only Secret, and the OpenBao setup Job imports it once |
| On a running platform | `adhar ai key set`: it asks for the key with echo off, or reads `$ADHAR_AI_LLM_API_KEY` with `--from-env` |

Providers: `anthropic` (the default), `openai`, `openrouter`, `openai-compatible` (needs `--endpoint` and `--model`) and `local` (no key). `huggingface` stores the token the platform uses to download gated models. Setting one provider never erases another, so you can hold an Anthropic and an OpenAI key at once.

`adhar ai key status` shows which slots hold a key, never the key. It also shows which model answers and why, in four rows: `Primary`, `Secondary`, `Rewrite / rerank` and `Background`. When a new key changes which model answers, the Console and the agent runtime restart by themselves within a few minutes to pick it up. The Gitea account that opens pull requests needs nothing from you: a setup Job creates `adhar-ai-bot` and its token.

## Knowledge and search

An answer is only as good as what the agent knows. Before it answers, the runtime **searches** its own knowledge base and adds the best matches to the prompt. This is called *grounding*: the answer is based on your platform, and the sources it used come back with it (`grounded_on`).

| Source | What it answers |
|---|---|
| The platform's documentation, examples, changelog and CLI reference, shipped with the controller | "How do I…?", "Why is it built this way?" |
| The `packages` and `environments` repositories in Gitea | "What is installed, and with which settings?" |
| The tool list | "What can you do for me?" |
| The live cluster, including k8sgpt's findings | "What is running right now, and is it healthy?" |
| Earlier findings of the helpers, and notes people add | "Have we seen this before?" |

Where it is kept:

- **Search index:** a Qdrant collection, `adhar_knowledge`, asked for as a platform `Vector`.
- **Knowledge graph:** how things connect, in the platform's shared Neo4j.
- **Runtime state:** conversations, runs and tasks, in a PostgreSQL database, `adhar-ai-rag`.

The runtime refreshes the knowledge base every **30 minutes**, and re-embeds only what changed. A CronJob, `adhar-ai-knowledge-reindex`, runs the same refresh at 02:15 every night; start it by hand with `kubectl -n adhar-system create job --from=cronjob/adhar-ai-knowledge-reindex reindex-now`. Each question fetches 24 candidates and keeps the best 6. Two small extra model calls, a rewrite of the question and a re-ranking of results, improve the match; they use the fast model when one is served, or the external model when that is the primary.

When a store is missing, search falls back to plain word matching and still answers.

## Observability

Every AI call leaves a trail:

| Where | What you see |
|---|---|
| **Langfuse** (`https://langfuse.<host>`) | Every model call through the gateway as a trace: the prompt, the answer, the model, tokens, cost and time. Sign in with Keycloak; `platform-admin` and `platform-engineer` are let in. Project `adhar-platform` |
| **Tempo** (Grafana → Explore) | The same spans, plus every MCP tool call, joined to the rest of the platform's traces |
| **Grafana → AI → Gateway & Runtime** | Requests, latency, tokens and cost per model, guardrail hits, MCP tool calls and errors, agent runs and k8sgpt |
| **Grafana → AI → Model Serving** | Your own models. See [Self-Hosted Models](/docs/core-concepts/models#monitoring) |
| **Loki** | One audit line per tool call from each MCP server: the tool, its arguments (secrets hidden), the decision. Who asked is in the gateway's trace. See [MCP Servers → Audit and tracing](/docs/reference/mcp-servers#audit-and-tracing) |

Traces leave the gateway once, through Alloy, which sends every span to Tempo and the spans that name a model on to Langfuse. Alerts fire when an `AgentWorkload` passes its declared budget, and when PR-Agent runs over its own.

## Security

- **No apply path.** The agent cannot change the cluster: read-only account, no apply tools, pull requests only.
- **Keys stay server-side.** The gateway holds provider keys; callers never see them. OpenBao refuses `platform-developer` and `platform-viewer` on `adhar-ai/*`.
- **Secrets stay out of prompts.** The CLI hides Secret values. The runtime's account cannot read Secrets. The gateway masks anything that looks like a credential in a prompt.
- **Least access for programs.** Each program has its own identity and a grant for only what it needs. An `AgentWorkload` gets its own namespace with no outgoing traffic except DNS, the gateway and telemetry.
- **Everything is recorded.** Traces, metrics and one audit line per tool call.

> **Warning:** The agent runtime's own address, `https://agent.<host>`, answers callers who send **no token**. They are held at `read-only`, but they can still ask questions that the runtime answers with its cluster-wide read access. On a platform reachable from the internet, set `ADHAR_AI_REQUIRE_AUTH: "true"` on the `adhar-ai-runtime` Deployment in your stack and run `adhar upgrade`. See [Security Best Practices](/docs/security/security-best-practices#ai-agents).

> **Note:** Masking does not apply to **streamed** answers, and the Console assistant streams. Treat the prompt-side mask as the real control.

## Local and production

| | Local (Kind) | Production profile (any cloud or your own hosts) |
|---|---|---|
| AI packages | All off | `adhar-ai`, `agentgateway`, `k8sgpt`, `pr-agent`, `adhar-models` and `langfuse` on |
| Models | No platform models by default; add an external key | On GPU nodes the platform's own models answer first, and a key is optional and becomes the secondary. On a CPU node a key becomes the primary for the Console and the agents |
| Knowledge graph and traces | Neo4j, Tempo and Langfuse are off, so search uses the index alone and there are no traces | All on |
| Turn it on | With an editable stack copy: `adhar stack enable openbao adhar-ai agentgateway`, then `adhar upgrade`, then `adhar ai key set`. OpenBao is needed because the key is kept there | Already on |

`adhar ai status` tells you, part by part, what is installed, which key is set, and what to do next.

## Limits

| Limit | Status |
|---|---|
| The runtime and the MCP tools read with one shared account, not as the person asking. Reads scoped to each person are designed but not built | `status:planned` |
| Budgets are per kind of caller and per gateway replica, not per person. A true budget per person needs a rate-limit service the platform does not run yet | `status:planned` |
| A pull request records the model and an audit id, but not the name of the person who asked | `status:planned` |
| `adhar ai agent --mcp` treats some read tools as writes (`gitops_sync_status`, the `provision_*` reads) and refuses `gitops_propose_change`, because it expects a single `path` argument. Use the built-in tools, or the Console, for these | `status:in-progress` |
| `adhar ai agent --mcp` treats `catalog_scaffold` as a read, so for a `platform-admin` it opens a pull request without asking, at any autonomy level | `status:in-progress` |
| Tool calls through `https://mcp.<host>/mcp` have no rate limit or budget; the gateway's budgets cover model calls only. See [MCP Servers → Rate limits](/docs/reference/mcp-servers#rate-limits-and-budgets) | `status:complete` |
| The nightly re-index Job cannot reach the gateway to embed new content in the current `adhar-ai` image. The runtime's own 30-minute refresh does that work meanwhile | `status:in-progress` |
| When an MCP server restarts, the runtime keeps its old tool list until it restarts too: `kubectl -n adhar-system rollout restart deployment adhar-ai-runtime` | `status:in-progress` |
| `docs_search` in the CLI works only when you run `adhar` inside a checkout of the Adhar repository | `status:complete` |
| An `AgentWorkload`'s own `budget` is measured and alerted on, not enforced; its environment's gateway limits are what block | `status:complete` |
| A small model may answer without calling any tool. The CLI then warns that the answer was not checked against the cluster | `status:complete` |

## Next steps

- **[Use Adhar AI](/docs/guides/use-adhar-ai)**: give it a model, ask, diagnose, propose a fix, set a budget, read the trace
- **[Adhar AI API reference](/docs/reference/ai-api)**: `AgentWorkload`, `adhar-ai-config`, the key entry and the HTTP endpoints
- **[Self-Hosted Models](/docs/core-concepts/models)**: run open models inside the cluster
- **[CLI Reference](/docs/reference/cli#adhar-ai)**: every `adhar ai` command and flag
