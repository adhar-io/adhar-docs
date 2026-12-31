---
title: "Resilience"
section: "Modules"
order: 17
path: "/adhar-kit/modules/resilience"
---

# Resilience

`adhar-kit-resilience` protects your service from slow or broken dependencies. It puts Resilience4j circuit breakers, retries, rate limiters, bulkheads and time limiters behind five annotations that you can stack on one method. It also adds a last-good-result cache, fault injection for testing, metrics, a health check and an actuator endpoint.

Use it on any call to something you do not control (an HTTP API, a broker, a database), so one slow dependency cannot use up all your threads and turn its outage into yours.

## At a glance

| | |
|---|---|
| Artifact | `com.adhar.kit:adhar-kit-resilience` |
| Module toggle | `adhar.kit.modules.resilience` (default `true`) controls `adhar.getResilience()`; when `false`, that call throws `IllegalStateException` |
| Module switch | `adhar.resilience.enabled` (default `true`) gates `ResilienceAutoConfiguration` |
| Facade | `adhar.getResilience()` → `CircuitBreakerFacade` (circuit breaker only). Beans you can inject: the five Resilience4j registries, `ResilienceAspect`, `FallbackCache`, `ResilienceEventRecorder`, `ResilienceMetricsService` |
| Dependencies | Required: `resilience4j-all`, `resilience4j-micrometer`, `micrometer-core`, `adhar-kit-commons`. Optional: `spring-boot-starter-aspectj` (needed for the annotations), `spring-boot-starter-actuator` (endpoint, health), `adhar-kit-metrics` (platform metrics bridge), `resilience4j-spring-boot3` |
| Frameworks | Spring Boot: `ResilienceAutoConfiguration` (annotations, registries, endpoint, health). Quarkus (4.0+), Micronaut, Helidon, Vert.x: a `CircuitBreakerService` adapter only |

## Use it

The five tools, in plain words:

- A **circuit breaker** works like the one in your house. After too many failures it "opens" and stops calls for a while, so you fail fast instead of waiting. Later it lets a few test calls through ("half-open") and closes again if they work.
- A **retry** tries a failed call again after a short wait.
- A **rate limiter** allows only so many calls per second.
- A **bulkhead** limits how many calls run at the same time.
- A **time limiter** gives up on a call that takes too long.

### 1. Add the dependencies

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-resilience</artifactId>
    <version>0.1.0</version>
</dependency>
<!-- The annotations are Spring AOP advice; AspectJ is an optional dependency of the module -->
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-aspectj</artifactId>
</dependency>
<!-- Optional: /actuator/resilience and the circuit breaker health check -->
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-actuator</artifactId>
</dependency>
```

### 2. Configure a named policy

Settings are grouped by a **name** you choose, here `inventory`. Every method that uses the same name shares the same breaker and retry.

```yaml
adhar:
  resilience:
    circuit-breaker:
      inventory:
        failure-rate-threshold: 50        # open when half the calls fail
        minimum-number-of-calls: 20       # ...but only judge after 20 calls
        wait-duration-in-open-state: 30s  # stay open 30 s, then test again
    retry:
      inventory:
        max-attempts: 3                   # 3 tries in total
        wait-duration: 200ms
    health:
      critical-circuit-breakers: [inventory]   # only this breaker can turn health DOWN
```

### 3. Annotate the call

```java
package com.example.inventory;

import com.adhar.kit.resilience.annotation.CircuitBreaker;
import com.adhar.kit.resilience.annotation.Retry;
import org.springframework.stereotype.Service;

@Service
public class InventoryClient {

    private final InventoryHttpClient http;   // your HTTP client

    public InventoryClient(InventoryHttpClient http) {
        this.http = http;
    }

    @Retry(name = "inventory")
    @CircuitBreaker(name = "inventory", fallbackMethod = "unknownStock")
    public StockLevel check(String sku) {
        return http.getStock(sku);
    }

