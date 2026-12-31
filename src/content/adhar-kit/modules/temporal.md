---
title: "Temporal"
section: "Modules"
order: 27
path: "/adhar-kit/modules/temporal"
---

# Temporal

`adhar-kit-temporal` connects a Spring Boot service to the Temporal server that the Adhar platform runs. [Temporal](https://temporal.io) is an engine for **durable workflows**: code that keeps its place through crashes, restarts and long waits, because every step it takes is recorded. The module reads the connection the platform hands the pod, verifies the server over TLS, sends a Keycloak token on every call, and shuts workers down cleanly.

A few terms first:

- A **workflow** is the long-running code. An **activity** is one step of it that does real work, such as calling another system.
- A **worker** is your service when it runs workflow and activity code. It polls a **task queue**, a named queue on the Temporal server, for work to do.
- A **client** only starts, signals and queries workflows. It runs none itself.
- The **history** is Temporal's record of everything a run did. **Replay** means running the workflow code again over that history to rebuild its state. This is how a run continues on another pod, or on a new version of your code.

Why use the module instead of Temporal's Spring Boot starter alone? On the platform a service must use TLS, must authenticate as itself, and must never connect in an unsafe way. The kit does that part. Everything else is still Temporal's own `temporal-spring-boot-starter`: workers, `@WorkflowImpl` and `@ActivityImpl` discovery, the `WorkflowClient`, metrics and tracing. The kit configures the starter and does not replace it.

> **Status:** `status:complete` — the platform's connection, TLS and Keycloak tokens, the start-up checks, search attributes, clean shutdown, readiness, metric tags, the opt-in Jackson 3 converter and `AdharDurableWorkflows`. An environment variable for worker versioning is `status:planned`: see [Limits](#limits).

## At a glance

| | |
|---|---|
| **Artifact** | `com.adhar.kit:adhar-kit-temporal` |
| **Facade** | None, and no `adhar.kit.modules` gate. You inject Temporal's `WorkflowClient` and the kit's `AdharDurableWorkflows` |
| **In the starter** | No. The module brings gRPC and the Temporal SDK with it, so a service that needs the module adds it explicitly |
| **Active when** | The module is on the classpath. `adhar.temporal.enabled: false` turns all of it off |
| **Brings** | `io.temporal:temporal-spring-boot-starter`. `adhar-kit-bom` imports `temporal-bom` 1.41.1 for the version |
| **Configuration** | `adhar.temporal.*` for the kit, `spring.temporal.*` for Temporal's starter |
| **Frameworks** | Spring Boot |
| **Templates** | **Temporal Workflow Worker** (`springboot-temporal-worker`). `springboot-web-service` adds a client with its `withTemporal` option |
| **Platform side** | [Workflows](/docs/core-concepts/workflows) (the `DurableWorker`) and the [Workflow API](/docs/reference/workflow-api) |

## Add it

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-temporal</artifactId>
    <version>0.1.0</version>
</dependency>
```

With `adhar-kit-bom` imported, leave out the version. The module does not depend on any other kit module, so it also works without `adhar-kit-starter`.

Then tell the service where to find Temporal when it runs on your laptop. On the platform the same keys come from the environment:

```properties
spring.temporal.connection.target=${ADHAR_TEMPORAL_ADDRESS:localhost:7233}
spring.temporal.namespace=${ADHAR_TEMPORAL_NAMESPACE:default}
adhar.temporal.task-queue=${ADHAR_TEMPORAL_TASK_QUEUE:my-service}
spring.temporal.workers-auto-discovery.packages=com.example.myservice
```

The last line is the starter's: it registers every `@WorkflowImpl` and `@ActivityImpl` class in that package. Workflow and activity code is written exactly as Temporal's Java SDK documents it. The kit changes nothing there.

> **Check:** start a local Temporal development server, then the service. The log shows one warning, `Temporal: plaintext and unauthenticated - local development only`. That is expected on a laptop and never appears on the platform.

## How it works

On the platform you declare a `DurableWorker` beside your application. From it the platform creates a ConfigMap named `<name>-temporal`, and your Deployment loads it as environment variables. The module does the rest:

1. **Before the application starts**, it maps each `ADHAR_TEMPORAL_*` variable onto a property. The mapped values have the lowest precedence, so anything you set yourself wins.
2. **At start-up**, it checks the connection and [refuses an unsafe one](#connections-the-kit-refuses).
3. **On every call**, it verifies the server against the platform's CA and adds the service's Keycloak token.
4. **While running**, it reports readiness and tags Temporal's meters.
5. **On shutdown**, it stops polling first, then lets running tasks finish.

| Variable | Property |
|---|---|
| `ADHAR_TEMPORAL_ADDRESS` | `spring.temporal.connection.target` |
| `ADHAR_TEMPORAL_NAMESPACE` | `spring.temporal.namespace` |
| `ADHAR_TEMPORAL_TASK_QUEUE` | `adhar.temporal.task-queue`. Also `spring.temporal.workers[0].task-queue`, for a worker that sets neither `spring.temporal.workers` nor `spring.temporal.workers-auto-discovery` itself |
| `ADHAR_TEMPORAL_MODE` | `adhar.temporal.mode` (`worker` or `client`). `client` also sets `spring.temporal.start-workers=false` |
| `ADHAR_TEMPORAL_TLS` | `adhar.temporal.tls.enabled` and `spring.temporal.connection.enable-https` |
| `ADHAR_TEMPORAL_TLS_SERVER_NAME` | `adhar.temporal.tls.server-name` |
| `ADHAR_TEMPORAL_CA_FILE` | `adhar.temporal.tls.ca-file` |
| `ADHAR_TEMPORAL_OIDC_ISSUER` | `adhar.temporal.oidc.issuer` |
| `ADHAR_TEMPORAL_OIDC_TOKEN_URL` | `adhar.temporal.oidc.token-url` |
| `ADHAR_TEMPORAL_OIDC_CLIENT_ID` | `adhar.temporal.oidc.client-id` |
| `ADHAR_TEMPORAL_OIDC_CLIENT_SECRET_FILE` | `adhar.temporal.oidc.client-secret-file` |
| `ADHAR_TEMPORAL_OIDC_CLIENT_ASSERTION_FILE` | `adhar.temporal.oidc.client-assertion-file` |

On a laptop none of these variables exist, so your own defaults apply and the service talks to a local development server in plain text.

> **Note:** The module always sets `spring.temporal.connection.enable-https` itself: `true` when TLS is on, `false` otherwise. Left unset, Temporal's starter turns HTTPS on as soon as it sees a token. Do not set this key yourself; use `adhar.temporal.tls.enabled`.

## Worker or client

`adhar.temporal.mode` says what the service is:

| Mode | The service | Needs a task queue | Ready when |
|---|---|---|---|
| `worker` (default) | Polls its task queue and runs workflows and activities | Yes | Temporal answers and the workers are polling |
| `client` | Only starts, signals and queries workflows through `WorkflowClient` | No | Temporal answers |

A client still needs a `DurableWorker`, with `mode: client`, because that object is what gives the service its Temporal credential.

## Connections the kit refuses

The service fails at start-up, with one message that names every problem, when its settings would connect in a way the platform never should:

| Refused | Why |
|---|---|
| A worker with no task queue | It would have nothing to poll |
| A Temporal namespace that ends in `.adhar` | Those namespaces belong to the platform. A service uses the namespace without the suffix |
| Half an OIDC client | A token URL (or issuer) needs a whole credential: a client id with its secret file, or an assertion file. A client id without a secret file, or the reverse, is refused even beside an assertion file |
| OIDC without TLS | The token would cross the network in clear text |
| TLS without a CA file | The server's certificate could not be verified |
| A negative `adhar.temporal.shutdown-timeout` | A wait cannot be shorter than nothing. The value must be zero or more |

## Tokens and TLS

**TLS.** With `adhar.temporal.tls.enabled`, the service trusts exactly the certificates in `tls.ca-file` and no others. If `tls.server-name` is set, the server's certificate must carry that name.

**Tokens.** `ClientCredentialsSupplier` asks Keycloak for a token with the OAuth 2 client-credentials grant, and the module sends it as `authorization: Bearer` on every call.

- **One token is kept and reused.** A new one is fetched `refresh-before-expiry` (default `60s`) before the expiry time written in the token itself.
- **Credentials are files, read again on every refresh.** A rotated secret is picked up without a restart.
- **A short Keycloak outage is survived.** If a refresh fails while the current token is still valid, the module keeps using that token. Once it has expired, the call fails with the token endpoint's status and error code.
- **Secrets stay out of logs.** No credential and no response body is ever logged or put in an error message.

There are two ways to prove who the service is. With `client-assertion-file`, the service sends its Kubernetes ServiceAccount token, so there is no secret to store or rotate. With `client-id` and `client-secret-file`, it sends a client secret. When both are set, the ServiceAccount token is tried first on every refresh. The secret is the fallback if that file is missing or Keycloak refuses it.

## Search attributes

A **search attribute** is a label on a workflow run that you can filter by. The module adds two to every workflow the service starts, including signal-with-start and update-with-start:

| Attribute | Default value |
|---|---|
| `AdharApplication` | `spring.application.name` |
| `AdharEnvironment` | `ADHAR_ENVIRONMENT`, else `POD_NAMESPACE`, else `local` |

A value you set on the start yourself is kept. By default the attributes are added only when OIDC is configured, which means on the platform. The platform registers both attributes in every Temporal namespace it creates. A local development server has not registered them, and would reject a start that names them.

## Shutdown, readiness and metrics

- **Shutdown.** On SIGTERM the workers stop polling first. The tasks the pod already holds then get `adhar.temporal.shutdown-timeout` (default `45s`) to finish. A task that does not finish is not lost: Temporal gives it to another worker after its timeout. Keep the value at least five seconds below the pod's `terminationGracePeriodSeconds`.
- **Readiness.** With Spring Boot's actuator, the module adds a health indicator named `temporal`. It is up when the Temporal server answers and, for a worker, the workers are polling. Add it to the readiness group only:

  ```properties
  management.endpoint.health.group.readiness.include=readinessState,temporal
  ```

  Leave it out of liveness. A Temporal outage should not restart every worker; they reconnect on their own.
- **Metrics.** The starter reports the SDK's `temporal_*` meters through Micrometer. The module adds the tags `application`, `environment` and `temporal_namespace` to each one, unless the meter already has them.
- **Tracing.** Nothing to set. Temporal's starter traces through the application's OpenTelemetry bean when there is one.
- **Logs.** The SDK puts the workflow and activity ids in the logging MDC itself.

## Start a canvas workflow from code

The platform also runs **`DurableWorkflow`** definitions, drawn on the Console's Workflows canvas or written in YAML. `AdharDurableWorkflows` starts one from your service. It asks the same way a person does: it creates a `DurableRun` object in the pod's own namespace, as the pod's ServiceAccount. The platform then accepts or refuses the request.

```java
DurableRunRef ref = durableWorkflows.start("db-migration-check", Map.of("target", "orders"));
DurableRunStatus decided = durableWorkflows.awaitDecision(ref, Duration.ofSeconds(30));
if (decided.refused()) {
    log.warn("refused: {} {}", decided.reason(), decided.message());
}
```

| Method | What it does |
|---|---|
| `start(definition, parameters)` | Creates the request under a generated name |
| `start(definition, parameters, requestName)` | Creates it under your name, so a retry never starts a second run. If a request with that name already exists for the same definition, it is returned |
| `status(ref)` | Reads the request: `phase` (`Pending`, `Accepted`, `Refused` or `Done`), `reason`, `message`, and the Temporal `workflowId` and `runId` once accepted |
| `awaitDecision(ref, timeout)` | Polls until the request is accepted, refused or done. Returns the last status read if the timeout passes first |

What `start` does, in order:

1. **Checks the input** before any call: the definition name, and at most 64 parameters of at most 8,192 characters each.
2. **Reads the definition** and records a hash of its spec in the request. If the definition changes before the platform acts, the request is refused with reason `DefinitionChanged`, so a run never starts against a definition you did not ask for.
3. **Asks Kubernetes who the service is** and names that identity as the request's actor. The platform only admits a request whose actor is the caller.
4. **Creates the `DurableRun`.**

Errors are thrown as `DurableWorkflowsException`, with a message that names the object and the missing permission.

The pod must mount its ServiceAccount token, and the ServiceAccount needs this Role in its namespace:

```yaml
rules:
  - apiGroups: ["workflows.adhar.io"]
    resources: ["durableworkflows"]
    verbs: ["get"]
  - apiGroups: ["workflows.adhar.io"]
    resources: ["durableruns"]
    verbs: ["create", "get"]
```

The templates ship this Role commented out in `deploy/base/rbac.yaml`. Outside a pod, or in a pod with `automountServiceAccountToken: false`, every call fails with a message that starts `no Kubernetes API`. The platform deletes a settled request after a week; `status` of an older one says so.

## Configuration

A service on the platform usually sets only what the environment does not:

```yaml
adhar:
  temporal:
    task-queue: ${ADHAR_TEMPORAL_TASK_QUEUE:orders}
    shutdown-timeout: 45s      # keep below the pod's terminationGracePeriodSeconds
```

| Property | Default | Meaning |
|---|---|---|
| `adhar.temporal.enabled` | `true` | `false` turns off everything in the module, including the environment mapping. Temporal's starter then runs exactly as you configure it |
| `adhar.temporal.task-queue` | — | The worker's task queue |
| `adhar.temporal.mode` | `worker` | `worker` or `client` |
| `adhar.temporal.shutdown-timeout` | `45s` | How long running tasks get after polling stops |
| `adhar.temporal.jackson3` | `false` | Uses the SDK's Jackson 3 JSON converter for payloads. See the warning below |
| `adhar.temporal.tls.enabled` | `false` | TLS to the Temporal server |
| `adhar.temporal.tls.server-name` | — | The name the server's certificate must carry |
| `adhar.temporal.tls.ca-file` | — | The CA bundle (PEM) to trust |
| `adhar.temporal.oidc.issuer` | — | The Keycloak realm URL. The token URL is derived from it when `token-url` is unset |
| `adhar.temporal.oidc.token-url` | — | The token endpoint |
| `adhar.temporal.oidc.client-id` | — | The service's Keycloak client |
| `adhar.temporal.oidc.client-secret-file` | — | File with the client secret. Read again on every refresh |
| `adhar.temporal.oidc.client-assertion-file` | — | File with the projected ServiceAccount token. Tried before the secret; read again on every refresh |
| `adhar.temporal.oidc.refresh-before-expiry` | `60s` | How long before a token's expiry a new one is fetched |
| `adhar.temporal.search-attributes.enabled` | On when OIDC is configured | Adds `AdharApplication` and `AdharEnvironment` to every start |
| `adhar.temporal.search-attributes.application` | `spring.application.name` | The value written to `AdharApplication` |
| `adhar.temporal.search-attributes.environment` | `ADHAR_ENVIRONMENT`, else `POD_NAMESPACE`, else `local` | The value written to `AdharEnvironment` |

> **Warning:** Leave `adhar.temporal.jackson3` off for a service that already has runs. A run's history must be read by the same converter that wrote it. Turn it on for a new service, or after a [replay test](#test-it) over recorded histories passes with it.

Everything under `spring.temporal.*` is the starter's own, including worker versioning (`spring.temporal.workers[*].deployment-properties.*`).

## Test it

Add [`adhar-kit-test-commons`](/adhar-kit/modules/test-commons) and `io.temporal:temporal-testing`, both in test scope. Two helpers cover most tests:

```java
@AdharTemporalTest
class OrderWorkerIT {
    @Autowired WorkflowClient client;
    @Value("${adhar.temporal.task-queue}") String queue;

    @Test
    void anOrderRunsThroughTheWorker() {
        OrderWorkflow order = client.newWorkflowStub(OrderWorkflow.class,
                WorkflowOptions.newBuilder().setTaskQueue(queue).setWorkflowId("order-1").build());
        assertThat(order.fulfil(request).status()).isEqualTo(COMPLETED);
    }
}
```

- **`@AdharTemporalTest`** starts the whole application on Temporal's in-process test server, with the platform's TLS and Keycloak settings switched off. No Docker is needed.
- **`HistoryReplayer`** replays recorded histories against your current workflow code. A change that would break a run in flight then fails the build, not the run.

The `springboot-temporal-worker` template includes both tests. See [Test a Temporal worker](/adhar-kit/modules/test-commons#test-a-temporal-worker).

## Limits

| Not provided | What to do instead |
|---|---|
| An `AdharFacade` getter | Inject `WorkflowClient` and `AdharDurableWorkflows` |
| Runtimes other than Spring Boot | Use Temporal's SDK directly |
| An environment variable for worker versioning (`status:planned`) | Set `spring.temporal.workers[*].deployment-properties.*` yourself |
| A long history handled for you | Check `Workflow.getInfo().isContinueAsNewSuggested()` in long loops and call `Workflow.continueAsNew(...)` when it is true |
| Starting a canvas workflow from outside a pod | `AdharDurableWorkflows` needs the pod's ServiceAccount. [Workflows](/docs/core-concepts/workflows) shows the other ways to request a run |

## Next steps

- **[Workflows](/docs/core-concepts/workflows)**: the platform side, covering Temporal namespaces, the `DurableWorker` and canvas workflows.
- **[Workflow API](/docs/reference/workflow-api)**: the fields of `DurableWorker`, `DurableWorkflow` and `DurableRun`.
- **[Test Commons](/adhar-kit/modules/test-commons)**: `@AdharTemporalTest` and `HistoryReplayer`.
