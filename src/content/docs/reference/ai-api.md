---
title: "Adhar AI API Reference"
section: "Reference"
order: 3.8
path: "/docs/reference/ai-api"
---

# Adhar AI API Reference

This page lists every object, setting and endpoint of [Adhar AI](/docs/core-concepts/adhar-ai). For a walk-through, see [Use Adhar AI](/docs/guides/use-adhar-ai). For the `Model` object and `globalSettings.ai.models`, see the [Model API reference](/docs/reference/model-api).

> **Status:** `status:complete` — every object, setting and endpoint on this page is built. The gaps in what they do are listed in [Adhar AI → Limits](/docs/core-concepts/adhar-ai#limits).

## At a glance

| Thing | Kind | Where it lives | Who changes it |
|---|---|---|---|
| [`AgentWorkload`](#agentworkload) | Platform API, `platform.adhar.io/v1alpha1` | The namespace that owns the agent | You, in Git |
| [`adhar-ai-config`](#adhar-ai-config) | ConfigMap | `adhar-system`, in the stack at `packages/ai/adhar-ai/manifests/agent-runtime.yaml` | Platform admins, in Git |
| [The provider key entry](#the-provider-key-entry) | OpenBao entry `secret/adhar-ai/llm`, copied to Secret `adhar-ai-llm` | OpenBao, `adhar-system` | `adhar ai key set`, or `adhar up` |
| [`globalSettings.ai`](#configyaml-globalsettingsai) | `config.yaml` section | Your config file | You, in Git |
| [Gateway budgets and guardrails](#gateway-budgets-and-guardrails) | `AgentgatewayPolicy` | `adhar-system`, in the stack at `packages/ai/agentgateway/manifests/guardrails.yaml` | Platform admins, in Git |
| [HTTP endpoints](#http-endpoints) | OpenAI, MCP and the runtime API | `ai.<host>`, `mcp.<host>`, `agent.<host>` | — |
| [MCP servers and tools](/docs/reference/mcp-servers) | Eight MCP servers, 37 tools, one endpoint | `adhar-system`, in the stack at `packages/ai/adhar-ai/manifests/mcp-servers.yaml` | Platform admins, in Git |

## AgentWorkload

An **`AgentWorkload`** is the safe box for one AI agent that you build and run yourself, in one environment. You declare which models and tools it may use and how much it may spend; the platform builds everything else.

### A complete example

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: AgentWorkload
metadata:
  name: invoice-triage
  namespace: team-payments          # the namespace that owns the agent
spec:
  parameters:
    name: invoice-triage            # its namespace becomes invoice-triage-dev
    environment: dev                # dev | test | prod
    owner: payments
    project: payments-api
    team: payments
    models:
      allow:                        # exact names or RE2 patterns; empty = no model at all
        - local/.*
        - claude-.*
    tools:
      allow:                        # MCP servers it may call; empty = no tool at all
        - cluster
        - observability
    budget:
      tokensPerHour: 200000         # alert above this
      requestsPerMinute: 60
    resources:                      # the namespace's ResourceQuota
      cpu: "2"
      memory: 4Gi
      pods: 10
    network:
      allowNamespaces: []           # DNS, the AI gateway and telemetry are always allowed
      allowCIDRs: []
      allowIngressFrom: []
```

Your agent's own code (its Deployment) goes into the namespace this creates, through its ordinary `deploy/` files. The `AgentWorkload` owns the box, not the program.

### `spec.parameters`

| Field | Type | Default | What it does |
|---|---|---|---|
| `name` | string, required | — | The agent's name. Lower-case letters, digits and `-`, at most 40 characters. Its namespace is `<name>-<environment>` |
| `environment` | `dev` \| `test` \| `prod`, required | — | Which environment this copy runs in. It also picks the gateway budget tier: `prod` agents get the larger one |
| `owner` | string | — | The owning team, shown in audit and dashboards |
| `models.allow` | list of strings | `[]` | Model names the agent may ask for, as exact names or RE2 patterns, joined into `^(a\|b)$`. **Empty means no model** |
| `tools.allow` | list of strings | `[]` | MCP servers the agent may call: `cluster`, `observability`, `cost`, `delivery`, `gitops`, `provision`, `security`, `catalog`. **Empty means no tool**; the agent's tool list comes back empty. Each server's tools are in the [MCP Servers reference](/docs/reference/mcp-servers#servers-and-tools) |
| `budget.tokensPerHour` | integer | `100000` | An alert fires when the agent uses more than this in an hour. It does not block |
| `budget.requestsPerMinute` | integer | `60` | Declared request rate. It is quoted in the alert that fires when the gateway keeps answering 429; the environment's gateway limit is what blocks |
| `resources.cpu` / `memory` / `pods` | string / string / integer | `"2"` / `4Gi` / `10` | The namespace's ResourceQuota |
| `network.allowNamespaces` | list | `[]` | More namespaces it may reach |
| `network.allowCIDRs` | list | `[]` | More IP ranges it may reach, such as an external API |
| `network.allowIngressFrom` | list | `[]` | Namespaces that may call into the agent. The platform Gateway is always allowed |
| `project` / `team` / `organisation` | string | `adhar` / `platform` / `adhar` | Labels for attribution and policy. The organisation of the owning namespace wins over the parameter |
| `labels` | map | — | Extra labels |

### What it creates

| Object | Where | What it is for |
|---|---|---|
| Namespace `<name>-<environment>` | — | Labelled `adhar.io/agent-isolation: "true"`, so the policies and dashboards know it is an agent's |
| ServiceAccount `agent` | The agent's namespace | The agent's identity on the gateway. Its token is not mounted by default; the pod asks for a token with the audience `agentgateway` |
| ResourceQuota and LimitRange | The agent's namespace | The size of the box |
| NetworkPolicy | The agent's namespace | Nothing in or out, except DNS, the AI gateway, telemetry and what `network` adds |
| Two gateway rules | `adhar-system` | Let this identity, and only it, call the models in `models.allow` and the servers in `tools.allow`. The gateway refuses every other ServiceAccount by default |
| PrometheusRule | `adhar-system` | The budget alerts, from the gateway's per-agent metrics |

Two policies from the `adhar-ai` package watch pods in agent namespaces. `agent-workload-guardrails` reports pods that break the box's rules (Audit mode). `agent-workload-identity` adds `ADHAR_AGENT` and `ADHAR_ENVIRONMENT` to each pod, so its telemetry carries the agent's name.

The gateway sees the agent as `system:serviceaccount:<name>-<environment>:agent`.

### Status

| Field | Meaning |
|---|---|
| `status.ready` | `true` when everything above exists |
| `status.namespace` | The agent's namespace |
| `status.serviceAccount`, `status.identity` | The account, and the name the gateway sees |
| `status.modelsSummary` | The allowed models, shown by `kubectl get agentworkloads` |
| `status.phase`, `status.message` | What it is doing, in words |

```bash
kubectl get agentworkloads -A          # short names: agent, agents
adhar get agents                       # every agent, its models, tools and budget
adhar get agents invoice-triage -o json
```

An `Application` with `type: ai` makes an `AgentWorkload` for you. See [Control Plane](/docs/core-concepts/control-plane).

## adhar-ai-config

These are the agent runtime's settings, and the ceiling that the CLI's agent obeys too. They live in the ConfigMap `adhar-ai-config` in `adhar-system`, key `config.yaml`, shipped in `packages/ai/adhar-ai/manifests/agent-runtime.yaml`. Argo CD keeps it in line with Git, so change it in your stack copy and run `adhar upgrade`.

```yaml
autonomy:
  default: suggest                    # read-only | suggest | approve-to-apply | scoped
limits:
  maxSteps: 12                        # model turns per run
  maxToolCallsPerOp: 40               # tool calls per run
writePolicy:
  allowedRepos: [packages, environments]
  allowedPathPrefixes: ["packages/", "environments/"]
  scoped:                             # the narrower list for `scoped`; empty = no write
    allowedRepos: []
    allowedPathPrefixes: []
operators:                            # event-driven helpers
  alert-triage:      {trigger: alertmanager,          autonomy: suggest,   allowedTools: [promql, logql, app_status, correlate, propose_change]}
  drift-explain:     {trigger: argocd-notifications,  autonomy: read-only, allowedTools: [app_status, app_diff, sync_status]}
  cost-advisor:      {trigger: cron,                  autonomy: suggest,   allowedTools: [cost_by, budget_status, showback, propose_change]}
  upgrade-preflight: {trigger: manual,                autonomy: suggest,   allowedTools: [resource_health, app_status, findings, propose_change]}
  build-failure:     {trigger: tekton,                autonomy: suggest,   allowedTools: [pipeline_runs, pipeline_run, build_logs, builds, propose_change]}
rag:
  enabled: true
  k: 6                                # search results added to each prompt
  candidates: 24                      # results fetched before re-ranking
  rerank: true                        # one small extra model call per question
  rewrite: true                       # one small extra model call per question
# agents: {}                          # optional overlay on the specialist agents
# chores: {}                          # optional: turn scheduled chores on
```

| Field | What it does |
|---|---|
| `autonomy.default` | The **ceiling** for every run. A run, a helper or an agent may only be lower. See [Autonomy levels](/docs/core-concepts/adhar-ai#autonomy-levels) |
| `limits.maxSteps` | The most model turns in one run. `adhar ai agent --max-steps` may only lower it |
| `limits.maxToolCallsPerOp` | The most tool calls in one run. Past it, the agent is told to answer with what it has |
| `writePolicy.allowedRepos`, `allowedPathPrefixes` | Where a proposal may write. Checked in the runtime, again in the tool server that holds the Gitea token, and in the CLI |
| `writePolicy.scoped.*` | The smaller list `scoped` runs under. Empty on purpose: `scoped` writes nothing until you fill it |
| `operators.<name>` | Each event-driven helper: what starts it, its own autonomy (never above the ceiling) and the tools it may call |
| `agents.<name>` | Optional. Changes one shipped specialist agent (`incident`, `platform`, `delivery`, `release`, `security`, `cost`, `data`, `guide`) or adds one: `role`, `instructions`, `tools`, `ceiling`, `keywords`, `escalatesTo`. Agents you do not name keep their shipped settings |
| `chores.<name>` | Optional. Turns a scheduled chore on: `enabled`, `dryRun` (default `true`: report only), `intervalSeconds`, `maxProposals`. Shipped chores: `certificate-expiry`, `drift-reconciliation`, `orphaned-resources`, `failing-scorecards`, `cost-outliers`, `security-findings`, `cluster-insights`, `runbook-rot`. An unknown name is ignored with a warning |
| `rag.*` | How many search results each prompt gets, and the two extra calls that improve them |

The runtime also reads environment variables set on its Deployment, in the same file. The ones you may want to change:

| Variable | Default | What it does |
|---|---|---|
| `ADHAR_AI_REQUIRE_AUTH` | not set (`false`) | `true` refuses callers with no token. When not set, they are answered at `read-only` |
| `ADHAR_AI_WRITE_GROUPS` | `platform-admin` | Keycloak groups that may drive a write |
| `ADHAR_AI_KNOWLEDGE_REFRESH_SECONDS` | `1800` | How often the knowledge base refreshes |

## The provider key entry

The key for an external model provider lives in OpenBao at `secret/adhar-ai/llm`. External Secrets copies it into the Secret `adhar-ai-llm` in `adhar-system`. Only the AI gateway reads the key fields.

You do not write this entry by hand: `adhar up` (from `ADHAR_AI_LLM_*`) and `adhar ai key set` write it. Every property must exist, even as an empty string; a missing one fails the whole copy.

| Property | What it holds |
|---|---|
| `PROVIDER` | `claude`, `openai`, `openai-compatible` or `local`. The provider `anthropic` is stored as `claude`, and `openrouter` as `openai` with OpenRouter's base URL in `ENDPOINT` |
| `MODEL` | The model the key is for |
| `ENDPOINT` | The base URL, for an OpenAI-compatible provider |
| `API_KEY`, `ANTHROPIC_API_KEY` | The Anthropic key |
| `OPENAI_API_KEY` | The key for OpenAI or an OpenAI-compatible provider such as OpenRouter |
| `BUDGET_PER_USER_DAILY_TOKENS`, `BUDGET_PER_OP_MAX_TOOL_CALLS` | Figures shown by `adhar ai budget`. The gateway does not enforce them; see [Gateway budgets](#gateway-budgets-and-guardrails) |

The Secret `adhar-ai-llm` also carries values worked out from `globalSettings.ai`, which the runtime, the Console and the CLI read:

| Key | Your own models on, answering everything | Your own models on, interactive requests sent out | Your own models off |
|---|---|---|---|
| `PRIMARY_MODEL` | `local/default` | The external `MODEL` | `MODEL` |
| `SECONDARY_MODEL` | The external `MODEL` when one is keyed, else `local/fast` | `local/default` | empty: no fallback |
| `FAST_MODEL` | `local/fast`, when served | The external `MODEL` | empty: the primary is used |
| `EMBEDDING_MODEL` | `local/embedding`, when served | `local/embedding`, when served | empty |
| `MODELS_PLACEMENT` | `gpu` or `cpu`: where the models run | `gpu` or `cpu` | empty |
| `MODELS_SERVE` | The `serve` setting: `auto`, `interactive` or `background` | `auto` or `background` | `auto` |
| `MODELS_ENABLED`, `EXTERNAL_ENABLED` | `true` / `false`: the platform's AI posture | | |

Interactive requests are sent out when the external provider is on and holds a key, and either the models run on a CPU node or `globalSettings.ai.models.serve` is `background`. `serve: interactive` keeps every request local. Until a key is set, the first column applies. The Console and the agent runtime use `PRIMARY_MODEL` and `SECONDARY_MODEL`; the runtime's query rewrite and rerank use `FAST_MODEL`. Embeddings and the knowledge re-index always use `EMBEDDING_MODEL`, and k8sgpt stays on the platform's own models too. The rules are in the [Model API reference](/docs/reference/model-api#which-model-answers).

The Console and the agent runtime read these values when they start. The CronJob `adhar-ai-secret-reload` checks every two minutes and restarts them when a value they read has changed, so a new key or model takes effect without a manual restart.

`adhar up` reads these environment variables (never put the key in a file):

| Variable | What it is |
|---|---|
| `ADHAR_AI_LLM_API_KEY` | The provider key |
| `ADHAR_AI_LLM_PROVIDER` | `anthropic`, `openai`, `openrouter`, `openai-compatible` or `local`. When not set, it is guessed from the key: `sk-ant-` is Anthropic, `sk-or-` is OpenRouter, anything else OpenAI |
| `ADHAR_AI_LLM_MODEL`, `ADHAR_AI_LLM_ENDPOINT` | Model and base URL. `globalSettings.ai.external` wins over them, field by field |
| `ADHAR_HF_TOKEN` | The Hugging Face token for gated models, stored at `secret/huggingface` |

`adhar up` stores the key in a cluster-only Secret, `adhar-ai-llm-seed`, and the OpenBao setup Job imports it **once**. A later `adhar ai key set` is not overwritten.

## config.yaml: globalSettings.ai

```yaml
globalSettings:
  ai:
    models:                     # the platform's own models
      enabled: true             # on by default on a cloud; off on Kind
      serve: auto               # auto | interactive | background: what the models answer once a key is set
    external:                   # an external provider: the secondary on GPU nodes, the interactive model on a CPU node
      enabled: false
      provider: anthropic       # anthropic | openai | openrouter | openai-compatible
      model: ""                 # default: the provider's default
      endpoint: ""              # required for openai-compatible
```

Every `models` key is in the [Model API reference](/docs/reference/model-api). The `external` block never holds the key.

## Gateway budgets and guardrails

Both are `AgentgatewayPolicy` objects in `packages/ai/agentgateway/manifests/guardrails.yaml`. They apply to every route that carries model traffic.

| Policy | What it does | Shipped setting |
|---|---|---|
| `agentgateway-guard-request` | Checks the prompt | Secrets **masked**; card numbers, social security numbers, emails and phone numbers **audited** |
| `agentgateway-guard-response` | Checks the answer | Secrets **masked** (not on streamed answers); card and social security numbers **audited** |
| `agentgateway-budget` | Requests per minute and tokens per hour | See the table below |

The budget rules are below. The first match wins:

| Rule | Matches | Requests per minute (burst) | Tokens per hour |
|---|---|---|---|
| 1 | The `platform-admin` group | 120 (60) | 250,000 |
| 2 | The PR-Agent ServiceAccount | 60 (30) | 250,000 |
| 3 | An agent ServiceAccount in a `-prod` namespace | 120 (60) | 250,000 |
| 4 | Any other ServiceAccount | 60 (30) | 50,000 |
| 5 | Everyone else let in | 60 (30) | 100,000 |

Each limit counts per gateway replica. To change one, edit the rule and run `adhar upgrade`. Each guardrail notes which one field makes it block instead of mask or audit.

## HTTP endpoints

### Models: `https://ai.<host>/v1`

The OpenAI API. Send a Keycloak token (`adhar auth token`) as `Authorization: Bearer …`, and name a model:

```bash
curl -s https://ai.<host>/v1/chat/completions \
  -H "Authorization: Bearer $(adhar auth token)" \
  -H 'Content-Type: application/json' \
  -d '{"model": "local/default", "messages": [{"role": "user", "content": "hello"}]}'
```

| Path | What it does |
|---|---|
| `POST /v1/chat/completions` | A chat completion, with tool calling |
| `POST /v1/embeddings` | Embeddings, for a model that serves them |
| `GET /v1/models` | The model list, where the backend serves one |

Inside the cluster the same API is at `http://adhar-ai-gateway.adhar-system.svc.cluster.local:8080/v1`. Model names and where they go are in [Adhar AI → The AI gateway](/docs/core-concepts/adhar-ai#the-ai-gateway).

### Tools: `https://mcp.<host>/mcp`

MCP over Streamable HTTP, with the same token. Every tool name starts with its server's name, such as `cluster_list_pods`, and your group decides which servers you see. Every server and tool, the errors, and how to connect a client are in the [MCP Servers reference](/docs/reference/mcp-servers).

### The agent runtime: `https://agent.<host>`

The runtime checks the token itself. Requests to it do not go through the gateway.

| Path | What it does |
|---|---|
| `POST /chat` | One agent run, answered in the request |
| `POST /tasks`, `GET /tasks`, `GET /tasks/{id}`, `POST /tasks/{id}/approve` | Runs that outlive the request |
| `GET /agents` | The specialist agents |
| `GET /chores`, `POST /chores/{name}/run` | Scheduled chores |
| `POST /knowledge/search`, `POST /knowledge/refresh` | Search the knowledge base; refresh it now |
| `POST /feedback` | Say whether the sources behind an answer helped |
| `GET /findings` | What the helpers found |
| `POST /operators/{name}/event` | Start an event-driven helper (Alertmanager, Argo CD notifications, Tekton) |
| `GET /healthz` | Health and posture. Never shows a key |

`POST /chat` takes:

| Field | Required | What it is |
|---|---|---|
| `prompt` | yes | The question or task |
| `autonomy` | no | A lower level for this run. It cannot go above the ceiling |
| `model` | no | A model name; default the primary |
| `session` | no | A conversation id, to continue one |
| `agent` | no | A specialist agent by name, instead of letting the runtime choose |

It returns:

| Field | What it is |
|---|---|
| `kind` | `answer`, `proposed` (a pull request was opened), `budget_exhausted` or `error` |
| `text` | The answer |
| `pull_requests` | Each opened pull request: `url`, `title`, `repo`, `branch`, `number` |
| `tool_calls` | Each tool called: `tool`, `args`, `decision` |
| `steps`, `audit_id` | How many turns it took, and the id in the audit log |
| `agent`, `autonomy` | Which specialist answered, and the level it was granted |
| `grounded_on`, `grounding_chunk_ids` | The sources the answer used, and their ids for `/feedback` |

### Status codes

| Code | From | Meaning |
|---|---|---|
| 401 | Gateway | No token, or a token that is not valid |
| 403 | Gateway | Your group, or the program's grant, does not allow this call |
| 429 | Gateway | The caller's budget is used up for now |
| 503 | Gateway | No backend for that model name (for example a `local/*` name nothing serves) |
| 401 | Runtime | A token was sent and is not valid, or `ADHAR_AI_REQUIRE_AUTH` is on and none was sent |
| 503 | Runtime | No agent produced an answer |

## Next steps

- [Adhar AI](/docs/core-concepts/adhar-ai): how the parts fit, and the limits
- [Use Adhar AI](/docs/guides/use-adhar-ai): the walk-through
- [Model API reference](/docs/reference/model-api): the `Model` object and `globalSettings.ai.models`
- [MCP Servers reference](/docs/reference/mcp-servers): every tool, and how to connect your own client
- [CLI Reference](/docs/reference/cli#adhar-ai): every `adhar ai` command
