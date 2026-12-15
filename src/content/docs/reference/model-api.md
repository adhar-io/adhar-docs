---
title: "Model API Reference"
section: "Reference"
order: 3.7
path: "/docs/reference/model-api"
---

# Model API Reference

This page lists everything you can set on a `Model` and everything it reports back: fields, defaults, validation, status, composed objects, the `config.yaml` keys, the models node pool on each cloud, alerts, metrics and the `adhar ai models` commands. Use it when you write or debug a `Model` by hand. [Self-Hosted Models](/docs/core-concepts/models) explains how they work; [Host a Model](/docs/guides/host-a-model) walks through one.

> **Status:** `status:in-progress` — every field below is implemented. Serving on CPUs with llama.cpp runs on a cloud platform. Serving on GPUs with vLLM is built but has not run on GPU machines yet. No team role grants `models` yet, so a platform admin creates them.

## At a glance

| | |
|---|---|
| **Group / version / kind** | `platform.adhar.io` / `v1alpha1` / `Model` |
| **Plural** | `models`: `kubectl get models.platform.adhar.io -A` |
| **Categories** | `adhar`, `ai`: `kubectl get ai -A` lists them too |
| **Scope** | Namespaced. Platform models live in `adhar-system` |
| **Definition** | XRD `models.platform.adhar.io` (Crossplane v2) |
| **Composition** | `model-serving` (the default; labels `feature: model`, `provider: kubernetes`), a pipeline of `function-go-templating` and `function-auto-ready` |
| **Printer columns** | `ENGINE` (`.status.engine`), `SERVES` (`.status.servedNames`), and with `-o wide`, `ENDPOINT` (`.status.endpoint`) |
| **Required** | `spec.parameters.servedNames` and `spec.parameters.source` |
| **Package** | `ai/adhar-models` carries the platform's catalogue as `Model` objects. On in the production profile, off locally; `config.yaml` decides |

## A complete example

A team's chat model with both sources, so the cluster picks the engine:

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Model
metadata:
  name: support-assistant
  namespace: team-payments
spec:
  parameters:
    displayName: Support assistant (Qwen3.5 4B)
    license: apache-2.0
    task: chat                       # chat | embedding | rerank
    servedNames:
      - local/support-assistant
    engine: auto                     # auto | vllm | llamacpp
    source:
      huggingface:                   # what vLLM serves on a GPU node
        repo: Qwen/Qwen3.5-4B
        revision: 851bf6e806efd8d0a36b00ddf55e13ccb7b8cd0a
        # tokenSecret: {name: my-hf-token, key: HF_TOKEN}   # for gated repositories
      gguf:                          # what llama.cpp serves on CPU
        repo: ggml-org/Qwen3.5-4B-GGUF
        file: Qwen3.5-4B-Q4_K_M.gguf
        revision: 8d43d974efc48399cb58957ad49c8b26bf5a109c
    contextLength: 32768
    parallel: 4                      # concurrent requests
    replicas: 1
    # gpus: 1                        # default 1 on vLLM, 0 on llama.cpp
    trustRemoteCode: false
    toolCallParser: qwen3_coder
    reasoningParser: qwen3
    minMemory: 6Gi
    minGPUMemory: 13Gi
    cacheSize: 20Gi
    placement: models-pool           # models-pool | any
    resources:
      requests: {cpu: "2", memory: 6Gi}
      limits: {memory: 8Gi}
    engineArgs:
      vllm: [--enable-prefix-caching]
      llamacpp: [--cache-reuse, "256"]
    organisation: acme
    team: payments
    environment: prod
