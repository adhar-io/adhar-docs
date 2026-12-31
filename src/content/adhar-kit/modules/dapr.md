---
title: "Dapr"
section: "Modules"
order: 29
path: "/adhar-kit/modules/dapr"
---

# Dapr

Dapr is a *sidecar*: a helper process that runs next to your app in the same pod and offers state storage, pub/sub messaging, service calls, secrets, locks and more over localhost. `adhar-kit-dapr` gives you all of these through one typed, blocking `DaprFacade`, plus annotations for the common cases. Use it when your service runs with a Dapr sidecar. With no sidecar it keeps the core features in memory, so the same code starts on a laptop with no Dapr installed.

## At a glance

| | |
|---|---|
| Artifact | `com.adhar.kit:adhar-kit-dapr` (package `com.adhar.kit.dapr`) |
| Module toggle | `adhar.kit.modules.dapr`, default `false`. It gates `adhar.getDapr()` |
| Module switch | `adhar.dapr.enabled`, default `true`. It gates `DaprAutoConfiguration` |
| Facade | `DaprFacade`, a Spring bean, also returned by `DaprFacade.getInstance()` |
| Required dependencies | `dapr-sdk`, `adhar-kit-commons`, Jackson, `micrometer-observation` |
| Optional dependencies | `dapr-sdk-actors`, `dapr-sdk-workflows`, `spring-boot-starter-webmvc` (callbacks), `spring-boot-starter-aspectj` (annotations), `micrometer-tracing`, `spring-boot-health` |
| Frameworks | Spring Boot is auto-configured. Elsewhere, `DaprFacade.getInstance()` or `DaprFacade.builder()` builds a facade from the environment. Annotations and callback endpoints are Spring only |

## Quick start

**1. Add the module.** `@DaprState`, `@DaprPublish`, `@DaprLock`, `@DaprInvoke`, `@DaprBinding` and `@DaprConfiguration` need the AspectJ starter.

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-dapr</artifactId>
    <version>0.1.0</version>
</dependency>
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-aspectj</artifactId>
</dependency>
```

**2. Configure it in `application.yaml`.** On the platform the Dapr injector sets `DAPR_HTTP_PORT`, `DAPR_GRPC_PORT`, `DAPR_API_TOKEN` and `APP_ID` on every annotated pod, so you can leave everything at its default.

```yaml
adhar:
  kit:
    modules:
      dapr: true                # lets adhar.getDapr() return the facade; injecting DaprFacade needs no toggle
  dapr:
    mode: auto                  # sidecar when DAPR_HTTP_PORT is set, in memory otherwise
    state-store: statestore     # default component names
    pubsub: pubsub
    sidecar:
      fail-on-timeout: true     # stop startup if the sidecar is not ready in time
```

**3. Save, publish and subscribe.**

```java
import com.adhar.kit.dapr.DaprFacade;
import com.adhar.kit.dapr.annotation.DaprSubscribe;
import com.adhar.kit.dapr.pubsub.DispatchStatus;
import org.springframework.stereotype.Service;

@Service
public class OrderService {

    private final DaprFacade dapr;

    public OrderService(DaprFacade dapr) {
        this.dapr = dapr;
    }

    public void place(Order order) {
        dapr.state().save("order:" + order.id(), order);   // last write wins
        dapr.publish("orders.placed", order);               // default pubsub
    }