    // Exactly one Throwable-compatible parameter (or none) - not (String sku, Throwable cause)
    private StockLevel unknownStock(Throwable cause) {
        return StockLevel.unknown();
    }
}
```

> **Check:** expose the endpoint (`management.endpoints.web.exposure.include: resilience`), call `check` once, then `curl localhost:8080/actuator/resilience` lists the `inventory` breaker as `CLOSED`.

## How it works

```diagram
nkc-resilience-chain
```

- One piece of advice, `ResilienceAspect`, handles all five annotations. It always wraps them in the order shown, so the method body runs once per attempt, however many annotations you stack.
- Retry sits outside the breaker, so every attempt is counted and a failing dependency opens the breaker quickly. The rate limiter sits inside the breaker, so an open breaker does not use up permits. The bulkhead holds its slot for one attempt, not the whole retry sequence.
- Each annotation has a `name`. One instance is created per name, so every method using the same name shares one policy.
- Methods that return a `CompletionStage` (including `CompletableFuture`) take the async path: the time limiter does not block, and retry waits are scheduled. Every other method takes the sync path.
- Every bean steps aside for yours, so your own `CircuitBreakerRegistry`, `ResilienceAspect` or `FallbackCache` replaces the built-in one.

## Annotations

All five live in `com.adhar.kit.resilience.annotation` and go on methods or classes. An annotation on the method beats the one on the class.

| Annotation | Protects against | Attributes (numbers are milliseconds; `-1` = use the registry setting) |
|---|---|---|
| `@CircuitBreaker` | A failing dependency | `name`, `fallbackMethod`, `fallbackCache`, `failureRateThreshold`, `slowCallRateThreshold`, `slowCallDurationThreshold`, `slidingWindowSize`, `minimumNumberOfCalls`, `permittedNumberOfCallsInHalfOpenState`, `waitDurationInOpenState` |
| `@Retry` | Short-lived failures | `name`, `fallbackMethod`, `fallbackCache`, `maxAttempts`, `waitDuration` |
| `@RateLimit` | Too many calls per second | `name`, `fallbackMethod`, `limitForPeriod`, `limitRefreshPeriod`, `timeoutDuration` |
| `@Bulkhead` | Too many calls at once | `name`, `fallbackMethod`, `maxConcurrentCalls`, `maxWaitDuration`, `type` |
| `@TimeLimiter` | Calls that hang | `name`, `fallbackMethod`, `timeoutDuration`, `cancelRunningFuture` (default `true`) |

`name` defaults to `"default"` on every annotation, so always set it.

Stacked on an async method:

```java
@Retry(name = "inventory", maxAttempts = 3, waitDuration = 200)
@CircuitBreaker(name = "inventory", fallbackMethod = "lastKnownGood", minimumNumberOfCalls = 20)
@TimeLimiter(name = "inventory", timeoutDuration = 2000)
@Bulkhead(name = "inventory", maxConcurrentCalls = 20)
public CompletableFuture<StockLevel> checkAsync(String sku) {
    return http.getStockAsync(sku);              // your non-blocking HTTP client
}

private CompletableFuture<StockLevel> lastKnownGood(Throwable cause) {
    return CompletableFuture.completedFuture(StockLevel.unknown());
}
```

There is one fallback for the whole chain. When several annotations set `fallbackMethod`, the first non-empty one wins, in this order: `@Retry`, `@CircuitBreaker`, `@RateLimit`, `@TimeLimiter`, `@Bulkhead`.

### Fallback method rules

The aspect finds the fallback by name, on the target class and its superclasses:

1. A method with exactly one parameter whose type accepts the thrown exception (`Throwable` always matches).
2. Otherwise, the first method with no parameters.
3. Otherwise, `RuntimeException("Fallback method execution failed")` with a `NoSuchMethodException` cause.

The fallback may be `private`. It is called on the real object, not the proxy, so annotations on it do nothing. Its return type is not checked: a wrong type fails as a `ClassCastException` where you called the method. On the async path, a return value that is not a future is wrapped in a completed future.

### Serve the last good result

Set `fallbackCache = true` on `@CircuitBreaker` or `@Retry`. Each successful result is saved in `FallbackCache`, keyed by class, method name and a deep hash of the arguments. When the chain fails and there is no `fallbackMethod`, the saved value is returned (with a WARN log). A `fallbackMethod` always comes first, but successful results are still saved.

## The facade

```java
import com.adhar.kit.resilience.api.CircuitBreakerService;
import com.adhar.kit.starter.AdharFacade;

