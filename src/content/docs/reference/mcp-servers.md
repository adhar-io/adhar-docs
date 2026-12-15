---
title: "MCP Servers"
section: "Reference"
order: 3.9
path: "/docs/reference/mcp-servers"
---

# MCP Servers

Adhar offers its platform tools to AI agents through **one MCP endpoint**. Any agent that speaks MCP, such as Claude Code or an IDE assistant, can use it to look at your platform and to propose changes as pull requests. This page lists every server and every tool, shows how to connect a client, and explains the rules that apply to each call.

For how the AI layer fits together, see [Adhar AI](/docs/core-concepts/adhar-ai). For the other AI objects and endpoints, see the [Adhar AI API reference](/docs/reference/ai-api).

> **Status:** `status:complete` — the endpoint, the eight servers and all 37 tools are built and on in the production profile. Known gaps are listed under [Limits](#limits).

## Words first

- **MCP** (Model Context Protocol) is an open standard. It says how an AI program finds tools and calls them.
- A **tool** is one named action an agent may run, such as "list the pods in this namespace". It takes **arguments** and gives back a result.
- A **server** is a program that offers a group of tools. Adhar runs eight, one per area: `cluster`, `observability`, `cost`, `delivery`, `gitops`, `provision`, `security` and `catalog`.
- A **client** is the program that calls the tools: Claude Code, Cursor, VS Code, the `adhar` CLI, or your own agent.
- A **token** is a short-lived pass that proves who you are. Adhar uses a Keycloak login token, sent in the `Authorization` header.
- A **schema** is the description of a tool's arguments: their names, their types and which ones are required. A client reads it to know how to call the tool.

## At a glance

| Thing | Value |
|---|---|
| Endpoint | `https://mcp.<host>/mcp` |
| Transport | Streamable HTTP: JSON-RPC 2.0 messages over HTTP `POST` |
| Sign-in | `Authorization: Bearer <token>`, a Keycloak token from `adhar auth token` |
| Servers | 8, joined into the one endpoint by the AI gateway (`agentgateway`) |
| Tools | 37: 33 reads and 4 writes |
| Tool names | `<server>_<tool>`, for example `cluster_list_pods` |
| What a write does | Opens a pull request in the platform's Gitea. Nothing else |
| Who may call | `platform-developer`: the four read-only servers. `platform-admin`: all eight |

## How a tool call travels

```diagram
ncc-ai-mcp-path
```

1. Your client sends a request to `https://mcp.<host>/mcp` with your token.
2. The platform's edge passes it to the AI gateway, `agentgateway`.
3. The gateway checks the token. No token gives **401**. A token without `platform-developer` or `platform-admin` gives **403**.
4. The gateway shows you only the tools your group may use, and refuses a call to any other tool.
5. It sends the call to the server that owns the tool, and records a trace.
6. The server runs the tool. A read asks a platform API, such as Kubernetes or Prometheus. A write opens a Gitea pull request.
7. The server writes one audit line and sends back the result as one JSON object.

**Why one endpoint?** The tools are split into eight servers so that each one holds only the access it needs. Only the four write servers hold the Gitea bot token, for example. A client should not need eight addresses and eight logins, so the gateway joins them. It also checks every call in one place.

## The endpoint

The gateway joins the eight servers with one `AgentgatewayBackend`. This is the shipped object, shortened (`packages/ai/agentgateway/manifests/mcp-federation.yaml` in the stack):

```yaml
apiVersion: agentgateway.dev/v1alpha1
kind: AgentgatewayBackend
metadata:
  name: adhar-mcp
  namespace: adhar-system
spec:
  mcp:
    failureMode: FailOpen     # a server that is down hides its tools; the rest keep working
    prefixMode: Always        # every tool name starts with its server's name
    sessionRouting: Stateful  # one client session stays on one gateway replica
    targets:
      - name: cluster
        static:
          backendRef: { name: adhar-ai-mcp-cluster }
          port: 8080
          path: /mcp
          protocol: StreamableHTTP
      # observability, cost, delivery, gitops, provision, security, catalog: the same shape
```

What that means for a client:

| Rule | Effect |
|---|---|
| **Addresses** | `https://mcp.<host>/mcp` is the main one. `https://mcp.<host>/` is rewritten to `/mcp`, and `https://ai.<host>/mcp` reaches the same place |
| **Transport** | Streamable HTTP. Each request is a `POST` with a JSON-RPC body. Send `Accept: application/json, text/event-stream`; the answer may come as plain JSON or as one server-sent event |
| **Sessions** | The first call, `initialize`, starts a session. MCP clients carry the session for you |
| **Tool names** | Always `<server>_<tool>`, such as `gitops_propose_change`. Call a tool by this full name. The server itself knows it by the short name (`propose_change`), which is the name in the audit log |
| **Results** | Each tool answers with one JSON object. A client sees it as text content |
| **A server is down** | Its tools drop out of the list and the others keep working (`FailOpen`) |
| **A server's Service is missing** | The gateway rejects the whole backend, so **no** tools are offered. It heals by itself once all eight Services exist |

A first check without any client. It starts a session, so a `200` answer means your token and group were accepted:

```bash
curl -si https://mcp.<host>/mcp \
  -H "Authorization: Bearer $(adhar auth token)" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'
```

> **Note:** The servers are not published one by one. A NetworkPolicy lets only the gateway, the agent runtime and Prometheus reach them. Every outside call goes through the gateway.

## Get and send a token

**What.** The endpoint takes a Keycloak access token for the `adhar` realm.

**Why.** The token says who you are and which groups you are in. The gateway decides what you may call from those groups.

**How.** Sign in once, then print the token:

```bash
adhar auth login <username>       # once; asks for your password
adhar auth token                  # prints the bare token
adhar auth token --show           # who it is for, your groups, and when it expires
```

Send it in every request as:

```text
Authorization: Bearer <token>
```

- A token lasts **30 minutes** (the realm's `accessTokenLifespan` is `1800` seconds). `adhar auth token` refreshes it for you while your session lasts, so running it again always gives a working one.
- A client that keeps a copy of the token, such as Claude Code or a config file, needs a new copy when it expires. Every call then answers **401** until you give it one.
- Locally, add `--insecure` to `adhar auth login` only when your machine does not trust the platform's certificate.

**Programs** do not use a person's token. An agent you build runs as an [`AgentWorkload`](/docs/reference/ai-api#agentworkload) and sends its own Kubernetes ServiceAccount token, made for the audience `agentgateway`.

## Who sees which servers

The gateway decides per **server**, not per tool. This is the shipped rule for tools (`packages/ai/agentgateway/manifests/security.yaml`):

```yaml
apiVersion: agentgateway.dev/v1alpha1
kind: AgentgatewayPolicy
metadata:
  name: agentgateway-mcp-tools-read
  namespace: adhar-system
spec:
  targetRefs:
    - { group: agentgateway.dev, kind: AgentgatewayBackend, name: adhar-mcp }
  backend:
    mcp:
      authorization:
        action: Allow
        policy:
          matchExpressions:
            - >-
              ["platform-developer", "platform-admin", "/platform-developer", "/platform-admin"]
              .exists(g, g in default(jwt.groups, []))
              && !(default(mcp.tool.target, "") in ["gitops", "provision", "security", "catalog"])
```

A second rule, `agentgateway-mcp-tools-write`, lets `platform-admin` use every server. Anything not allowed is refused.

| Caller | Gets in? | Servers it sees | Tools |
|---|---|---|---|
| `platform-admin` | Yes | All eight | 37 |
| `platform-developer` | Yes | `cluster`, `observability`, `cost`, `delivery` | 23 |
| An `AgentWorkload` | Yes, with its ServiceAccount token | Only the servers in its `tools.allow` | Those servers' tools |
| `platform-viewer`, any other group, or no group | No: **403** | None | 0 |
| No token | No: **401** | None | 0 |

- **Your list is filtered.** A tool you may not call is not in your `tools/list` answer, and a call to it is refused.
- **It is per server.** A developer does not see the **read** tools of the four write servers either, such as `gitops_app_status` or `security_findings`.
- **Group names work with or without a leading `/`.** Keycloak writes both forms.
- **A viewer gets nothing**, because the same groups decide model calls, and those cost money.

**Whose eyes the tools use.** All eight servers read with the shared `adhar-ai` ServiceAccount, not with your own account. It may get, list and watch across the cluster, but not read Secrets. So every allowed caller sees the same cluster-wide view.

The `observability` server is the one exception. It reads Prometheus, Loki and Tempo as your **organisation**, from the groups in your token:

| Token | Telemetry it reads |
|---|---|
| `platform-admin` or `platform-developer`, so every person the gateway lets in | Every organisation's |
| `org-<org>`, `org-<org>-admin` or `ws-team-<org>.<team>` | Those organisations' only |
| None of these | Refused with `NoObservabilityTenant` |

## Servers and tools

Every tool, from the code. 33 tools read and 4 write.

| Server | Reads from | Tools | Writes |
|---|---|---|---|
| [`cluster`](#the-cluster-server) | The Kubernetes API | 8 | — |
| [`observability`](#the-observability-server) | Prometheus, Loki, Tempo | 6 | — |
| [`cost`](#the-cost-server) | OpenCost | 3 | — |
| [`delivery`](#the-delivery-server) | Tekton, kpack, Kargo and Argo CD objects | 6 | — |
| [`gitops`](#the-gitops-server) | Argo CD `Application` objects | 4 | `propose_change` |
| [`provision`](#the-provision-server) | Crossplane composite resources | 3 | `propose_xr` |
| [`security`](#the-security-server) | Kyverno policies and policy reports | 4 | `propose_exception` |
| [`catalog`](#the-catalog-server) | The `packages` repository in Gitea, and Argo CD | 3 | `scaffold` |

How to read the tables below:

- **Arguments** are listed as `name` (type, default). An argument with no default is **required**. "optional" means it may be left out.
- Every tool carries a read or write tag in its MCP metadata (`_meta["adhar/access"]`) and the standard `readOnlyHint`, so a client can tell them apart.
- Objects are cleaned before they are sent: `managedFields` and the `last-applied-configuration` annotation are removed.
- **"No cap"** means the tool returns everything it finds. Narrow the call with a namespace or a selector.

### The cluster server

Read-only views of the live cluster.

| Tool | Arguments | What it returns | Limits |
|---|---|---|---|
| `cluster_list_pods` | `namespace` (string, optional: all namespaces), `label_selector` (string, optional) | `count` and `pods`: phase, node, ready count, restarts, each container's state, reason and image, labels | No cap |
| `cluster_describe` | `namespace` (string), `name` (string) | The full spec and status of **one pod** | Pods only |
| `cluster_get_events` | `namespace` (string, optional), `involved_object` (string, optional: one object's name) | `count` and `events`: type, reason, message, count, last time, object | No cap |
| `cluster_logs` | `namespace` (string), `name` (string: the pod), `container` (string, optional), `tail_lines` (integer, `200`) | `pod`, `container` and `lines` | The last `tail_lines` lines. Lines are raw: whatever the app printed |
| `cluster_list_resources` | `group`, `version`, `plural` (strings: the API, such as `cert-manager.io`, `v1`, `certificates`), `namespace` (string, optional) | `kind`, `count` and `items`: a summary per object with the facts that matter for its kind | Summaries only, never whole objects. Known kinds: HTTP, gRPC and TLS routes; CloudNativePG clusters; certificates; external secrets; k8sgpt results; Argo CD applications. Other kinds show their conditions and simple status fields |
| `cluster_resource_health` | `namespace` (string, optional) | `workloads_total`, `workloads_degraded` (fewer ready replicas than wanted), `pods_unhealthy` (not running, or restarted), `healthy` | Deployments only |
| `cluster_insights` | `namespace` (string, optional), `kind` (string, optional, such as `Service`), `limit` (integer, `100`) | What k8sgpt found: `available`, `count`, `by_kind`, `by_namespace` and `results` (the object, its errors, k8sgpt's explanation and the model that wrote it) | `limit` caps `results`; the counts cover all. At most 8 errors and 1,200 characters of explanation per result. Without k8sgpt: `available: false` and a note |
| `cluster_models` | `namespace` (string, optional) | The platform's own models: `available`, `count`, `ready`, `served_names`, `self_hosted`, `models`, `findings` (models not ready, or pods out of memory, crash looping or pending) and `how_to_change` | Without the `Model` API: `available: false` |

### The observability server

Queries on the platform's telemetry, as your organisation (see [Who sees which servers](#who-sees-which-servers)).

| Tool | Arguments | What it returns | Limits |
|---|---|---|---|
| `observability_promql` | `query` (string: PromQL), `range_minutes` (integer, `0`), `step` (string, `60s`) | `query`, `status` and `series`: each series' labels and value, or values over time | `0` runs an instant query. A positive number runs a range query over that many minutes |
| `observability_logql` | `query` (string: LogQL, such as `{namespace="adhar-system"} \|= "error"`), `minutes` (integer, `60`), `limit` (integer, `100`) | `query`, `stream_count` and `streams`: labels and log entries | The last `minutes`, newest first, at most `limit` entries |
| `observability_traceql` | `query` (string: TraceQL, such as `{ duration > 2s }`), `limit` (integer, `20`) | `query` and `traces` | At most `limit` traces, over Tempo's own default search window |
| `observability_slo_burn` | `slo_metric` (string: a PromQL ratio of good events, with the word `WINDOW` where the window goes), `objective` (number, `0.99`), `windows` (string, `5m,1h,6h`) | `objective`, `error_budget` and per window: `good_ratio`, `burn_rate` and the query run | One instant query per window |
| `observability_correlate` | `namespace` (string), `workload` (string), `minutes` (integer, `30`) | One view of a workload: `restarts` per pod, `logs` (lines in the namespace that name the workload) and firing `alerts` for the namespace or workload | At most 50 log lines. A source that fails shows `{"unavailable": "…"}` and the rest still return |
| `observability_model_metrics` | `model` (string, optional: one `Model`'s name) | Per model over the last 5 minutes: `tokens_per_second`, `requests_running`, `queue_depth`, `ttft_p95_seconds`, `kv_cache_usage`, and the `engine` | A llama.cpp model reads `not exported by llama.cpp` for the last two, never zero. No series: a `note` says why |

Queries time out after 60 seconds.

### The cost server

Spending, from OpenCost. A window is a string such as `24h`, `7d` or `30d`.

| Tool | Arguments | What it returns | Limits |
|---|---|---|---|
| `cost_cost_by` | `dimension` (string, `namespace`: or `controller`, `pod`, `node`, `cluster`, `service`, `label:<key>`), `window` (string, `7d`), `top` (integer, `20`) | `dimension`, `window`, `total_cost` and `rows`: name, total, CPU, memory, GPU, volume and network cost, efficiency | The `top` most expensive rows. An unknown dimension is refused with a message that lists the right ones |
| `cost_budget_status` | `monthly_budget` (number), `window` (string, `30d`), `dimension` (string, `namespace`) | `observed_cost`, `projected_monthly`, `monthly_budget`, `over_budget`, `pct_of_budget` and the top 10 `top_contributors` | You give the budget; Adhar keeps none. The projection works for windows in `d`, `h` or `m`; others give `null` |
| `cost_showback` | `window` (string, `30d`), `label` (string, `app.kubernetes.io/part-of`) | `total_cost` and `rows`, each with its `share_pct`, grouped by the label | The top 100 rows |

### The delivery server

The path from a commit to a running version: builds, promotions and previews. Every package behind it is optional.

| Tool | Arguments | What it returns | Limits |
|---|---|---|---|
| `delivery_pipeline_runs` | `namespace` (string, optional), `repo` (string, optional: matches the run name or its repository), `only_failed` (boolean, `false`), `limit` (integer, `20`) | Tekton runs, newest first: outcome, reason, duration, repository, revision. `counts` of total, failed, running and succeeded | At most `limit` runs; the counts cover all |
| `delivery_pipeline_run` | `name` (string), `namespace` (string) | One run in depth: each task's outcome, duration and pod, and a `cause` naming the failed task, step, exit code and where to read its logs | `found: false` when there is no such run |
| `delivery_builds` | `namespace` (string, optional), `image` (string, optional), `only_failed` (boolean, `false`), `limit` (integer, `20`) | kpack builds: outcome, phases done, the image pushed, the failed phase, and whether it is the image's latest build | At most `limit` builds |
| `delivery_build_logs` | `namespace` (string), `name` (string: a TaskRun, a kpack build or a pod), `step` (string, optional), `tail_lines` (integer, `120`) | The log `lines` of one build step, and which pod and container they came from | The last `tail_lines` lines. With no `step`, it picks the failed step. `found: false` when the TaskRun or build recorded no pod |
| `delivery_promotions` | `namespace` (string, optional: the Kargo project), `stage` (string, optional), `limit` (integer, `20`) | Kargo promotions: stage, freight, phase, message, and `counts` | At most `limit` promotions |
| `delivery_previews` | `repo` (string, optional) | Preview environments: repository, pull request, URL, commit, namespace, sync and health, and the `unhealthy` ones | No cap |

**When a package is missing.** If Tekton, kpack or Kargo is not installed, these tools do not fail. They answer `installed: false` with the missing API and a note naming the package to turn on, such as `application/tekton`. Any other error, such as a permission refusal, is reported as an error.

### The gitops server

Argo CD state, and the general write tool.

| Tool | Arguments | What it returns | Limits |
|---|---|---|---|
| `gitops_app_status` | `app` (string) | One application: sync and health status, health message, revision, source repository, path and target revision, destination, last operation and conditions | Applications in `adhar-system` |
| `gitops_sync_status` | `only_unhealthy` (boolean, `false`) | Every application in the same shape, with counts of `out_of_sync` and `degraded` | No cap |
| `gitops_app_diff` | `app` (string) | The difference between what is live and what Git says | Needs the Argo CD API. The platform does not give this server an Argo CD login, so it answers `diff_available: false` and the reason |
| `gitops_propose_change` **(write)** | `repo` (string: `packages` or `environments`), `changes` (list of `{"path", "content"}`: the **whole** new file), `title` (string), `why` (string) | The pull request: `repo`, `number`, `url`, `branch`, `files` | See [How the write tools open pull requests](#how-the-write-tools-open-pull-requests) |

The reads use the Argo CD `Application` objects in `adhar-system`, through the Kubernetes API.

### The provision server

Crossplane composite resources (`platform.adhar.io/v1alpha1`).

| Tool | Arguments | What it returns | Limits |
|---|---|---|---|
| `provision_list_xrs` | `kind` (string, such as `CompositeDatabase`), `namespace` (string, optional) | `kind`, `count` and `items`: name, namespace, `ready`, `synced`, conditions, created | No cap |
| `provision_xr_status` | `kind` (string), `name` (string), `namespace` (string, `adhar-system`) | The same summary, plus `spec` and `resource_refs` (what it is made of) | One object |
| `provision_propose_xr` **(write)** | `kind` (string), `name` (string), `spec` (object), `why` (string), `namespace` (string, `adhar-system`), `repo` (string, `packages`), `path` (string, optional) | The pull request | Writes one manifest. Default path: `infrastructure/crossplane-xrs/manifests/<name>-<kind>.yaml` |

### The security server

Kyverno policy results, from PolicyReports and ClusterPolicyReports.

| Tool | Arguments | What it returns | Limits |
|---|---|---|---|
| `security_findings` | `namespace` (string, optional), `result` (string, `fail`: or `warn`, `pass`, `error`, `all`), `limit` (integer, `100`) | `count`, `by_policy` (the top 20 policies) and `findings`: policy, rule, result, severity, message, resource | At most `limit` findings; the count covers all |
| `security_policy_explain` | `policy` (string: a ClusterPolicy name) | Its title, description, failure action, rules (match, exclude, message) and `current_violations`, with up to 10 `sample_violations` | One policy |
| `security_posture` | `namespace` (string, optional) | Counts `by_result`, failures `by_severity`, and the top 20 `failing_policies` | Counts only |
| `security_propose_exception` **(write)** | `policy` (string), `rules` (list of strings), `namespace` (string), `match_kinds` (list of strings), `match_names` (list of strings), `why` (string), `ttl_days` (integer, `30`), `repo` (string, `packages`), `path` (string, optional) | The pull request | Writes one Kyverno `PolicyException` named `adhar-ai-<policy>-<namespace>`. Default path: `security/kyverno-policies/manifests/exceptions/<name>.yaml` |

> **Note:** The exception gets an expiry date in an annotation, `adhar.io/exception-expires`. Nothing removes it on that date. A person must remove it.

### The catalog server

The package catalogue and the golden paths (ready-made starting points for a new service or database).

| Tool | Arguments | What it returns | Limits |
|---|---|---|---|
| `catalog_search_packages` | `query` (string, optional: part of a name), `category` (string, optional) | `count` and `packages`: name, category, `deployed`, and sync and health when deployed | Joins the `packages` repository with the Argo CD applications. If one source fails, the rest still return and `partial` names the failure |
| `catalog_template_params` | `golden_path` (string, optional) | With no argument, the golden paths: `go-service`, `python-service`, `cnpg-database`. With one, its parameters and the `required` ones | An unknown name returns `error` and the list |
| `catalog_scaffold` **(write)** | `golden_path` (string), `params` (object), `why` (string), `repo` (string, `packages`) | The pull request | A service writes a Deployment, Service and HTTPRoute under `application/<name>/manifests/`. A database writes a CloudNativePG cluster at `data/<name>/manifests/cluster.yaml`. A missing required parameter returns `error` and opens nothing |

The parameters each golden path needs:

| Golden path | Required | Optional |
|---|---|---|
| `go-service` | `name`, `image`, `hostname` | `namespace` (default: the name), `port` (default `8080`) |
| `python-service` | `name`, `image`, `hostname` | `namespace`, `port` (default `8000`) |
| `cnpg-database` | `name`, `database`, `owner` | `namespace`, `instances` (default `1`), `storage` (default `5Gi`) |

## How the write tools open pull requests

**What.** Four tools write: `gitops_propose_change`, `provision_propose_xr`, `security_propose_exception` and `catalog_scaffold`. They differ only in which files they make. All four use the same code to open a pull request in Gitea.

**Why.** A pull request is a change a person can read, discuss and revert. No tool can apply, patch, delete, scale, restart or sync anything, so the worst a tool call can do is open a pull request nobody merges.

**How.** One write does this, in order:

1. **Check.** The server checks the repository and every path (see the next table). A refusal stops here, before any call to Gitea.
2. **Branch.** It makes a branch from `main` named `adhar-ai/<title>-<6 random hex characters>`.
3. **Commit.** It commits each file with its **whole** new content. A file that exists is replaced. The commit message has the title, the reason and a trailer with `Proposed-by`, `Audit-Id` and `adhar.io/origin: adhar-ai`.
4. **Pull request.** It opens a pull request into `main`, as the `adhar-ai-bot` account. The title starts with `[adhar-ai]`. The label is `adhar-ai`. The body has a **Why** section (your `why`, word for word), the files changed and a provenance table: tool, model, requested by and audit id.
5. **Record.** It writes an audit line with the pull request number and link, and returns `{repo, number, url, branch, files}`.

A person then reviews and merges it, and Argo CD applies it like any other change.

### The checks before a write

The server checks these in order. The first that fails refuses the write with `WriteNotPermitted` and the message shown.

| # | Check | Refusal message |
|---|---|---|
| 1 | Writes are on for this server (only the four write servers) | `this MCP server is read-only (GITEA_WRITE_ENABLED=false); …` |
| 2 | The Gitea bot token is there | `no Gitea bot token configured (the adhar-ai-bot secret is unset), so no pull request can be opened` |
| 3 | The repository is `packages` or `environments` | `repo '…' is not in the allowed set ['packages', 'environments']` |
| 4 | At least one file | `a proposal must change at least one file` |
| 5 | No path climbs out of the repository (`..`) | `illegal file path '…'` |
| 6 | Each path, with the repository in front, starts with `packages/` or `environments/` | `path '…' in repo '…' is outside the allowed prefixes […]` |

Check 6 passes for any clean path in an allowed repository. The narrower path lists in `adhar-ai-config` are not checked here (see the next section).

### Autonomy and other guardrails

**Autonomy** is how much an agent may do without a person (see [Autonomy levels](/docs/core-concepts/adhar-ai#autonomy-levels)). It is enforced by the agent runtime and the CLI's agent, **not** by the MCP servers. So a client that calls a write tool directly skips it.

| Guardrail | Where it runs | Applies to a direct MCP call? |
|---|---|---|
| `platform-admin` group (or an agent's `tools.allow`) | Gateway | Yes |
| The six checks above | Tool server | Yes |
| A person reviews and merges | Gitea | Yes |
| The Kyverno policy `adhar-ai-guardrails` reports changes made directly by the agent's account (Audit mode) | Cluster | Yes |
| The autonomy ceiling, `read-only` withholding writes, and `suggest` stopping after one proposal | Agent runtime and `adhar ai agent` | No |
| `writePolicy.allowedPathPrefixes` and the `scoped` list from [`adhar-ai-config`](/docs/reference/ai-api#adhar-ai-config) | Agent runtime and `adhar ai agent` | No |
| A prompt before each proposal | `adhar ai agent` | No |

> **Important:** A direct MCP write runs at once. `adhar ai mcp call gitops_propose_change …` opens the pull request with no question asked. Keep `platform-admin` small, and only give `gitops`, `provision`, `security` or `catalog` to an `AgentWorkload` that needs to propose changes.

> **Warning:** The pull request does not name the person who asked. The write tools pass no user and no model, so the body shows `Requested by: operator (event-driven)` and `Model: unset`. To find who asked, match the pull request's time to the gateway trace (see [Audit and tracing](#audit-and-tracing)).

## Rate limits and budgets

The gateway's budgets (requests per minute and tokens per hour) apply to **model** calls only. The policy that sets them, `agentgateway-budget`, is attached to model routes. **MCP tool calls have no rate limit and no budget at the gateway.** A client can call tools as often as it likes.

What does limit tool calls:

| Limit | Value | Applies to |
|---|---|---|
| Steps and tool calls per agent run | 12 steps, 40 tool calls (`limits` in [`adhar-ai-config`](/docs/reference/ai-api#adhar-ai-config)) | The agent runtime's runs |
| Steps per run | The same ceiling; `--max-steps` may only lower it | `adhar ai agent`, `diagnose`, `explain` |
| Time per tool call, and result size | 90 seconds; results longer than 12,000 characters are cut | `adhar ai agent --mcp` |
| Time per request, and answer size | `--timeout` (default `3m`); at most 8 MiB read | `adhar ai mcp call` and `list` |
| Backend time-outs | 60 seconds for Prometheus, Loki, Tempo and OpenCost; 30 seconds for Gitea | Every call |
| Result caps | The `limit`, `top` and `tail_lines` arguments in the tables above | Every call |

The model calls an agent makes between tool calls still count against its gateway budget. See [Adhar AI → The AI gateway](/docs/core-concepts/adhar-ai#the-ai-gateway).

## Errors

**What.** A call can fail at the gateway, before any tool runs, or inside the tool.

**Why it matters.** The text tells you, and the agent, whether to fix a token, ask for a group, or read a backend's message.

**How to read it.** The gateway answers with an HTTP status. A tool answers with a result marked as an error (`isError: true`) whose text starts with the error's type.

| You see | From | It means | Do this |
|---|---|---|---|
| HTTP **401** | Gateway | No token, or one that is wrong or expired | Get a new one: `adhar auth token` |
| HTTP **403** on every request | Gateway | Your token is in neither `platform-developer` nor `platform-admin`, or a ServiceAccount has no grant | Ask an admin for a group. `adhar auth token --show` lists yours |
| A tool is missing from your list, or its call is refused | Gateway | Your group may not use that server | See [Who sees which servers](#who-sees-which-servers) |
| HTTP **404**; the CLI says `the gateway has no /mcp route` | Gateway | The AI packages are not installed | Turn on `adhar-ai` and `agentgateway` |
| An empty or short tool list | Gateway | A server is down, or one of the eight Services is missing | `kubectl -n adhar-system get pods -l app.kubernetes.io/part-of=adhar-ai` |
| `BackendNotConfigured: …` | Tool | The tool's backend address is not set for this platform | The message names the setting |
| `WriteNotPermitted: …` | Tool | A write failed one of the [six checks](#the-checks-before-a-write) | Use an allowed repository and path |
| `NoObservabilityTenant: …` | `observability` | Your token names no organisation | Ask from an account in one |
| `ValueError: …` | Tool | A bad argument, such as an unknown cost dimension | The message names the right values |
| `ApiException: …`, `NotFoundException: …` or `ForbiddenException: …` | Kubernetes API | The object or kind does not exist, or the `adhar-ai` account may not read it | Check the name; the message has the API's own words |
| `HTTPStatusError: …` | Prometheus, Loki, Tempo, OpenCost or Gitea | That backend answered with an error | Read the status in the message |
| `Error executing tool <name>` | Tool | An error the server did not expect. Its text is hidden from the client | Find the full error in the tool's audit line |

Error messages are cut to 600 characters.

**Answers that look like success.** Some tools report a problem inside a normal result. Check these fields:

| Field | Tools | Meaning |
|---|---|---|
| `installed: false` | `delivery_*` | Tekton, kpack or Kargo is not installed. `note` names the package |
| `available: false` | `cluster_insights`, `cluster_models` | k8sgpt, or the `Model` API, is not installed |
| `found: false` | `delivery_pipeline_run`, `delivery_build_logs` | No such run, or a TaskRun or build with no pod to read logs from |
| `diff_available: false` | `gitops_app_diff` | No Argo CD API login; `reason` says so |
| `partial` | `catalog_search_packages` | One of Gitea or Argo CD failed; the rest is real |
| `error` | `catalog_template_params`, `catalog_scaffold` | Unknown golden path or missing parameters; nothing was opened |
| `{"unavailable": "…"}` | `observability_correlate` | That one source failed |

## Audit and tracing

Every tool call leaves three records.

| Record | Where | What it holds |
|---|---|---|
| **Audit line** | Each server's log, collected into Loki | One JSON line per call: `audit_id`, `tool` (short name), `access`, `domain`, `args`, `decision` (`ok` or `error`), `error`, `duration_ms`. A write adds a second line with `action: open_pr`, the repository, pull request number, link and files |
| **Trace span** | Tempo (Grafana → Explore) | The gateway's span for the call: `mcp.method`, `mcp.tool.name`, `mcp.tool.target`, `enduser.id` (the caller's token subject) and `adhar.agent` (an agent's ServiceAccount, or `user`) |
| **Metrics** | Prometheus, on each server's `/metrics` | `adhar_ai_tool_calls_total` by `tool`, `domain`, `access`, `decision`, and `adhar_ai_tool_call_duration_seconds` by `domain`. Shown on **Grafana → AI → Gateway & Runtime** |

- **The audit line hides secrets.** Any argument named like `token`, `password`, `apikey`, `api_key`, `secret`, `authorization` or `credential` is written as `***`. Strings are cut at 200 characters, lists at 20 items.
- **The audit line does not name the caller.** Who called is in the gateway's trace (`enduser.id`), not in the server's log.
- **Langfuse does not show direct tool calls.** Only spans that name a model go on to Langfuse. A tool call shows up there only as part of an agent run's model calls.

Read the audit lines of one server:

```bash
kubectl -n adhar-system logs deploy/adhar-ai-mcp-gitops | grep audit_id
```

## Connect your own MCP client

**What.** Point any MCP client that speaks Streamable HTTP at `https://mcp.<host>/mcp`, with your token in the `Authorization` header.

**Why.** The client then gets the same tools, under the same rules, as the Console assistant. It sees only your group's servers, and its writes are pull requests.

**How.** Each client keeps this in its own config file. Get the token first with `adhar auth token`. It lasts 30 minutes, so you will paste a fresh one often.

### Claude Code

Add the server from your shell. The token is read once, when you run the command:

```bash
claude mcp add --transport http adhar https://mcp.<host>/mcp \
  --header "Authorization: Bearer $(adhar auth token)"
```

In a session, `/mcp` shows `adhar` as connected and lists its tools. When the token expires, every call answers 401. Add the server again with a fresh token:

```bash
claude mcp remove adhar && claude mcp add --transport http adhar https://mcp.<host>/mcp \
  --header "Authorization: Bearer $(adhar auth token)"
```

> **Warning:** Do not add it with `--scope project`. That writes the header, and your token, into `.mcp.json`, which is usually committed. Anyone with the file would act as you.

### Cursor

`~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "adhar": {
      "url": "https://mcp.<host>/mcp",
      "headers": { "Authorization": "Bearer <paste the output of adhar auth token>" }
    }
  }
}
```

### VS Code

`.vscode/mcp.json` in your workspace. VS Code asks for the token when it starts the server, so the file holds no secret:

```json
{
  "inputs": [
    {
      "type": "promptString",
      "id": "adhar-token",
      "description": "Adhar token (run: adhar auth token)",
      "password": true
    }
  ],
  "servers": {
    "adhar": {
      "type": "http",
      "url": "https://mcp.<host>/mcp",
      "headers": { "Authorization": "Bearer ${input:adhar-token}" }
    }
  }
}
```

### Claude Desktop

Claude Desktop starts local MCP servers from its config file. Use the `mcp-remote` bridge, which runs with Node.js, to reach the remote endpoint. `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "adhar": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://mcp.<host>/mcp",
               "--header", "Authorization: Bearer ${ADHAR_TOKEN}"],
      "env": { "ADHAR_TOKEN": "<paste the output of adhar auth token>" }
    }
  }
}
```

**Tip:** On a local platform the certificate is signed by a local CA, and Node.js does not read your system's trust store. [Save the platform's CA](/docs/providers/local-kind#the-local-certificate) to `adhar-ca.crt` and add `"NODE_EXTRA_CA_CERTS": "/path/to/adhar-ca.crt"` to `env`.

### The adhar CLI

`adhar ai mcp` checks the endpoint from a terminal, with no model involved. It uses your signed-in token by itself.

```bash
adhar ai mcp list                                       # the tools you may call
adhar ai mcp call cluster_list_pods --arg namespace=adhar-system
adhar ai mcp call observability_promql --arg 'query=up{job="kubelet"}'
adhar ai mcp call gitops_sync_status --arg only_unhealthy=true
adhar ai mcp call cost_cost_by --arg dimension=namespace --arg window=24h --arg top=5
```

- `--arg key=value` may be repeated. A value that reads as JSON is sent as JSON, so `true`, `5` and `[…]` keep their types.
- By default the CLI reaches the gateway through a port-forward to its Service, so it needs `kubectl` access and no DNS. Add `--endpoint https://mcp.<host>` to go through the public address instead (or set `$ADHAR_AI_ENDPOINT`), and `--insecure` for a self-signed certificate.
- `adhar ai agent "…" --mcp` also offers these tools to the CLI's own agent. See the [CLI Reference](/docs/reference/cli#adhar-ai).

> **Warning:** `adhar ai mcp list` guesses each tool's kind from its name, and gets four wrong. It shows `gitops_sync_status`, `provision_list_xrs` and `provision_xr_status` as writes, and `catalog_scaffold` as a read. Trust the tables on this page. See [Limits](#limits) for what this does to `adhar ai agent --mcp`.

### When a client cannot connect

| Symptom | Fix |
|---|---|
| 401 on every call | The token expired. Get a new one and give it to the client again |
| 403 on every call | You are in neither `platform-developer` nor `platform-admin`. Check with `adhar auth token --show` |
| You see 23 tools, not 37 | Expected for `platform-developer`. The four write servers need `platform-admin` |
| A TLS or certificate error | A local platform's certificate is signed by a local CA that this client does not trust. [Trust the platform CA](/docs/providers/local-kind#the-local-certificate) on your machine |
| `curl` works, the client does not | The client must send `Accept: application/json, text/event-stream`. Update the client |

More rows are in [Troubleshooting → Adhar AI](/docs/reference/troubleshooting#adhar-ai).

## Add your own MCP server

Adding your own server or tools to the platform endpoint is **not supported**. The eight servers are fixed in the shipped `adhar-mcp` backend, and no platform API adds a server to it.

- An [`AgentWorkload`](/docs/reference/ai-api#agentworkload) chooses **from** the eight servers with `tools.allow`. It cannot add one.
- Your own agent can run its own MCP servers inside its namespace and call them directly. They are not behind the gateway, so the gateway does not check, trace or filter those calls.

> **Warning:** If you edit `mcp-federation.yaml` in your own stack copy to add a server, the shipped tool rule lets **every** `platform-developer` use it, because the rule only holds back `gitops`, `provision`, `security` and `catalog`. Change the rule at the same time.

## Limits

| Limit | Status |
|---|---|
| The servers read with the shared `adhar-ai` account, not as the person asking. Reads scoped to each person are designed but not built | `status:planned` |
| A pull request does not name the person who asked, or the model | `status:planned` |
| `adhar ai agent --mcp` treats `gitops_sync_status` and the `provision_*` reads as writes, and refuses `gitops_propose_change` because it expects one `path` argument | `status:in-progress` |
| `adhar ai agent --mcp` treats `catalog_scaffold` as a read, so it opens a pull request with no prompt, at any autonomy level, when the caller is `platform-admin` | `status:in-progress` |
| An `AgentWorkload` given `observability` gets `NoObservabilityTenant` from its tools: its ServiceAccount token names no organisation | `status:in-progress` |

Three more facts to plan around, described above: tool calls have [no rate limit](#rate-limits-and-budgets), `gitops_app_diff` [cannot show a diff](#the-gitops-server) on the platform, and a policy exception's [expiry is only an annotation](#the-security-server).

## Next steps

- [Adhar AI](/docs/core-concepts/adhar-ai): how the gateway, runtime and servers fit together
- [Adhar AI API reference](/docs/reference/ai-api): `AgentWorkload`, `adhar-ai-config` and the other endpoints
- [Use Adhar AI](/docs/guides/use-adhar-ai): ask, diagnose and propose a fix, step by step
- [CLI Reference](/docs/reference/cli#adhar-ai): every `adhar ai` command
- [Troubleshooting](/docs/reference/troubleshooting#adhar-ai): AI symptoms and fixes