    @DaprSubscribe(topic = "orders.placed")
    public DispatchStatus onPlaced(Order order) {
        // Must be safe to run twice: Dapr delivers at least once.
        return DispatchStatus.SUCCESS;
    }
}
```

> **Check:** with `spring-boot-health` and Actuator, `GET /actuator/health` shows a `dapr` component with its `mode` (`sidecar` or `memory`). In memory mode the log also has one warning at startup.

## How it works

Your code calls `DaprFacade`. The facade picks a *backend* at startup. In sidecar mode it talks to the local `daprd` over HTTP and gRPC. In memory mode it keeps state, cache, pub/sub, locks, configuration and secrets inside the JVM.

```diagram
nkb-dapr-flow
```

`adhar.dapr.mode` (or `ADHAR_DAPR_MODE`) picks the backend:

```diagram
nkb-dapr-modes
```

| Mode | Backend |
|---|---|
| `auto` (default) | Sidecar when `DAPR_HTTP_PORT`, `DAPR_HTTP_ENDPOINT` or `adhar.dapr.dapr-http-port` is set. Memory otherwise |
| `sidecar` | Always the sidecar. One SDK client bean (`DaprClientImpl`), injectable as `DaprClient` or `DaprPreviewClient` |
| `memory` | Inside the process. Logs one warning at startup. Nothing is shared between replicas or kept after a restart |

In memory mode, service calls, bindings, jobs, actors, crypto and workflows fail with a `DaprError`.

### Calls from the sidecar into your app

In a Spring MVC app, `DaprAppCallbackHandlerMapping` answers every call the sidecar makes into your app. It runs before your `@RequestMapping`s and before the SDK's own `DaprController`, so the two never clash.

| Path | Serves |
|---|---|
| `GET /dapr/subscribe` | The subscription list Dapr reads at startup |
| `POST /dapr/events/<pubsub>/<topic>` | Event delivery, or the `route` you declared |
| `OPTIONS` / `POST /<binding>` | `@DaprInputBinding` methods |
| `POST /job/<name>` | `@DaprJob` methods |
| `GET /dapr/config`, `/actors/...` | The actor runtime, when `dapr-sdk-actors` is present |

When the sidecar has an app API token (`APP_API_TOKEN` or `adhar.dapr.app-api-token`), every callback must carry it in the `dapr-api-token` header. Other callers get 401. With no web server, each subscriber becomes a streaming subscription. In memory mode, subscribers receive this process's own publishes.

## More ways to use it

### By building block

Each view works on the default component. Call `withStore("<name>")` to use another one. An *ETag* is a version stamp on a stored value: a save with an old stamp is rejected, so two writers cannot overwrite each other by accident.

```java
import com.adhar.kit.dapr.invoke.InvokeOptions;
import com.adhar.kit.dapr.state.StateRepository;
import java.time.Duration;
import java.util.Optional;

StateRepository<Order> orders = dapr.state().repository(Order.class);

// Read, change, save with the ETag; retried on conflict. Keep the lambda free of side effects.
Order paid = orders.update("order:" + id, o -> o.withStatus(Status.PAID));

Stock stock = dapr.invoke("inventory", "api/v1/stock/" + sku, InvokeOptions.get(), Stock.class);

Rates rates = dapr.cache().getOrSet("rates:EUR", Duration.ofMinutes(5), Rates.class, fx::loadEur);

// Empty when another replica holds the lock; the work does not run.
Optional<Report> report = dapr.lock().runLocked("nightly-report", owner, 300, reports::build);
```

| View | Main methods |
|---|---|
| `state()` | `get`, `getEntry` (value plus ETag), `getBulk`, `save` (with `SaveOptions.etag(..)` / `.ttl(..)`), `saveBulk`, `delete`, `transact`, `query`, `repository(Class)` |
| `cache()` | `get`, `set(key, value, ttl)`, `delete`, `getOrSet`. Keys start with `cache:` in the state store |
| `secrets()` | `get(name)` (map), `value(name)`, `getBulk()` |
| `configuration()` | `get(keys)`, `value(key)`, `subscribe(keys, onChange)` |
| `lock()` | `tryLock`, `unlock` (returns `UnlockStatus`), `runLocked` |
| `bindings()` | `invoke(name, operation, data[, metadata[, type]])` |
| `jobs()` | `schedule(name, JobOptions)`, `get`, `delete` |
| `actors()` | `invoke`, `registerReminder` |

The facade also keeps the API that names the component each time, for example `saveState(store, key, value)`, `getStateWithETag`, `saveStateWithETag` (returns `false` on an ETag conflict), `publishEvent(pubsub, topic, event)`, `publishBulk`, `invokeServiceResilient(..., fallback)`, `encrypt` and `decrypt`. Use `dapr.client()` for an SDK call the kit does not wrap.

### Subscribers

```java
@DaprSubscribe(topic = "payments.settled", deadLetterTopic = "payments.dead")
public DispatchStatus onPaymentSettled(PaymentSettled event) {
    if (!ledger.isReady()) {
        return DispatchStatus.RETRY;        // Dapr delivers it again
    }
    ledger.apply(event);                    // must be safe to repeat: delivery is at least once
    return DispatchStatus.SUCCESS;
}
```

A handler takes zero or one parameter: the payload type, a `DaprCloudEvent<T>`, or the SDK's `CloudEvent`. A method with more parameters fails at startup. The result maps like this:

| Handler result | Status sent to Dapr |
|---|---|
| Returns normally, `void` or `null` | `SUCCESS` |
| Returns a `DispatchStatus` | That status |
| Returns `false` | `RETRY` |
| Throws `DropEventException`, or the data cannot be read | `DROP` |
| Throws anything else | `RETRY` |

`@DaprSubscribe` also takes `pubsubName`, `route`, `match` and `priority` (routing rules), `metadata`, and `bulk` with `maxMessagesCount` / `maxAwaitDurationMs`. When several handlers share a topic, each one except the default needs a `match` rule. To subscribe in code, call `dapr.subscribe(topic, Type.class, event -> ...)`. Do it while the app starts, because Dapr reads `GET /dapr/subscribe` only once.

### Annotations

| Annotation | Effect |
|---|---|
| `@DaprState(key, operation)` | `SAVE` stores the return value. `GET` skips the body and returns the stored value. `DELETE` deletes after the body. `key` is SpEL (`#id`, `#p0`) |
| `@DaprPublish(topic)` | Publishes the return value, or argument `parameterIndex` when `publishReturnValue = false`. A `null` payload publishes nothing |
| `@DaprLock(resourceId, expiryInSeconds = 30)` | Runs the body while holding the lock. Each call is its own owner. When the lock is taken: throws `DaprLockNotAcquiredException`, or returns a default value if `failOnLockFailure = false` |
| `@DaprInvoke(appId, endpoint, method = "GET")` | Replaces the body with a service call. `{name}` in `endpoint` takes that argument. The first unused argument is the body |
| `@DaprBinding(bindingName, operation = "create")` | Sends the result to an output binding. A failed call fails the method |
| `@DaprConfiguration(key, defaultValue, subscribe)` | Returns the config value, converted to the return type. With `subscribe = true` the value stays up to date |
| `@DaprSecret(secretName, key)` | Fills a field: a `String` / `char[]` gets one value, a `Map<String, String>` gets the whole secret. A missing secret fails bean creation |
| `@DaprInputBinding(name)`, `@DaprJob(name, schedule)` | Input binding and job handlers (Spring MVC only). A job with a `schedule` is scheduled once at startup |
| `@DaprActor` | Marks an actor class for the actor runtime |