PaymentResult r = adhar.resilient("payment", () -> gateway.charge(req));           // breaker only
PaymentResult s = adhar.safe("payment", () -> gateway.charge(req), () -> queued(req)); // + tracing span
CircuitBreakerService.State state = adhar.getResilience().getState("payment");
adhar.getResilience().reset("payment");
```

`CircuitBreakerService` offers `execute`, `executeWithFallback`, `getState`, `getMetrics` and `reset`. It covers the circuit breaker only: no retry, rate limiter, bulkhead or time limiter. On Spring Boot the starter builds it from the `CircuitBreakerRegistry` bean, so it shares the breakers that the annotations and properties use. `CircuitBreakerFacade.getInstance()` on its own uses a separate registry with Resilience4j's defaults, and behaves the same on every runtime. To share the configured breakers, go through `AdharFacade` or inject `CircuitBreakerRegistry`.

## Test with injected faults

With `adhar.resilience.chaos.enabled=true`, a `ChaosPolicy` bean adds delay and/or throws `ChaosPolicy.ChaosInjectedException` at the innermost point of the chain. Every wrapper then reacts as it would to a real fault.

```yaml
adhar:
  resilience:
    chaos:
      enabled: true
      latency-enabled: true
      min-latency-ms: 200
      max-latency-ms: 1500
      error-enabled: true
      error-probability: 0.2      # fail 20% of calls
      included-methods: [check]   # matched against the method name (equals or contains); empty = every annotated method
