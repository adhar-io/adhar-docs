---
title: "Self-Hosted Models"
section: "Core Concepts"
order: 6.7
path: "/docs/core-concepts/models"
---

# Self-Hosted Models

A **language model** is a program that reads text and writes text back. Chat assistants, code reviewers and search tools are built on one. Running a model to get an answer is called **inference**.

Most teams rent a model from a company such as Anthropic or OpenAI. Every prompt then leaves your platform, and you pay for each word. Adhar can instead **host open models itself**, inside your cluster. Prompts and data stay at home, and the cost is the machines you already run.

A few words this page uses:

- **Model weights** are the large files (gigabytes) that hold what a model learned. Serving a model means loading its weights into memory.
- A **GPU** (graphics processing unit) is a chip that does many sums at once. It runs a model much faster than ordinary CPUs, but it costs more and clouds ration it.
- **Quantisation** makes weights smaller by storing each number with fewer bits, for example 4 bits instead of 16. A quantised model needs less memory and runs on CPUs, with a small loss of quality. **GGUF** is the file format for quantised weights.
- **Tokens** are the pieces of words a model reads and writes. The **context length** is how many tokens one request may hold, question and answer together.

To serve one step by step, follow [Host a Model](/docs/guides/host-a-model). Every field, key, command and alert is in the [Model API reference](/docs/reference/model-api).

> **Status:** `status:in-progress` — the `Model` API, the catalogue, serving on CPUs with llama.cpp, the models node pool on every cloud, routing through the AI gateway, the Hugging Face token, the dashboard, the alerts and `adhar ai models` are built, and the CPU path runs on a cloud platform. Serving on a GPU with vLLM is built but has not run on GPU machines yet. A team's own Model is accepted, but no team role grants it yet.

## What a Model is

A **`Model`** is one Kubernetes object that says "serve these weights under this name". You write what you want; the platform does the rest:

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Model
metadata:
  name: assistant
  namespace: adhar-system            # platform models live here
spec:
  parameters:
    displayName: Assistant (Qwen3.5 4B)
    task: chat                       # chat | embedding | rerank
    servedNames: [local/assistant]   # the name callers put in "model"
    engine: llamacpp                 # auto | vllm | llamacpp
    source:
      gguf:                          # what llama.cpp serves
        repo: ggml-org/Qwen3.5-4B-GGUF
        file: Qwen3.5-4B-Q4_K_M.gguf
        revision: 8d43d974efc48399cb58957ad49c8b26bf5a109c
    contextLength: 32768
    minMemory: 6Gi
