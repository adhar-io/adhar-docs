---
title: "Function API Reference"
section: "Reference"
order: 2
path: "/docs/reference/function-api"
---

# Function API Reference

This page lists everything you can set on a `Function`, everything it reports back, and every `adhar function` command. Use it when you write or debug a `Function` by hand. [Functions](/docs/core-concepts/functions) explains how they work, and [Deploy a Function](/docs/guides/deploy-a-function) walks you through one.

## At a glance

| | |
|---|---|
| **Group / version / kind** | `platform.adhar.io` / `v1alpha1` / `Function` |
| **Plural** | `functions`. Always type the full name: `kubectl get functions.platform.adhar.io` |
| **Scope** | Namespaced: each Function lives in one namespace |
| **Definition** | XRD `functions.platform.adhar.io` (Crossplane) |
| **Composition** | `function-local-knative` (the default; labels `feature: function`, `provider: local`, `runtime: knative`) |
| **Printer columns** | `URL` (`.status.url`), `Revision` (`.status.readyRevision`) |
| **Required** | `spec.parameters.runtime`, `spec.parameters.image` |

## A complete example

Only `runtime` and `image` are required. This function answers HTTP, and is also called on a schedule, by CloudEvents and by a topic:

```yaml
apiVersion: platform.adhar.io/v1alpha1
kind: Function
metadata:
  name: thumbnails
  namespace: dev                       # an environment namespace decides org, team, project, environment
spec:
  parameters:
    displayName: Image thumbnailer     # the name shown in the Console
    runtime: python313
    image: harbor-core.adhar-system.svc.cluster.local/library/thumbnails@sha256:…
    port: 8080                         # your server listens here
    visibility: public                 # https://thumbnails.dev.<platform domain>
    minScale: 0                        # no pods while idle
    maxScale: 5                        # at most 5 pods
    targetConcurrency: 10              # aim for 10 requests in progress per pod
    containerConcurrency: 4            # never more than 4 at once per pod
    timeoutSeconds: 120                # one request may take up to 2 minutes
    triggers:
      - type: cron
        name: nightly
        schedule: "0 3 * * *"
        timezone: Europe/Berlin
        data: '{"sweep": true}'
      - type: cloudevent
        filter:
          type: com.acme.media.uploaded
          source: media
        path: /events
      - type: topic
        topic: media.resized
        deadLetterTopic: media.dead
    env:
      LOG_LEVEL: debug
    labels:
      cost-center: media
    application: thumbnails
```

Commit it to your repository's `deploy/` folder and Argo CD applies it, or try it directly with `kubectl apply -f function.yaml`.

## spec.parameters