```

A Model outside `adhar-system` is reached at its own Service and is **not** registered on the AI gateway.

## spec.parameters

### What it serves

| Field | Type | Default | What it does |
|---|---|---|---|
| `displayName` | string, at most 128 characters | — | The name people see |
| `license` | string, at most 128 characters | — | For people only, from the model card. Shown by `adhar ai models list --available` |
| `task` | `chat`, `embedding` or `rerank` | `chat` | Which OpenAI path the model answers: `/v1/chat/completions`, `/v1/embeddings` or `/v1/rerank`. Only a chat model may answer `local/default` |
| `servedNames` | list of 1–16 strings, each matching `^local/[A-Za-z0-9][A-Za-z0-9._/:-]*$`, at most 128 characters | — | **Required.** The names callers put in `"model"` |
| `engine` | `auto`, `vllm` or `llamacpp` | `auto` | Which engine serves it. See [Engine choice](#engine-choice) |

### source

At least one of `huggingface` and `gguf` is **required**.

| Field | Type | Default | What it does |
|---|---|---|---|
| `source.huggingface.repo` | string `<owner>/<repo>`, at most 200 characters | — | **Required in `huggingface`.** The repository vLLM serves |
| `source.huggingface.revision` | 40 hexadecimal characters | — | **Required in `huggingface`.** A commit SHA. A branch is refused |
| `source.huggingface.tokenSecret.name` | string, at most 253 characters | `adhar-hf-token` | A Secret in the Model's namespace holding a Hugging Face token, for gated repositories. Also used for the GGUF download |
| `source.huggingface.tokenSecret.key` | string, at most 253 characters | `HF_TOKEN` | The key in that Secret |
| `source.gguf.repo` | string `<owner>/<repo>`, at most 200 characters | — | **Required in `gguf`.** The repository holding the GGUF file |
| `source.gguf.file` | a relative path ending in `.gguf`, at most 300 characters | — | **Required in `gguf`.** For a model split into parts, the **first** part (`…-00001-of-0000N.gguf`); the other parts are downloaded with it |
| `source.gguf.revision` | 40 hexadecimal characters | — | **Required in `gguf`.** A commit SHA |

The token Secret is mounted **optional**: a missing Secret or key means "no token", which is right for every ungated repository.

### Size and speed

| Field | Type | Default | What it does |
|---|---|---|---|
| `contextLength` | integer, `512`–`1048576` | `8192` | Tokens in one request, question and answer together. On llama.cpp the parallel slots share it |
| `parallel` | integer, `1`–`256` | `4` | Requests answered at the same time |
| `replicas` | integer, `0`–`8` | `1` | Serving pods. Above 1 the cache volume is ReadWriteMany, so set `cacheStorageClass` to a class that offers it. `0` stops the pods and keeps the cache |
| `gpus` | integer, `0`–`16` | `1` on vLLM, `0` on llama.cpp | GPUs per replica. vLLM splits the model across them; llama.cpp moves every layer onto them and uses its CUDA image. vLLM always gets at least 1 |
| `minMemory` | quantity, `Ki`/`Mi`/`Gi`/`Ti` | — | Memory the model needs on a CPU node. It is also llama.cpp's memory request when `resources` sets none, and what the models pool is sized from |
| `minGPUMemory` | quantity, `Ki`/`Mi`/`Gi`/`Ti` | — | GPU memory the model needs across its GPUs. For sizing only: it picks the GPU machine |
| `cacheSize` | quantity, `Mi`/`Gi`/`Ti` | `50Gi` | The size of the weights cache volume |
| `cacheStorageClass` | string, at most 253 characters | the cluster default | The cache's StorageClass. On self-managed clouds the default is node-local `adhar-local`, which ties the model to its machine |

When `minMemory` or `minGPUMemory` is empty, `adhar up` and `adhar ai models add` work it out from the weights on Hugging Face: **weights × 1.2, plus 1 GiB, plus 1 GiB for every 32k tokens of `contextLength`**, rounded up to whole GiB.

### Behaviour

| Field | Type | Default | What it does |
|---|---|---|---|
| `trustRemoteCode` | boolean | `false` | Lets vLLM run Python code from the model's repository. That is code nobody here reviewed: turn it on only when a model needs it |
| `toolCallParser` | string matching `^[a-z0-9_.-]+$`, at most 64 characters | — | vLLM's tool-call parser; turns on automatic tool choice. llama.cpp reads tools from the chat template |
| `reasoningParser` | string matching `^[a-z0-9_.-]+$`, at most 64 characters | — | vLLM's reasoning parser. On llama.cpp any value turns on `--reasoning-format deepseek` |
| `chatTemplate` | string, at most 65536 characters | the template in the weights | A Jinja chat template, as text. It is stored in a ConfigMap and passed to the engine |

### Placement and resources

| Field | Type | Default | What it does |
|---|---|---|---|
| `placement` | `models-pool` or `any` | `models-pool` | `models-pool` **requires** a node labelled `adhar.io/node-pool=models`; `any` only prefers one. Model pods always accept the pool's taint |
| `resources.requests.cpu` | quantity | `2` on llama.cpp, `4` on vLLM | The serving container's CPU request. On a CPU node, llama.cpp runs as many threads as this request, rounded up to a whole number and at least 1. It has no CPU limit unless you set one |
| `resources.requests.memory` | quantity | `minMemory`, else `4Gi`, on llama.cpp; `32Gi` on vLLM | The memory request |
| `resources.limits.cpu` | quantity | none | The CPU limit |
| `resources.limits.memory` | quantity | none | The memory limit. Above it, the pod is killed with exit code 137 |
| `images.vllm` | string, at most 512 characters | `vllm/vllm-openai:v0.34.0`, pinned by digest | A different vLLM image, for a model that needs its own build. Pin a tag **and** a digest |
| `images.llamacpp` | string, at most 512 characters | `ghcr.io/ggml-org/llama.cpp:server-v1.1.1` (CPU) or `server-cuda-v1.1.1` (with `gpus`), pinned by digest | A different llama.cpp image |
| `engineArgs.vllm` | list of at most 64 strings, each at most 4096 characters | — | Extra vLLM flags, added last |
| `engineArgs.llamacpp` | list of at most 64 strings, each at most 4096 characters | — | Extra llama.cpp flags, added last |

`engineArgs` may **not** set a flag the platform or a field owns, as `--flag` or `--flag=value`: `--host`, `--port`, `--api-key`, `--api-key-file`, the SSL key and certificate flags, `--model`/`-m`, `--model-url`/`-mu`, `--hf-repo`/`-hf`, `--hf-file`/`-hff`, `--hf-token`/`-hft`, `--served-model-name`, `--alias`/`-a`, `--trust-remote-code`, `--download-dir`, `--revision`, `--tokenizer-revision`, `--tensor-parallel-size`/`-tp`, `--n-gpu-layers`/`-ngl`, `--gpu-layers`, `--tool-call-parser`, `--reasoning-parser`, `--chat-template`, `--chat-template-file`, `--max-model-len`, `--ctx-size`/`-c`, `--metrics`, `--embedding`, `--embeddings`, `--rerank`, `--reranking`, `--runner` and `--task`. No entry may contain `;`, `&`, `|`, `` ` ``, `$`, `<`, `>`, `\`, a carriage return or a new line. Braces and quotes are allowed, for vLLM's JSON flags.

### Ownership

| Field | Type | Default | What it does |
|---|---|---|---|
| `organisation` | string | the namespace's `adhar.io/organisation` label | Stamped as `adhar.io/organisation`. The namespace's label wins |
| `team` | string | — | Stamped as `adhar.io/team` |
| `project` | string | — | Stamped as `adhar.io/project` |
| `environment` | `dev`, `test` or `prod` | — | Stamped as `adhar.io/environment` |

## Engine choice

With `engine: auto`:

| Sources given | Engine |
|---|---|
| `gguf` only | llama.cpp |
| `huggingface` only | vLLM (it needs a GPU node; without one the pod waits) |
| Both, and a Ready node labelled `adhar.io/node-pool=models` and `nvidia.com/gpu.present=true` exists | vLLM |
| Both, the Model already runs vLLM, and such a GPU node still exists (even if not Ready) | vLLM: the choice is sticky |
| Both, otherwise | llama.cpp |

`engine: vllm` requires `source.huggingface`, and `engine: llamacpp` requires `source.gguf`; the API server refuses the other combination.

### What each field becomes

| Field | vLLM flag | llama.cpp flag |
|---|---|---|
| `servedNames` | `--served-model-name` with every name | `--alias` with the names joined by commas |
| `contextLength` | `--max-model-len` | `--ctx-size` |
| `parallel` | `--max-num-seqs` | `--parallel` |
| `gpus` | `--tensor-parallel-size` | `--n-gpu-layers 999` when above 0 |
| `resources.requests.cpu` | — | `--threads` and `--threads-batch`, when `gpus` is 0 |
| `trustRemoteCode` | `--trust-remote-code` | — |
| `task: embedding` | `--runner pooling` | `--embeddings` |
| `task: rerank` | `--runner pooling` | `--reranking` |
| `toolCallParser` | `--enable-auto-tool-choice --tool-call-parser` | — |
| `reasoningParser` | `--reasoning-parser` | `--reasoning-format deepseek` |
| `chatTemplate` | `--chat-template` | `--chat-template-file` |
| always | `--host 0.0.0.0 --port 8000` | `--host 0.0.0.0 --port 8000 --metrics --no-slots --no-webui`, and `--cache-ram 1024` for chat or `0` for embedding and rerank |

## Validation

The API server checks the shape and these rules when you apply a Model:

- a `source` with `huggingface`, `gguf` or both;
- `engine: vllm` only with `source.huggingface`, and `engine: llamacpp` only with `source.gguf`;
- every pattern, range and list size in the tables above;
- the `engineArgs` refusals above.

A catalogue entry in `config.yaml`, and `adhar ai models add`, are checked by the CLI with more rules:

| Rule | Message names |
|---|---|
| `name` is a lower-case DNS label of at most 50 characters | `name … must be a lowercase DNS label` |
| A bare name is a built-in or a preset | `… is not a built-in model or preset (known: …)` |
| No name is listed twice | `model … is listed twice` |
| No served name belongs to two models | `served name … is claimed by both …` |
| `local/default` is not in `servedNames`; the default model gets it | `local/default is given to the default model` |
| `default` names a chat model in the catalogue | `default model … is not in the catalog` / `… must be a chat model` |
| Revisions are commit SHAs | `… must be a 40-character commit SHA (pin it)` |

Then, before anything is built, each model is checked against Hugging Face. `adhar up` and `adhar ai models add` stop when:

- the repository or the revision does not exist, or the GGUF file is not in it;
- the repository is **gated** and no token is configured (`ADHAR_HF_TOKEN`, the in-cluster `adhar-hf-token`, or the entry's own `tokenSecret`);
- no models node can hold the model: its `minGPUMemory` is more than the GPU machine has, and its `minMemory` more than the CPU machine has.

If Hugging Face cannot be reached, each of these becomes a warning and the catalogue's own values stand.

## Status

| Field | What it says |
|---|---|
| `status.engine` | The engine chosen: `vllm` or `llamacpp` |
| `status.image` | The engine image in use |
| `status.gpus` | GPUs per replica |
| `status.node` | The node or nodes the serving pods run on, comma-separated |
| `status.endpoint` | The OpenAI-compatible base URL inside the cluster: `http://model-<name>.<namespace>.svc.cluster.local:8000/v1` |
| `status.servedNames` | The names it answers |
| `status.gateway` | `registered` (in `adhar-system`, on the AI gateway) or `service-only` |
| `status.phase` | `Starting` (downloading or loading the weights) or `Serving` |
| `status.message` | `serving <names> with <engine>`, or how many replicas are ready and where to look |

