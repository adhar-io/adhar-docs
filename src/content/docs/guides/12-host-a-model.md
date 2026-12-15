---
title: "Host a Model"
section: "Guides"
order: 12
path: "/docs/guides/host-a-model"
---

# Host a Model

A **self-hosted model** is a language model that runs on your own platform instead of at a provider such as OpenAI. Prompts never leave the cluster, and nobody bills you per word. In this guide you turn model hosting on, serve one extra model, call it, watch it and remove it again.

Everything is YAML first: one key block in `config.yaml` and one `Model` object. The `adhar ai models` commands that do the same from the command line come at the end. For how serving works, see [Self-Hosted Models](/docs/core-concepts/models). For every field, see the [Model API reference](/docs/reference/model-api).

> **Status:** `status:in-progress` — every step here works on a cloud platform with a CPU models node. Serving on a GPU node is built but has not run on GPU machines yet, and models are off on a local Kind platform.

## What you'll build

A model called **`assistant`**: Qwen3.5 4B, a small chat model, served by llama.cpp on the models node pool and reachable through the AI gateway as `local/assistant`.

```diagram
ngb-model-steps
```

## Prerequisites

- **A cloud platform**, or one you are about to build, from a `config.yaml` as in [Configuration](/docs/getting-started/configuration). Models are off on a local Kind platform: a laptop has no room for them.
- **Platform admin access with `kubectl`.** Platform models live in `adhar-system`. Check: `kubectl auth can-i create models.platform.adhar.io -n adhar-system` says `yes`.
- **The `adhar` CLI, signed in.** Run `adhar auth login`, then check with `adhar auth whoami`. The AI gateway accepts only a signed-in caller.
- **Room on the models pool.** The built-in catalogue asks for 7 CPU and 49 GiB, which fills one CPU models node (8 vCPU, 64 GiB). `assistant` asks for 1 CPU and 6 GiB more, so on a CPU pool give it room first: set `nodes: 2` in Step 1, or leave a catalogue entry you do not use out of `catalog`.

## Step 1 — Turn on model hosting

Models are on by default on every cloud, so a cloud `config.yaml` needs nothing. Write the block anyway: it makes the choice visible in Git, and it is where you size the pool.

```yaml
globalSettings:
  # … defaultHost, email, dnsProvider …
  ai:
    models:
      enabled: true          # serve models on this platform
      placement: auto        # a GPU node when the account has GPU quota, else a CPU node
      nodes: 1               # machines in the models pool
      default: qwen4         # the catalogue entry that also answers local/default
      catalog:               # leave it out for the same three models
        - qwen4
        - fast
        - embedding
    external:
      enabled: false         # a hosted provider behind your own models; off here
```

Check the file, then build or update the platform:

```bash
adhar config validate config.yaml          # checks the ai block with everything else
adhar up -f config.yaml --env prod         # builds the models pool and serves the catalogue
```

Before it builds anything, `adhar up` checks every catalogue entry against Hugging Face and picks the models machine. The last line of its checklist, **Models node**, says what it chose and why, for example a CPU machine because the account has no GPU quota.

> **Tip:** To see every model you can name in `catalog`, run `adhar ai models list --available`. It needs no cluster:

```terminal
$ adhar ai models list --available

  ⎔  Available models

  NAME        KIND      TASK       SERVED AS         LICENCE               CPU NODE    GPU
  ────────────────────────────────────────────────────────────────────────────────────────
  qwen4       built-in  chat       local/qwen4       apache-2.0                40Gi   80Gi
  fast        built-in  chat       local/fast        apache-2.0                 6Gi   13Gi
  embedding   built-in  embedding  local/embedding   apache-2.0                 3Gi    4Gi
  llama       preset    chat       local/llama       llama3.1                  10Gi   22Gi
  deepseek    preset    chat       local/deepseek    mit                       11Gi   24Gi
  deepseek-v  preset    chat       local/deepseek-v  mit                      176Gi  189Gi
  kimi        preset    chat       local/kimi        other (modified-mit)     656Gi  669Gi
  mistral     preset    chat       local/mistral     apache-2.0                15Gi   23Gi
  gemma       preset    chat       local/gemma       apache-2.0                19Gi   60Gi
  gpt-oss     preset    chat       local/gpt-oss     apache-2.0                16Gi   18Gi
  phi         preset    chat       local/phi         mit                       14Gi   37Gi

  → Serve one: list it in globalSettings.ai.models.catalog, or  adhar ai models add <name>
```

**Check:**

```bash
kubectl get nodes -l adhar.io/node-pool=models      # one Ready machine
adhar ai models list                                # qwen4, fast and embedding, each Ready
```