```

For tests, configure a test-only name with small values (for example `minimum-number-of-calls: 2`, `wait-duration-in-open-state: 100ms`); properties beat annotation attributes. For network-level faults, `adhar-kit-test-commons` provides `ToxiproxyIntegrationTest` and `NetworkToxics`.

## Configuration

Each named policy is an entry under its type, keyed by name (see the example above). Durations use Spring `Duration` syntax (`500ms`, `2s`, `1m`).

Per name (`adhar.resilience.<type>.<name>.*`):

| Property | Type | Default | What it does |
|---|---|---|---|
| `circuit-breaker.<name>.failure-rate-threshold` | float | `50.0` | Failure percentage that opens the breaker |
| `circuit-breaker.<name>.slow-call-rate-threshold` | float | `100.0` | Slow-call percentage that opens the breaker |
| `circuit-breaker.<name>.slow-call-duration-threshold` | Duration | `60s` | Calls slower than this count as slow |
| `circuit-breaker.<name>.sliding-window-size` | int | `100` | How many recent calls are judged |
| `circuit-breaker.<name>.minimum-number-of-calls` | int | `10` | Calls needed before the failure rate is judged |
| `circuit-breaker.<name>.permitted-number-of-calls-in-half-open-state` | int | `10` | Test calls while half-open |
| `circuit-breaker.<name>.wait-duration-in-open-state` | Duration | `60s` | Time open before testing again |
| `circuit-breaker.<name>.automatic-transition-from-open-to-half-open-enabled` | boolean | `false` | Moves to half-open without waiting for a call |
| `retry.<name>.max-attempts` | int | `3` | Total tries, counting the first |
| `retry.<name>.wait-duration` | Duration | `500ms` | Wait between tries (the first wait, with backoff) |
| `retry.<name>.enable-exponential-backoff` | boolean | `false` | Makes each wait longer than the last (no upper limit) |
| `retry.<name>.exponential-backoff-multiplier` | double | `1.5` | How much each wait grows |
| `rate-limiter.<name>.limit-for-period` | int | `10` | Calls allowed per period |
| `rate-limiter.<name>.limit-refresh-period` | Duration | `1s` | Length of the period |
| `rate-limiter.<name>.timeout-duration` | Duration | `5s` | How long a caller waits for a permit |
| `bulkhead.<name>.max-concurrent-calls` | int | `25` | Calls allowed at the same time |
| `bulkhead.<name>.max-wait-duration` | Duration | `0ms` | How long a caller waits for a free slot |
| `time-limiter.<name>.timeout-duration` | Duration | `1s` | Time limit per try |
| `time-limiter.<name>.cancel-running-future` | boolean | `true` | Cancels the future on timeout |

Names that appear only in annotations, and the `"default"` name, use the registry defaults, which equal the defaults above.

Whole module (`adhar.resilience.*`):

| Property | Type | Default | What it does |
|---|---|---|---|
| `enabled` | boolean | `true` | Turns the whole module on or off |
| `metrics.enabled` | boolean | `true` | Creates the Resilience4j Micrometer binders and `ResilienceMetricsService` |
| `metrics.export-circuit-breaker-metrics` / `export-retry-metrics` / `export-rate-limiter-metrics` / `export-bulkhead-metrics` | boolean | `true` | Creates each binder (needs a `MeterRegistry` bean) |
| `metrics.bridge-to-platform-metrics` | boolean | `true` | Forwards events to `adhar-kit-metrics` `PlatformMetrics` (when that module and bean are present) |
| `events.enabled` | boolean | `true` | Creates `ResilienceEventRecorder` and WARN-level event logging |
| `endpoint.enabled` | boolean | `true` | Creates the `resilience` actuator endpoint (Actuator on the classpath) |
| `health.enabled` | boolean | `true` | Creates `CircuitBreakerHealthIndicator` |
| `health.critical-circuit-breakers` | list | empty | Breakers whose open state reports DOWN. **Empty means every breaker counts** |
| `fallback-cache.enabled` | boolean | `false` | Uses the last-good-result cache on **every** annotated method. The cache bean exists either way, so `fallbackCache = true` per method works without this |
| `fallback-cache.max-size` | int | `1000` | Entries kept (least recently used removed first) |
| `fallback-cache.ttl` | Duration | `5m` | How long a saved result can be served; zero or negative = forever |
| `chaos.enabled` | boolean | `false` | Creates `ChaosPolicy` |
| `chaos.latency-enabled` / `chaos.min-latency-ms` / `chaos.max-latency-ms` | boolean / long / long | `false` / `0` / `0` | Random delay between min and max ms |
| `chaos.error-enabled` / `chaos.error-probability` | boolean / double | `false` / `0.0` | Throws on this share of calls |
| `chaos.included-methods` | list | empty | Method names to affect; empty = all |

## Operations

**Metrics.** With a `MeterRegistry` bean, the Resilience4j binders publish their standard `resilience4j.*` meters for circuit breakers, retries, rate limiters and bulkheads. With `adhar-kit-metrics`, the bridge also records:

| Meter | Tags | Recorded on |
|---|---|---|
| `adhar.resilience.circuit_breaker.<name>` (gauge) | — | Breaker state as a number |
| `adhar.resilience.circuit_breaker.transitions` | `name`, `state` | Every state change |
| `adhar.resilience.retry.attempts` | `name`, `attempt`, `success` | Each retry, and a success after retries |
| `adhar.resilience.rate_limit.rejected` | `name` | Each rejected call |
| `adhar.operation.count` / `.errors` / `.duration` | `module=resilience`, `operation=bulkhead.<name>.rejected` or `timeLimiter.<name>.timeout` | Bulkhead rejections, time-limiter timeouts |

Names created later (from annotations) are covered too: the listeners watch for new registry entries.

**Health.** `CircuitBreakerHealthIndicator` (bean `resilienceCircuitBreakers`) reports each breaker's `state`, `critical` and `failureRate`, plus `openCriticalBreakers`. It is DOWN when any critical breaker is OPEN or FORCED_OPEN.

> **Warning:** an empty `critical-circuit-breakers` list makes every breaker critical. One open breaker on an unimportant dependency then turns the whole health check DOWN. List the breakers that matter.

**Endpoint.** Expose it with `management.endpoints.web.exposure.include=resilience`.

```text
GET  /actuator/resilience          -> circuitBreakers, retries, rateLimiters, bulkheads, events
POST /actuator/resilience/{name}   -> {"name":"payment","result":"reset","state":"CLOSED"}
                                      {"name":"typo","result":"not-found"}
