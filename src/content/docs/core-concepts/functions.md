---
title: "Functions"
section: "Core Concepts"
order: 5
path: "/docs/core-concepts/functions"
---

# Functions

A **Function** is a small program that answers HTTP requests. You give the platform a container image with your handler inside. The platform runs it, gives it an HTTPS address, and starts more copies when traffic grows.

When nobody calls it, the platform stops every copy, so an idle function costs nothing. The next request, schedule tick or event starts it again. This is called **scale to zero**. Functions suit webhooks, scheduled tasks and event handlers.

To build one step by step, follow [Deploy a Function](/docs/guides/deploy-a-function). Every field is in the [Function API reference](/docs/reference/function-api).

## A first Function

This file runs a Go handler. It answers HTTP, and it is also called every night at 03:00:

```yaml
apiVersion: platform.adhar.io/v1alpha1   # Adhar's own API
kind: Function
metadata:
  name: hello                            # also the first part of its URL
  namespace: dev                         # the environment it runs in
spec:
  parameters:
    runtime: go125                       # what the image was built for
    image: harbor-core.adhar-system.svc.cluster.local/library/hello:latest
    port: 8080                           # your server listens here
    visibility: public                   # give it a public HTTPS URL
    minScale: 0                          # run no copies while idle
    maxScale: 10                         # never run more than 10 copies
    timeoutSeconds: 30                   # one request may take at most 30 seconds
    triggers:
      - type: cron                       # also call it on a schedule
        schedule: "0 3 * * *"            # every day at 03:00 (UTC)
```

What each part means:

- **`namespace: dev`.** A **namespace** is like a folder in the cluster. Each environment of a project (dev, test, prod) has its own folder. The namespace decides where the function runs.
- **`runtime` and `image`.** These are the only required fields. The image is what runs. `runtime` records what the image was built for; Java runtimes also get JVM memory settings.
- **`port`.** Your server must listen on this port. The platform passes it to your process as `$PORT`.
- **`visibility: public`.** The function answers at `https://hello.dev.<platform domain>`. With `cluster`, only workloads inside the cluster can call it.
- **`minScale` and `maxScale`.** The fewest and the most copies to run. Each copy is a **pod**: one running instance of your container.
- **`timeoutSeconds`.** How long one request may run. The most you can set is 600.
- **`triggers`.** Extra ways to call the function. HTTP always works, with or without triggers.

