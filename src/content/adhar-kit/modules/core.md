---
title: "Core"
section: "Modules"
order: 11
path: "/adhar-kit/modules/core"
---

# Core

`adhar-kit-core` is a box of small, everyday tools: types that return an error as a value instead of throwing (`Result`, `Either`, `Try`), reusable rules (`Specification`), retry with growing waits, async work that keeps your log context, memoization, lazy setup, type conversion and unique, time-ordered IDs (Snowflake). Use it so that every service does these things the same way, instead of each one writing its own. On Spring Boot it also gives you a bounded async thread pool, a `CoreFacade` bean and the `@Retry`, `@Memoize` and `@Async` annotations.

## At a glance

| | |
|---|---|
| Artifact | `com.adhar.kit:adhar-kit-core` (package `com.adhar.kit.core`) |
| Module toggle | None. `adhar.getUtils()` is not gated by `adhar.kit.modules.*`. The Spring auto-configuration has its own switch, `adhar.core.enabled` (default `true`) |
| Facade | `CoreFacade`: `adhar.getUtils()`, `CoreFacade.getInstance()`, or the Spring bean |
| Dependencies | Required: `spring-boot-starter-webmvc`, `spring-boot-starter-validation`, Jackson (`jackson-databind`, `jackson-datatype-jsr310`), `commons-lang3`, `commons-collections4`, `commons-codec`, Guava. Optional: `spring-boot-autoconfigure`, `spring-context`, `spring-aop`, `aspectjweaver` |
| Frameworks | `CoreAutoConfiguration` and the annotations are Spring Boot only. `CoreFacade.getInstance()` and every utility and value type work in any JVM |

## Quick start

**1. Add the module and AspectJ.** Without `aspectjweaver`, the annotation setup is skipped and the annotations do nothing.

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-core</artifactId>
    <version>0.1.0</version>
</dependency>
<dependency>
    <groupId>org.aspectj</groupId>
    <artifactId>aspectjweaver</artifactId>
</dependency>
```

**2. Size the thread pool and name the node in `application.yaml`.** These are the defaults, except `node-id`.

```yaml
adhar:
  core:
    aspects:
      enabled: true           # @Retry, @Memoize and @Async work
    async:
      pool-size: 10           # threads kept ready for @Async work
      max-pool-size: 50       # extra threads start only when the queue is full
      queue-capacity: 100     # tasks that wait for a free thread
    snowflake:
      node-id: 7              # 0-1023, different on every replica; -1 picks one from the host name
```

**3. Retry a call and return the result as a value.** Put `@Retry` on the bean that does the I/O, and call it from **another** bean so the call passes through Spring's proxy.

```java
import com.adhar.kit.core.annotation.Retry;
import com.adhar.kit.core.pattern.Result;
import com.adhar.kit.core.pattern.Specification;
import java.io.IOException;
import java.util.concurrent.TimeoutException;
import org.springframework.stereotype.Component;
import org.springframework.stereotype.Service;

@Component
public class GatewayClient {

    private final PaymentGateway gateway;

    public GatewayClient(PaymentGateway gateway) {
        this.gateway = gateway;
    }

    @Retry(maxAttempts = 3,
           backoff = @Retry.Backoff(delay = 1000, maxDelay = 30000, multiplier = 2.0),  // 1 s, 2 s, ... up to 30 s
           retryOn = { IOException.class, TimeoutException.class })                    // only these are retried
    public PaymentResult charge(PaymentRequest request) throws IOException {
        return gateway.charge(request);
    }
}

@Service
public class PaymentService {

    private static final Specification<Account> ELIGIBLE =
            Specification.<Account>where(a -> a.balance().signum() > 0)
                         .and(a -> !a.blocked());

    private final GatewayClient client;

    public PaymentService(GatewayClient client) {
        this.client = client;
    }