```

**When things fail.**

- With no fallback and no saved value, the original exception is rethrown, unwrapped from `CompletionException`/`ExecutionException`. An open breaker throws `CallNotPermittedException`; a timeout throws `TimeoutException`.
- A fallback that throws shows up as `RuntimeException("Fallback method execution failed")` with the real failure as the cause, logged at ERROR.
- Breaker changes, retries and rejections are logged at WARN as `resilience.event type=...` while `events.enabled` is on.
- Names set in properties exist from startup. Names used only in annotations appear (in the endpoint, health and metrics) after their first call.

## Limits

- **Calls inside the same class skip everything.** The annotations are Spring AOP advice, so `this.process(...)` gets no breaker, retry, timeout or fallback, and no warning. Call through another bean.
- **Properties beat annotation attributes.** A name set under `adhar.resilience.*` is created at startup, and the annotation's attributes for that name are ignored.
- **One policy per name.** The first call fixes the settings for that name. Two methods with `@Retry(name = "inventory")` and different `maxAttempts` share whichever was created first.
- **Sync `@TimeLimiter` switches threads.** On the sync path the body runs via `CompletableFuture.supplyAsync` on the common ForkJoinPool, so `ThreadLocal` values (MDC, `SecurityContext`, tenant id) are not visible inside it. Return a `CompletableFuture` when that matters.
- **A timeout does not stop the work.** Cancelling a `CompletableFuture` does not interrupt the thread running it, so the work keeps going. Set a timeout on the client or connection too.
- **`@Bulkhead(type = THREADPOOL)` is not implemented.** The aspect always builds a semaphore bulkhead.
- **Accepted but unused properties:** `bulkhead.<name>.core-thread-pool-size`, `max-thread-pool-size`, `queue-capacity`, `keep-alive-duration`; `retry.<name>.max-wait-duration`, `enable-randomized-wait`; `circuit-breaker.<name>.record-exceptions`; `metrics.export-time-limiter-metrics`.
- **Exponential backoff has no annotation attribute.** Turn it on per name in properties.
- **The facade fallback hides failures from the breaker.** `executeWithFallback` (behind `adhar.resilient(name, op, fallback)` and `adhar.safe`) catches the exception inside the breaker. The breaker records a success, so those failures never open it. If the breaker is already open, the call throws `CallNotPermittedException` instead of running the fallback. Use `@CircuitBreaker(fallbackMethod = ...)` when you need the breaker to open.
- **`FallbackCache` is one synchronized map**, in memory, per instance. Avoid it on methods called very often.
- **Use fixed names.** Event counters and meters are kept per name. Never build names from request data.
- **Other runtimes get the circuit breaker only.** The Quarkus, Micronaut, Helidon and Vert.x adapters each build their own registry (mostly Resilience4j defaults). Annotations, `adhar.resilience.*` names, the endpoint and health are Spring Boot only.
- **Resilience4j's own registries win.** The kit's five registries are defaults. If Resilience4j's Spring Boot auto-configuration is on the classpath (`resilience4j-spring-boot3`, or the Resilience4j starter of Spring Cloud CircuitBreaker), its registries are the ones in the context. In that case, tune named instances under `resilience4j.<type>.instances.<name>.*`; `adhar.resilience.<type>.<name>.*` is read only by the kit's own registries.
- **Two annotation families.** If `resilience4j-spring-boot3` is on the classpath, Resilience4j's own annotation aspects (`io.github.resilience4j.*.annotation.*`) are active too. Use one family per method.

## Next steps

- [Core](/adhar-kit/modules/core) — the lightweight `@Retry` and `RetryUtil` when backoff is all you need
- [Metrics](/adhar-kit/modules/metrics) — where `PlatformMetrics` and the `adhar.resilience.*` meters come from
- [Health](/adhar-kit/modules/health) — the kit's health checks, alongside `CircuitBreakerHealthIndicator`
- [Concepts](/adhar-kit/concepts) — module toggles, auto-configuration and the facade