```

From that one object, the platform:

1. downloads the weights **once** into a cache volume, pinned to the exact commit you named;
2. runs an **engine** (the program that loads the weights and answers) on the **models node pool**, a group of machines kept for models only;
3. publishes an **OpenAI-compatible** endpoint at the Service `model-<name>`, port `8000`. "OpenAI-compatible" means any tool that can talk to OpenAI can talk to it;
4. adds monitoring and alerts for it;
5. for a Model in `adhar-system`, registers each served name on the **AI gateway**, so any caller on the platform can use it by name.

`Model` is a Crossplane **XR** (composite resource), like `Database` or `BatchJob`: the API server checks its shape, and the `model-serving` composition builds what it asks for.

### Served names

Callers never name a machine or a URL. They name a model in the request body, such as `"model": "local/assistant"`. Every served name starts with `local/`, which tells the AI gateway "a model this platform hosts". A Model may answer up to 16 names.

One name is special: **`local/default`**. The platform's default chat model answers it too, so a caller that does not care which model it gets can always ask for `local/default`.

### Revisions are pinned

Each source names a **revision**: a 40-character commit SHA from Hugging Face, the website where open models are published. A branch name such as `main` is refused, because the weights behind a branch can change under a running model.

## The catalogue and presets

You do not have to find weights yourself. The platform ships a **catalogue** of checked models. The **built-in** ones are what a cloud platform serves when you configure nothing:

| Name | Model | Task | Served as | Memory on a CPU node | GPU memory |
|---|---|---|---|---|---|
| `qwen4` | Qwen4 35B-A3B | chat | `local/qwen4` and `local/default` | 40Gi | 80Gi |
| `fast` | Qwen3.5 4B | chat | `local/fast` | 6Gi | 13Gi |
| `embedding` | Qwen3 Embedding 0.6B | embedding | `local/embedding` | 3Gi | 4Gi |

- **`qwen4`** is the default model. It answers `local/default`.
- **`fast`** is small and quick. k8sgpt and Adhar AI's small jobs (rewriting a search, reranking results, titles) use it. It always runs on llama.cpp, with "thinking" turned off, so it never takes the GPU from the default model. When the models run on a CPU node and an external key is set, Adhar AI's small jobs move to the external model and k8sgpt stays on `fast`. See [Which model answers what](#which-model-answers-what).
- **`embedding`** turns text into numbers for search. An **embedding** is a list of numbers that captures what a text means, so similar texts get similar numbers. It always runs on llama.cpp too.

**Presets** are extra checked models you can turn on by name. They are not served until you list them:

| Name | Model | Licence | Memory on a CPU node | GPU memory | Note |
|---|---|---|---|---|---|
| `llama` | Llama 3.1 8B Instruct | llama3.1 | 10Gi | 22Gi | **Gated**: needs a Hugging Face token |
| `deepseek` | DeepSeek R1-0528 Qwen3 8B | mit | 11Gi | 24Gi | A reasoning model |
| `deepseek-v` | DeepSeek V4 Flash 0731 | mit | 176Gi | 189Gi | vLLM only, 4 GPUs |
| `kimi` | Kimi K2.6 | other (modified-mit) | 656Gi | 669Gi | vLLM only, 8 GPUs; runs code from its repository |
| `mistral` | Ministral 3 14B Instruct 2512 | apache-2.0 | 15Gi | 23Gi | |
| `gemma` | Gemma 4 26B-A4B it | apache-2.0 | 19Gi | 60Gi | |
| `gpt-oss` | gpt-oss 20B | apache-2.0 | 16Gi | 18Gi | |
| `phi` | Phi-4 14B | mit | 14Gi | 37Gi | 16k context, no tool calls |

A **gated** model is one whose publisher makes you accept terms before you download it, so the platform needs your Hugging Face token (see [Hugging Face token](#hugging-face-token)).

### Choosing the catalogue

The platform's catalogue lives in `config.yaml`, under `globalSettings.ai.models.catalog`. Each item is one of three things:

```yaml
globalSettings:
  ai:
    models:
      default: qwen4            # which catalogue entry also answers local/default
      catalog:
        - qwen4                 # 1. a built-in or preset, by name
        - name: fast            # 2. a known name with fields changed
          contextLength: 16384
        - name: coder           # 3. a new model, with every field given
          task: chat
          servedNames: [local/coder]
          source:
            gguf: { repo: <owner>/<repo>-GGUF, file: <file>.gguf, revision: <40-character sha> }