    public Result<PaymentResult, String> pay(Account account, PaymentRequest request) {
        if (!ELIGIBLE.test(account)) {
            return Result.failure("account not eligible");
        }
        return Result.of(() -> client.charge(request))   // Result<PaymentResult, Exception>
                     .mapError(Exception::getMessage);
    }
}
```

Handle the outcome with `ifSuccess` / `ifFailure` (there is no `onSuccess`):

```java
payments.pay(account, request)
        .ifSuccess(r -> log.info("charged {}", r.reference()))
        .ifFailure(err -> log.warn("declined: {}", err));
```

> **Check:** make the gateway fail once. The log shows one WARN for the failed attempt, then the call succeeds. After the last failed attempt it logs at ERROR.

`retryOn` defaults to `Exception.class`. Narrow it so a validation error is not retried. An exception that does not match is thrown again at once. After the last attempt, the original exception is thrown.

## How it works

Core has two layers. The lower one is plain static helpers and immutable value types; you can call them from a `main()`. The upper one is `CoreAutoConfiguration`, which adds Spring beans when Spring Boot is present.

```diagram
nkb-core-layers
```

> **Warning:** the Spring `CoreFacade` bean and `CoreFacade.getInstance()` are **two different objects**, each with its own thread pool and its own `SnowflakeIdGenerator`. `adhar.getUtils()` returns the static one, not the bean, unless you install the bean with an `AdharFacadeCustomizer` (`facade -> facade.setUtils(coreFacade)`).

| | Spring bean | `CoreFacade.getInstance()` |
|---|---|---|
| Thread pool | `adharCoreAsyncExecutor` (bounded, carries context) | Fixed pool of `availableProcessors() * 2` daemon threads, no context carried |
| Snowflake node id | `adhar.core.snowflake.node-id`, else picked automatically | Picked automatically |
| `ObjectMapper` | The `objectMapper` bean | Its own, with `JavaTimeModule` |

The *MDC* is the logging context: key-value pairs (such as `correlationId`) added to every log line. The async pool wraps a `ThreadPoolExecutor` in a `ContextPropagatingExecutor`, so the MDC follows each task to its thread:

```diagram
nkb-core-context-executor
```

**How the pool fills.** It uses daemon platform threads and `CallerRunsPolicy`. Threads grow to `pool-size`, then work waits in the queue, and only a full queue adds threads up to `max-pool-size`. When both are full, the task runs on the thread that submitted it. Nothing is rejected, but your request threads slow down. When the app stops, the bean's `shutdown()` stops new work and lets queued tasks finish; nothing is interrupted.

## More ways to use it

### `@Async` and `@Memoize`

*Memoize* means "remember the answer for these arguments, and return it next time without running the method".

```java
import com.adhar.kit.core.annotation.Async;     // not Spring's @Async
import com.adhar.kit.core.annotation.Memoize;
import java.math.BigDecimal;
import java.util.concurrent.CompletableFuture;

@Service
public class ReportService {

    @Async(timeout = 5000)                       // ms; 0 = no timeout
    public CompletableFuture<Report> build(String id) {
        return CompletableFuture.completedFuture(render(id));
    }

