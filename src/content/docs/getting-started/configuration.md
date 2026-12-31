---
title: "Configuration"
section: "Getting Started"
order: 5
path: "/docs/getting-started/configuration"
---

# Configuration

`config.yaml` is the file that tells Adhar which cloud cluster to build: where it runs, how big it starts and how big it may grow. A local platform needs no file at all. This page shows a small working file first, explains how the file is put together, then lists **every key the file accepts**, what each one does, and which ones are accepted but do nothing.

```diagram
nst-journey-configuration
```

> **You are here: page 4 of 4.**
> **What you do:** read a small `config.yaml` line by line, check it, preview it, build the cluster, check DNS and TLS, and tear it down. Use the reference below whenever you need a key the small file does not have.
> **What you need:** the `adhar` CLI and a prepared cloud account (credentials, a delegated DNS zone, enough quota), as in [Set up a cloud platform](/docs/getting-started/installation#set-up-a-cloud-platform). Reading and checking the file needs no account.
> **What comes next:** [Cloud Providers](/docs/providers/overview) and [Production](/docs/operations/production).

The file describes the **cluster**, not the platform. What gets installed on the cluster (Cilium, the Gateway, Argo CD, Gitea, Crossplane and the packages) comes from the platform stack in Git, never from this file:

```diagram
ds-config-boundary
```

## At a glance

| | |
|---|---|
| **File** | `config.yaml` (any name works), used as `adhar up -f <file> --env <name>` |
| **Sections** | `globalSettings` → `providers` → `environmentTemplates` → `environments` |
| **Required** | At least one provider and one environment. Templates are optional. `globalSettings` keys get defaults, but set them yourself |
| **Providers** | **One** cloud provider per file, named after its type and marked `primary: true` |
| **Check the file** | `adhar config validate ./config.yaml` |
| **See the merged result** | `adhar config export --file <file> --resolve` · `adhar up -f <file> --env <name> --dry-run` |
| **Secrets** | Never in this file. Use environment variables, files outside Git, or workload identity |

## When you need a file

| You want | You need |
|---|---|
| A platform on your laptop (Kind) | **No file.** `adhar up` uses built-in settings. Flags change them |
| A platform on DigitalOcean, Civo, AWS, Azure or GCP | A `config.yaml` with that cloud as the provider |
| A platform on your own machines over SSH | A `config.yaml` with the `custom` provider |
| The platform on a cluster you already have | A `config.yaml` with `clusterMode: provided` |

### The local platform: no file

The laptop platform from [Quick Start](/docs/getting-started/quick-start) has no `config.yaml`. With no `--file` and no `--env`, `adhar up` uses Kind and these built-in settings. You change them with flags:

| Setting | Built-in value | Change it with |
|---|---|---|
| Host name in every URL | `adhar.localtest.me` | `adhar up --host <name>` |
| HTTPS port | `8443` (HTTP `8080`) | `adhar up --port <port>` |
| Kubernetes version | `v1.37.0` | `adhar up --kube-version <version>` |
| Cluster name | `adhar` | `adhar up --name <name>` (then `adhar down --name <name>`) |
| Extra copies of the foundation | off | `adhar up --ha` |
| Admin passwords for Argo CD and Gitea | generated | `adhar up --dev-password` sets them to `developer` |
| Controller after the CLI exits | off | `adhar up --in-cluster` |

**Check:** `adhar up --dry-run` prints `Provider: kind`, `Host: adhar.localtest.me` and `Port: 8443`, and changes nothing.

The rest of this page is about the file.

### Where the CLI looks for the file

| Command | Which file it reads |
|---|---|
| `adhar up`, `adhar down` | Only the file you pass with `-f`. Without `-f` they work on the local Kind cluster |
| `adhar config validate [file]` | The file you name. Otherwise the same search as below |
| `adhar config view`, `export`, `get`, `set`, `list-templates` | `--file <path>` if given. Otherwise `./config.yaml` if it exists, then `~/.adhar/config.yaml`, else `./config.yaml` |

### The `adhar config` commands

| Command | What it does |
|---|---|
| `adhar config create --provider <type> --region <region>` | Writes a starter file. Never overwrites one unless you pass `--force`. `--name <path>` picks the path |
| `adhar config validate ./config.yaml` | Runs every check the platform runs when it loads the file, then prints the machine sizes each environment will get |
| `adhar config view --file ./config.yaml` | Prints the file as loaded: defaults filled in, the built-in `kind` provider added, and `resolvedEnvironments` (each environment after merging). `-o json` for JSON |
| `adhar config export --file ./config.yaml --resolve` | The same, as YAML or JSON (`--format json`), to stdout or a file (`-o <path>`). Without `--resolve` it leaves out `resolvedEnvironments` |
| `adhar config list-templates --file ./config.yaml` | Lists the templates, what each one sets, and which environments use them |
| `adhar config get <key>` | Prints one `globalSettings` value |
| `adhar config set <key> <value>` | Changes one `globalSettings` value and writes the file back |

`get` and `set` know these keys, with or without the `globalSettings.` prefix: `adharContext`, `defaultHost`, `defaultHttpPort`, `defaultHttpsPort`, `enableHAMode`, `email`, `productionProvider`, `nonProductionProvider`.

```terminal
$ adhar config get globalSettings.defaultHost --file ./config.yaml
platform.example.com
$ adhar config set globalSettings.email ops@example.com --file ./config.yaml
  [2026-11-22T15:49:11.929+08:00] INFO: ⎔ Updated configuration at ./config.yaml
  Set email = ops@example.com
```

> **Warning:** `adhar config set` and `adhar config create` write the **whole** file out again. Comments are lost, every key is written in lower case, and every possible key is listed, mostly empty. `set` also writes the built-in `kind` provider into the file. Edit the file by hand if you care about its comments.

## A minimal cloud config

This file builds one DigitalOcean cluster for an environment called `dev`. It uses the example that the [Installation](/docs/getting-started/installation#set-up-a-cloud-platform) page prepared the account for: region `sgp1`, domain `platform.example.com`. Every comment says what its line does.

```yaml
# config.yaml: one DigitalOcean cluster for the environment "dev"

globalSettings:                       # 1. settings for the whole platform
  defaultHost: platform.example.com   # your domain; every URL ends with it
  email: admin@example.com            # your Let's Encrypt account address
  enableHAMode: true                  # run the foundation with extra copies
  dnsProvider: digitalocean           # who runs public DNS for defaultHost

providers:                            # 2. the cloud account to build in
  digitalocean:                       # the block name must be the type
    type: digitalocean                # which cloud
    region: sgp1                      # which data centre
    primary: true                     # the default provider; always set it
    useEnvironment: true              # read the token from DIGITALOCEAN_TOKEN

environmentTemplates:                 # 3. what environments share
  non-production:                     # one for non-production, one for production
    type: non-production              # production or non-production
    provider: digitalocean            # the provider block above
    clusterConfig:
      - key: nodeSize                 # worker machine size
        value: s-8vcpu-16gb
      - key: controlPlaneMachineType  # control-plane machine size
        value: g-8vcpu-32gb

environments:                         # 4. the clusters you can build
  dev:                                # the name you pass to --env
    template: non-production          # type, provider and sizes come from it
    clusterConfig:
      - key: nodeCount                # workers to start with
        value: "2"
    autoscaling:                      # let the cluster grow and shrink
      enabled: true
      minWorkers: 2                   # never fewer than this
      maxWorkers: 4                   # never more than this: your spending limit
```

A few words used here:

- A **cluster** is a group of machines that run Kubernetes together. The **control plane** is the machine that runs Kubernetes itself. **Workers** are the machines your apps and the platform run on.
- The **autoscaler** adds workers when the cluster is full and removes them when they sit idle, within your limits.
- **Let's Encrypt** gives out the free, trusted certificates behind every `https://` address. It needs an email address for its account.

**Check:** `adhar config validate` accepts the file and prints the size it will build, with no warning:

```terminal
$ adhar config validate ./config.yaml
  ▸ Validating configuration: ./config.yaml
  ● Configuration is valid
    dev (digitalocean): control plane g-8vcpu-32gb, 2 × s-8vcpu-16gb workers
```

Without `controlPlaneMachineType`, the control plane gets the cloud's built-in size (`m-4vcpu-32gb` on DigitalOcean), which passes the size check. A control plane you set below 32 GiB gets a warning:

```terminal
    dev (digitalocean): control plane s-8vcpu-16gb, 2 × s-8vcpu-16gb workers
    ⚠ environment dev: control plane s-8vcpu-16gb has 16 GiB — kube-apiserver alone used 8-12 GiB on a 16 GiB control plane and was OOM-killed on another; below 32 GiB the kubelet evicts the node's other pods to feed it — set controlPlaneMachineType to a size with 4+ vCPU and 32+ GiB (g-8vcpu-32gb)
```

> **Warning:** A missing `globalSettings` key gets its default **without any warning**, and validation still passes. A missing `email` puts `admin@adhar.io` on your certificate account. A missing `defaultHost` builds the platform for `platform.adhar.io`, a domain you do not own. Set both yourself.

## How the file is built

The file has four sections. Each answers one question:

| Section | Question it answers |
|---|---|
| `globalSettings` | What is true for the whole platform? (domain, certificate email, HA, DNS, batch limits) |
| `providers` | Which cloud account, which region, and how to sign in to it? |
| `environmentTemplates` | What do several environments have in common? |
| `environments` | What is special about *this* cluster? This is what `--env` picks |

When you pick an environment with `--env`, the layers combine from the top down:

```diagram
config-layers
```

`globalSettings` and `providers` never overlap. Templates and environments do. So the real question is: when both set something, which wins?

| Field | How `--env dev` gets its value |
|---|---|
| `provider` | `env.provider` → else the template's → else the provider with `primary: true` → else any provider. Which one is not guaranteed, so always set one of the first three |
| `region` | `env.region` → else the template's → else `providers.<name>.region` |
| `type` | `env.type` → else the template's. One of the two is required |
| `isolation` | `env.isolation` → else the template's → else `namespace` |
| `clusterConfig` | The template's entries, **minus every setting the environment states itself**, then the environment's. Other spellings of one setting count as that setting, so an environment's `machineType` replaces a template's `nodeSize` |
| `addons` | The template's addons minus any the environment declares by name, then the environment's. Recorded, not installed |
| `autoscaling` | The environment's **whole block**, else the template's. Fields are not mixed |
| `nodeGroups` | The environment's list if it has any entries, else the template's |
| `batchPool` | The environment's **whole block**, else the template's |

For the minimal config, the merged `clusterConfig` for `dev` is the template's two entries, then the environment's one:

```terminal
$ adhar config export --file ./config.yaml --resolve
  …
resolvedEnvironments:
  dev:
    …
    resolvedClusterConfig:
    - key: nodeSize
      value: s-8vcpu-16gb
    - key: controlPlaneMachineType
      value: g-8vcpu-32gb
    - key: nodeCount
      value: "2"
    …
    resolvedIsolation: namespace
    resolvedProvider: digitalocean
    resolvedRegion: sgp1
    resolvedType: non-production
```

### An environment's `clusterConfig` key replaces the template's

`clusterConfig` is a *list* of `{key, value}` pairs, not a map. When the environment sets a key the template also sets, the template's entry is dropped, so the merged list holds each setting once:

```yaml
environmentTemplates:
  shared:
    clusterConfig:
      - key: kubeVersion
        value: v1.36.0          # the shared default

environments:
  dev:
    type: non-production
    provider: digitalocean
    template: shared
    clusterConfig:
      - key: kubeVersion
        value: v1.37.0          # this environment wants a newer version
```

`dev` gets `kubeVersion: v1.37.0` and nothing else for that setting. Every other environment that names `shared` keeps `v1.36.0`. Put the value most environments use in the template, and the exceptions in the environments that need them.

### Where a provider setting can live

Most provider settings can be written in three places. Adhar copies every `clusterConfig` entry on top of the provider block before the provider reads it, so the order is:

1. The environment's merged `clusterConfig` (strongest).
2. A key directly on the provider block, such as `providers.aws.region`.
3. A key inside the provider's `config:` block (weakest).

Four rules keep this from surprising you:

- **The provider block accepts only a fixed list of keys** (see [Common provider keys](#common-provider-keys)). Anything else written directly on it, such as `providers.aws.ami` or `providers.gcp.zone`, is dropped silently. Put provider-specific keys inside `config:`.
- **Keys inside `config:` arrive in lower case.** The loader converts every key in that block to lower case, so `vpcName` arrives as `vpcname`. Most keys are matched loosely (case, `_`, `-` and `.` ignored), but some are matched exactly. Use the spelling the provider tables below show.
- **`clusterConfig` values are always text.** A setting that must be `true`/`false` (such as `useAzureCLI`) cannot be set from `clusterConfig`.
- **Some providers break the order.** Azure reads disk, image and network settings only from `config:`. The `custom` provider reads `config:` first. On GCP a number in `config.disk_size_gb` beats `clusterConfig`.

Machine sizes follow one order on every cloud:

```diagram
ds-config-size-order
```

## Reference

This reference lists every key the code reads, section by section. "Required" means validation fails without it. A key marked **not read** is accepted, and may be checked, but changes nothing.

### globalSettings

One flat block for the whole platform.

| Key | Type | Default | Required | What it does | Example |
|---|---|---|---|---|---|
| `defaultHost` | text | `platform.adhar.io` | Yes (default fills it) | Your domain. Every URL is `<app>.<defaultHost>`, and the wildcard certificate covers `*.<defaultHost>`. Public DNS and real certificates are set up only when it is not `adhar.localtest.me` | `platform.example.com` |
| `email` | text | `admin@adhar.io` | Yes, not empty | The Let's Encrypt (ACME) account address for your certificates | `admin@example.com` |
| `enableHAMode` | true/false | `false` | No | Runs the foundation with extra copies: Argo CD's HA install (two application controllers, three Redis copies, disruption budgets), a two-instance database for Gitea, two Crossplane copies. In `compute` mode on a cloud it also asks for three control-plane machines behind an API load balancer; `controlPlaneReplicas: "1"` keeps one. See [Production](/docs/operations/production#ha-mode) | `true` |
| `dnsProvider` | text | empty | No | Who runs public DNS for `defaultHost`, used for DNS records and wildcard certificates. See the values below | `cloudflare` |
| `batch` | block | — | No | How much of the cluster batch jobs may hold. See [globalSettings.batch](#globalsettingsbatch) | — |
| `ai` | block | models on for a cloud, off on Kind | No | The platform's own models and an optional external AI provider. See [globalSettings.ai](#globalsettingsai) | — |
| `adharContext` | text | `adhar-mgmt` | Yes (default fills it) | **Not read.** Checked for being non-empty, then ignored. It does not name the kube-context | `adhar-mgmt` |
| `defaultHttpPort` | number | `80` | Yes (default fills it) | **Not read.** Must be 1–65535. A cloud platform always uses 80 and 443 | `80` |
| `defaultHttpsPort` | number | `8443` | Yes (default fills it) | **Not read.** Must be 1–65535. Whatever you put here, a cloud platform serves HTTPS on 443, so URLs have no port | `8443` |
| `productionProvider` | text | empty | No | **Not read.** Stored and shown by `adhar config get`. An environment's provider comes from `provider` or `primary` | — |
| `nonProductionProvider` | text | empty | No | **Not read.** As above | — |

`dnsProvider` values:

| Value | Meaning |
|---|---|
| empty | Use the DNS service of the environment's cloud (DigitalOcean DNS, Route 53, Azure DNS, Cloud DNS, Civo DNS). `custom` and `kind` have none |
| `digitalocean` (also `do`, `doks`) | DigitalOcean DNS |
| `aws` (also `eks`) | Route 53 |
| `azure` (also `aks`) | Azure DNS. Also set `config.dnsResourceGroup` on the Azure provider |
| `gcp` (also `gke`, `google`) | Cloud DNS |
| `civo` (also `k3s`) | Civo DNS |
| `cloudflare` | Cloudflare, the usual choice for `custom` and provided clusters. Token from `CLOUDFLARE_API_TOKEN` (or `CF_API_TOKEN`) |
| `none` (also `off`, `disabled`) | No public DNS records and self-signed certificates. For offline or internal clusters |

> **Warning:** `dnsProvider` is not checked. A typo such as `route53` quietly means "no public DNS", and you get self-signed certificates.

### globalSettings.batch

Sets the limits for batch jobs on a cloud platform. A **queue** here is a share of the cluster that batch work may use; Volcano, the batch scheduler, enforces it. Every field is optional. Values are Kubernetes quantities (`"8"`, `4500m`, `16Gi`).

| Key | Type | Default | Required | What it does | Example |
|---|---|---|---|---|---|
| `capacity.cpu` | quantity | 30% of the CPU of `maxWorkers` × one worker, in whole CPUs (`22` when the cluster cannot be measured) | No | The most CPU all batch work together may hold | `"16"` |
| `capacity.memory` | quantity | 20% of the memory of `maxWorkers` × one worker, in whole GiB (`24Gi` when the cluster cannot be measured) | No | The most memory all batch work together may hold | `32Gi` |
| `prodDeserved.cpu` | quantity | The larger of `4500m` and a quarter of the CPU ceiling, never more than the ceiling | No | The share each team's prod queue is promised, so prod can take capacity back from dev and test | `"6"` |
| `prodDeserved.memory` | quantity | The larger of `7Gi` and a quarter of the memory ceiling, never more than the ceiling | No | As above, for memory | `8Gi` |

```yaml
globalSettings:
  batch:
    capacity:          # the ceiling for all batch work
      cpu: "16"
      memory: 32Gi
    prodDeserved:      # what each prod queue is promised inside that ceiling
      cpu: "6"
      memory: 8Gi
```

Rules: every value must be a valid quantity above zero. A `prodDeserved` value larger than `capacity` is rejected. A value below `4500m` / `7Gi` is accepted, but `adhar up` warns that a prod job of that size could never take its share back. See [Batch Jobs](/docs/core-concepts/batch#capacity-and-priority).

### globalSettings.ai

Sets the platform's **self-hosted models**: open language models that run inside your cluster, on a node group of their own called `models`. It also turns on an optional **external provider** (Anthropic, OpenAI, OpenRouter or any OpenAI-compatible service) behind them. It applies to every environment in the file. See [Self-Hosted Models](/docs/core-concepts/models).

```yaml
globalSettings:
  ai:
    models:
      enabled: true          # unset: true on a cloud, false on Kind and with clusterMode: provided
      placement: auto        # auto | gpu | cpu
      serve: auto            # auto | interactive | background
      machineType: ""        # CPU models machine; empty = the cloud's 8 vCPU / 64 GiB type
      gpuMachineType: ""     # GPU models machine; empty = the smallest that holds the largest model
      nodes: 1               # machines in the models pool
      default: qwen4         # the catalogue entry that also answers local/default
      catalog:               # unset = qwen4, fast, embedding
        - qwen4
        - fast
        - embedding
        # - llama            # a preset; gated, so it needs ADHAR_HF_TOKEN
    external:
      enabled: false
      # provider: openrouter # anthropic | openai | openrouter | openai-compatible
      # model: <model id>
      # endpoint: ""         # required for openai-compatible
```

`ai.models`:

| Key | Type | Default | Required | What it does | Example |
|---|---|---|---|---|---|
| `enabled` | true/false | `true` on every cloud; `false` on `kind` and with `clusterMode: provided` | No | Serve models on this platform. A value you write wins. On Kind no node can hold them, so leave it off there | `true` |
| `placement` | text | `auto` | No | `auto`: a GPU machine when the account has GPU quota for one, else the CPU machine if the whole catalogue fits it, else no pool and models off for this bring-up (with a warning). `gpu` or `cpu` forces one, and fails the preflight when it cannot be built | `cpu` |
| `serve` | text | `auto` | No | Which requests the platform's own models answer when an external provider has a key. `auto`: every request on a GPU pool; on a CPU pool only background work (k8sgpt, embeddings, the knowledge reindex), while the console and the agents go to the external model. `interactive`: every request stays local, even on CPU. `background`: only background work stays local, even on GPU. With no external key, every request is local | `interactive` |
| `machineType` | text | the cloud's high-memory CPU type | No | The CPU models machine | `n2-highmem-16` |
| `gpuMachineType` | text | the smallest listed GPU type that holds the largest model | No | The GPU models machine | `a2-ultragpu-1g` |
| `nodes` | whole number | `1` | No, `0` or more (`0` means `1`) | How many machines the models pool has. The node autoscaler keeps it at this size | `2` |
| `default` | text | `qwen4` when listed, else the first chat model | No | The catalogue entry that also answers `local/default`. Must be a chat model in the catalogue | `fast` |
| `catalog` | list | `qwen4`, `fast`, `embedding` | No | The models to serve. Each item is a built-in or preset name, an object naming one with fields to change, or an object with a new `name` and every field. The fields are those of the [Model API](/docs/reference/model-api#specparameters) | see above |

`ai.external`:

| Key | Type | Default | Required | What it does | Example |
|---|---|---|---|---|---|
| `enabled` | true/false | `false` | No | Use an external provider. With models on, `serve` decides which requests it answers; with models off, it answers all of them | `true` |
| `provider` | text | `ADHAR_AI_LLM_PROVIDER`, else read from the key's prefix | No | `anthropic`, `openai`, `openrouter` or `openai-compatible` | `openrouter` |
| `model` | text | `ADHAR_AI_LLM_MODEL`, else the provider's default | No | The model at the provider | `openai/gpt-4o-mini` |
| `endpoint` | text | `ADHAR_AI_LLM_ENDPOINT`, else the provider's default | Yes for `openai-compatible` when enabled | The provider's base URL | `https://llm.example.com/v1` |

Rules:

- **Keys never go in this file.** The external provider's key comes from `ADHAR_AI_LLM_API_KEY` before `adhar up`, or `adhar ai key set` later. The Hugging Face token for gated models comes from `ADHAR_HF_TOKEN`.
- **The catalogue is checked twice.** `adhar config validate` checks each entry's shape: names, served names, pinned 40-character revisions, and the default. `adhar up` then checks each against Hugging Face before it builds anything, and stops on a gated model with no token, a missing revision, or a model no models machine can hold.
- **`serve: background` needs the external provider.** With `external.enabled: false` it is refused, because there would be nowhere to send the console and the agents.
- **The node group name `models` is reserved.** Size the pool here, not in `nodeGroups`.
- **To change the catalogue** of a running platform, edit this block and run `adhar up -f <file>` again. `adhar upgrade` does not read the file.

The machine types and quotas on each cloud are in [Providers Overview → Models node pool](/docs/providers/overview#models-node-pool). Every key is in the [Model API reference](/docs/reference/model-api#configyaml-globalsettingsai).

### providers

`providers` is a map: one block per cloud account. The **block name must be the provider type** (`digitalocean:`, `aws:`, `custom:` …), because `adhar up` picks the provider code by the block name. A block called `mycloud:` with `type: digitalocean` passes validation, then fails with `unsupported provider type: mycloud`.

The loader always adds a hidden `kind` provider (`region: local`), and it counts. That gives three rules:

- One cloud provider per file. Two cloud providers plus `kind` fail with `maximum of 2 providers allowed`.
- Mark your provider `primary: true`. Without it: `with 2 providers, one must be marked as 'primary: true'`.
- Use two files for two clouds.

#### Common provider keys

These are the only keys the provider block itself accepts.

| Key | Type | Default | Required | What it does | Example |
|---|---|---|---|---|---|
| `type` | text | — | Yes | One of `aws`, `azure`, `gcp`, `digitalocean`, `civo`, `custom`, `kind` | `aws` |
| `region` | text | — | Yes, except with `clusterMode: provided` | Where everything is built. Checked against the cloud's naming pattern (below) | `ap-southeast-1` |
| `primary` | true/false | `false` | Yes, in practice | The provider for any environment that names none. Needed because `kind` also counts | `true` |
| `clusterMode` | text | `compute` | No | `compute`, `managed` or `provided`. See [clusterMode](#clustermode) | `managed` |
| `useEnvironment` | true/false | `false` | No | Read credentials from environment variables. What it changes differs per cloud: see [Credentials](#credentials) | `true` |
| `credentials_file` | path | — | No | A credentials file on disk. DigitalOcean (a token file), Azure (service-principal JSON or CLI token cache) and GCP (service-account key) read it. **AWS and Civo do not** | `~/.config/adhar/do-token` |
| `config` | block | — | No | Settings for this provider only. Different per cloud: see the provider sections below | — |
| `vpcConfig` | block | — | No | AWS only: `cidr`, `subnetCidrs`, `availabilityZones` (or `zones`). See [AWS](#aws) | — |
| `kubeconfig` | path | `$KUBECONFIG`, then `~/.kube/config` | No | `clusterMode: provided` only: the kubeconfig of the existing cluster | `~/.kube/config` |
| `kubeContext` | text | the file's current context | No | `clusterMode: provided` only: which context in it | `my-cluster` |
| `token` | secret | — | No | DigitalOcean or Civo API token, inline. For quick tests only | — |
| `accessKeyId`, `secretAccessKey`, `sessionToken` | secret | — | No | AWS keys, inline. For quick tests only | — |
| `profile` | text | — | No | AWS profile. Used only for the EKS kubeconfig; to pick a profile for the build, set `AWS_PROFILE` | `adhar` |
| `useInstanceRole` | true/false | `false` | No | **Not read.** AWS uses its normal credential chain, which already finds an instance role | — |
| `clientId`, `tenantId` | text | — | No | Azure service principal IDs. Not secret | — |
| `clientSecret` | secret | — | No | Azure service principal secret, inline. For quick tests only | — |
| `clientSecretFile` | path | — | No | Azure: read the secret from this file. Safe to keep in Git | `/home/me/.azure/adhar-secret` |
| `certificatePath` | path | — | No | Azure certificate sign-in. **Not implemented**: falls back to Azure's default credential chain | — |
| `useManagedIdentity`, `useAzureCLI` | true/false | `false` | No | Azure: sign in with a managed identity, or with your `az login` session | `true` |
| `projectId` | text | — | GCP: yes | The GCP project. Also used for Cloud DNS | `my-gcp-project` |
| `serviceAccountKeyFile` | path | — | No | GCP service-account key file | `/home/me/keys/adhar.json` |
| `serviceAccountKey` | secret | — | No | GCP key JSON, inline. For quick tests only | — |
| `useApplicationDefault` | true/false | `false` | No | GCP: require Application Default Credentials (`gcloud auth application-default login`) | `true` |
| `impersonateServiceAccount` | text | — | No | **Not read in effect.** Uses Application Default Credentials and impersonates nothing | — |
| `useComputeMetadata` | true/false | `false` | No | **Not read.** | — |

Region patterns that validation checks (the same check runs on `environments.<name>.region`):

| Cloud | Pattern | Example |
|---|---|---|
| AWS | `<area>-<direction>-<number>` | `ap-southeast-1` |
| GCP | `<area>-<direction><number>` (a region, not a zone) | `asia-southeast1` |
| Azure | letters and digits | `centralindia` |
| DigitalOcean | three lower-case letters and a digit | `sgp1` |
| Civo | three letters and a digit | `LON1` |
| custom | any text | `on-premises` |

#### clusterMode

`clusterMode` decides who builds the cluster. Everything above the cluster is the same in all three modes.

| Value | What you get | Notes |
|---|---|---|
| `compute` (default) | Plain cloud machines that Adhar sets up as Kubernetes itself (with **kubeadm**, the standard Kubernetes installer) | One control-plane machine, or three with `enableHAMode`. Adhar installs the cloud's load balancer and disk drivers (Civo: none, the Gateway listens on the machines' ports 80/443) |
| `managed` | The cloud's own Kubernetes: EKS, AKS, GKE or DOKS | The cloud runs the control plane, so control-plane size keys are ignored. On Civo this mode is refused by the preflight: see [Civo](/docs/providers/civo#why-managed-k3s-is-refused) |
| `provided` | A cluster you already have | Adhar installs onto it and never creates, scales or deletes it. `region` is not needed. See [Provided cluster](#provided-cluster) |

You can set `clusterMode` on the provider block, or per environment as a `clusterConfig` entry. Inside `config:` only the spelling `cluster_mode` works. Cloud-service names (`eks`, `aks`, `gke`, `doks`, `k3s`) and the old `useManagedK8s` key are refused when `adhar up` runs. `adhar config validate` does not check this value.

#### Credentials

This table shows how each cloud finds its credentials, strongest first. Never write a secret in the file; use the environment variables.

| Cloud | Where the credential comes from |
|---|---|
| DigitalOcean | `token` → a token file in `credentials_file` → `DIGITALOCEAN_TOKEN` → `DIGITALOCEAN_ACCESS_TOKEN`. The variables are read even without `useEnvironment`; with `useEnvironment: true` an empty variable is an error. DNS setup ignores `credentials_file`, so prefer the variable |
| Civo | `token` → `CIVO_TOKEN` (or `CIVO_API_KEY`) from the shell. `credentials_file` is not read |
| AWS | `accessKeyId` + `secretAccessKey` (+ `sessionToken`) → the AWS SDK's normal chain: `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` / `AWS_SESSION_TOKEN`, then `AWS_PROFILE` and `~/.aws` files (SSO and assume-role profiles included), then an instance role. `useEnvironment` changes nothing |
| Azure | A client secret (from `clientSecret` → `clientSecretFile` → `AZURE_CLIENT_SECRET` → a file named in `AZURE_CLIENT_SECRET_FILE`) with `clientId` and `tenantId` (or `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`) → `credentials_file` → `useManagedIdentity` → `useAzureCLI` → `useEnvironment` → Azure's default chain. Subscription from `config.subscriptionId` or `AZURE_SUBSCRIPTION_ID` |
| GCP | `credentials_file` → `serviceAccountKeyFile` → `serviceAccountKey` → Application Default Credentials (`GOOGLE_APPLICATION_CREDENTIALS`, or your `gcloud` login). DNS setup reads only `serviceAccountKey`, `serviceAccountKeyFile` or `GOOGLE_APPLICATION_CREDENTIALS`, so prefer `serviceAccountKeyFile` |
| Cloudflare DNS | `CLOUDFLARE_API_TOKEN` → `CF_API_TOKEN` (or `config.cloudflareApiToken` on the environment's provider, which you should not use) |

> **Note:** On Azure in `compute` mode the cluster itself needs a service principal (client ID, tenant ID and secret). The check before the build fails without one, and also fails with `useManagedIdentity`.

When the same Azure secret can come from several places, the order is: written in the file, then a file named in the file, then an environment variable, then a file named in an environment variable. A path you named in the file beats a stale `export`. If that file cannot be read or is empty, DNS setup stops with an error instead of quietly using another source.

#### DigitalOcean

`config:` keys for `type: digitalocean`. All optional. Use these exact spellings.

| Key | Type | Default | What it does | Example |
|---|---|---|---|---|
| `controlPlaneMachineType` | text | `m-4vcpu-32gb` | Control-plane droplet size (`compute`) | `m-4vcpu-32gb` |
| `workerMachineType` | text | `g-8vcpu-32gb` | Size of any worker group that names none, DOKS pools included | `g-8vcpu-32gb` |
| `droplet_size` | text | — | Older single size for every droplet. Used only when the two keys above are missing | `s-8vcpu-16gb` |
| `image` | text | `ubuntu-22-04-x64` | Droplet image (`compute` only) | `ubuntu-22-04-x64` |
| `vpc_cidr` | CIDR | `10.0.0.0/16` | Address range of the cluster's own VPC, `adhar-<name>-vpc` (`compute`). If it overlaps another, Adhar tries `10.20.0.0/16` to `10.27.0.0/16` | `10.10.0.0/16` |
| `vpc_uuid` | text | — | Use this existing VPC instead (`compute` and `managed`). Never deleted by `adhar down` | `5a4…` |
| `tags` | list | — | Extra tags on the DOKS cluster (`managed` only). Droplets get only Adhar's own tags | `[team-a]` |
| `cluster_mode` | text | — | Overrides `clusterMode` without the usual check. Do not use it; set `clusterMode` on the provider | — |
| `ssh_keys`, `firewall_rules`, `reuse_existing_vpc` | — | — | **Not read.** Adhar makes its own SSH key per cluster and its own firewall, `adhar-<name>-fw` | — |

A **CIDR** is a range of private IP addresses written as `10.10.0.0/16`. The firewall Adhar makes opens 22, 6443, 80, 443, 10256 and 30000–32767 from anywhere and allows all traffic inside the cluster.

#### Civo

`config:` keys for `type: civo`. All optional.

| Key | Type | Default | What it does | Example |
|---|---|---|---|---|
| `controlPlaneMachineType` | text | `g3.2xlarge` | Control-plane instance size (`compute`) | `g3.2xlarge` |
| `workerMachineType` | text | `g3.2xlarge` | Size of any worker group that names none | `g3.2xlarge` |
| `size` | text | — | Older single size. Used only when the keys above are missing | `g3.xlarge` |
| `image` (also `computeImage`) | text | `ubuntu-jammy` | Instance image (`compute` only) | `ubuntu-jammy` |
| `network_id` | text | — | Use this existing network. Never deleted by `adhar down` | `b3c…` |
| `network_label` | text | `adhar-<cluster>-net` | Label of the network Adhar creates (`compute` only) | `adhar-net` |
| `tags` | list | — | Extra tags on the managed cluster (`managed` only) | `[team-a]` |
| `default_node_count` | number | `3` | **No effect in practice.** The worker count comes from `nodeCount` | — |
| `disk_image`, `reuse_existing_network`, `ssh_key_ids`, `firewall_rules`, `cidr` | — | — | **Not read** | — |

#### AWS

AWS has network keys on the provider block (`vpcConfig`) and the rest in `config:`.

| Key | Where | Type | Default | What it does | Example |
|---|---|---|---|---|---|
| `vpcConfig.cidr` (or `config.vpcCidr`) | provider | CIDR | `10.0.0.0/16` | The VPC's address range | `10.0.0.0/16` |
| `vpcConfig.subnetCidrs` (or `config.subnetCidrs`) | provider | list | `[10.0.1.0/24, 10.0.2.0/24]` | First: the public subnet all machines use. Second: the private subnet for internal load balancers | `[10.0.1.0/24, 10.0.2.0/24]` |
| `vpcConfig.availabilityZones` (also `zones`) | provider | list | the region's first two zones | The zones for the two subnets. One entry means both use it | `[ap-southeast-1a, ap-southeast-1b]` |
| `controlPlaneMachineType` (also `controlPlaneInstanceType`) | `config:` | text | `r6i.xlarge` | Control-plane instance type (`compute`) | `r6i.xlarge` |
| `workerMachineType` (also `workerInstanceType`) | `config:` | text | `r6i.2xlarge` | Size of any worker group that names none, EKS node groups included | `r6i.2xlarge` |
| `diskSizeGb` (also `diskSize`, `rootVolumeSize`) | `config:` | number | `256` | Root disk size in GiB (`compute`) | `256` |
| `diskType` (also `volumeType`, `rootVolumeType`) | `config:` | text | `gp3` | Root disk type (`compute`) | `gp3` |
| `ami` (also `amiId`, `imageId`) | `config:` | text | looked up | A fixed machine image, which skips the lookup (`compute`) | `ami-0abc…` |
| `imageNameFilter` (also `imageFilter`) | `config:` | text | `ubuntu/images/hvm-ssd*/ubuntu-noble-24.04-amd64-server-*` | Name pattern for the image lookup; the newest match wins | — |
| `imageOwner` | `config:` | text | `099720109477` (Canonical) | Who publishes the image | — |
| `imageArchitecture` (also `arch`) | `config:` | text | `x86_64` | Image architecture | `arm64` |
| `instance_types` | `config:` | block | — | **Not read.** Checked for empty values only | — |

In `managed` mode (EKS) the control-plane size, image, disk and pod range are ignored; network keys and worker sizes still apply. Pods take their addresses from the node subnets there, so each subnet must be a `/22` or larger; the defaults become `10.0.0.0/20` and `10.0.16.0/20`. The security group, SSH user (`ubuntu`) and tags are fixed.

#### Azure

`config:` keys for `type: azure`. All optional; spelling is loose.

| Key | Type | Default | What it does | Example |
|---|---|---|---|---|
| `subscriptionId` (also `subscription`) | text | `AZURE_SUBSCRIPTION_ID` | The subscription to build in. Not accepted on the provider block | `2222…` |
| `resourceGroup` (also `rg`) | text | `<cluster>-rg` | The resource group for everything, AKS included. If set, it must already exist | `adhar-rg` |
| `dnsResourceGroup` | text | `AZURE_DNS_RESOURCE_GROUP` | The resource group of your DNS zone. Needed for public DNS | `adhar-rg` |
| `location` (also `region`) | text | the provider's `region` | Azure region. Beats the environment's `region`, so leave it out if environments choose | `centralindia` |
| `controlPlaneMachineType` (also `controlPlaneVmSize`) | text | `Standard_E4bds_v5` | Control-plane VM size (`compute`) | `Standard_E4bds_v5` |
| `workerMachineType` (also `workerVmSize`) | text | `Standard_E8bds_v5` | Size of any worker group that names none, AKS included | `Standard_E8bds_v5` |
| `vmSize` (also `machineType`) | text | — | Older single size for every VM | `Standard_E4bds_v5` |
| `diskSizeGb` (also `diskSize`) | number | `256` | OS disk size in GiB. **Only read here**, not from `clusterConfig` | `256` |
| `diskType` | text | `Premium_LRS` | OS disk type | `Premium_LRS` |
| `imagePublisher`, `imageOffer`, `imageSku` | text | `Canonical`, `0001-com-ubuntu-server-jammy`, `22_04-lts-gen2` | VM image (`compute`) | — |
| `vnetCidr` | CIDR | `10.1.0.0/16` | VNet address range. An existing VNet with another range is an error | `10.30.0.0/16` |
| `subnetCidr` | CIDR | `10.1.1.0/24` | Subnet range | `10.30.1.0/24` |
| `dnsZone`, `dnsSubscriptionId`, `dnsTenantId`, `dnsClientId` | — | — | **Not read** | — |

#### GCP

`config:` keys for `type: gcp`. All optional. Because keys arrive in lower case, use the **snake_case** spellings shown; `vpcName` inside `config:` is ignored.

| Key | Type | Default | What it does | Example |
|---|---|---|---|---|
| `project_id` | text | — | The project, if `projectId` is not on the provider block. Prefer `projectId`: DNS setup reads only that | `my-gcp-project` |
| `zone` | text | `<region>-a` | The zone for machines, and for GKE. Must be inside the provider's `region` | `asia-southeast1-a` |
| `vpc_name` | text | `default-vpc` | VPC name; created if missing | `adhar-vpc` |
| `subnet_name` | text | `default-subnet` (GKE: `<cluster>-subnet`) | Subnet name | `adhar-subnet` |
| `subnet_cidr` | CIDR | `10.0.0.0/24` | Subnet range. Also the source range of the internal firewall rules | `10.20.0.0/16` |
| `controlPlaneMachineType` | text | `e2-highmem-4` | Control-plane size (`compute`) | `e2-highmem-4` |
| `workerMachineType` | text | `e2-highmem-8` | Size of any worker group that names none, GKE pools included | `e2-highmem-8` |
| `machine_type` | text | — | Older single size for every machine, control plane included | `e2-standard-4` |
| `disk_size_gb` | number | `256` | Boot disk size in GB | `256` |
| `disk_type` | text | `auto` | Boot disk type. `auto` picks `pd-balanced` when the SSD quota holds the boot disks, else `pd-standard`, and keeps the `adhar-block` storage class on `pd-standard`. A fixed type is also used for `adhar-block` | `pd-balanced` |
| `image_family`, `image_project` | text | `ubuntu-2204-lts`, `ubuntu-os-cloud` | Machine image (`compute`) | — |
| `node_service_account` | text | the key's account, else the default compute account | Service account on the machines | `adhar@my-proj.iam.gserviceaccount.com` |
| `admin_source_ranges` | list | `0.0.0.0/0` (with a warning) | Who may reach SSH (22) and the API (6443) (`compute`) | `[203.0.113.0/24]` |
| `labels` | map | — | **Not read** | — |

> **Tip:** Write key file paths in full (`/home/me/keys/adhar.json`). Some steps do not expand `~`.

#### custom

The `custom` provider builds Kubernetes on machines you already run, over SSH. Name the block `custom:`. `config:` keys:

| Key | Type | Default | Required | What it does | Example |
|---|---|---|---|---|---|
| `masterIPs` | list | — | Yes | The control-plane machines. One, or 3, 5 or 7 together with `controlPlaneEndpoint` | `[192.0.2.10]` |
| `controlPlaneEndpoint` | text | — | With more than one control plane | The load balancer or virtual IP you run in front of the control-plane machines, on port 6443. Not one of the machines' own addresses | `192.0.2.100` |
| `edgeAddresses` | list | `masterIPs` plus `workerIPs` | No | The public addresses DNS should carry, when they differ from the machine IPs | `[203.0.113.10]` |
| `workerIPs` | list | empty | No | The worker machines | `[192.0.2.11, 192.0.2.12]` |
| `nodeIPs` | list | — | No | Older form: first entry is the control plane, the rest are workers. Used only without `masterIPs` | — |
| `sshUser` (older: `username`) | text | — | Yes | SSH user. A user other than `root` needs password-less `sudo` | `ubuntu` |
| `sshKeyPath` | path | — | Yes | Private key, without a passphrase. `~` is expanded | `~/.ssh/id_ed25519` |
| `sshPort` | number | `22` | No | Only `22` is accepted | `22` |
| `nodes` | list | — | No | **Not read.** Only checked for not being empty | — |

`region` is still required (any text). `nodeCount`, `nodeGroups` and `clusterMode: managed` are ignored; `batchPool` is refused. Storage is the local-path provisioner, and the Gateway listens on the machines' ports 80 and 443. Use `dnsProvider: cloudflare` for public DNS. The keys `password`, `isExisting`, `discoveryMode`, `clusterType`, `kubeadmPath`, `containerEngine`, `cni`, `storageClass` and `kubeconfigPath` seen in old examples are **not read**.

#### kind

You don't need a `kind` block: the loader adds one. If you build Kind from a file (`adhar up -f` with `type: kind`), only two `clusterConfig` entries are read: `kindPath` and `kubectlPath` (the programs to run, default `kind` and `kubectl`). The `config.kind_path`, `kubectl_path`, `registry` and `cluster_config` keys are **not read**. Host ports are always 80 and 443.

#### Provided cluster

With `clusterMode: provided`, Adhar uses a cluster that already exists:

| Key | Type | Default | What it does |
|---|---|---|---|
| `kubeconfig` (also `kubeConfig`, `kubeconfigPath`, `kubeconfig_path`) | path | first entry of `$KUBECONFIG`, then `~/.kube/config` | The kubeconfig to use. `~` and `$VAR` are expanded; the file must exist |
| `kubeContext` (also `kube_context`, `context`) | text | the file's current context | Which context. An unknown name is an error |
| `edge` | text | `loadBalancer` | How the Gateway is reached. `loadBalancer`: the cluster gives a LoadBalancer Service an address. `hostNetwork`: Envoy listens on ports 80 and 443 of every node, for a cluster with no load-balancer support. Any other value is refused |
| `edgeAddresses` | list | the nodes' ExternalIP addresses | With `edge: hostNetwork`: the public addresses DNS should point at |

Put these keys on the provider block. Before it installs, Adhar checks the cluster: Kubernetes 1.28 or newer, at least one node, and no other network plugin (Calico, Flannel, Weave, the AWS or Azure CNI, kindnet and others are refused). An existing Cilium is kept if it has Gateway API turned on. A missing default storage class is only a warning. `--recreate`, `batchPool` and node groups are refused.

#### Built-in machine defaults

This table shows what you get when you set no size. `config create` also uses the region.

| Cloud | Region | Control plane | Workers | Disk | A control plane that passes the size check |
|---|---|---|---|---|---|
| AWS | `us-east-1` | `r6i.xlarge` | `r6i.2xlarge` | 256 GiB `gp3` | `r6i.xlarge` |
| Azure | `eastus` | `Standard_E4bds_v5` | `Standard_E8bds_v5` | 256 GiB `Premium_LRS` | `Standard_E4bds_v5` |
| GCP | `us-central1` | `e2-highmem-4` | `e2-highmem-8` | 256 GB, type `auto` | `e2-highmem-4` |
| DigitalOcean | `nyc1` | `m-4vcpu-32gb` | `g-8vcpu-32gb` | the droplet's | `m-4vcpu-32gb` |
| Civo | `LON1` | `g3.2xlarge` | `g3.2xlarge` | the instance's | `g3.2xlarge` |

Every cloud starts with **2 workers** unless you set `nodeCount`. The size check wants a control plane with at least 4 vCPU and 32 GiB. The built-in control-plane sizes all pass it, so the warning appears only for a smaller size you set yourself.

### environmentTemplates

A template holds settings several environments share. It is a map: `environmentTemplates.<name>`.

| Key | Type | Default | Required | What it does | Example |
|---|---|---|---|---|---|
| `type` | text | — | No | `production` or `non-production`, for every environment that does not set its own | `production` |
| `provider` | text | — | No | The provider block, for every environment that does not set its own | `digitalocean` |
| `region` | text | — | No | A region override, for every environment that does not set its own | `blr1` |
| `isolation` | text | — | No | `namespace` or `cluster`, for every environment that does not set its own | `cluster` |
| `clusterConfig` | list of `{key, value}` | — | No | Shared cluster settings. An environment's entry for the same setting replaces the template's. See [clusterConfig keys](#clusterconfig-keys) | `- key: nodeSize` |
| `addons` | list | — | No | **Recorded, not installed.** An environment's addon of the same name replaces the template's | — |
| `autoscaling` | block | — | No | The default autoscaling block. An environment's own block replaces it | see [autoscaling](#autoscaling) |
| `nodeGroups` | list | — | No | The default extra node groups. An environment's own list replaces it | see [nodeGroups](#nodegroups) |
| `batchPool` | block | — | No | The default batch pool. An environment's own block replaces it | see [batchPool](#batchpool) |

Templates are optional. The shipped configs use two, `production` and `non-production`, so each environment states only its name and what differs. An environment that names a template that does not exist is refused (`names template "…", which environmentTemplates does not define`). A template's `type` and `isolation` are checked even while no environment uses it.

### environments

One block per cluster (or namespace) you can build. The block name is what `--env` takes.

| Key | Type | Default | Required | What it does | Example |
|---|---|---|---|---|---|
| `type` | text | the template's | Yes, here or in the template | `production` or `non-production`. Picks the production or non-production treatment and sizing | `production` |
| `template` | text | — | No | Which template to inherit from. It must exist | `production` |
| `clusterConfig` | list of `{key, value}` | the template's | Yes, not empty once the template's are added | This environment's cluster settings. Each replaces the template's entry for the same setting | `- key: nodeCount` |
| `provider` | text | the template's, else the `primary` provider | No, but set it here or in the template | Which provider block. A typo is not caught until `adhar up` | `digitalocean` |
| `region` | text | the template's, else the provider's `region` | No | Build this environment in another region of the same cloud | `blr1` |
| `isolation` | text | the template's, else `namespace` | No | `namespace`: a namespace on a shared cluster. `cluster`: a cluster of its own. Anything else is refused | `cluster` |
| `autoscaling` | block | template's | No | The autoscaler's range. See [autoscaling](#autoscaling) | — |
| `nodeGroups` | list | template's | No | Extra node groups. See [nodeGroups](#nodegroups) | — |
| `batchPool` | block | template's | No | Machines for batch jobs only. See [batchPool](#batchpool) | — |
| `addons` | list | — | No | **Recorded, not installed** | — |

A **namespace** is like a folder inside a cluster: each environment's things live in their own folder. The word *environment* also means two things on these pages:

- In `config.yaml`, an **environment** is a cluster to build, or a namespace on a shared one.
- Your app's **`dev` → `test` → `prod`** chain comes from the platform *project* (see [Your First Service](/docs/getting-started/first-service)). It exists on every platform, the local one included, whatever `config.yaml` says.

#### What `isolation` builds

| You run | You get |
|---|---|
| `adhar up -f <file> --env dev` (a `namespace` environment) | One cluster named `adhar`, sized from `dev`, with a `dev` namespace on it. Running it again with `--env test` reuses that cluster and adds `test` |
| `adhar up -f <file>` with only `namespace` environments | **One** cluster, sized from the `production`-type environment (else the first by name), with one namespace per environment |
| `adhar up -f <file>` with two or more `cluster` environments | One cluster per `cluster` environment, named `adhar-<env>` |
| `adhar up -f <file>` with a mix | Only the `cluster` environments are built. The `namespace` environments are **skipped** |

> **Warning:** With `--env`, the cluster is always named `adhar` unless you pass `--name`. So `adhar up -f config.yaml --env prod` for an `isolation: cluster` environment **reuses the shared `adhar` cluster** if it exists. Give such an environment its own name: `adhar up -f config.yaml --env prod --name prod`, and later `adhar down -f config.yaml --env prod --name prod`.

### clusterConfig keys

Each entry is `{key: <name>, value: "<text>"}`. Values are always text, so quote numbers. Unless noted, key names ignore case and the separators `_ - .`, so `node_count`, `nodeCount` and `NodeCount` are the same key.

| Key (and other accepted names) | Type | Default | What it does | Example |
|---|---|---|---|---|
| `nodeCount` (`numNodes`, `workerReplicas`) | whole number | `2` (raised to `autoscaling.minWorkers` if that is higher) | How many workers to start with | `"3"` |
| `nodeSize` (`machineType`, `workerMachineType`, `instanceType`, `nodeInstanceType`) | text | the provider's worker size | Worker machine size. Must not be empty | `s-8vcpu-16gb` |
| `controlPlaneMachineType` (`controlPlaneInstanceType`, `masterMachineType`) | text | the provider's control-plane size | Control-plane machine size | `g-8vcpu-32gb` |
| `controlPlaneReplicas` | whole number | `1`, or `3` with `enableHAMode` in `compute` mode on a cloud | How many control-plane machines. The only value you can set is `"1"`, which keeps a single control plane when `enableHAMode` is on. The config check refuses a number above `1`: to get three, set `enableHAMode` and leave this key out. See [Highly available control plane](/docs/providers/overview#highly-available-control-plane) | `"1"` |
| `kubeVersion` (`version`) | text | `v1.37.0` | The Kubernetes version. See [Kubernetes version order](#kubernetes-version-order) | `v1.37.0` |
| `podCIDR` (`podNetworkCIDR`) | CIDR | `10.244.0.0/16` | The address range for pods. Change it before joining a Cluster Mesh | `10.245.0.0/16` |
| `diskSizeGb` (`diskSize`, `rootVolumeSize`) | whole number | the provider's | Disk size in GiB, for AWS and GCP. Azure ignores it here and warns | `"200"` |
| `region` | text | — | Overrides the region the provider sees. Prefer the environment's `region` field | `blr1` |
| `clusterMode` | text | the provider's | This environment's [cluster mode](#clustermode) | `managed` |
| `clusterMeshName` (`meshName`) | text | `name` / `clusterName`, if set | This cluster's name in a Cilium Cluster Mesh. Exact spelling | `adhar-blr` |
| `clusterMeshId` (`clusterMeshID`, `clusterId`, `clusterID`) | 1–255 | — | This cluster's number in the mesh. Each cluster needs a different one. Exact spelling | `"2"` |
| `clusterMeshApiServer` (`clusterMeshAPIServer`) | `"true"`/`"false"` | off | Runs the mesh API server so peers can read this cluster's state. Exact spelling | `"true"` |
| `clusterMeshServiceType` | text | `NodePort` | How the mesh API server is exposed: `NodePort` or `LoadBalancer`. Exact spelling | `LoadBalancer` |
| `clusterMeshNodePort` | number | — | A fixed node port for it. Exact spelling | `"32379"` |
| `name` (`clusterName`) | text | — | Only a fallback for `clusterMeshName`. It does **not** name the cluster: that is `adhar` or `--name` | `adhar-dev` |
| any provider key | text | — | Overrides the same key in the provider block, for this environment. See [Where a provider setting can live](#where-a-provider-setting-can-live) | `ami` |
| `oidcAuth` (`oidcAuthentication`, `kubeOIDC`) | `"true"` | — | **Refused by `adhar up`** (validation and `--dry-run` let it through). It would point the Kubernetes API at a Keycloak that does not exist yet, so the API would not start. Turn on OIDC once the platform runs | — |
| `autoScale`, `minNodes`, `maxNodes` | — | — | **Not read.** `adhar config create` writes them. Use the `autoscaling:` block | — |

A **Cilium Cluster Mesh** joins several clusters so their services can reach each other. The keys above only set each cluster's identity; [Run a Multi-Cluster Fleet](/docs/guides/run-a-fleet#step-7-optional--join-a-cilium-cluster-mesh) shows the joining steps. The service range is always `10.96.0.0/12`.

Validation checks counts (whole numbers, 0 or more), disk sizes (whole numbers above 0) and machine sizes (not empty), wherever they appear.

### autoscaling

This block turns the worker count into a range. The cluster starts with `nodeCount` workers (at least `minWorkers`), and the autoscaler keeps it between the two limits.

| Key | Type | Default | Required | What it does | Example |
|---|---|---|---|---|---|
| `enabled` | true/false | `false` | No | Turns the node autoscaler on | `true` |
| `minWorkers` | whole number | `1` | No | The fewest workers you keep. Must not be above `maxWorkers` | `2` |
| `maxWorkers` | whole number | `5` | Yes, when `enabled` | The most workers you pay for. `0` with `enabled: true` is refused | `4` |
| `nodeGroup` | text | `workers` | No | Which node group to scale. Lower-case letters, digits and `-`. Not `cp` or `master`: the autoscaler only grows workers | `workers` |
| `scaleDownUtilizationThreshold` | text | `"50%"` | No | CPU **and** memory must both stay below this before a worker is removed | `"60%"` |
| `scaleDownDelay` | duration | `"10m"` | No | How long they must stay below it before a worker is drained | `"15m"` |
| `scaleUpCooldown` | duration | `"3m"` | No | The shortest gap between two added workers | `"5m"` |

Durations use Go's form (`90s`, `10m`, `1h`). A bad one stops `adhar up` with `autoscaling.scaleDownDelay: "…" is not a duration`.

> **Warning:** `autoscaling` is all or nothing. If the environment has the block at all, the template's block is ignored completely. Fields the environment left out fall back to the defaults above, not to the template's values. Wherever you write the block, write all of it.

### nodeGroups

This list adds extra groups of workers next to the main `workers` group, for example a high-memory or GPU pool. A **label** marks a machine so apps can ask for it; a **taint** keeps everything off a machine except apps that say they accept it.

```yaml
environments:
  prod:
    # … type, provider, template, clusterConfig …
    nodeGroups:
      - name: highmem                 # lower case, at most 20 characters
        machineType: m-4vcpu-32gb     # empty = the provider's worker size
        count: 1                      # machines to start with, at least 1
        labels:
          adhar.io/pool: highmem      # apps select these machines by this label
        taints:
          - key: dedicated            # keep other pods off
            value: highmem
            effect: NoSchedule
```

| Key | Type | Default | Required | What it does |
|---|---|---|---|---|
| `name` | text | — | Yes | Lower-case letters, digits and `-`, at most 20 characters, unique. `workers`, `batch`, `models`, `cp` and `master` are reserved |
| `machineType` | text | the provider's worker size | No | The group's machine size |
| `count` | whole number | — | Yes, at least 1 | Machines to start with |
| `labels` | map | — | No | Labels on the group's machines |
| `taints[].key` | text | — | Yes, per taint | The taint's name |
| `taints[].value` | text | — | No | The taint's value |
| `taints[].effect` | text | — | Yes, per taint | `NoSchedule`, `PreferNoSchedule` or `NoExecute` |

Labels and taints are applied in `managed` mode only. In `compute` mode the machines are built but not labelled: label and taint them yourself after `adhar up`. Kind adds plain extra workers, `custom` ignores the list, and a provided cluster gets none.

### batchPool

This block adds a group of machines that only batch jobs use, so a big nightly run never squeezes the platform. Its machines carry the label `adhar.io/node-pool=batch` and the taint `adhar.io/batch=true:NoSchedule`. Batch jobs move onto the pool on their own, and still run on the normal workers when it is full. See [Batch Jobs](/docs/core-concepts/batch#a-batch-node-pool).

| Key | Type | Default | Required | What it does | Example |
|---|---|---|---|---|---|
| `machineType` | text | the provider's worker size | No | The machine size for the pool | `c-8` |
| `minNodes` | whole number | — | Yes, at least 1 | The fewest machines, and the number it starts with | `1` |
| `maxNodes` | whole number | — | Yes, at least `minNodes` | The most machines: the pool's spending limit | `3` |

The pool grows only for waiting runs that may add machines (`scaleUp: true`, prod), and only while `autoscaling.enabled` is on; otherwise it stays at `minNodes`. `batchPool` is refused on `kind`, on `custom` and with `clusterMode: provided`.

### addons

`addons` is **recorded, not used**. The foundation (Argo CD, Gitea, the Gateway, Cilium) is built into the `adhar` binary, and packages come from the platform stack. The block is checked, merged and shown by `--dry-run`, and that is all. Older files also carry a `coreServices` block. It has been removed: a file that still has one loads, and the block is ignored.

| Key | Type | What it holds |
|---|---|---|
| `addons[].name` | text | A name |
| `addons[].chart` | block | `repoURL`, `name`, `version` |
| `addons[].targetNamespace`, `createNamespace` | text, true/false | Where it would go |
| `addons[].values` | list | `{key, value}` pairs |

To change what the platform ships, see [Changing what the platform ships](#changing-what-the-platform-ships).

### Kubernetes version order

The first one set wins: `adhar up --kube-version` (only if you pass it) → the environment's `kubeVersion`/`version` → the built-in default, `v1.37.0`.

The flag replaces the `kubeVersion`/`version` entry in the merged `clusterConfig` list, which holds at most one: an environment's entry replaces its template's. In `managed` mode the cloud gets the `major.minor` part. Workers that join later get the version the cluster already runs.

### Keys that are accepted but not read

This table lists them all in one place. Leave them out of new files.

| Where | Key | What happens |
|---|---|---|
| `globalSettings` | `adharContext`, `defaultHttpPort`, `defaultHttpsPort` | Checked, then ignored |
| `globalSettings` | `productionProvider`, `nonProductionProvider` | Stored, ignored |
| any provider block | a key not in [Common provider keys](#common-provider-keys) | Dropped silently |
| AWS | `credentials_file`, `useInstanceRole`, `useEnvironment`, `config.instance_types` | Ignored (`profile` only reaches the EKS kubeconfig) |
| Azure | `certificatePath` | Falls back to the default chain |
| Azure | `config.dnsZone`, `dnsSubscriptionId`, `dnsTenantId`, `dnsClientId`; `subscriptionId` on the provider block | Ignored |
| GCP | `impersonateServiceAccount`, `useComputeMetadata`, `useEnvironment`, `config.labels`, camelCase keys inside `config:` | Ignored |
| DigitalOcean | `config.ssh_keys`, `firewall_rules`, `reuse_existing_vpc` | Ignored |
| Civo | `credentials_file`, `config.disk_image`, `reuse_existing_network`, `ssh_key_ids`, `firewall_rules`, `cidr`, `default_node_count` | Ignored |
| custom | `config.nodes`, `password`, `isExisting`, `discoveryMode`, `clusterType`, `kubeadmPath`, `containerEngine`, `cni`, `storageClass`, `kubeconfigPath` | Ignored |
| kind | `config.kind_path`, `kubectl_path`, `registry`, `cluster_config` | Ignored |
| templates, environments | `addons` | Recorded and shown, never installed |
| templates, environments | `coreServices` | Removed; ignored if present |
| `clusterConfig` | `autoScale`, `minNodes`, `maxNodes`; `name` (except as the mesh name) | Ignored |
| `nodeGroups` | `labels`, `taints` in `compute` mode | Not applied |

The `config.schema.json` file in the platform repository is a guide for editors. Adhar does not load it, and the checks on this page are the ones that run.

## Complete examples

### Local: no file

Run `adhar up`. See [The local platform: no file](#the-local-platform-no-file).

### One file per cloud

Each example shows the parts that differ from the [minimal config](#a-minimal-cloud-config): `globalSettings` and the provider block. Use the minimal config's `environmentTemplates` and `environments`, and change `provider:` to the block name. Each passes `adhar config validate`. The provider pages have complete, commented files.

**DigitalOcean** ([provider page](/docs/providers/digitalocean)):

```yaml
providers:
  digitalocean:
    type: digitalocean
    region: sgp1
    primary: true
    useEnvironment: true                   # token from DIGITALOCEAN_TOKEN
    clusterMode: compute                   # droplets set up by Adhar
    config:
      controlPlaneMachineType: m-4vcpu-32gb
      workerMachineType: g-8vcpu-32gb
      vpc_cidr: 10.10.0.0/16               # the cluster's own VPC
```

**Civo** ([provider page](/docs/providers/civo)):

```yaml
providers:
  civo:
    type: civo
    region: LON1
    primary: true
    useEnvironment: true                   # reads CIVO_TOKEN
    clusterMode: compute                   # instances set up by Adhar; managed is refused
    config:
      controlPlaneMachineType: g3.2xlarge
      workerMachineType: g3.2xlarge
```

**AWS** ([provider page](/docs/providers/aws)). Credentials come from `AWS_PROFILE` or the `AWS_*` variables:

```yaml
providers:
  aws:
    type: aws
    region: ap-southeast-1
    primary: true
    vpcConfig:                             # network: on the provider block
      cidr: 10.0.0.0/16
      subnetCidrs: [10.0.1.0/24, 10.0.2.0/24]
      availabilityZones: [ap-southeast-1a, ap-southeast-1b]
    config:
      controlPlaneMachineType: r6i.xlarge
      workerMachineType: r6i.2xlarge
      diskSizeGb: 256
      diskType: gp3
```

**Azure** ([provider page](/docs/providers/azure)):

```yaml
providers:
  azure:
    type: azure
    region: centralindia
    primary: true
    clientId: 00000000-0000-0000-0000-000000000000   # app ID: not a secret
    tenantId: 11111111-1111-1111-1111-111111111111
    clientSecretFile: /home/me/.azure/adhar-client-secret   # a path, not the secret
    config:
      subscriptionId: 22222222-2222-2222-2222-222222222222
      resourceGroup: adhar-rg              # must already exist
      dnsResourceGroup: adhar-rg           # where your DNS zone lives
      controlPlaneMachineType: Standard_E4bds_v5
      workerMachineType: Standard_E8bds_v5
      diskSizeGb: 256                      # Azure reads disk size only here
      diskType: Premium_LRS
      vnetCidr: 10.30.0.0/16
      subnetCidr: 10.30.1.0/24
```

**GCP** ([provider page](/docs/providers/gcp)):

```yaml
providers:
  gcp:
    type: gcp
    region: asia-southeast1
    primary: true
    projectId: my-gcp-project
    serviceAccountKeyFile: /home/me/keys/adhar-sa.json   # full path
    config:                                # snake_case keys in here
      zone: asia-southeast1-a              # inside the region above
      subnet_cidr: 10.20.0.0/16
      disk_size_gb: 256
      disk_type: auto                      # SSD when the quota holds it
      controlPlaneMachineType: e2-highmem-4
      workerMachineType: e2-highmem-8
```

**Your own machines** ([provider page](/docs/providers/custom)):

```yaml
globalSettings:
  defaultHost: platform.example.com
  email: admin@example.com
  dnsProvider: cloudflare                  # token from CLOUDFLARE_API_TOKEN

providers:
  custom:
    type: custom
    region: on-premises                    # any text
    primary: true
    config:
      masterIPs: [192.0.2.10]              # one, or 3 / 5 / 7 with controlPlaneEndpoint
      workerIPs: [192.0.2.11, 192.0.2.12]
      sshUser: ubuntu
      sshKeyPath: ~/.ssh/id_ed25519        # no passphrase
```

**A cluster you already have**:

```yaml
providers:
  custom:
    type: custom
    primary: true
    clusterMode: provided                  # install onto it; never create or delete it
    kubeconfig: ~/.kube/config
    kubeContext: my-existing-cluster
    # edge: hostNetwork                   # when the cluster has no load-balancer support
```

### dev, test and prod in one file

Describe each kind of environment once, in a template, and let each environment name one. Here `dev` and `test` share the `non-production` template and are namespaces on one shared cluster. `prod` takes the `production` template, which gives it a cluster of its own, the usual choice for hard isolation:

```yaml
environmentTemplates:
  non-production:
    type: non-production
    provider: digitalocean
    clusterConfig:
      - key: nodeSize
        value: s-8vcpu-16gb
      - key: controlPlaneMachineType
        value: g-8vcpu-32gb
      - key: nodeCount
        value: "2"
    autoscaling: {enabled: true, minWorkers: 2, maxWorkers: 4}
  production:
    type: production                 # treated and sized as production
    provider: digitalocean
    isolation: cluster               # its own cluster, API server and etcd
    clusterConfig:
      - key: nodeSize
        value: s-8vcpu-16gb
      - key: controlPlaneMachineType
        value: g-8vcpu-32gb
      - key: nodeCount
        value: "3"
    autoscaling: {enabled: true, minWorkers: 3, maxWorkers: 10}

environments:
  dev:
    template: non-production
  test:
    template: non-production
  prod:
    template: production
```

An environment that needs something different says so itself, and its own value wins. For example, give `dev` a `clusterConfig` entry `nodeCount: "1"` and only `dev` starts smaller.

**Check:** `adhar config validate` prints one size line per environment:

```terminal
$ adhar config validate ./config.yaml
  ▸ Validating configuration: ./config.yaml
  ● Configuration is valid
    dev (digitalocean): control plane g-8vcpu-32gb, 2 × s-8vcpu-16gb workers
    prod (digitalocean): control plane g-8vcpu-32gb, 3 × s-8vcpu-16gb workers
    test (digitalocean): control plane g-8vcpu-32gb, 2 × s-8vcpu-16gb workers
```

Build it one environment at a time:

```bash
adhar up -f config.yaml --env dev                 # the shared cluster "adhar", with dev
adhar up -f config.yaml --env test                # reuses "adhar", adds test
adhar up -f config.yaml --env prod --name prod    # prod's own cluster, "prod"
```

Without `isolation: cluster` in the `production` template, `adhar up -f config.yaml` with no `--env` builds one cluster for all three, sized from `prod`, and says so first:

```terminal
  ▸ Building ONE cluster; dev, prod, test environments as namespaces on it.
    To give an environment its own cluster, set `isolation: cluster` in configuration.
```

### Several clusters from one file

This example builds two production clusters in two regions of the same cloud, ready to join a Cluster Mesh. Each has its own region, pod range and mesh number:

```yaml
environments:
  sgp:
    template: production              # production, its own cluster, 3 workers
                                      # region sgp1, from the provider
    clusterConfig:
      - key: podCIDR
        value: 10.244.0.0/16          # must not overlap blr's
      - key: clusterMeshName
        value: adhar-sgp
      - key: clusterMeshId
        value: "1"                    # a different number per cluster
      - key: clusterMeshApiServer
        value: "true"
    autoscaling: {enabled: true, minWorkers: 3, maxWorkers: 8}
  blr:
    template: production
    region: blr1                      # overrides the provider's sgp1
    clusterConfig:
      - key: podCIDR
        value: 10.245.0.0/16
      - key: clusterMeshName
        value: adhar-blr
      - key: clusterMeshId
        value: "2"
      - key: clusterMeshApiServer
        value: "true"
    autoscaling: {enabled: true, minWorkers: 3, maxWorkers: 8}
```

`adhar up -f config.yaml` with no `--env` builds both, named `adhar-blr` and `adhar-sgp`. `adhar up -f config.yaml --dry-run` previews both, one after the other.

## From a file to a cluster

This is the whole cloud path, in order. The first four steps create nothing in your account.

```diagram
nst-config-workflow
```

### 1. Write the file

**What it does:** gives you a `config.yaml` to start from.
**Why:** the cluster is built from this file, so it comes first.

Copy [the minimal config](#a-minimal-cloud-config) and change `defaultHost`, `email` and `region`. Or let the CLI write a starting file:

```terminal
$ adhar config create --provider digitalocean --region sgp1
  ▸ Created starter configuration: ./config.yaml
   provider=digitalocean  region=sgp1
   Validate it any time with: adhar config validate ./config.yaml
```

The starter file is set up for a laptop, lists every possible key in lower case, and has one `dev` environment and no templates. Change these values for a cloud:

| Key | It writes | Set it to |
|---|---|---|
| `defaultHost` | `adhar.localtest.me` | A domain you have delegated to the cloud |
| `email` | `you@example.com` | Your own address |
| `useEnvironment` (on the provider) | `false` | `true` |
| `dev`'s `clusterConfig` | `name`, `nodeCount` | add `nodeSize` and `controlPlaneMachineType`, or move them into a template as in the minimal config |

Then add the environment's `autoscaling` block.

**Check:** `config.yaml` exists and names your provider and region.

### 2. Check it

**What it does:** runs the rules the platform uses when it loads the file, then prints what each environment will build and any size warning.
**Why:** a mistake found here costs nothing. A mistake found during the build costs machines.

```bash
adhar config validate ./config.yaml
```

A failure prints `✖ invalid configuration:` and every problem it found, for example:

```terminal
Error: ✖ invalid configuration: configuration validation failed: validation error in field 'environments.dev.type': invalid type, must be one of: production, non-production (value: )
```

Some checks run only after others pass, so fix the problems and run it again until it is clean. Validation does not check `clusterMode` values, `dnsProvider`, provider names or `oidcAuth`. Problems with those appear at `adhar up` or not at all.

**Check:** `● Configuration is valid`, with no `⚠` line under it.

### 3. Read the merged result

**What it does:** shows what the file turns into after the template is merged in.
**Why:** this is the one place where it is easy to see which of a template's settings an environment kept and which it replaced.

```bash
adhar config export --file ./config.yaml --resolve     # resolvedEnvironments: the merged lists
adhar config view --file ./config.yaml -o json         # the same as JSON, for jq
```

**Check:** under `resolvedEnvironments.dev.resolvedClusterConfig`, no key appears twice, and `globalSettings` shows the host and email you set.

### 4. Preview the environment

**What it does:** prints the provider, region, type and merged `clusterConfig` list, then stops.
**Why:** it is the last look before anything is created.

```bash
adhar up -f config.yaml --env dev --dry-run
```

```terminal
$ adhar up -f config.yaml --env dev --dry-run
  ╭──────────────────────────────────────────────────────────────────────────╮
  │  mode     production                                                     │
  │  config   config.yaml                                                    │
  │  env      dev                                                            │
  ╰──────────────────────────────────────────────────────────────────────────╯

  ▸ Dry Run - Configuration Preview
  ┌─────────────────────────────────────────────┐
  │ Environment: dev                            │
  │ Provider:    digitalocean                   │
  │ Region:      sgp1                           │
  │ Type:        non-production                 │
  └─────────────────────────────────────────────┘

  Cluster Configuration:
  nodeSize: s-8vcpu-16gb
  controlPlaneMachineType: g-8vcpu-32gb
  nodeCount: 2

  ┌─────────────────────────────────────────┐
  │ No changes will be made in dry-run mode │
  └─────────────────────────────────────────┘
```

Argo CD, Gitea, the Gateway and Cilium are not listed: they are always installed, from the binary.

**Check:** the provider and region are the ones you meant, and your quota covers them. `--dry-run` never checks quota or credentials.

### 5. Build it

**What it does:** creates the machines, installs Kubernetes and the platform, and creates DNS records and certificates.
**Why:** this is the step that costs money, so it comes last.

The folder you run from does not matter: `adhar up` uses the stack built into the binary. Make sure your credentials are exported first ([Credentials](#credentials)).

```bash
adhar up -f config.yaml --env dev
```

**What you see:** the same kind of checklist as on the laptop, but the first three stages are cloud stages: **Preflight**, **Cloud cluster** and **Kubeconfig & TLS**. It ends with the same `✓  Platform ready` panel, with addresses under your domain and no port, such as `https://console.platform.example.com`.

**Behind the scenes:** the CLI checks your credentials and quota before it creates anything, then creates the machines and installs Kubernetes on them (in the default `compute` mode). It saves a kubeconfig and switches `kubectl` to it. Then it installs the foundation and seeds the stack into Gitea, exactly as on the laptop, and Argo CD installs the production profile. On a cloud, `adhar up` keeps driving the platform apps for up to `45m` unless you pass `--apps-timeout`. Packages keep starting after the CLI returns, while the autoscaler adds machines.

Running the same command again reuses the cluster with that name instead of building a second one. `--recreate` deletes it first and builds a new one (refused for `clusterMode: provided`).

**Check:** the run ends with the `✓  Platform ready` panel, and `kubectl config current-context` reads `adhar`.

### 6. Check DNS and TLS

**What it does:** checks that your platform's addresses work from the internet with a trusted certificate.
**Why:** a missing DNS record or certificate looks like a broken platform in a browser.

```bash
adhar get status
kubectl get gateway -n adhar-system                  # note the LoadBalancer ADDRESS
dig +short console.platform.example.com              # must point to that address
curl -sI https://console.platform.example.com | head -1
```

DNS records and the wildcard certificate are created during install. If an address works but still shows the self-signed certificate, the real certificate is not issued yet.

**Check:** the console address points to the Gateway's address and answers over HTTPS with a trusted certificate.

### 7. Check the cluster matches the file

**What it does:** compares what was built with what you asked for.
**Why:** the CLI saves the provider details it used inside the cluster, in the `adhar-cluster-spec` ConfigMap, and the autoscaler reads the same details. If they are wrong, scaling is wrong too.

```bash
kubectl get nodes -o wide                                        # how many nodes, which versions
kubectl -n adhar-system get configmap adhar-cluster-spec -o yaml # provider, region, size, version
```

**Check:** `size` and `kubernetesVersion` in `adhar-cluster-spec` are the values you asked for.

### 8. Change the platform later

`adhar upgrade` does not read `config.yaml`. It updates what runs on the cluster from the platform stack:

```bash
adhar upgrade --diff-only     # show what would change; change nothing
adhar upgrade                 # converge the foundation, review the stack diff, sync
```

`adhar upgrade` does not change the image the in-cluster controller runs. When you move to a new release, update it first, as [Upgrade the Platform](/docs/guides/upgrade-the-platform) shows.

To change the cluster's *shape* (machine sizes, region, mode), edit the file and build again with `adhar up -f config.yaml --env <name> --recreate`. That deletes the old cluster, and everything on it, first.

**Check:** `adhar upgrade --diff-only` lists only the changes you expected before you run `adhar upgrade`.

### 9. Tear it down

**What it does:** deletes the cluster and the cloud resources Adhar created for it.
**Why:** a cloud cluster costs money for every hour it runs.

Pass the config file. Without `--file`, `adhar down` only looks at Kind. A cloud teardown shows what it will delete and asks you to confirm.

```bash
adhar down -f config.yaml --env dev
```

Pass the same `--name` you gave `adhar up`. `--purge-orphaned-volumes` also deletes unattached `pvc-*` volumes in the region that carry no other cluster's tag. Use it only when no other Kubernetes cluster runs in that region. `--keep-volumes` keeps the cluster's disks and their data instead. If the file does not load, `adhar down` stops with `Nothing was deleted` before it asks you to confirm.

**Check:** the provider console shows no load balancers or volumes left behind. Those created by your apps (not by Adhar) are the most likely to survive and keep costing money.

> **Warning:** Always pass `--env <name>`. Without it, `adhar up -f config.yaml` acts on every environment in the file (see [What `isolation` builds](#what-isolation-builds)), and each cluster costs money. `adhar down -f config.yaml` without `--env` tears down every environment in the file.

## Keep secrets out of this file

`config.yaml` is meant to live in Git next to the code it builds. Treat it as public. Give credentials to the platform in one of these ways instead:

| Need | Use |
|---|---|
| Cloud credentials while building | `useEnvironment: true` plus the cloud's variables (see [Credentials](#credentials)). For Cloudflare DNS, `CLOUDFLARE_API_TOKEN` |
| Credentials already on disk | A path, not a value: `credentials_file`, `clientSecretFile`, `serviceAccountKeyFile`. Keep the file itself out of Git |
| No long-lived credential at all | Workload identity: `useManagedIdentity` / `useAzureCLI` (Azure), `useApplicationDefault` (GCP), an instance role or `AWS_PROFILE` (AWS) |
| Secrets your apps need while running | External Secrets, reading from the platform's secret store. Git holds a pointer; the store holds the value |
| An AI provider key, or a Hugging Face token for gated models | `ADHAR_AI_LLM_API_KEY` and `ADHAR_HF_TOKEN` before `adhar up`, or `adhar ai key set` later. Both land in the platform's secret store |

The inline credential fields (`token`, `accessKeyId`, `secretAccessKey`, `sessionToken`, `clientSecret`, `serviceAccountKey`) are for quick experiments only. They are removed before the provider settings are saved in the cluster as the `adhar-cluster-spec` ConfigMap. The credential paths `credentials_file` and `serviceAccountKeyFile` are removed too.

> **Warning:** Three things are saved as written: Azure's `clientSecretFile` and `certificatePath` (paths, not secrets), and **everything inside `config:`**. Never put a token, such as `cloudflareApiToken`, in `config:`.

## Changing what the platform ships

This file sets the cluster's shape, not what runs on it. To turn a package on or off, edit a copy of the stack and run `adhar upgrade`, as in [Quick Start](/docs/getting-started/quick-start). [Customization](/docs/operations/customization) covers chart values and your own packages.

One block is the exception: `globalSettings.ai.models` turns the `adhar-models` package on or off and writes its catalogue, whatever the profile says. See [globalSettings.ai](#globalsettingsai).

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `adhar up -f` built a cluster you did not want | `--env` was left out, so every environment in the file was built | Always pass `--env <name>`. Remove the extras with `adhar down -f <file> --env <name>` |
| `dev` and `test` were never created | `adhar up -f` without `--env`, and another environment has `isolation: cluster`: only `cluster` environments are built | Build the namespace environments with `--env dev` and `--env test` |
| `prod` landed on the shared cluster | `--env prod` without `--name`, so it reused the cluster named `adhar` | `adhar up -f <file> --env prod --name prod` |
| `failed to create mycloud provider: unsupported provider type: mycloud` | The provider block is not named after its type | Rename the block to the type, and update `provider:` in each environment |
| `with 2 providers, one must be marked as 'primary: true'` with only one provider in the file | The built-in `kind` provider counts as the second | Add `primary: true` to your cloud provider |
| `maximum of 2 providers allowed` | Two cloud providers plus the built-in `kind` | Use one cloud provider per file. Use two files for two clouds |
| `not a digitalocean region name (expected something like "blr1")` | A region in the wrong form | Use the cloud's own region name. On GCP, a zone goes in `config.zone` |
| `zone is in region … but the provider region is …` | GCP `config.zone` outside the region | Pick a zone inside the region |
| A `config:` key has no effect | Wrong spelling after keys are converted to lower case, or a key placed directly on the provider block | Use the spellings in the provider tables, inside `config:` |
| `⚠ environment dev: control plane … has 16 GiB` | The control-plane size you set is too small | Set `controlPlaneMachineType` to a size with 4+ vCPU and 32+ GiB, or remove it to get the built-in one |
| `only a single control-plane node is supported` | `controlPlaneReplicas` set above `1` | Remove it. For three control planes in `compute` mode, set `enableHAMode: true` instead. For a control plane the cloud keeps highly available, use `clusterMode: managed` |
| `clusterMode "doks" names a cloud service` | A service name instead of a mode | Use `managed` |
| `useManagedK8s has been removed` | The old key | Use `clusterMode: managed` (or `compute`) |
| Certificates go to `admin@adhar.io`, or URLs end in `platform.adhar.io` | A `globalSettings` key was left out and got its default | Set `defaultHost` and `email` yourself |
| `invalid type, must be one of: production, non-production` | Neither the environment nor its template has a `type`, or it is misspelt | Add `type: production` or `type: non-production` to the environment or its template |
| `isolation must be "namespace" or "cluster"` | A typo in `isolation` | Use one of the two values, or leave it out for `namespace` |
| `autoscaling is enabled but maxWorkers is 0` | `maxWorkers` missing | Set your spending limit in `maxWorkers` |
| `minWorkers is greater than maxWorkers` | The limits are swapped | Make `minWorkers` the smaller one |
| The autoscaler ignores `minWorkers` from the template | The environment has its own `autoscaling` block, which replaces the template's | Write the whole block wherever you write it |
| `"workers" is the primary node group` | A `nodeGroups` entry named `workers` | Size `workers` with `nodeCount` and `nodeSize`; use `nodeGroups` only for extra groups |
| `a batch pool needs at least 1 node` | `batchPool.minNodes: 0` | Set `minNodes: 1` or more |
| `"models" is reserved for the models node pool` | A `nodeGroups` entry named `models` | Size the models pool with `globalSettings.ai.models` |
| `globalSettings.ai.models.catalog: … must be a 40-character commit SHA (pin it)` | A catalogue entry names a branch such as `main` | Use the commit SHA from the model's page on Hugging Face |
| `adhar up` warns "Self-hosted models are OFF for this platform" | `placement: auto` found no GPU quota and no room for the CPU models machine | Raise the quota it names, or set `placement: cpu` with a `machineType`, then run `adhar up` again |
| `the prod share is larger than the batch ceiling` | `globalSettings.batch.prodDeserved` above `capacity` | Lower `prodDeserved` or raise `capacity` |
| `autoScale: "true"` in `clusterConfig` does nothing | Nothing reads that key | Use the `autoscaling:` block |
| Install stops with an error about `oidcAuth` | Refused on purpose: Kubernetes would wait for a Keycloak that does not exist yet | Remove it. Turn on OIDC once the platform runs |
| `names template "…", which environmentTemplates does not define` | A typo in `template:`, or the template was removed | Fix the name or define the template, then check `adhar config export --resolve` |
| `Civo token is required` | No token in the file and none in the shell | Export `CIVO_TOKEN` |
| Certificates never arrive; URLs show the self-signed certificate | `defaultHost` is not delegated to the cloud, `dnsProvider` is misspelt, or `dnsProvider: none` | Delegate the domain before you build (check with `dig NS <zone> +short`) and fix `dnsProvider` |
| `no environments are defined` though the file has some | A stray YAML `...` line earlier in the file stops the reader there | Remove the `...` line |
| Comments vanished from the file | `adhar config set` rewrote it | Keep the file in Git and edit it by hand |
| Changing `coreServices` versions does nothing | That block has been removed and is ignored | Delete it. Change the basic parts through the platform stack or a newer CLI |

## What's next

That is the whole Getting Started journey: you installed Adhar, ran it on your laptop, shipped `orders` to production, and learned the file that builds the same platform in the cloud.

- [Cloud Providers](/docs/providers/overview): credentials, quotas, DNS and complete configs for each cloud.
- [Production](/docs/operations/production): HA sizing, TLS, backups and upgrades.
- [Customization](/docs/operations/customization): packages, chart values, and ways to extend the platform.
- [Your First Service](/docs/getting-started/first-service): deploy `orders` again, this time on your cloud platform.