The method annotations run through a Spring proxy. A `this.method()` call from the same class skips the proxy, so the annotation has no effect.

### Secrets as Spring settings

```yaml
spring:
  config:
    import: optional:dapr-secrets:secretstore/db-credentials   # load secret "db-credentials"
  datasource:
    password: ${db-credentials.password}                     # use one of its keys
```

The location form is `dapr-secrets:<store>[/<name>,...][?prefix=<prefix>]`.

## Monitoring and failures

- **Startup.** `DaprSidecarLifecycle` waits for the sidecar before the web server opens. If the sidecar is not ready in time, startup continues and logs an error. Set `sidecar.fail-on-timeout=true` to fail instead. Memory mode never waits.
- **Health.** With `spring-boot-health` present, a `dapr` indicator checks the sidecar (2 s timeout) and reports `mode`, `appId` and `endpoint`. It is always `UP` in memory mode. Add it to readiness: `management.endpoint.health.group.readiness.include=readinessState,dapr`.
- **Metrics and tracing.** Every facade call is a Micrometer observation named `adhar.dapr`, tagged `dapr.api`, `dapr.operation`, `dapr.component` and `outcome` (`SUCCESS`, `CONFLICT`, `NOT_FOUND`, `CLIENT_ERROR`, `UNAVAILABLE` or `SERVER_ERROR`). Calls pass the current span's trace context, or the incoming request's, to the sidecar.
- **Errors.** Failures are `DaprError` (a `DaprFacade.DaprException`). It has `getStatus()`, `getErrorCode()` and `getDaprMessage()`, plus `isNotFound()`, `isConflict()` and `isUnavailable()`.
- **Service-call protection.** Each target app id gets its own circuit breaker from `DaprResilienceRegistry`, so one failing service does not block the others. `invoke` retries only safe-to-repeat verbs, and only on connection failures and 502/503/504. `invokeServiceResilient` retries every verb and takes a fallback. An open breaker throws `CircuitBreakerOpenException`. A facade built outside Spring uses `ResilienceSettings.defaults()`: 3 attempts, 100 ms backoff, 5 s timeout, and a breaker that opens for 30 s after 5 failures.
- **ETag conflicts.** `StateRepository.update` retries only real conflicts, up to 3 times by default, then throws `OptimisticConcurrencyException`. Pass a higher `maxRetries` to the `StateRepository` constructor for a busy key. `save` and `state().save` are last-write-wins.
- **Outbox.** An *outbox* stores an event first and publishes it later, so a crash does not lose it. `OutboxPublisher.append(topic, payload)` writes the event and its index entry in one state transaction. The relay takes a lock on `lockstore`, so one replica publishes per pass. A failed publish counts as an attempt. At `max-attempts` the event is parked as `DEAD`. The outbox does not join your own business write.

## Configuration

All keys are under `adhar.dapr`. The environment variables `ADHAR_DAPR_MODE`, `ADHAR_DAPR_PUBSUB`, `ADHAR_DAPR_STATESTORE`, `ADHAR_DAPR_SECRETSTORE`, `ADHAR_DAPR_CONFIGSTORE` and `ADHAR_DAPR_LOCKSTORE` work too.