| Field | Type | Default | Limits | What it does |
|---|---|---|---|---|
| `runtime` | string | `node20` | `node20`, `node22`, `node24`, `python312`, `python313`, `go122`, `go125`, `java21`, `java25`, `deno2`, `custom` | Which runtime the image was built for. The image decides what actually runs. Shown to your code as `FUNCTION_RUNTIME` and as the label `platform.adhar.io/runtime`. Java runtimes also get JVM memory settings. `go122` is kept only for existing objects |
| `image` | string | — | required | The container image to run. Delivered functions use the image's exact digest |
| `imagePullSecrets` | string[] | `[harbor-dockercfg]` | — | Secrets used to download the image. The platform copies `harbor-dockercfg` into every environment namespace. Set `[]` for a public image |
| `displayName` | string | — | — | The name shown in the Console. Stored as the annotation `platform.adhar.io/display-name` |
| `port` | integer | `8080` | 1–65535, except 8008, 8012, 8013, 8022, 9090, 9091 | The port your server listens on. Knative passes it as `$PORT`. The excluded ports belong to Knative's queue-proxy |
| `visibility` | string | `public` | `public`, `cluster` | `public` publishes the function on the platform Gateway. `cluster` makes it reachable only inside the cluster, including from its event sources |
| `hostname` | string | `<name>.<environment>.<platform domain>` | DNS name, ≤ 253 characters, each part ≤ 63 | The public hostname. A custom one needs DNS that points at the Gateway and a certificate the Gateway serves |
| `minScale` | integer | `0` | ≥ 0, ≤ `maxScale` | Pods kept while idle. `0` means scale to zero. A `topic` trigger raises it to 1 |
| `maxScale` | integer | `20` | ≥ 1 | The most pods the autoscaler may run |
| `targetConcurrency` | integer | `100` | ≥ 1 | The soft target of requests in progress per pod (`autoscaling.knative.dev/target`). The autoscaler adds pods to stay near it |
| `containerConcurrency` | integer | `0` | 0–1000 | The hard limit of requests in progress per pod. Extra requests wait. `0` means no limit |
| `timeoutSeconds` | integer | `30` | 1–600 | How long one request may run. 600 is Knative's maximum; its admission webhook refuses more |
| `triggers` | object[] | — | ≤ 16 items | Ways to call the function besides HTTP. See [Triggers](#triggers) |
| `trigger` | string | `http` | `http`, `cloudevent`, `topic`, `bucket`, `cron` | The one-trigger shorthand. Ignored when `triggers` is set |
| `eventSource` | string | `""` | — | What `trigger` listens to. Ignored when `triggers` is set |
| `dapr.enabled` | boolean | `false` | — | Adds a Dapr helper container to each pod. A `topic` trigger turns it on anyway |
| `dapr.appPort` | integer | `port` | 1–65535 | The port Dapr delivers to |
| `dapr.config` | string | `adhar-dapr` | — | The Dapr Configuration the helper container loads |
| `env` | map of string | — | may not set `PORT`, `K_SERVICE`, `K_CONFIGURATION`, `K_REVISION` | Environment variables. Applied after the platform's own, so yours win |
| `labels` | map of string | — | — | Extra labels on the Knative Service and its pods. Platform labels win if they clash |
| `annotations` | map of string | — | — | Extra annotations on the Revision template. The scaling annotations always come from the fields above |
| `application` | string | the Function's name | — | The application it belongs to, as the label `adhar.io/application` |
| `organisation` | string | `adhar` | — | Used only outside an environment namespace |
| `team` | string | `platform` | — | Used only outside an environment namespace |
| `project` | string | `""` | — | Used only outside an environment namespace |
| `environment` | string | `dev` | `dev`, `test`, `prod` | Used only outside an environment namespace |

**Placement.** In an environment namespace, the namespace's labels `adhar.io/organisation`, `adhar.io/team`, `adhar.io/project` and `adhar.io/environment` win over the four placement parameters. The `Placement` condition says when a parameter disagreed and was ignored. A namespace counts as an environment namespace when it has a non-empty `adhar.io/environment` label.

**Old objects.** `spec.compositionSelector` at the top of `spec` is still accepted, for older objects. Crossplane ignores it and reads `spec.crossplane.compositionSelector`.

## Triggers

Each item in `spec.parameters.triggers`:

| Field | Applies to | Default | What it does |
|---|---|---|---|
| `type` | all | — (required) | `cron`, `cloudevent`, `topic` or `bucket` |
| `name` | all | `<type>-<index>` | Names the event source `<function>-<name>`. Lowercase letters, digits and dashes, ≤ 30 characters, unique within the Function |
| `path` | all | `/` | The path each event is POSTed to. Must start with `/` |
| `schedule` | `cron` | — (required) | A crontab schedule, such as `*/5 * * * *` or `@hourly` |
| `timezone` | `cron` | `UTC` | An IANA time zone, such as `Europe/Berlin` |
| `data` | `cron` | — | The body each tick sends |
| `contentType` | `cron` | `application/json` | The body's content type |
| `broker` | `cloudevent` | `default` | The Broker in the function's namespace. Created if missing and never deleted, since other functions may use it |
| `filter` | `cloudevent` | — | CloudEvent attributes that must match exactly, such as `type` and `source` |
| `pubsub` | `topic` | `pubsub` | The Dapr pub/sub component, in the function's namespace |
| `topic` | `topic` | — (required) | The topic to listen to |
| `deadLetterTopic` | `topic` | — | Where Dapr sends a message after all its retries fail |
| `bucket`, `events` | `bucket` | — | Accepted, **not implemented** |

What each type creates, and how it delivers:

| Type | Created object | Notes |
|---|---|---|
| `cron` | `sources.knative.dev/v1` `PingSource` | Delivers to the Knative Service, at `path` |
| `cloudevent` | `eventing.knative.dev/v1` `Trigger`, plus the namespace's `Broker` | A shared Broker that keeps events in memory (InMemoryChannel), so it is not durable. No retry or dead-letter policy is set |
| `topic` | `dapr.io/v2alpha1` `Subscription` | Limited to this function. Retries come from the namespace's Dapr Resiliency `adhar-default`: growing waits, up to 15 s apart, 10 retries |
| `bucket` | — | `TriggersReady` reports `False/Unsupported`. The function is still served over HTTP |

An event source is named `<function>-<trigger name>`. A name longer than 63 characters is cut to 54 characters plus an 8-character hash.

### The one-trigger shorthand

When `triggers` is not set, a single `trigger` plus `eventSource` works. An optional `scheme://` prefix is removed from `eventSource`:

| `trigger` | `eventSource` examples | Becomes |
|---|---|---|
| `http` | `""` | No triggers |
| `cron` | `cron://*/5 * * * *`, `*/5 * * * *`, `@hourly` | A cron trigger named `cron` with that schedule |
| `topic` | `topic://orders.v1`, `topic://kafka-pubsub/orders.v1`, `kafka://orders` | A topic trigger named `topic`. `a/b` means pub/sub `a`, topic `b`. Otherwise the pub/sub component is `pubsub`, so `kafka://orders` is Dapr topic `orders` |
| `cloudevent` | `type=com.acme.order.created,source=shop`, `com.acme.order.created` | A cloudevent trigger named `cloudevent`. A bare value filters on `type` |
| `bucket` | `bucket://media` | Not implemented |

## Status

| Field | What it tells you |
|---|---|
| `status.url` | Where the function answers. This is the public URL. With `visibility: cluster`, or while the platform domain is unknown, it is the in-cluster URL |
| `status.address` | The in-cluster URL that event sources deliver to |
| `status.readyRevision` | The Revision serving traffic |
| `status.latestRevision` | The newest Revision. It differs from `readyRevision` while a new version is rolling out, or after it failed |
| `status.message` | One line, such as `serving thumbnails-00002 at https://thumbnails.dev.example.com` |
| `status.triggers[]` | One entry per trigger: `name`, `type`, `kind` (`PingSource`, `Trigger`, `Subscription`), `resource`, `ready`, `message` |
| `status.conditions[]` | See below |

### Conditions

A condition is a yes/no/unknown flag with a reason. Besides Crossplane's own `Ready` and `Synced`, a Function reports four:

| Condition | Status / reason | Meaning |
|---|---|---|
| `ServiceReady` | `True` / `RevisionReady` | The latest Revision is serving |
| | `False` / e.g. `RevisionFailed` | The Revision failed. The message carries Knative's reason, such as `Unable to fetch image` |
| | `Unknown` / `Creating` | Not seen yet |
| `EdgeReady` | `True` / `Published` | Published at `status.url` |
| | `True` / `ClusterLocal` | `visibility: cluster`, so there is no public address |
| | `Unknown` / `Publishing` | The route and mapping are being created |
| | `False` / `HostClaimed` | Another namespace owns the hostname. Set `hostname` to another name |
| | `False` / `DomainUnknown` | The platform domain is not published yet (`adhar-system/argocd-cm` has no `url`). Set `hostname`, or wait |
| | `False` / `RouteNotReady` | The Gateway did not accept the HTTPRoute, or the route cannot find Kourier |
| | `False` / `DomainMappingNotReady` | Knative has not made the DomainMapping ready |
| `TriggersReady` | `True` / `HTTPOnly` | There are no event triggers |
| | `True` / `Ready` | Every trigger's source is ready |
| | `Unknown` / `Waiting` | A source is not ready yet |
| | `False` / `Unsupported` | A `bucket` trigger is set. The function is served over HTTP only |
| `Placement` | `True` / `EnvironmentNamespace` | Placement came from the namespace |
| | `True` / `ParameterOverridden` | A placement parameter disagreed with the namespace and was ignored. The message names it |
| | `True` / `Parameters` | Outside an environment namespace: placement came from the parameters |

**Argo CD health** for a Function is:

- **Degraded** when it is not `Synced` because of a reconcile error, when `ServiceReady` is `False`, or when `EdgeReady` is `False/HostClaimed`
- **Healthy** when it is `Ready`
- **Progressing** otherwise

## Composed objects

These are the objects the platform creates for a Function. Each one is wrapped in a provider-kubernetes `Object`:

| Composition resource | Kubernetes object | When |
|---|---|---|
| `knative-service` | `serving.knative.dev/v1` `Service` `<name>` | Always |
| `ingress-policy` | `networking.k8s.io/v1` `NetworkPolicy` `<name>-from-knative` | In an environment namespace |
| `domain-claim` | `networking.internal.knative.dev/v1alpha1` `ClusterDomainClaim` `<host>` | Public, with a known host. Created once; never updated or deleted |
| `domain-mapping` | `serving.knative.dev/v1beta1` `DomainMapping` `<host>` | Public, with a known host |
| `route` | `gateway.networking.k8s.io/v1` `HTTPRoute` `<name>` on `adhar-system/adhar-gateway` | Public, with a known host |
| `route-grant` | `gateway.networking.k8s.io/v1beta1` `ReferenceGrant` `function-<namespace>-<name>` in `knative-serving` | Public, with a known host |
| `trigger-<name>` | `PingSource`, `Trigger` or Dapr `Subscription` | Per trigger |
| `broker-<broker>` | `eventing.knative.dev/v1` `Broker` | Per Broker a `cloudevent` trigger names. Created once; never updated or deleted |

The Knative Service carries:

- **Labels:** `app.kubernetes.io/name`, `platform.adhar.io/function`, `platform.adhar.io/runtime`, `adhar.io/organisation`, `adhar.io/team`, `adhar.io/environment`, `adhar.io/application`, `adhar.io/plane: workload`, `adhar.io/project` (when set), and `networking.knative.dev/visibility: cluster-local`.
- **Revision template annotations:** `autoscaling.knative.dev/min-scale`, `max-scale` and `target`.
- **With Dapr on:** `dapr.io/enabled`, `app-id`, `app-port`, `config`, metrics on port 9095 (the queue-proxy uses 9090), and JSON logs.

The only container is `user-container`. It sets no CPU or memory, so the namespace's LimitRange applies.

## Validation

The API server rejects the object when:

- `minScale` is greater than `maxScale`
- `port` is one of Knative's reserved ports
- a `cron` trigger has no `schedule`, or a `topic` trigger has no `topic`
- a value is outside its allowed list or range

The platform accepts the object but cannot build it, and reports a reconcile error, when:

- the name is not a DNS-1035 label (lowercase letters, digits and dashes, starting with a letter) of 63 characters or fewer. The name becomes the Knative Service's name
- `image` is empty
- `hostname` is not a valid DNS name
- two triggers have the same name
- `env` sets `PORT` or a `K_*` variable that Knative owns

## adhar function

`adhar function` (aliases `fn`, `functions`) creates and inspects Function objects directly. It runs an image you already have. It does not create a repository, a build or a promotion. For a function delivered through dev, test and prod, create it from a template in the Console instead.

**The YAML way does the same, and more.** A `Function` file applied with `kubectl apply -f function.yaml` gives the same result as `adhar function create`, and lets you set every field. Use the CLI for a quick try.

| Command | What it does | Notes |
|---|---|---|
| `create <name>` | Creates a Function | Fails if one with that name exists |
| `list` (alias `ls`) | Shows `NAME`, `READY`, `RUNTIME`, `SCALE`, `URL`, `AGE` | `-o json`, `-o yaml` |
| `status <name>` | Shows namespace, readiness, runtime, image, scale, URL and every condition | |
| `delete <name>` (alias `rm`) | Deletes the Function | A delivered function comes back, because Argo CD re-applies it from Git. Delete its Application instead |

Flags for `create`:

| Flag | Default | Field |
|---|---|---|
| `--image` | — (required) | `image` |
| `--runtime` | `node20` | `runtime`. The CLI accepts only `node20`, `python312`, `go122` and `custom` |
| `--trigger` | `http` | `trigger` |
| `--event-source` | `""` | `eventSource` |
| `--port` | `8080` | `port` |
| `--min-scale` | `0` | `minScale` |
| `--max-scale` | `20` | `maxScale` |
| `--target-concurrency` | `100` | `targetConcurrency` |
| `--timeout` | `30` | `timeoutSeconds`. The API refuses values over 600 |

Flags for every command are `-n/--namespace` (default `adhar-system`) and `-o/--output` (`table`, `json`, `yaml`).

> **Warning:** Pass `-n dev`, or another environment namespace. The default, `adhar-system`, is not an environment namespace, so the function falls back to the placement defaults and gets no NetworkPolicy.

This creates, lists, inspects and deletes a function in `dev`:

```bash
adhar function create echo -n dev \
  --image harbor-core.adhar-system.svc.cluster.local/library/echo@sha256:… \
  --runtime node20 --min-scale 0 --max-scale 5 --timeout 60
adhar fn list -n dev
adhar fn status echo -n dev
adhar fn delete echo -n dev
```

- **Fields with no flag** (`triggers`, `visibility`, `hostname`, `env`, `dapr`, `containerConcurrency`, `imagePullSecrets`, `labels`): write the YAML and apply it with `kubectl apply -f`.
- **If a Function created with the CLI never builds:** the CLI asks for the composition labelled `provider: $ADHAR_PROVIDER` (default `local`). The only Function composition is labelled `provider: local`, so with `ADHAR_PROVIDER` set to a cloud such as `aws`, the request matches nothing. Unset `ADHAR_PROVIDER`, or apply the Function as YAML without a composition selector so the default composition is used.

## Permissions

| To | You need |
|---|---|
| Create, edit or delete `Function` objects | `functions.platform.adhar.io`, granted by the ClusterRole `adhar-platform-function-edit` to the OIDC group `platform-developer`. It is not part of the built-in `edit` role |
| Create a function from a template in the Console | `create applications.console.adhar.io` |
| Call a function from the Console | `get functions.platform.adhar.io` on it |
| Stream its logs in the Console | `get pods/log` in its namespace |
| Delete a delivered function (its Application) in the Console | `delete applications.console.adhar.io` |

## Next steps

- **[Functions](/docs/core-concepts/functions)** — how these fields fit together
- **[Deploy a Function](/docs/guides/deploy-a-function)** — the fields in use, step by step
- **[CLI Reference](/docs/reference/cli)** — every other `adhar` command
- **[Control Plane](/docs/core-concepts/control-plane)** — XRDs, compositions and how claims are reconciled