```

The fields of a catalogue entry are exactly the fields of a `Model`, with `name` beside them. `adhar ai models list --available` prints the whole catalogue.

> **Important:** `adhar up` checks every entry against Hugging Face **before it builds anything**: the repository and the revision exist, the licence, whether it is gated, and how much memory the weights need. A gated model with no token, a missing revision, or a model no models node can hold stops `adhar up` with a clear message. Only public information is read; no weights are downloaded. With no network, the checks become warnings.

To change the catalogue of a running platform, edit `config.yaml` and run `adhar up -f config.yaml` again. `adhar upgrade` does not read the file.

## How serving works

### Two engines

```diagram
ncc-model-engines
```

| | vLLM | llama.cpp |
|---|---|---|
| **Runs on** | One or more GPUs | The node's CPUs (or a GPU, when you give it `gpus`) |
| **Serves** | `source.huggingface`: the publisher's full weights | `source.gguf`: one quantised GGUF file |
| **Chosen by `engine: auto`** | When a Ready node of the models pool has a GPU | Otherwise |
| **GPUs per replica** | `gpus`, default 1 | 0 by default |

With `engine: auto` and both sources given, the **cluster** decides. The choice is shown in `status.engine` and it is **sticky**: a GPU node that is briefly not Ready does not swap the engine under a running model; a GPU node that is gone does. A GPU node that appears later moves a CPU model to vLLM. A Model with only one source always runs on that source's engine.

### What a Model builds

```diagram
ncc-model-lifecycle
```

| Object | Name | What it is for |
|---|---|---|
| Cache volume | `model-<name>-cache` | The weights, downloaded once and kept across restarts. Default size `50Gi` |
| Deployment | `model-<name>` | The engine, on the models pool. It updates with the **Recreate** strategy: the old copy stops before the new one starts, because two copies of a large model do not fit one machine |
| Service | `model-<name>`, port `8000` | The OpenAI-compatible API under `/v1`, and Prometheus metrics at `/metrics` |
| ServiceMonitor and PrometheusRule | `model-<name>` | Scraping and the model's own alerts |
| ConfigMap | `model-<name>-chat-template` | Only when you give a `chatTemplate` |
| Gateway backend and route | `model-<name>` | Only for a Model in `adhar-system` |
| Service | `model-default` | Only on the Model that answers `local/default` |

**Starting up.** A first start does two things, one after the other:

- An init container called **`download`** fetches the weights into the cache. A file already there is skipped and a half-finished one is resumed. `kubectl -n <ns> logs deploy/model-<name> -c download` shows its progress.
- The **engine** then loads the weights. Its health check answers only once the model is loaded, and the start-up check allows 30 minutes on llama.cpp and 60 minutes on vLLM.

The Model reports `Ready` only when every replica answers. Until then `status.phase` is `Starting`, and then `Serving`.

**Locked down.** The engine runs as a non-root user, with no Kubernetes API token and every Linux capability dropped. On vLLM, the serving container never contacts Hugging Face: the weights are already local.

### The endpoint

Each task answers on the OpenAI path you expect:

| `task` | Path |
|---|---|
| `chat` (default) | `/v1/chat/completions` |
| `embedding` | `/v1/embeddings` |
| `rerank` | `/v1/rerank` |

Only a chat model may answer `local/default`. Inside the cluster the base URL is in `status.endpoint`, for example `http://model-assistant.adhar-system.svc.cluster.local:8000/v1`.

### Routing through the AI gateway

The **AI gateway** (agentgateway) is the platform's single front door for models: one OpenAI-compatible endpoint at `https://ai.<your domain>/v1`. Callers sign in with a Keycloak token, and the gateway applies the platform's prompt guards and request and token budgets to every call.

```diagram
ncc-model-request-path
```

1. The caller sends a request whose body says `"model": "local/assistant"`.
2. The gateway copies that name into a header, `x-model`, before it picks a route.
3. Each platform Model composed its **own** route: "a `POST` under `/v1` whose `x-model` is exactly one of my names". That route sends the request to the Model's Service.
4. The engine answers.

Adding a model therefore needs no change to the gateway. Names the gateway does not know follow its other rules:

| Model name | Where it goes |
|---|---|
| A served name of a platform Model | That Model |
| `claude-*`, `anthropic/*` | Anthropic, with the platform's key |
| `gpt-*`, `o1-*`, `chatgpt-*`, `openai/*` | OpenAI or an OpenAI-compatible provider, with the platform's key |
| Any other `local/*` or `vllm/*` | The optional `llm-d` router; an error when it is not installed |
| Anything else, or no name | **Fallback:** `local/default` when models are on and the external provider is off; otherwise the external provider |