### Conditions

| Condition | `True` means | `False` means |
|---|---|---|
| `Synced` | Crossplane composed the Model | A field or the composition was refused. `adhar ai models list` shows `Refused` |
| `Ready` | Every replica answers its health check, so the model is loaded. With `replicas: 0`, at once | Still downloading or loading, or a pod cannot start. `adhar ai models list` shows `Pending` |

## Composed objects

Every object carries `adhar.io/model: <name>`, `adhar.io/plane` (`control` in `adhar-system`, else `workload`), `app.kubernetes.io/part-of: adhar-models` and the [ownership](#ownership) labels.

| Object | Name | When |
|---|---|---|
| PersistentVolumeClaim | `model-<name>-cache` | Always. ReadWriteOnce, or ReadWriteMany with `replicas` above 1 |
| ConfigMap | `model-<name>-chat-template` | When `chatTemplate` is set |
| Deployment | `model-<name>` | Always. Labelled `adhar.io/model-engine: <engine>` |
| Service | `model-<name>`, port `8000` (`http`) | Always |
| ServiceMonitor | `model-<name>` | Always. Scrapes `/metrics` every 30 seconds |
| PrometheusRule | `model-<name>` | Always. See [Alerts](#alerts) |
| AgentgatewayBackend | `model-<name>` | In `adhar-system` only. Request timeout 600 seconds |
| HTTPRoute | `model-<name>` | In `adhar-system` only. Matches `POST /v1…` with header `x-model` equal to each served name; labelled `adhar.io/llm-route: "true"`, so the gateway's guards and budgets apply |
| Service | `model-default` | In `adhar-system`, on the Model that answers `local/default`. The gateway's fallback route sends unknown names here when models are on and the external provider is off |

### The serving pod

| | |
|---|---|
| **Strategy** | `Recreate`: the old pod stops before the new one starts |
| **Init container `download`** | Fetches the pinned weights into `/models` (`/models/hf/<repo>/<revision>` or `/models/gguf/<repo>/<revision>`). Skips a file it already has and resumes a partial one. vLLM's download leaves out `original/*`, `*.pth`, `consolidated*` and `*.gguf`. Requests 100m CPU and 256Mi, limit 2Gi |
| **Container `server`** | The engine, on port `8000` |
| **Health checks** | `/health` on every probe. Start-up: every 10 seconds, up to 180 times on llama.cpp and 360 times on vLLM. Ready: every 10 seconds. Alive: every 30 seconds, 6 failures allowed |
| **Security** | User and group `1000`, non-root, no ServiceAccount token, every capability dropped, no privilege escalation, `RuntimeDefault` seccomp |
| **On vLLM** | `HF_HUB_OFFLINE=1` (the server never contacts Hugging Face), usage statistics off, and a 16Gi in-memory `/dev/shm` for the GPUs to share |
| **Scheduling** | Tolerates `adhar.io/models=true:NoSchedule`, and `nvidia.com/gpu` when it has GPUs. With GPUs it requires `nvidia.com/gpu.present=true` and requests `nvidia.com/gpu` |

## config.yaml: globalSettings.ai

The platform's models are configured once, for every environment in the file. The keys are also in [Configuration](/docs/getting-started/configuration#globalsettingsai).

| Key | Type | Default | What it does |
|---|---|---|---|
| `ai.models.enabled` | true/false | `true` on every cloud; `false` on Kind and with `clusterMode: provided` | Serve models on this platform. An explicit value wins |
| `ai.models.placement` | `auto`, `gpu` or `cpu` | `auto` | What the models machine is. See [Models node pool](#models-node-pool) |
| `ai.models.serve` | `auto`, `interactive` or `background` | `auto` | Which requests the platform's own models answer once an external key is set. See [Which model answers](#which-model-answers) |
| `ai.models.machineType` | text | the cloud's high-memory CPU type | The CPU models machine |
| `ai.models.gpuMachineType` | text | the smallest GPU type that holds the largest model | The GPU models machine. A name the table does not list is trusted as one GPU |
| `ai.models.nodes` | whole number, `0` or more | `1` (`0` also means `1`) | Machines in the models pool |
| `ai.models.default` | text | `qwen4` when listed, else the first chat model | The catalogue entry that also answers `local/default`. Must be a chat model |
| `ai.models.catalog` | list | `qwen4`, `fast`, `embedding` | The models to serve. Each item is a built-in or preset name, an object naming one with fields to change, or an object with a new `name` and every field |
| `ai.external.enabled` | true/false | `false` | Use an external provider. With models off it is the primary model. With models on, its role follows `ai.models.serve`: the secondary on GPU nodes, the model for interactive requests on a CPU node |
| `ai.external.provider` | `anthropic`, `openai`, `openrouter` or `openai-compatible` | `ADHAR_AI_LLM_PROVIDER`, else from the key's prefix | The external provider |
| `ai.external.model` | text | `ADHAR_AI_LLM_MODEL`, else the provider's default | The model at the provider |
| `ai.external.endpoint` | text | `ADHAR_AI_LLM_ENDPOINT`, else the provider's default | The base URL. **Required** for `openai-compatible` when enabled |

The external API key is never in this file: `ADHAR_AI_LLM_API_KEY` before `adhar up`, or `adhar ai key set`. The Hugging Face token is `ADHAR_HF_TOKEN`.

### Which model answers

`ai.models.serve` decides where **interactive** requests go: the Console assistant, the agents, and the agent runtime's query rewrite and rerank. **Background** work (embeddings, the knowledge re-index and k8sgpt) always stays on the platform's own models.

| `serve` | Models on GPU nodes | Models on a CPU node |
|---|---|---|
| `auto` (default) | Every request is answered by the platform's models. A keyed external model is the secondary | With an external key, interactive requests go to the external model and `local/default` is their fallback. With no key, every request stays local |
| `interactive` | The same as `auto` on GPU nodes | Every request stays local. A keyed external model is the secondary |
| `background` | With an external key, interactive requests go to the external model and `local/default` is their fallback | The same as `auto` on a CPU node |

- With no external key, or with the external provider off, every request is local whatever `serve` says. The secondary is then `local/fast`, when the catalogue serves it.
- "GPU" or "CPU" is what `adhar up` recorded: `placement: gpu` or `cpu` as written, and for `placement: auto` the pool it built. With `auto` and no pool built (`clusterMode: provided`), the models count as CPU.
- A key set later with `adhar ai key set` moves the interactive requests without a new `adhar up`.
- `adhar up` warns when the models run on a CPU node and interactive requests have no external model to go to.

`adhar config validate` and `adhar up` refuse:

| Rule | Message |
|---|---|
| `serve` is not one of the three values | `serve must be auto, interactive or background` |
| `serve: background` with `ai.external.enabled: false` | `serve: background sends the console and the agents to the external model, but globalSettings.ai.external.enabled is false` |

The result is published in the Secret `adhar-ai-llm`. Its keys are in the [Adhar AI API reference](/docs/reference/ai-api#the-provider-key-entry).

### Catalogue entries

| Form | Example | Result |
|---|---|---|
| A bare name | `- llama` | The built-in or preset, unchanged |
| An object with a known name | `- {name: fast, contextLength: 16384}` | That entry with these fields changed. A `source.huggingface` or `source.gguf` you give replaces that source whole |
| An object with a new name | `- {name: coder, servedNames: [local/coder], source: {…}}` | A new model. `engine` defaults to `auto`, `task` to `chat`, `servedNames` to `[local/<name>]` |

The default model's `servedNames` gain `local/default`. `adhar up` writes the catalogue as `Model` objects into the `ai/adhar-models` package (`manifests/models.yaml`, Argo CD sync wave `10`) and turns that package on or off from `enabled`. `adhar upgrade` reuses what `adhar up` recorded; to change the catalogue, run `adhar up -f config.yaml` again.

### Built-in models and presets

| Name | Kind | Repository (vLLM) | GGUF (llama.cpp) | Engine | `contextLength` | `minMemory` | `minGPUMemory` | `cacheSize` |
|---|---|---|---|---|---|---|---|---|
| `qwen4` | built-in | `Qwen/Qwen4-35B-A3B-FP8` | `ggml-org/Qwen4-35B-A3B-GGUF` Q4_K_M, 3 parts | `auto` | 65536 | 40Gi | 80Gi | 120Gi |
| `fast` | built-in | `Qwen/Qwen3.5-4B` | `ggml-org/Qwen3.5-4B-GGUF` Q4_K_M | `llamacpp` | 32768 | 6Gi | 13Gi | 20Gi |
| `embedding` | built-in | `Qwen/Qwen3-Embedding-0.6B` | `Qwen/Qwen3-Embedding-0.6B-GGUF` Q8_0 | `llamacpp` | 8192 | 3Gi | 4Gi | 5Gi |
| `llama` | preset | `meta-llama/Llama-3.1-8B-Instruct` (gated) | `unsloth/Llama-3.1-8B-Instruct-GGUF` Q4_K_M | `auto` | 32768 | 10Gi | 22Gi | 40Gi |
| `deepseek` | preset | `deepseek-ai/DeepSeek-R1-0528-Qwen3-8B` | `unsloth/DeepSeek-R1-0528-Qwen3-8B-GGUF` Q4_K_M | `auto` | 32768 | 11Gi | 24Gi | 40Gi |
| `deepseek-v` | preset | `deepseek-ai/DeepSeek-V4-Flash-0731` | `unsloth/…-GGUF`, 5 parts | `vllm`, 4 GPUs | 32768 | 176Gi | 189Gi | 400Gi |
| `kimi` | preset | `moonshotai/Kimi-K2.6` | `unsloth/Kimi-K2.6-GGUF`, 14 parts | `vllm`, 8 GPUs, `trustRemoteCode` | 32768 | 656Gi | 669Gi | 1200Gi |
| `mistral` | preset | `mistralai/Ministral-3-14B-Instruct-2512` | `unsloth/…-GGUF` Q4_K_M | `auto` | 32768 | 15Gi | 23Gi | 60Gi |
| `gemma` | preset | `google/gemma-4-26B-A4B-it` | `ggml-org/gemma-4-26B-A4B-it-GGUF` Q4_0 | `auto` | 32768 | 19Gi | 60Gi | 80Gi |
| `gpt-oss` | preset | `openai/gpt-oss-20b` | `ggml-org/gpt-oss-20b-GGUF` MXFP4 | `auto` | 32768 | 16Gi | 18Gi | 40Gi |
| `phi` | preset | `microsoft/phi-4` | `unsloth/phi-4-GGUF` Q4_K_M | `auto` | 16384 | 14Gi | 37Gi | 40Gi |

Every source is pinned to a commit. The built-in models also set `resources`: `qwen4` requests 4 CPU and 40Gi (limit 46Gi), `fast` 2 CPU and 6Gi (limit 8Gi), `embedding` 1 CPU and 3Gi (limit 4Gi). That is 7 CPU in all, and each model runs that many llama.cpp threads (`--threads` and `--threads-batch`), so the three share one 8-vCPU machine. `fast` adds `--reasoning off --cache-ram 1024` for llama.cpp. On vLLM, `qwen4` uses the dedicated image `vllm/vllm-openai:qwen4`, pinned by digest.

## Models node pool

A cloud `adhar up` with models on builds one node group, `models`, with `nodes` machines. Its machines carry the label `adhar.io/node-pool=models` and the taint `adhar.io/models=true:NoSchedule`; a GPU machine also carries `nvidia.com/gpu.present=true`. `nodeGroups` may not use the name `models`.

| Cloud | CPU machine | GPU machines, smallest first | GPU quota | Disk |
|---|---|---|---|---|
| GCP | `n2-highmem-8` (8 vCPU, 64 GiB) | `a2-ultragpu-1g`, `-2g`, `-4g`, `-8g` (A100 80 GB); `a3-highgpu-8g` (8 × H100) | `NVIDIA_A100_80GB_GPUS` or `NVIDIA_H100_GPUS` in the region, and `GPUS_ALL_REGIONS` (0 on a new project) | `pd-balanced` (counts against `SSD_TOTAL_GB`): 100 GB on the CPU machine, 200 GB on a GPU machine |
| AWS | `r6i.2xlarge` (8 vCPU, 64 GiB) | `p5.4xlarge` (1 × H100), `p4de.24xlarge` (8 × A100), `p5.48xlarge` (8 × H100) | `L-417A185B` Running On-Demand P instances, in vCPUs (0 by default) | `gp3`: 100 GB on the CPU machine, 200 GB on a GPU machine |
| Azure | `Standard_E8bds_v5` (8 vCPU, 64 GiB) | `Standard_NC24ads_A100_v4`, `NC40ads_H100_v5`, `NC48ads_A100_v4`, `NC80adis_H100_v5`, `NC96ads_A100_v4`, `ND96amsr_A100_v4`, `ND96isr_H100_v5` | The size's family vCPUs, and Total Regional vCPUs | `Premium_LRS`: 128 GiB on the CPU machine, 256 GiB on a GPU machine |
| DigitalOcean | `m-8vcpu-64gb` (8 vCPU, 64 GiB) | `gpu-h100x1-80gb`, `gpu-h100x8-640gb` | No quota API: the size must be in your account's size list, in the region | The droplet's own disk |
| Civo | compute: `g3.2xlarge` (8 vCPU, 32 GB); managed: `g4m.kube.large` (8 vCPU, 64 GB) | managed only: `an.g1.l40s.kube.x1` (L40S 48 GB); `g4g.kube.small` (A100 80 GB) only when named in `gpuMachineType` | Off on a new account; ask Civo support. No quota API | The machine's own disk |

- **`placement: auto`** builds the first of these the account can hold beside the cluster: the GPU machine it has quota for, then the CPU machine if the whole catalogue fits on it. If neither fits, no pool is built and models are off for that bring-up, with a warning. A GPU type whose quota cannot be read is not chosen by `auto`. When the account's overall quota cannot be read, the chosen machine is built anyway and the cloud has the last word.
- **`placement: gpu`** builds the smallest GPU machine that holds the largest model, and fails the preflight without quota for it. A cloud that cannot report quota (Civo) builds it with a warning.
- **`placement: cpu`** builds the CPU machine, and fails the preflight when the catalogue does not fit.
- **Fit** means the largest model's memory fits one machine, and the whole catalogue's requests pack onto the pool's machines, counting 90% of a machine's memory and its vCPUs less one. A GPU machine must also hold every model's CPU-side requests.
- **Disk:** a machine counts as a GPU machine when it is in the table, or its name is in one of the cloud's GPU families. When the catalogue needs more than the node's disk, `adhar up`'s models node pool check warns and says to set `cacheStorageClass: adhar-block` on the largest models.
- **AWS** sells `p5.4xlarge` On-Demand only in `eu-west-2`, `ap-south-1`, `ap-southeast-3`, `ap-northeast-1` and `sa-east-1`. **DigitalOcean** GPU droplets exist only in `nyc2`, `ams3` and `tor1`.
- **Compute mode, GPU machine:** before the kubelet joins, Adhar installs the NVIDIA 580 server driver (open kernel modules) and container toolkit `1.20.2-1`, and makes `nvidia` containerd's default runtime. The GPU is found from the hardware, so a GPU type set with `gpuMachineType` works even if the table does not list it.
- **Device plugin:** `adhar up` applies the NVIDIA device plugin `v0.20.2` DaemonSet (in `kube-system`, on nodes with `nvidia.com/gpu.present=true`) everywhere except GKE, which runs its own.

### Autoscaling the pool

`adhar up` records the pool on the `AdharPlatform` when the environment has node autoscaling on:

| Field | Type | Default | What it does |
|---|---|---|---|
| `spec.autoscaling.modelPool.nodeGroup` | text | `models` | The node group |
| `spec.autoscaling.modelPool.minNodes` | integer, at least `1` | `1` | The floor. `adhar up` sets it to `nodes` |
| `spec.autoscaling.modelPool.maxNodes` | integer, at least `minNodes` | `minNodes` | The ceiling. `adhar up` sets it to `nodes` |

The node autoscaler puts back a lost machine at the type `adhar up` chose (kept as `modelMachineType` in the `adhar-cluster-spec` ConfigMap), adds a machine only for a waiting model pod that accepts the pool's taint (a missing GPU counts), never removes a machine that serves a model, and never grows the general workers for a model pod. Its view is `status.autoscaling.modelPool` (`nodes`, `lastScaleUp`, `lastScaleDown`, `underutilizedSince`, `lastReason`), and its events are `ModelPoolScalingUp`, `ModelPoolScalingDown` and `ModelPool<action>Failed`.

`adhar cluster scale <cluster> --node-group models --workers <n>` resizes the pool by hand. When the pool's machine type was chosen by quota and the pool has no machine left, new machines take the worker size; the command warns you, so set `gpuMachineType` or `placement: cpu` first.

## Hugging Face token

| Where | Name |
|---|---|
| At `adhar up` | `ADHAR_HF_TOKEN` (staged as the Secret `adhar-hf-token-seed`, then imported once) |
| Later | `adhar ai key set --provider huggingface --from-env` with `ADHAR_HF_TOKEN` set |
| In OpenBao | `secret/huggingface`, property `HF_TOKEN` |
| In the cluster | ExternalSecret and Secret `adhar-hf-token` in `adhar-system`, key `HF_TOKEN`, refreshed every hour |

## Alerts

Each Model brings its own PrometheusRule `model-<name>` (group `model-<name>.model`). Every alert carries `adhar_component: model` and `model: <name>`.

| Alert | Engine | Severity | Fires when |
|---|---|---|---|
| `ModelDown` | both | critical | The Deployment wants replicas, none has been available for 20 minutes, and no `download` init container is running |
| `ModelDegraded` | both | warning | Fewer replicas available than wanted, for 45 minutes |
| `ModelQueueHigh` | vLLM | warning | `vllm:num_requests_waiting` above `parallel` for 10 minutes |
| `ModelTimeToFirstTokenHigh` | vLLM, chat | warning | 95th percentile time to first token above 10 seconds for 10 minutes |
| `ModelLatencyHigh` | vLLM | warning | 95th percentile request time above 2 minutes for 10 minutes |
| `ModelQueueHigh` | llama.cpp | warning | `llamacpp:requests_deferred` above `parallel` for 10 minutes |
| `ModelLatencyHigh` | llama.cpp, chat | warning | Under 2 tokens a second while busy, for 15 minutes |

The `kube-prometheus` package adds fleet alerts in the PrometheusRule `adhar-model-serving-fleet` (group `adhar.models.fleet`):

| Alert | Severity | Fires when |
|---|---|---|
| `AdharModelsAllDown` | critical | Every model server failed its scrape for 5 minutes |
| `AdharModelPodPending` | warning | A `model-…` pod has been Pending for 20 minutes |
| `AdharModelRestarting` | warning | A `model-…` pod restarted more than twice in 30 minutes |

## Metrics and dashboard

Each model is scraped as the job `model-<name>`.

| Series | From | Used for |
|---|---|---|
| `up{job="model-<name>"}` | Prometheus | Up or down |
| `vllm:num_requests_waiting`, `vllm:time_to_first_token_seconds_bucket`, `vllm:e2e_request_latency_seconds_bucket` | vLLM | Queue and latency |
| `llamacpp:requests_deferred`, `llamacpp:requests_processing`, `llamacpp:predicted_tokens_seconds` | llama.cpp | Queue and speed |
| `kube_deployment_*`, `kube_pod_status_phase`, `kube_pod_container_status_restarts_total` | kube-state-metrics | Down, degraded, Pending, restarts |

The Grafana dashboard **Model Serving** (folder **AI**, uid `adhar-ai-models`, ConfigMap `adhar-dashboard-ai-models`) has rows for: at a glance, placement, throughput, latency, queue depth and KV cache, errors and restarts, and the gateway's requests, tokens and cost per model. llama.cpp publishes no latency histogram, KV-cache gauge or error counter, so those come from the gateway rows for a llama.cpp model.

## Command line

`adhar ai models` (alias `model`) lists, adds and removes models. `adhar ai models` with no subcommand is `list`.

| Command | What it does |
|---|---|
| `adhar ai models list` (alias `ls`) | Every Model in every namespace: `MODEL`, `SERVED AS`, `ENGINE`, `NODE`, `STATUS` (`Ready`, `Pending` or `Refused`, with what it waits on) and `ENDPOINT`, plus the external provider's model, the primary and secondary models, and one routing line such as `CPU models pool · interactive → <model> (fallback local/default) · background → local` |
| `adhar ai models list --available` | Every built-in model and preset, with licence and memory needs. Needs no cluster |
| `adhar ai models list --routes` | The gateway's routing table: which names go where, and which key each needs |
| `adhar ai models add <name>` | Creates a Model: a built-in or preset by name, or any model on Hugging Face with `--hf` and/or `--gguf` |
| `adhar ai models remove <name>` (aliases `rm`, `delete`) | Deletes a Model. Refuses one from the platform's catalogue: remove it from `config.yaml` instead |

`add` flags:

| Flag | Default | What it does |
|---|---|---|
| `--hf` | — | The repository vLLM serves, `<owner>/<repo>` |
| `--revision` | the repository's current commit, pinned | The commit SHA of `--hf` |
| `--gguf` | — | The GGUF file llama.cpp serves; the first part of a split model |
| `--gguf-repo` | `--hf` | The repository holding `--gguf` |
| `--gguf-revision` | the current commit (or `--revision` when the GGUF is in `--hf`) | The commit SHA of `--gguf-repo` |
| `--task` | `chat` | `chat`, `embedding` or `rerank` |
| `--served-name` | `local/<name>` | A served name; repeat it for more |
| `--engine` | `auto` | `auto`, `vllm` or `llamacpp` |
| `--gpus` | `0` (the engine's default) | GPUs per replica |
| `--context-length` | `0` (the default `8192`) | Tokens per request |
| `--dry-run` | `false` | Print the Model and create nothing |
| `--skip-check` | `false` | Do not check the model against Hugging Face, for an offline mirror. Revisions must then be given |

Before it creates anything, `add` checks the model against Hugging Face and against the models nodes the cluster already has, fills in `license`, `minMemory` and `minGPUMemory` from what it finds, and refuses a gated model while no token is configured. It labels the Model `app.kubernetes.io/managed-by: adhar-cli`.

Flags every `adhar ai` command takes that matter here:

| Flag | Default | What it does |
|---|---|---|
| `-n`, `--namespace` | `adhar-system` | The namespace `add` and `remove` act in |
| `--json` | `false` | Machine-readable output from `list` and `list --available`. For `list` it holds `models`, `primary`, `secondary`, `fast` (the rewrite and rerank model) and `routing` (the routing line) |
| `--model` | the platform's primary model | The model `adhar ai ask`, `chat` and the other commands use, for example `local/fast` |

Related commands:

| Command | What it does |
|---|---|
| `adhar ai key set --provider huggingface --from-env` | Stores `ADHAR_HF_TOKEN` as the platform's Hugging Face token |
| `adhar ai key status` | Shows which model answers and why, in four rows: `Primary`, `Secondary`, `Rewrite / rerank` and `Background`, then the routing line |
| `adhar ai status` | Shows the routing line on its `Primary / secondary` row |
| `adhar get autoscaling` | Shows the pool as the `models (models pool)` row |
| `adhar cluster scale <cluster> --node-group models --workers <n>` | Resizes the pool by hand |
| `adhar config validate <file>` | Checks `globalSettings.ai`, including the catalogue, with no cloud account |

## Next steps

- **[Self-Hosted Models](/docs/core-concepts/models)**: how serving, routing and the models pool work
- **[Host a Model](/docs/guides/host-a-model)**: serve, call, watch and remove one
- **[Configuration](/docs/getting-started/configuration#globalsettingsai)**: the `globalSettings.ai` keys in context