> **Note:** If the account has neither GPU quota nor room for the CPU machine, `placement: auto` builds **no** pool and prints a warning that says what was short. Self-hosted models are then off for that platform. Raise the quota, or set `placement: cpu` with a `machineType`, and run `adhar up` again.

## Step 2 — Write the Model

Save this as `assistant.yaml`:

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Model
metadata:
  name: assistant                    # becomes Service model-assistant
  namespace: adhar-system            # platform models are registered on the AI gateway
spec:
  parameters:
    displayName: Assistant (Qwen3.5 4B)
    license: apache-2.0              # for people; copied into adhar ai models list
    task: chat
    servedNames:
      - local/assistant              # what callers put in "model"
    engine: llamacpp                 # stay on CPUs, even on a GPU node
    source:
      gguf:
        repo: ggml-org/Qwen3.5-4B-GGUF
        file: Qwen3.5-4B-Q4_K_M.gguf # 4-bit quantised weights
        revision: 8d43d974efc48399cb58957ad49c8b26bf5a109c   # a pinned commit
    contextLength: 32768             # tokens per request, question and answer together
    parallel: 4                      # requests it answers at once
    minMemory: 6Gi                   # what the weights need in memory
    cacheSize: 20Gi                  # the volume the weights are downloaded into
    resources:
      requests: {cpu: "1", memory: 6Gi}
      limits: {memory: 8Gi}
```

- **`servedNames`** is how callers find it. Each name starts with `local/`.
- **`engine: llamacpp`** keeps it on the node's CPUs. On a GPU node, `auto` would move it to vLLM, which takes a whole GPU away from the default model.
- **`source.gguf`** is the quantised file llama.cpp serves. A **quantised** file stores each number in fewer bits, so the model fits in less memory.
- **`revision`** is a 40-character commit SHA. A branch name is refused, because the weights behind a branch can change.
- **`resources`** is what the pod asks for. Without it, a llama.cpp model asks for 2 CPU and its `minMemory`.

## Step 3 — Apply it and wait

```bash
kubectl apply -f assistant.yaml
kubectl -n adhar-system get models.platform.adhar.io assistant -w
```

Crossplane builds the model's cache volume, Deployment, Service, monitoring and gateway route. The Model then passes through these phases:

```diagram
ngb-model-phases
```

While it starts, follow the download, then the engine:

```bash
kubectl -n adhar-system logs deploy/model-assistant -c download -f   # fetching the weights
kubectl -n adhar-system logs deploy/model-assistant -c server -f     # loading them
```

**Check:**

```bash
kubectl -n adhar-system get models.platform.adhar.io assistant \
  -o jsonpath='{.status.phase} {.status.engine} {.status.gateway}{"\n"}'
# Serving llamacpp registered
```

`registered` means the AI gateway now answers `local/assistant`. A Model in any other namespace says `service-only`.

## Step 4 — Call it through the gateway

The AI gateway is at `https://ai.<defaultHost>/v1`, and it speaks the OpenAI dialect. Send it a chat request that names your model:

```bash
curl -s https://ai.platform.example.com/v1/chat/completions \
  -H "Authorization: Bearer $(adhar auth token)" \
  -H "Content-Type: application/json" \
  -d '{"model": "local/assistant",
       "messages": [{"role": "user", "content": "Say hello in five words."}]}'
```

- **`$(adhar auth token)`** prints your Keycloak token. The gateway refuses a request without one.
- **`"model"`** is the only thing that picks the model. Change it to `local/default` and the platform's default model answers instead.
- **Self-signed certificate?** On a platform with `dnsProvider: none`, add `-k` to `curl`.

The same from the CLI:

```bash
adhar ai ask --model local/assistant "Say hello in five words."
```

Any OpenAI client library works the same way: set its base URL to `https://ai.<defaultHost>/v1`, its API key to your token, and its model to `local/assistant`.

> **Check:** the answer is a JSON object whose `choices[0].message.content` holds the model's reply. If the gateway refuses your token, run `adhar auth login` again.

## Step 5 — Watch it

```bash
adhar ai models list                      # engine, node, status and endpoint of every model
kubectl get events -n adhar-system --field-selector involvedObject.name=assistant
```