**When a model fails.** The gateway itself does not retry a failed request on another model. Adhar AI does: it has a **primary** and a **secondary** model, and when a call to the primary still fails after its retries, it asks the secondary. Which two models those are depends on where your models run; see [Which model answers what](#which-model-answers-what). A budget or policy refusal is never retried.

### The external provider

A hosted provider can work **beside** your own models. Turn it on with `globalSettings.ai.external` in `config.yaml`. Its API key never goes in that file: give it with `ADHAR_AI_LLM_API_KEY` before `adhar up`, or `adhar ai key set` later. When self-hosted models are off, the external provider is the primary model, as before.

### Which model answers what

A model on a CPU node reads slowly: a long prompt can wait minutes for its first word. Someone typing into the Console should not wait that long, but a job that runs by itself does not mind. So the platform sorts requests into two kinds:

- **Interactive** requests have a person waiting: the Console assistant, the agents, and the two small search calls the agent runtime makes for each question (rewrite and rerank).
- **Background** requests have nobody waiting: embeddings, the knowledge re-index and k8sgpt.

`adhar up` records whether the models pool it built is GPU or CPU, and the platform routes from that. With the default setting, `serve: auto`:

| Models run on | External key | Interactive requests go to | If that model fails | Background work |
|---|---|---|---|---|
| GPU nodes | Set | `local/default` | The external model | Your own models |
| GPU nodes | None | `local/default` | `local/fast`, when served | Your own models |
| A CPU node | Set | The external model | `local/default` | Your own models |
| A CPU node | None | `local/default`, slowly for a long prompt | `local/fast`, when served | Your own models |

"Set" means the external provider is on and holds a key. With no key, or with the provider off, every request stays on your own models, because there is nowhere else to send it.

`globalSettings.ai.models.serve` changes the rule:

| `serve` | What your own models answer |
|---|---|
| `auto` (default) | Everything on GPU nodes. On a CPU node with an external key, only the background work |
| `interactive` | Everything, even on a CPU node. The external model is only the secondary |
| `background` | Only the background work, even on GPU nodes. Interactive requests go to the keyed external model, with `local/default` as the fallback |

- **A key set later counts.** `adhar ai key set` on a CPU platform moves the interactive requests to the external model. No new `adhar up` is needed.
- **`adhar up` warns you.** When the models land on a CPU node and there is no external key, it says the Console and the agents will answer slowly.
- **`serve: background` needs the external provider.** With `external.enabled: false` it is refused.
- **Where Adhar built no pool** (`clusterMode: provided` with `placement: auto`), the platform cannot tell what the node is and treats it as CPU. Set `serve: interactive` to keep every request on your own models.
- **See it.** `adhar ai key status` lists the model for each role and why. `adhar ai status` and `adhar ai models list` print one line, such as `CPU models pool · interactive → <external model> (fallback local/default) · background → local`.
- **Change it** in `config.yaml`, then run `adhar up -f config.yaml` again.

## Models node pools

Models need far more memory than ordinary apps, so a cloud platform gives them a **node pool** of their own: a node group called `models`. Its machines carry the label `adhar.io/node-pool=models` and the taint `adhar.io/models=true:NoSchedule`. A **taint** keeps every pod off a machine except pods that say they accept it, and only model pods do.

`adhar up` decides what the machine **is** before it builds anything:

```diagram
ncc-model-pool-choice
```

| `placement` | What `adhar up` builds |
|---|---|
| `auto` (default) | A GPU machine when the account has GPU quota for one big enough for the largest model. Otherwise the high-memory CPU machine, but only if the whole catalogue fits on it. If neither fits the account, **no pool** is built, self-hosted models are off for this bring-up, and a warning says what was short |
| `gpu` | The smallest GPU machine that holds the largest model. No quota for it fails the preflight and names the quota to raise |
| `cpu` | The high-memory CPU machine. A catalogue that does not fit it fails the preflight |

- **The CPU machine** has about 8 vCPU and 64 GiB on every cloud. The built-in catalogue asks for 7 CPU and 49 GiB of it in all, so the three built-in models share one machine. On a CPU node, each model runs as many threads as its CPU request, so the three do not fight over the cores.
- **The GPU machines** each have at least 80 GiB of GPU memory on one node (an A100 or H100 class GPU), except Civo's L40S.
- **The disk** is SSD-class on every cloud that lets Adhar choose, and sized for the node: smaller on a CPU machine, larger on a GPU machine. When the catalogue needs more than that disk, `adhar up` warns and tells you to put the largest models' caches on a block volume. On DigitalOcean and Civo the machine's own disk is used.
- **A GPU node in compute mode** gets the NVIDIA driver and container toolkit installed before it joins. It is recognised as a GPU node from its hardware, and labelled `nvidia.com/gpu.present=true`. `adhar up` installs the NVIDIA **device plugin**, which tells Kubernetes the GPU exists, everywhere except on GKE, which runs its own.
- **The "Models node" stage** is the last line of `adhar up`'s checklist. It says CPU or GPU, which machine, and why.

The machine names, quotas and per-cloud rules are in [Providers Overview → Models node pool](/docs/providers/overview#models-node-pool). Size the pool with `machineType`, `gpuMachineType` and `nodes` in [`globalSettings.ai.models`](/docs/getting-started/configuration#globalsettingsai).

### Local and provided clusters

- **Kind (your laptop):** models are **off**. A laptop has no room for the default model, and no Kind node carries the models pool's label, so a Model would wait forever. Use the external provider locally.
- **`clusterMode: provided`:** models are off by default, because Adhar does not own the nodes and builds no pool. To serve models, label one of your nodes `adhar.io/node-pool=models`, taint it `adhar.io/models=true:NoSchedule`, and set `enabled: true`.

## Scaling

- **Replicas.** `replicas` sets how many serving pods a Model runs (0 to 8). Above 1, the cache must be shared between machines, so name a `cacheStorageClass` that offers ReadWriteMany.
- **Pausing a model.** `replicas: 0` stops the pods and keeps the downloaded weights. The Model still reports Ready, and its "down" alert stays quiet.
- **The pool's size.** `nodes` sets how many machines the pool has (default 1). When the environment's node autoscaler is on, it keeps the pool at that size: it puts back a lost machine at the same machine type, and it never removes a machine that is serving a model. Waiting model pods never make the general workers grow.
- **By hand.** `adhar cluster scale <cluster> --node-group models --workers <n>` resizes the pool. `adhar get autoscaling` shows it as the `models (models pool)` row.

> **Note:** There is no automatic scale to zero. A Model with `replicas: 1` keeps its pod running, and the pool keeps its machines, whether or not anyone calls it.

## Hugging Face token

Gated models need a **Hugging Face token**, a password-like key from your Hugging Face account. Open models need none.

- **At `adhar up`:** export `ADHAR_HF_TOKEN` first. It is stored in OpenBao, the platform's secret store, at `secret/huggingface`, and never in Git.
- **Later:** `ADHAR_HF_TOKEN=hf_... adhar ai key set --provider huggingface --from-env`.
- **In the cluster:** the Secret `adhar-hf-token` (key `HF_TOKEN`) in `adhar-system` carries it. Every Model's download reads it by default, and treats a missing token as "no token", so an ungated model never needs it.
- **A Model's own token:** `source.huggingface.tokenSecret` names another Secret in the Model's namespace. A Model outside `adhar-system` needs this, or its own `adhar-hf-token` Secret, because Secrets are per namespace.

`adhar up` and `adhar ai models add` refuse a gated model while no token is configured.

## Who can use a model

- **Platform models** live in `adhar-system`: the catalogue, and Models a platform admin adds. Each served name is registered on the AI gateway, so **anyone who can sign in to the gateway** may call it, within the gateway's guards and budgets. Admins, agents and pipelines each get their own request and token budget there.
- **A team's Model** in its own namespace serves on its own Service only. It is **never** registered on the gateway, so a team cannot answer a platform name such as `local/default`. Its labels (`adhar.io/organisation`, `team`, `project`, `environment`) come from its fields, and the organisation from its namespace when the namespace has one.
- **Creating a Model** needs Kubernetes permission to create `models.platform.adhar.io` in that namespace. The platform's team roles do not grant it yet, so today a platform admin creates them.
- **The Service has no key.** Anything that can reach `model-<name>:8000` on the network can call it. Network rules, such as a team namespace's default-deny rule for incoming traffic, decide who can reach it.

## Monitoring

| What | Where |
|---|---|
| Each model's engine, node, readiness and endpoint | `adhar ai models list` |
| Throughput, time to first token, latency, queue, KV cache, errors, placement, and the gateway's requests, tokens and cost per model | Grafana → folder **AI** → **Model Serving** |
| Each model's alerts: down, missing replicas, a queue, slow answers | The PrometheusRule `model-<name>`, created with the Model |
| Fleet alerts: every model down, a model pod that cannot be placed, a model pod restarting | The PrometheusRule `adhar-model-serving-fleet` |
| Each model request through the gateway as a trace: the model, its tokens, its cost and how long it took | Langfuse, on in the production profile |
| A Model being created, becoming ready, failing or being deleted | The Console's notifications |

The **KV cache** is the engine's short-term memory of the tokens it is working on; when it is full, new requests wait. llama.cpp publishes no latency histogram, KV-cache gauge or error counter, so for a llama.cpp model those numbers come from the gateway. The alert names, thresholds and metrics are in the [reference](/docs/reference/model-api#alerts).

## Limits

- **One Deployment per Model.** A change to a Model restarts it: the old pod stops before the new one starts.
- **The default cache is node-local.** On self-managed clouds, the default StorageClass keeps the cache on the machine's own disk, which ties the model to that machine. Removing the Model removes the cache, so adding it back downloads the weights again.
- **vLLM takes whole GPUs.** Two vLLM models cannot share one GPU. That is why `fast` and `embedding` stay on llama.cpp.
- **A model must fit one machine.** The pool is sized for the largest model, and `adhar up` refuses a catalogue no models machine can hold.
- **`engineArgs` is an escape hatch, not a back door.** Extra engine flags may not set the address, the port, the API key, a flag a `Model` field already owns, or a shell character.
- **`trustRemoteCode`** lets vLLM run Python code from the model's repository. It is off unless you turn it on; only the `kimi` preset needs it.

## Local and production

| | Local (Kind) | Production (cloud) |
|---|---|---|
| `globalSettings.ai.models.enabled` when unset | `false` | `true` (`false` with `clusterMode: provided`) |
| Models node pool | None | One `models` node group, CPU or GPU |
| `ai/adhar-models` package | Off | On; `config.yaml` decides |
| `observability/langfuse` package | Off | On |
| Primary model | The external provider, when keyed | `local/default` on GPU nodes. On a CPU node, the external model when keyed, else `local/default`. See [Which model answers what](#which-model-answers-what) |

The `adhar-models` package carries the catalogue as `Model` objects. `adhar up` writes your catalogue into it and turns it on or off from `enabled`, so `config.yaml` always wins over the profile.

## What comes later

| Not finished | Status |
|---|---|
| Serving on GPU machines with vLLM: built, with the driver, device plugin and GPU machine choice, but not yet run on GPU machines | `status:in-progress` |
| A team creating its own Model: the API and composition accept it, but no team role grants `models` and the Hugging Face token Secret exists only in `adhar-system` | `status:in-progress` |

## Next steps

- **[Host a Model](/docs/guides/host-a-model)**: turn hosting on, serve a model, call it and remove it
- **[Model API reference](/docs/reference/model-api)**: every field, key, command, status and alert
- **[Configuration](/docs/getting-started/configuration#globalsettingsai)**: the `globalSettings.ai` keys
- **[Providers Overview](/docs/providers/overview#models-node-pool)**: the models machines on each cloud