You rarely write this file from scratch. A template creates it for you as `deploy/base/function.yaml`. Commit a change to it, and the platform builds, checks and promotes it, and Argo CD applies it to each environment. See [Delivery](#delivery).

> **Check:** `kubectl -n dev get functions.platform.adhar.io hello` shows the function's URL and the Revision that is serving.

## At a glance

| | |
|---|---|
| **The resource** | `Function` in `platform.adhar.io/v1alpha1`. It is a Crossplane composite resource, built by the composition `function-local-knative` |
| **What runs it** | Knative Serving and Eventing, from the `knative` package. Kourier is Knative's in-cluster entry point, behind the platform Gateway. Dapr handles topic triggers |
| **Templates** | Go, Node.js, Python, Java and Deno. Each is a tested, runnable repository with an OpenAPI contract |
| **Called by** | HTTP, always. Also schedules (`cron`), CloudEvents (`cloudevent`) and pub/sub topics (`topic`) |
| **Scaling** | From `minScale` (default `0`) to `maxScale`, aiming at 100 requests in progress per pod |
| **Request timeout** | `timeoutSeconds`: default `30`, maximum `600` |
| **URL** | `https://<name>.<environment>.<platform domain>`, or in-cluster only with `visibility: cluster` |
| **Delivery** | An `Application` of type `function`. `app-ci` builds and signs it, Kargo promotes it dev → test → prod, and Argo CD applies it |
| **Where you manage it** | Console → **Develop → Functions**; `kubectl get functions.platform.adhar.io`; `adhar function` |
| **Profiles** | On in `production`. Off in `local`; see [Enable the engine](#enable-the-engine) |

## When to use a Function

A Function and a service both run your container from Git, through the same build and promotion steps. The difference is what the platform expects from your traffic.

| Choose a **Function** when | Choose a **service** ([Your First Service](/docs/getting-started/first-service)) when |
|---|---|
| Traffic comes in bursts, rarely, or from events: webhooks, scheduled jobs, queue consumers | Traffic is steady, or every request must be answered instantly |
| Each request finishes within `timeoutSeconds` (at most 600) | Requests stream, hold connections open or run longer |
| The handler keeps nothing in memory; data lives in a database, cache or bucket | The workload keeps state in memory or needs a persistent volume |
| A slower first request after a quiet spell is fine | You cannot accept that delay (or set `minScale: 1`; see [Cold starts](#cold-starts)) |
| The default size (100m CPU and 128Mi requested; 500m and 512Mi at most) is enough | You need to choose CPU and memory, mount volumes or use a specific service account |

**Idle functions cost nothing.** A function at zero runs no pods. Knative's **activator**, one shared component for all functions, waits for the next request.

## How it works

You declare a `Function`. The platform turns it into the Kubernetes objects that run it. The recipe that does this is a Crossplane **composition**, `function-local-knative`. **Knative**, an open-source engine for request-driven containers, then runs the result:

```diagram
fn-model
```

The composition creates these objects:

| Object | What it is for | When |
|---|---|---|
| Knative `Service` `<name>` | Runs the function. It is always `cluster-local`: Knative itself publishes nothing outside the cluster | Always |
| `NetworkPolicy` `<name>-from-knative` | Lets Knative's activator and event sources reach your pods. Environment namespaces block all other incoming traffic by default | In an environment namespace |
| `ClusterDomainClaim`, `DomainMapping`, `HTTPRoute`, `ReferenceGrant` | Publish the function on the platform Gateway at its hostname | With `visibility: public`, once the platform domain is known |
| `PingSource`, `Trigger` and `Broker`, or Dapr `Subscription` | One event source per trigger | Per trigger |

Every change to the image or settings creates a new **Revision**: a frozen copy of that version. Knative sends traffic to a new Revision only once it is Ready. Until then, the previous one keeps answering.

The platform writes the result back onto the Function:

- `status.url`, `status.readyRevision` and `status.triggers` show what is serving.
- The conditions `ServiceReady`, `EdgeReady`, `TriggersReady` and `Placement` say why something is not working. The [reference](/docs/reference/function-api#conditions) lists every reason.

> **Two kinds of "function".** Crossplane also has *composition functions* (`pkg.crossplane.io/v1` `Function`, such as `function-go-templating`). The control plane uses them to build compositions, and they have nothing to do with this page. Plain `kubectl get functions` is ambiguous on a platform cluster, so always type `kubectl get functions.platform.adhar.io`.

## Where a function runs

**The namespace decides where a function runs, not its parameters.** A Project creates one namespace per environment. Each namespace has labels for its organisation, team, project and environment. A Function in that namespace takes those four values from the labels, and they win over anything in `spec.parameters`. The `Placement` condition tells you when a parameter disagreed and was ignored.

That is why one `deploy/base/function.yaml` serves every environment: each overlay puts it in a different namespace. For the default project `adhar`, those namespaces are `dev`, `test` and `prod`.

A Function outside an environment namespace also runs. It then uses the `organisation`, `team`, `project` and `environment` parameters, which default to `adhar`, `platform`, no project and `dev`. It gets no NetworkPolicy, because only environment namespaces block incoming traffic by default.

## How a request reaches your code

```diagram
fn-request-path
```

1. The platform **Gateway** (`adhar-system/adhar-gateway`) handles HTTPS for `<name>.<environment>.<platform domain>`. It already has a certificate for that name.
2. The function's **HTTPRoute** passes the request to **Kourier**, Knative's entry point, which listens only inside the cluster. The route allows `timeoutSeconds` plus 15 seconds, so Knative, not the Gateway, decides when a request has taken too long.
3. Kourier looks up the **DomainMapping** for the hostname and finds the function's Knative Service.
4. If the function is **at zero**, the **activator** holds the request, asks for a pod, and forwards the request once the pod is ready.
5. The **queue-proxy**, a small helper container in each pod, counts the request for the autoscaler, enforces the timeout and any concurrency limit, and hands the request to your process on `$PORT`.

### URLs and visibility

| `visibility` | URL (`status.url`) | Who can reach it |
|---|---|---|
| `public` (default) | `https://<name>.<environment>.<platform domain>` | Anything that can reach the platform Gateway |
| `cluster` | `http://<name>.<namespace>.svc.cluster.local` | Only things inside the cluster, including the function's event sources |

- **On a local platform**, the public URL includes the Gateway's port: `https://<name>.dev.adhar.localtest.me:8443`.
- **When the domain already starts with the environment name**, the host becomes `<name>-<environment>.<domain>`, so the environment does not appear twice.
- **Custom hostnames.** Set `spec.parameters.hostname`, such as `api.example.org`. You also need DNS that points at the Gateway, and a certificate the Gateway serves for that name.
- **A hostname belongs to one namespace.** The first namespace to claim a host keeps it. The platform creates the `ClusterDomainClaim` but never updates or deletes it. A Function in another namespace that asks for the same host gets `EdgeReady=False` with reason `HostClaimed`, and is reachable only inside the cluster.

## The handler contract

The platform does not wrap your code in a framework. Any HTTP server works if it follows these rules:

1. **Listen on `$PORT`.** It comes from `spec.parameters.port` (default 8080). Ports 8008, 8012, 8013, 8022, 9090 and 9091 are taken by Knative's queue-proxy.
2. **Answer `GET /healthz`** once the process is ready to serve.
3. **Treat every other request as a call.** Events arrive as `POST` requests to the trigger's `path` (default `/`).
4. **Finish each request within `timeoutSeconds`.**
5. **Exit cleanly on `SIGTERM`.** Knative sends this signal before it removes a pod. Finish the requests in progress, then exit. The templates allow 25 seconds.
6. **Keep nothing between requests.** Any pod can serve any request, and pods disappear when the function scales down.

The platform sets these environment variables. Your own `spec.parameters.env` entries are applied after them, so yours win:

| Variable | Value |
|---|---|
| `FUNCTION_NAME`, `APP_ID` | The Function's name |
| `FUNCTION_RUNTIME` | `spec.parameters.runtime` |
| `FUNCTION_TRIGGER` | The trigger types, comma-separated (for example `cron,cloudevent`), or `http` when there are none |
| `ADHAR_ENVIRONMENT` | `dev`, `test` or `prod` |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | `http://alloy.adhar-system.svc.cluster.local:4318` |
| `OTEL_SERVICE_NAME` | The Function's name |
| `OTEL_RESOURCE_ATTRIBUTES` | `deployment.environment.name=<env>,deployment.environment=<env>,service.namespace=<namespace>` |
| `PORT`, `K_SERVICE`, `K_REVISION`, `K_CONFIGURATION` | Set by Knative. `env` may not change them |
| `BPL_JVM_THREAD_COUNT`, `JAVA_TOOL_OPTIONS` | Java runtimes only: `50` and `-XX:ReservedCodeCacheSize=64M`, so the JVM fits the default 512Mi limit |

### Receiving events

A **CloudEvent** is a standard envelope for an event: a few named attributes (type, source, id) plus the data. A `cron` or `cloudevent` trigger sends it in *binary* mode: the attributes arrive as `ce-` headers, and the data is the request body:

```http
POST / HTTP/1.1
ce-specversion: 1.0
ce-type: com.acme.order.created
ce-source: shop
ce-id: 6f0c2b5e-…
content-type: application/json

{"order": 1042}
```

A `topic` trigger delivers through Dapr, in *structured* mode: the body is `application/cloudevents+json`, and your message is its `data` field.

Return a 2xx status to say "handled". What happens after a failure depends on the trigger; see [Triggers](#triggers).

## Templates

Each template creates a complete repository that runs and passes its tests straight away:

| Template | Language | Handler | `runtime` | Run and test locally |
|---|---|---|---|---|
| `function-go-service` | Go 1.26 (`go125` is the newest Go value `runtime` accepts), standard library only | `handler.go`, `main.go` | `go125` | `go run .` · `go test ./...` |
| `function-nodejs-service` | Node.js 24, no dependencies | `index.js` (`node:http`) | `node24` | `npm start` · `npm test` |
| `function-python-service` | Python 3.13, Flask, served by gunicorn | `app.py` | `python313` | `flask --app app run --port 8080` · `python -m pytest` |
| `function-java-service` | Java 25, JDK `HttpServer` on virtual threads | `src/main/java/io/adhar/function/App.java` | `java25` | `mvn -q package && java -jar target/<name>-0.1.0.jar` · `mvn verify` |
| `function-deno-service` | TypeScript written for Deno (`Deno.serve`) | `src/main.ts` | `node24` | The builder has no Deno buildpack, so the image runs the source on Node.js 24 |

Every template has the same layout. The Go one:

```text
<name>/
├── handler.go, main.go, handler_test.go   # the function and its tests
├── project.toml                           # buildpack builder and runtime version
├── api/openapi.yaml                       # the HTTP contract, published to the catalog as <name>-api
├── deploy/
│   ├── base/
│   │   ├── function.yaml                  # the Function: one definition for every environment
│   │   ├── kustomization.yaml
│   │   └── kustomizeconfig.yaml           # tells kustomize where a Function keeps its image
│   └── envs/
│       ├── dev/kustomization.yaml         # namespace, environment and image pin, per environment
│       ├── test/kustomization.yaml
│       └── prod/kustomization.yaml
├── catalog-info.yaml                      # Component (type: function) and API entities
├── docs/                                  # index, architecture, operations (TechDocs)
└── README.md
```

The Create form asks for three groups of values, besides the repository:

- **Function:** name, description and owner.
- **Runtime:** trigger, event source, visibility, timeout, and the fewest and most instances. These go into `deploy/base/function.yaml`, where you can change them later.
- **Operations:** lifecycle, tier, documentation URL, runbook URL, on-call, and availability SLO. These go into `catalog-info.yaml`, so the function has a scorecard score from day one.

## Triggers

**Every function answers HTTP.** Triggers add more ways to call it:

```diagram
fn-triggers
```

List them under `triggers`. One function can have up to 16:

```yaml
spec:
  parameters:
    triggers:
      - type: cron                     # on a timer
        name: nightly
        schedule: "0 3 * * *"          # crontab syntax
        timezone: Europe/Berlin        # default UTC
        data: '{"sweep": true}'        # sent with every tick
      - type: cloudevent               # on matching CloudEvents
        filter:
          type: com.acme.media.uploaded
          source: media
        path: /events                  # where the event is POSTed
      - type: topic                    # on messages from a pub/sub topic
        topic: media.resized
        deadLetterTopic: media.dead    # where failed messages go
```

| Type | Built as | What it delivers | If delivery fails |
|---|---|---|---|
| `cron` | Knative `PingSource` | A CloudEvent on each tick of `schedule`, in `timezone`. Each tick carries `data` | Not retried. The next tick runs as planned |
| `cloudevent` | Knative `Trigger` on a `Broker` in the namespace (`default` unless you name one) | Every event whose attributes exactly match `filter` | Not retried. The Broker keeps events in memory, so an event in flight is lost if it restarts |
| `topic` | Dapr `Subscription` | Every message on `topic` of the pub/sub component (`pubsub` unless you name one) | Retried with growing waits, up to 15 seconds apart and 10 times, then sent to `deadLetterTopic` if set |
| `bucket` | Nothing | Accepted but **not implemented**. `TriggersReady` reports `Unsupported`, and the function is served over HTTP only | — |

- **Topic triggers keep one pod running.** **Dapr** delivers topic messages through a helper container in the function's own pod, and a function at zero has no pod. So a topic trigger raises `minScale` to 1.
- **Every environment namespace has a Dapr `pubsub` component.** It uses Kafka when the `kafka-operator` package runs, and Redis streams otherwise.
- **Make handlers safe to repeat.** A topic message can arrive twice. Use the CloudEvent `id` to spot one you have already handled.
- **The older shorthand still works.** One `trigger` plus `eventSource` does the same for a single trigger. `triggers` wins when both are set. See the [reference](/docs/reference/function-api#the-one-trigger-shorthand).

## Scaling

Knative's autoscaler adds and removes pods for each Revision, based on how many requests are in progress:

```diagram
nsv-function-scaling
```

| Parameter | Default | What it does |
|---|---|---|
| `minScale` | `0` | Pods kept while idle. `0` means scale to zero. A `topic` trigger raises it to 1 |
| `maxScale` | `20` (templates set `10`) | The most pods allowed. It caps both cost and the load the function can put on the systems it calls |
| `targetConcurrency` | `100` | The **soft** target of requests in progress per pod. The autoscaler adds pods to stay near it |
| `containerConcurrency` | `0` (no limit) | The **hard** limit per pod. Extra requests wait in the queue-proxy. Set it only if your handler cannot serve requests in parallel |
| `timeoutSeconds` | `30` | The longest one request may run, at most 600. Knative ends the request after that |

- **When pods go away.** The platform keeps Knative's own autoscaler defaults. With `minScale: 0`, the last pod is removed after 60 seconds without traffic, plus a 30-second grace period.
- **Choosing `maxScale`.** It is a safety limit as much as a capacity setting. A function that writes to a database can open `maxScale` × (connections per pod) connections at peak. Size it to what the systems the function calls can take.
- **CPU and memory.** A Function has no resource fields. In an environment namespace, each container gets a request of 100m CPU and 128Mi, and a limit of 500m and 512Mi, from the namespace's LimitRange. So `maxScale` × 500m must fit in the namespace's quota. Java runtimes get JVM settings that leave at least 256M of heap within 512Mi.

### Cold starts

The first request after a quiet spell waits for a **cold start**: a pod is placed on a node, the image is downloaded if the node does not have it, and your process starts. Meanwhile, the activator holds the request; it is not dropped. Go and Node.js functions whose image is already on the node start fastest. A Java function whose image must be downloaded starts slowest.

| Lever | Effect |
|---|---|
| `minScale: 1` | Keeps one pod warm. Use it for user-facing paths with tight latency targets. It costs one pod that never goes away |
| A small image that starts fast | Go and Node.js start fastest. Do no heavy work at start-up |
| A high enough `maxScale` | Stops a burst from queueing behind too few pods |

## Delivery

A function reaches production the same way as every other application. The Console's Create flow registers it as an **`Application` of type `function`**. That gives it a build pipeline, a Kargo Warehouse, and one Argo CD Application per environment of its project. **Kargo** moves a build from one environment to the next; **Argo CD** makes each environment match what is in Git.

```diagram
fn-delivery
```

1. **Build.** Every push to `main` runs `app-ci`. It builds the image with Cloud Native Buildpacks and runs the tests, gitleaks, Trivy and an SBOM step. It signs the image with cosign and pushes `library/<name>:<sha>` to Harbor. Kargo records the signed build as **Freight**.
2. **Promote to dev.** Kargo writes the image **digest** (its exact fingerprint) into `deploy/envs/dev`, renders that overlay, and commits it to the branch `stage/dev`. Argo CD applies `stage/dev` to the `dev` namespace.
3. **Check.** Kargo checks the function against what Knative reports:
   - Argo CD's health for the Function is not Degraded
   - its Revision pods are ready
   - nothing restarts
   - the activator's 5xx error rate stays under the threshold
4. **Promote to test.** A build that passed in dev moves to test by itself and is checked again.
5. **Promote to prod.** Prod takes only a build that passed in test, and only through a **Release**, which someone approves by hand. See [Promote Across Environments](/docs/guides/promote-across-environments#step-4--promote-to-prod-with-a-release).

- **The same digest runs everywhere.** Nothing is rebuilt between environments. What you checked in test is exactly what reaches prod.
- **Settings changes travel with promotions.** Argo CD applies `stage/<env>`, not `main`. A change to `deploy/base` or `deploy/envs/prod` reaches prod with the next promotion into prod. Dev needs no extra step, because the same push also builds and promotes a new image.
- **Missing overlays are reported.** If an environment's overlay is missing, the Application's `Overlays` condition says `OverlayMissing` and names it.

## In the Console

**Develop → Functions** lists every function, one row per function and one column per environment. Tiles count Ready, Deploying, Failing and Scaled to zero. Open a function to see these tabs:

| Tab | What it shows or does |
|---|---|
| **Overview** | URL, runtime, triggers, scale, concurrency, timeout, image digest, ready revision, ownership, and conditions |
| **Revisions & traffic** | Every Revision with its image, and which one receives the traffic |
| **Scale** | Pods running now, pods the autoscaler wants, limits and target |
| **Pods & logs** | Pod list and a live log stream from `user-container` |
| **Metrics** | Requests, 5xx errors, p95 latency, CPU and memory over 1, 6 or 24 hours |
| **Events**, **Builds**, **Delivery** | Kubernetes events, `app-ci` runs, and what each environment runs and how it was checked |
| **Invoke** | Send the function a request and see the answer (see below) |
| **Configuration** | Parameters and environment variables. **Change scale, timeout or env…** opens a pull request against `deploy/envs/<env>` |
| **Delete** | Deletes the owning Application, and the repository too if you tick the box |

- **Invoke.** The Console server sends the request, as you, to the function's own URL; it never comes from your browser. The body can be up to 64 KiB, the answer is cut at 256 KiB, and the call stops after 15 seconds. Only the function's own hosts are allowed. Every call is audited as `function.invoke`.
- **Edits go through Git.** Argo CD puts back anything changed by hand on the live Function. So the Configuration tab writes a patch file, `deploy/envs/<env>/function-<name>.patch.yaml`, and opens a pull request. Nothing changes until the pull request merges and the next promotion carries it.
- **Other views.** **Deliver → Functions** opens the same page on the Delivery tab. **Adhar Resources → Functions** lists the raw `Function` objects.

## Security

- **HTTPS ends at the Gateway.** Kourier listens only inside the cluster, and every Knative Service is `cluster-local`. The HTTPRoute is the only public way in, and `visibility: cluster` removes it.
- **Function URLs have no login.** Platform UIs sit behind Keycloak single sign-on, but a public function answers anyone who can reach the Gateway. Check callers in your handler, for example with a bearer token or a webhook signature. For internal-only functions, use `visibility: cluster`.
- **Network isolation.** Environment namespaces block incoming traffic by default. A function's NetworkPolicy lets in only Knative's own namespaces, for the activator and event delivery.
- **Signed images only.** Kyverno's `verify-supply-chain-images` policy rejects unsigned `library/*` images from Harbor in every profile. `app-ci` signs every build, and Kargo deploys it by digest.
- **No secrets in `env`.** Values in `spec.parameters.env` sit in Git as plain text, and the Console warns you. With Dapr on (`dapr.enabled: true`), read secrets through the namespace's Dapr `secretstore` component.
- **Who can change functions.** The ClusterRole `adhar-platform-function-edit` gives full rights on `functions.platform.adhar.io`, and is bound to the OIDC group `platform-developer`. Creating a function in the Console needs `create applications.console.adhar.io`.
- **Service account.** A function runs as its namespace's `default` service account. Give that account no permissions.

## Observability

- **Logs.** Write JSON to stdout, as the templates do. Read logs in the Console's Pods & logs tab, or with `kubectl -n <namespace> logs -l serving.knative.dev/service=<name> -c user-container`. In the production profile, Alloy sends them to Loki.
- **Metrics.** The platform collects metrics from Knative's activator, autoscaler and controller, so request counts and 5xx rates exist for every function. Kargo's checks use them. Per-pod request metrics come from each pod's queue-proxy and need a PodMonitor; the Metrics tab says when they are missing.
- **Dashboards.** Each function gets the Grafana dashboard `app-<name>`, matched to its Revision pods. The catalog links to it.
- **Traces.** The OpenTelemetry variables already point at Alloy. Add the OpenTelemetry SDK for your language, and traces flow with no further set-up.
- **Argo CD health.** A Function is Degraded when it fails to reconcile, when `ServiceReady` is False, or when its hostname is claimed elsewhere. It is Healthy once it is Ready.

## Enable the engine

This section is for platform engineers. Functions need these packages:

| Package | Why | `local` | `production` |
|---|---|---|---|
| `knative` | Knative Operator, Serving and Eventing | off | on |
| `dapr` | `topic` triggers and the optional Dapr sidecar | off | on |
| `kafka-operator` | Kafka behind Dapr pub/sub. Without it, Redis streams are used | off | on |
| `kargo`, `cert-manager`, `argo-rollout` | Promotion across environments | on | on |
| `tekton`, `adhar-supply-chain`, `harbor` | `app-ci` and the image registry | on | on |

On a laptop, turn the engine on with the CLI. `adhar stack enable` edits the stack files, and `adhar upgrade` applies them. This needs an editable copy of the stack; see [Customization](/docs/operations/customization).

```bash
adhar stack enable knative dapr
adhar upgrade
```

> **Check:** `kubectl -n knative-serving get knativeserving knative-serving` shows READY `True`, and `kubectl get xrd functions.platform.adhar.io` shows ESTABLISHED `True`.

The `knative` package is marked `localSafe: false` because it is large. Run it on a Kind node with room to spare.

How the package is laid out:

- **Where it runs.** The operator runs in `adhar-system`. Serving and Eventing run in their own namespaces, `knative-serving` and `knative-eventing`. This is an exception to the shared-namespace rule.
- **No clash with Tekton.** Both ship ConfigMaps named `config-logging` and `config-observability`. Knative's own namespaces keep them apart.
- **Ingress.** Kourier is a ClusterIP service, reached only through the platform Gateway.
- **Domain and DNS.** Knative's domain is set to the platform host when the stack is seeded. Domain claims are created automatically.
- **Eventing.** It installs the in-memory Broker, PingSource, ApiServerSource, ContainerSource and SinkBinding. KafkaSource and the Kafka-backed Broker are not installed; topics go through Dapr instead.

## Limits

| Not provided | What to do instead |
|---|---|
| `bucket` triggers | Publish an event from whatever writes the object, and use a `cloudevent` or `topic` trigger |
| Saved or retried delivery for `cron` and `cloudevent` | Use a `topic` trigger when an event must not be lost |
| CPU, memory, volumes or a service account per function | Use a service template |
| Secret references in `env` | Dapr's `secretstore`, or a service template |
| Login on function URLs | Check tokens in the handler, or use `visibility: cluster` |
| Autoscaler class, metric or window per function | Knative's defaults apply |
| Splitting traffic between Revisions | Knative sends all traffic to the latest Ready Revision. Roll back through Git |
| The test-tier resilience gate | Functions are checked by their health, readiness, restart and error-rate checks |

## Next steps

- **[Deploy a Function](/docs/guides/deploy-a-function)** — create, call, scale, trigger and promote a function, step by step
- **[Function API reference](/docs/reference/function-api)** — every field, condition, created object and `adhar function` flag
- **[Your First Service](/docs/getting-started/first-service)** — when a long-running service fits better
- **[Batch Jobs](/docs/core-concepts/batch)** — when the work is a long-running Spring Batch job