- **Grafana → folder AI → Model Serving** shows `assistant` beside the other models: whether it is up, where it runs, tokens per second, queue depth, errors, and the gateway's requests, tokens and cost per model.
- **Alerts.** The Model brought its own: `ModelDown` when no replica has been available for 20 minutes and none is downloading, `ModelDegraded` when replicas are missing, and `ModelQueueHigh` and `ModelLatencyHigh` when it is overloaded or slow. They are listed in the [reference](/docs/reference/model-api#alerts).

## Step 6 — The same from the command line

`adhar ai models add` builds the same `Model` from flags. Before it creates anything, it checks the model against Hugging Face: that the repository and revision exist, its licence, whether it is gated, and whether a models node can hold it. Without `--revision`, it pins the repository's current commit for you.

`--dry-run` prints the object and creates nothing. With `--skip-check` it needs no network, so you can compare it with your YAML:

```terminal
$ adhar ai models add assistant --engine llamacpp --gguf Qwen3.5-4B-Q4_K_M.gguf --gguf-repo ggml-org/Qwen3.5-4B-GGUF --gguf-revision 8d43d974efc48399cb58957ad49c8b26bf5a109c --context-length 32768 --dry-run --skip-check
apiVersion: platform.adhar.io/v1alpha1
kind: Model
metadata:
  labels:
    adhar.io/model: assistant
    app.kubernetes.io/managed-by: adhar-cli
  name: assistant
  namespace: adhar-system
spec:
  parameters:
    contextLength: 32768
    engine: llamacpp
    servedNames:
    - local/assistant
    source:
      gguf:
        file: Qwen3.5-4B-Q4_K_M.gguf
        repo: ggml-org/Qwen3.5-4B-GGUF
        revision: 8d43d974efc48399cb58957ad49c8b26bf5a109c
    task: chat
```

Without `--dry-run` it creates the Model. A preset needs only its name:

```bash
adhar ai models add gemma          # the preset, checked and created in adhar-system
```

The flags cover the common fields only. For `resources`, `minMemory`, `cacheSize` and the rest, write the YAML.

> **Important:** a Model you add, by YAML or by `add`, lives only in the cluster. To keep a platform model for good, add it to `globalSettings.ai.models.catalog` in `config.yaml` and run `adhar up -f config.yaml` again. The catalogue is what a rebuilt platform serves.

## Step 7 — Remove it

```bash
kubectl delete -f assistant.yaml
# or: adhar ai models remove assistant
```

Deleting the Model removes everything it built: the Deployment, the Service, the gateway route, the monitoring and the cache volume with the downloaded weights.

**Check:**

```bash
kubectl -n adhar-system get models.platform.adhar.io assistant     # NotFound
kubectl -n adhar-system get httproute model-assistant              # NotFound
```

A request for `local/assistant` now reaches no model. The gateway sends unknown `local/*` names to the optional `llm-d` router, which answers with an error when it is not installed.

`adhar ai models remove` refuses a model from the catalogue, because Argo CD would only put it back. Remove those from `catalog` in `config.yaml` and run `adhar up` again.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| The Model stays `Starting` | The weights are still downloading, or the engine is still loading them | Read `kubectl -n adhar-system logs deploy/model-assistant -c download`, then `-c server` |
| The pod is `Pending` | No models node, or not enough memory or CPU left on it. `AdharModelPodPending` fires after 20 minutes | `kubectl -n adhar-system describe pod -l adhar.io/model=assistant` names what is missing. Add `nodes`, choose a bigger `machineType`, or lower `resources` |
| `adhar ai models list` says `Refused` | The API server or the composition refused a field | `kubectl -n adhar-system describe models.platform.adhar.io assistant` shows the message |
| The download fails with `401` or `403` | A gated repository and no Hugging Face token | `ADHAR_HF_TOKEN=hf_... adhar ai key set --provider huggingface --from-env` |
| The pod restarts with exit code `137` | Out of memory: the weights and the cache need more than the memory limit | Raise `resources.limits.memory`, or lower `contextLength` or `parallel` |
| The gateway answers an error for `local/assistant` | The Model is not in `adhar-system`, so it is `service-only`, or it is not Ready yet | Check `status.gateway` and `status.phase` |
| `adhar up` stops at the catalogue check | An entry is gated with no token, a revision does not exist, or no models node can hold it | Read the message: it names the entry and the reason |

## What you learned

- **One block** in `config.yaml` turns hosting on and sizes the models pool; `adhar up` picks a GPU or CPU machine from your quota.
- **One `Model` object** downloads pinned weights once, runs the engine, publishes an OpenAI-compatible Service and adds its own alerts.
- **A model is called by name** through the AI gateway. Only Models in `adhar-system` are registered there.
- **The CLI** builds the same object, after checking the model against Hugging Face.

## Next steps

- **[Self-Hosted Models](/docs/core-concepts/models)**: engines, the catalogue, the models pool and tenancy
- **[Model API reference](/docs/reference/model-api)**: every field, status, command and alert
- **[Configuration](/docs/getting-started/configuration#globalsettingsai)**: the `globalSettings.ai` keys