| Property | Type | Default | What it does |
|---|---|---|---|
| `enabled` | boolean | `true` | Turns `DaprAutoConfiguration` on or off |
| `mode` | `auto` / `sidecar` / `memory` | `auto` | Picks the backend (see above) |
| `app-id` | String | `APP_ID`, `DAPR_APP_ID`, `ADHAR_APP_NAME`, then `spring.application.name` | This app's id |
| `http-endpoint` | String | `DAPR_HTTP_ENDPOINT`, else `http://127.0.0.1:${DAPR_HTTP_PORT:-3500}` | Sidecar HTTP URL |
| `grpc-endpoint` | String | `DAPR_GRPC_ENDPOINT`, else the SDK default | Sidecar gRPC address |
| `dapr-http-port` (alias `dapr-port`) / `dapr-grpc-port` | Integer | `DAPR_HTTP_PORT` / `DAPR_GRPC_PORT` | Sidecar ports |
| `api-token` | String | `DAPR_API_TOKEN` | Token sent to the sidecar |
| `state-store` / `pubsub` / `secret-store` / `config-store` / `lock-store` | String | `statestore` / `pubsub` / `secretstore` / `configstore` / `lockstore` | Default component names |
| `sidecar.wait-on-startup` | boolean | `true` | Waits for `GET /v1.0/healthz/outbound` before the web server opens |
| `sidecar.wait-timeout` | Duration | `30s` | How long to wait |
| `sidecar.fail-on-timeout` | boolean | `false` | Fails startup instead of logging an error |
| `memory.secrets` / `memory.configuration` | Map | empty | Starting values for memory mode |
| `service-invocation.timeout` | long (ms) | `60000` | Timeout per attempt |
| `service-invocation.retries` | int | `3` | Attempts, counting the first |
| `service-invocation.retry-backoff` | Duration | `100ms` | Attempt *n* waits *n* times this |
| `service-invocation.failure-threshold` | int | `5` | Failures in a row that open a target's breaker |
| `service-invocation.open-state-duration` | Duration | `30s` | How long an open breaker rejects calls |
| `configuration.subscribe-enabled` | boolean | `true` | Lets `@DaprConfiguration(subscribe = true)` keep values up to date |
| `actors.enabled` | boolean | `true` | Actor runtime, when `dapr-sdk-actors` is present |
| `actors.actor-idle-timeout` / `actor-scan-interval` / `drain-ongoing-call-timeout` | Duration | `60m` / `30s` / `60s` | Actor runtime settings |
| `actors.drain-rebalanced-actors` | boolean | `true` | Lets actors finish when they move to another pod |
| `actors.scan-packages` | List | the app's packages | Where `@DaprActor` classes are found |
| `workflow.enabled` | boolean | `true` | `DaprWorkflowFacade`, when `dapr-sdk-workflows` is present |
| `workflow.register-beans` | boolean | `true` | Registers `Workflow` / `WorkflowActivity` beans and starts the runtime |
| `crypto.default-component` | String | `crypto` | Default crypto component |
| `outbox.enabled` | boolean | `false` | Wires `OutboxPublisher` and the relay scheduler |
| `outbox.state-store` / `outbox.pubsub` / `outbox.lock-store` | String | `statestore` / `pubsub` / `lockstore` | Outbox components. An empty lock store relays with no lock |
| `outbox.max-attempts` | int | `5` | Attempts before an event is parked as `DEAD` |
| `outbox.relay-interval-ms` | long | `5000` | Wait between relay passes |

These keys are accepted but **nothing reads them**: `app-port`, `state-store-config.*`, `pub-sub-config.*`, `bindings.*`, `lock.default-timeout` and the nested `*.enabled` flags (other than `actors`, `workflow` and `outbox`).

## Limits

- Memory mode is per process. Use it for local runs and tests, not for more than one replica.
- In memory mode, service calls, bindings, jobs, actors, crypto and workflows are unavailable.
- The facade's actor methods call actors from outside. Host actors with `@DaprActor`, and call them with `DaprActorProxyFactory.create(...)`.
- Without Spring MVC there are no input bindings, jobs or actor callbacks. Subscriptions fall back to streaming.
- `AdharDaprClient` is deprecated. It passes everything to `DaprFacade`, so use the facade.
- For tests, build a facade around Mockito mocks with `new DaprFacade(daprClient, previewClient)`, or run against a real sidecar with `DaprTestContainer` from `adhar-kit-test-commons`.

## Next steps

- [Messaging](/adhar-kit/modules/messaging): the broker path without Dapr.
- [Resilience](/adhar-kit/modules/resilience): circuit breakers for calls that do not go through Dapr.
- [Health](/adhar-kit/modules/health): readiness groups for the `dapr` indicator.
- [Kubernetes](/adhar-kit/modules/kubernetes): where sidecars are injected.