    @Memoize(value = "fx", ttl = 60_000)         // ttl in ms; -1 (default) = never expires
    public BigDecimal rate(String currency) {
        return fxClient.fetch(currency);
    }
}
```

`@Async` sends only `void` and `CompletableFuture` methods to `adharCoreAsyncExecutor`. Any other return type logs a warning and runs on the caller's thread. A failing `void` method is logged at ERROR and otherwise lost.

### Without Spring

```java
CoreFacade core = CoreFacade.getInstance();
long id = core.generateSnowflakeId();
String json = core.toJson(order);
String hash = core.generateSHA256(payload);
Order loaded = core.retryWithBackoff(() -> repo.load(key), 3, Duration.ofMillis(200), Duration.ofSeconds(5));
```

### API summary

| Type | What you use |
|---|---|
| `CoreFacade` | `generateId` (32-char UUID without hyphens), `generateUUID`, `generateShortId` (8 chars), `generateSnowflakeId`, `toJson`, `toPrettyJson`, `fromJson`, `retryWithBackoff`, `executeAsync`, `generateHash`, `generateMD5`, `generateSHA256`, `isBlank`, `nullSafe`, `truncate` |
| `Result<T, E>` | `success`, `failure`, `of(Callable)`, `fromOptional`, `combine`; `map`, `flatMap`, `mapError`, `recover`, `fold`, `match`, `ifSuccess`, `ifFailure`, `getOrDefault`, `orElseGet`, `getOrThrow`, `toOptional` |
| `Either<L, R>`, `Try<T>` | A left or a right value (`left`, `right`, `fromResult`); a caught exception (`Try.of(Callable)`) |
| `Specification<T>` | A `Predicate<T>` with `and`, `or`, `negate`, `where`, `alwaysTrue`, `alwaysFalse`, `filter`, `findFirst`, `anyMatch`, `allMatch` |
| `RetryUtil` | `execute(op, maxRetries, delayMs)`, `executeWithBackoff(op, maxRetries, delay, multiplier[, maxDelay, retryOn])` |
| `AsyncUtil` | `runAsync`, `supplyAsync`, `executeInParallel`, `waitAll`, `executeWithTimeout`, `setExecutor`, `shutdown` |
| `Lazy<T>`, `Memoizer<K, V>` | Create once on first use (`Lazy.of`); a per-key cache with optional TTL in ms and a lock per key |
| `ContextPropagatingExecutor`, `ContextSnapshot`, `ContextSnapshotRegistry` | The pool wrapper, and the plug-in point that decides what moves to the new thread |
| `TypeConverter` | `convert`, `objectToMap`, `mapToObject`, `parseDate`, `parseDateTime`, `canConvert`, `registerConverter` (`TypeConverterSpi`) |
| `Observable<T>` | In-process `subscribe` / `notifyObservers` with a `Subscription` handle |
| `SnowflakeIdGenerator` | `nextId`, `getNodeId`, static `extractTimestamp` / `extractNodeId` / `extractSequence` |

### Carry more than the MDC

The default registry holds `MdcContextSnapshot`, plus any `ContextSnapshot` listed in `META-INF/services/com.adhar.kit.core.util.ContextSnapshot`. To carry another thread-local value, such as [Commons](/adhar-kit/modules/commons)' `TenantContext`, write a snapshot:

```java
public final class TenantContextSnapshot implements ContextSnapshot {
    public Object capture()           { return TenantContext.getTenantId(); }
    public void restore(Object token) { TenantContext.setTenantId((String) token); }
    public void reset()               { TenantContext.clear(); }
}
```

Register it through `META-INF/services`. A `ContextPropagatingExecutor` copies the registry's snapshots when it is created. So `ContextSnapshotRegistry.getDefault().register(...)` at runtime does not reach `adharCoreAsyncExecutor` once that bean exists; it affects only pools created later.

### Snowflake IDs

A Snowflake ID is a positive 64-bit `long` that sorts by creation time. The epoch is `2024-01-01T00:00:00Z`. The bits are 41 for time, 10 for the node and 12 for a sequence, so one generator makes up to 4096 IDs per millisecond. `nextId()` is `synchronized`. Past 4096 in one millisecond, it waits for the next millisecond. If the clock moves backwards, it logs a warning and waits for the clock to catch up while holding the lock, so every caller stalls for that long. The node id is chosen in this order:

1. A non-negative constructor argument (the Spring bean passes `adhar.core.snowflake.node-id`). Above 1023 throws `IllegalArgumentException`.
2. The `adhar.core.snowflake.node-id` JVM system property.
3. The `ADHAR_SNOWFLAKE_NODE_ID` environment variable.
4. `Math.floorMod(hostname.hashCode(), 1024)`.
5. A `SecureRandom` value, if the host name cannot be found.

In steps 2–3, a value that is not a number or is out of range logs a warning and falls through to the host name hash.

**Retry logging.** Each failed attempt logs at WARN; giving up logs at ERROR. The wait between attempts sleeps the calling thread.

## Configuration

All keys bind to `AdharCoreProperties` (`adhar.core`).

| Property | Type | Default | What it does |
|---|---|---|---|
| `adhar.core.enabled` | boolean | `true` | Main switch for `CoreAutoConfiguration` |
| `adhar.core.aspects.enabled` | boolean | `true` | Registers `RetryAspect`, `MemoizeAspect`, `AsyncAspect` (also needs AspectJ) |
| `adhar.core.snowflake.node-id` | long | `-1` | Node id for the bean's generator, 0–1023. `-1` picks one automatically |
| `adhar.core.async.pool-size` | int | `10` | Threads kept in `adharCoreAsyncExecutor` |
| `adhar.core.async.max-pool-size` | int | `50` | Most threads (at least `pool-size`) |
| `adhar.core.async.queue-capacity` | int | `100` | Tasks that can wait in the queue |
| `adhar.core.async.thread-name-prefix` | string | `adhar-async-` | Start of each worker thread's name |
| `adhar.core.async.keep-alive-seconds` | int | `60` | How long an extra idle thread stays before it stops |

`AdharCoreProperties` also accepts `adhar.core.async.enabled`, `adhar.core.retry.*`, `adhar.core.circuit-breaker.*`, `adhar.core.cache.*` and `adhar.core.validation.*`, but **no code reads them**. `@Retry` uses its own defaults (`maxAttempts = 3`, `delay = 1000`, `multiplier = 2.0`, `maxDelay = 30000`); set values on the annotation.

Replace any bean by defining one with the same name or type: `adharCoreAsyncExecutor` (matched by name), `ObjectMapper`, `CoreFacade`, and each aspect.

## Limits

- **Calling from the same class skips every annotation.** `@Retry`, `@Memoize` and `@Async` work through Spring proxies. `this.method()` runs the raw method, with no warning. Without `aspectjweaver`, or with `adhar.core.aspects.enabled=false`, they do nothing.
- **Generators with the same node id make the same IDs.** Two `SnowflakeIdGenerator`s with the same node id keep separate counters and can produce identical IDs. The Spring bean and `CoreFacade.getInstance()` (which `adhar.getUtils()` returns) each own one, and both pick the same host name hash. Use only one of them, and set `ADHAR_SNOWFLAKE_NODE_ID` per replica (a StatefulSet ordinal works).
- **A task run on the caller's thread clears its MDC.** The MDC snapshot resets with `MDC.clear()`. When `CallerRunsPolicy` runs a task on the submitting thread, that thread's MDC is cleared when the task ends. The request then loses its `correlationId` until it ends.
- **Thread-local values other than the MDC stay behind** unless you register a `ContextSnapshot`. Tracing context is separate; see [Tracing](/adhar-kit/modules/tracing).
- **`Memoizer` has no size limit.** Values and per-key locks are never cleaned up. An expired entry is replaced only when its key is read again. Memoize a small, fixed set of keys (currency codes, feature names), never user or order ids; use [Cache](/adhar-kit/modules/cache) for those. `@Memoize` keys on class, method, parameter types and `Arrays.deepToString(args)`, so good `toString()` methods on arguments make good keys.
- **`AsyncUtil` has its own pool** (`availableProcessors()` threads, no context carried) unless you call `setExecutor`.
- **`CoreFacade.retryWithBackoff` retries every exception** and wraps the final failure in a `RuntimeException`. The `long` version adds random jitter and has no cap on the wait; the `Duration` version caps it at `maxDelay`.
- **`RetryUtil.RetryPolicy` is only a value.** No method in core accepts it.
- **Core brings dependencies with it.** `spring-boot-starter-webmvc` and `spring-boot-starter-validation` are compile dependencies, so they land on any classpath that adds core.

## Next steps

- [Commons](/adhar-kit/modules/commons) — the MDC keys and `TenantContext` that the pool carries
- [Resilience](/adhar-kit/modules/resilience) — circuit breakers, bulkheads and rate limiters beyond a retry loop
- [Cache](/adhar-kit/modules/cache) — a managed, bounded cache when `Memoizer` is not enough
- [Concepts](/adhar-kit/concepts) — how facades and module toggles fit together
