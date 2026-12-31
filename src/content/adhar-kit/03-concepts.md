---
title: "Concepts"
section: "Get Started"
order: 4
path: "/adhar-kit/concepts"
---

# Concepts

Every Adhar Kit module follows the same few ideas: one facade per module, one `AdharFacade` over all of them, two kinds of on/off switch, and Spring Boot auto-configuration. Learn these once and you can predict what any module does. The module pages then become simple reference.

## How it works

On Spring Boot, the starter reads your `adhar.*` settings at startup and builds the facade from them:

```diagram
nka-spring-wiring
```

The sections below take each part in turn.

## 1. Two levels of facade

**A facade per module.** A facade is a simple front door to a library. Each module's public API is one class: `MetricsFacade`, `CacheFacade`, `SecurityFacade`, `CircuitBreakerFacade`, `ConfigFacade`, and so on. Each has a static `getInstance()`, so you can use a module without the starter. (The cache uses `CacheFacade.getCache(name)` and a builder instead.)

**`AdharFacade` over all of them.** The starter's `AdharFacade` has 23 getters: one per switchable module, plus `getUtils()` (the `CoreFacade`), which is always on. It also has shortcuts that combine modules:

```java
// Getter: the module's full API
adhar.getMetrics().increment("orders.created");
adhar.getResilience().executeWithFallback("payments", this::charge, this::queue);

// Shortcuts
adhar.traced("op", () -> work());                          // timer around a span
adhar.resilient("svc", () -> call(), () -> fallback());    // circuit breaker + fallback
adhar.safe("op", () -> call(), () -> fallback());          // traced + resilient
adhar.cached("users", id, User.class, () -> db.find(id));  // cache-aside
adhar.transactional(() -> repository.save(order));         // returns the Supplier's value
adhar.publish("order-events", event);
adhar.hasPermission("order:write");
adhar.config("app.region", "eu-west-1");
adhar.uuid();  adhar.toJson(obj);  adhar.async(() -> work());
```

A shortcut is the getters combined:

- `traced(name, op)` is `getMetrics().recordTime(name, () -> getTracing().executeInSpan(name, op))`.
- `safe(name, op, fallback)` is `traced(name, () -> getResilience().executeWithFallback(name, op, fallback))`.

When a shortcut does not fit, use the getter. You lose nothing.

## 2. Modules are separate artifacts

Each module is its own Maven artifact under `com.adhar.kit`. Most depend only on `adhar-kit-commons` (framework detection, `AdharCloudEvent`, DDD annotations, tenant and correlation context). Links between sibling modules are `<optional>true</optional>`, so adding one module never pulls in another. `adhar-kit-starter` is the exception: it depends on 23 modules so that `AdharFacade` can reach them.

See [Modules Overview](/adhar-kit/modules/overview#how-the-modules-depend-on-each-other) for every link.

## 3. Two switches: the facade gate and the module

The kit has two separate kinds of switch. Mixing them up is the most common surprise.

```yaml
adhar:
  kit:
    modules:
      ai: true        # facade gate: adhar.getAi() works
  ai:
    enabled: true     # module switch: the AI module's Spring setup runs
  dapr:
    enabled: false    # module switch: stop the Dapr setup, even though its gate is already off
```

```diagram
nka-two-switches
```

### The facade gate: `adhar.kit.modules.<id>`

A **gate** decides whether an `AdharFacade` getter works. `AdharModuleAccess` holds the gates as a map from module id to on/off. It works on any framework. On Spring Boot, `AdharKitAutoConfiguration` fills it from `adhar.kit.modules.*`. On other runtimes, the same keys are read from system properties, `ADHAR_KIT_MODULES_<ID>` environment variables and MicroProfile Config (and the Micronaut `Environment`). The **same object** goes to `AdharFacade` and to `/actuator/adhar`, so the two always agree.

Every gated getter checks its gate first. A closed gate fails and names the setting to change:

```text
java.lang.IllegalStateException: Adhar Kit module 'ai' is disabled (adhar.kit.modules.ai=false); enable it to use this facade.
```

The 22 ids are `logging`, `metrics`, `tracing`, `resilience`, `cache`, `health`, `messaging`, `persistence`, `security`, `config`, `docs`, `grpc`, `ai`, `analytics`, `kubernetes`, `dapr`, `graphql`, `batch`, `notification`, `event-sourcing`, `perf-profiler` and `rewrite`. On Spring Boot, the first eleven are on by default and the rest are off. On other runtimes, a module nobody switches off is on.

- **Built on first use.** An open module's facade is created the first time you call its getter (behind a `volatile` field and a lock), then reused.
- **Fixed for the life of the instance.** `AdharFacade.getInstance(moduleAccess)` uses its argument only on the call that creates the instance. Later calls ignore it. You cannot change gates while the app runs.
- **Unknown ids are on.** `AdharModuleAccess.of(map)` treats any id missing from the map as on.
- **Set in configuration or in code.** The Quarkus, Micronaut, Helidon and Vert.x adapters read the switches from configuration (see [Framework Support](/adhar-kit/frameworks#gating-modules-outside-spring-boot)). To decide in code instead, create the instance yourself before the container asks for it:

```java
AdharFacade adhar = AdharFacade.getInstance(
        AdharModuleAccess.of(Map.of("ai", false, "dapr", false)));
```

### The module switch: `adhar.<module>.enabled`

Each module has its own Spring Boot auto-configuration (the code that creates its beans at startup), behind its own setting. It is on when the setting is missing, and the facade gate does **not** affect it. For example, with the starter on the classpath, the Dapr and analytics setups run even though `adhar.kit.modules.dapr` and `adhar.kit.modules.analytics` are `false`.

| Module | Switch (default `true`) | Also needs |
|---|---|---|
| ai, analytics, config, core, dapr, docs, event-sourcing, grpc, health, kubernetes, logging, messaging, metrics, notification, persistence, resilience, rewrite, security, tracing | `adhar.<module>.enabled` | grpc: `io.grpc.Server`; persistence: a configured database; health: Spring Boot |
| perf-profiler | `adhar.profiler.enabled` | A `MeterRegistry` class |
| cache | `adhar.cache.enabled`; aspects: `adhar.cache.aspects.enabled` | Kafka sync is off until `adhar.cache.kafka.enabled=true` |
| graphql | `adhar.graphql.enabled` | `graphql-java` and Spring GraphQL |
| batch | `adhar.batch.enabled` | A Spring Batch `Job` bean |
| temporal | `adhar.temporal.enabled` | Not in the starter: add `adhar-kit-temporal` yourself |
| commons | always on | — |

Messaging's transactional outbox is off until `adhar.messaging.outbox.enabled=true`.

## 4. Auto-configuration and discovery

On Spring Boot you do not import anything. Startup goes like this:

1. Each module lists its `@AutoConfiguration` classes in `META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports`. Spring Boot reads that file.
2. `AdharKitAutoConfiguration` runs when `adhar.kit.enabled` is `true` or missing. It builds `AdharModuleAccess`, the module registry and the graceful-shutdown helper. It prints the banner. It also registers the actuator endpoint when Spring Boot Actuator is present.
3. `SpringAdharFacadeConfiguration` runs next and creates the `AdharFacade` bean. It looks for a Micrometer `Tracer` bean and a Resilience4j `CircuitBreakerRegistry` bean, which `adhar-kit-tracing` and `adhar-kit-resilience` provide. It plugs them into the facade for tracing and circuit breaking.

With `adhar.kit.enabled: false`, step 2 is skipped, but the `AdharFacade` bean is still created, with every module on.

Other runtimes find the facade through their own container: CDI on Quarkus and Helidon MP, a `@Factory` on Micronaut, and a static bootstrap on Helidon SE and Vert.x. See [Framework Support](/adhar-kit/frameworks).

## 5. Annotations and aspects

Most modules also offer annotations. An **aspect** is code Spring runs around your method when it sees the annotation. The aspects call the same module code as the facade, so you can mix both styles.

| Module | Example annotations | Implemented by |
|---|---|---|
| Resilience | `@CircuitBreaker`, `@Retry`, `@RateLimit`, `@Bulkhead`, `@TimeLimiter` | `ResilienceAspect` |
| Metrics | `@Timed`, `@Counted`, `@Gauged`, `@Histogram`; `@Measured`, `@MonitorPerformance` | `MetricsAspect`, `EnhancedMetricsAspect`; `MetricsInterceptor` |
| Tracing | `@NewSpan`, `@ContinueSpan`, `@AsyncSpan`, `@SpanTag` | `TracingAspect` |
| Logging | `@Loggable`, `@Audit`, `@LogExecutionTime`, `@Sensitive` | `LoggableAspect`, `AuditAspect`, … |
| Cache | `@Cacheable`, `@CachePut`, `@CacheEvict`, `@CacheLock` | `CachingAspect`, `CacheLockAspect` |
| Security | `@RequiresRole`, `@RequiresPermission` | `AccessControlAspect` |
| Commons | `@Idempotent` | `IdempotencyAspect` |
| Perf Profiler | `@Profiled` | `ProfilingAspect` |

```diagram
kit-annotation-vs-facade
```

Use an annotation when the job covers a whole method and you want it visible in the signature. Use a facade call when it covers part of a method, needs a name computed at runtime, or runs only sometimes.

> **Note:** Aspects work through Spring AOP proxies. A method that calls another annotated method on the same object skips the aspect. Facade calls do not have this gap.

## 6. Configuration precedence

The keys work as layers, from the outside in:

1. **`adhar.kit.enabled`**: the starter's banner, registry, endpoint and gates. On when missing.
2. **`adhar.kit.modules.<id>`**: the facade gate. A closed getter throws, whatever its module's settings say.
3. **`adhar.<module>.enabled`**: whether the module's own auto-configuration runs.
4. **`adhar.<module>.*`**: the module's settings, read by `@ConfigurationProperties`, such as `adhar.security.jwt.issuer-uri` or `adhar.docs.title`.
5. **The framework's own order of sources**: which file, profile or environment variable supplies a key. The kit does not change it. On Spring Boot, relaxed binding makes `adhar.kit.modules.event-sourcing` and `ADHAR_KIT_MODULES_EVENTSOURCING` the same key.

Inside the application, `adhar-kit-config` adds its own merge. `ConfigFacade` reads several `ConfigSource`s (file, environment, Kubernetes ConfigMap, Vault, Consul, Dapr). A higher `getPriority()` wins over a lower one. The default priority is `100`.

## See what is switched on

- **The banner** lists the detected runtime and which facade gates are open and closed.
- **`GET /actuator/adhar`** returns the version and every gate's state; `GET /actuator/adhar/{id}` returns one. It needs Spring Boot Actuator and `adhar` in `management.endpoints.web.exposure.include`. `adhar-kit-security` protects it like any other path.

Neither shows the module switches (`adhar.<module>.enabled`). For those, use Spring Boot's `/actuator/conditions`.

## Testing

- **Mock the whole facade.** `AdharFacade` is a plain class, so Mockito can mock it.
- **Replace one module's facade.** Every getter has a setter, such as `adhar.setMetrics(stub)`.
- **Register a customizer.** Spring applies each `AdharFacadeCustomizer` bean, in order, right after it creates the facade. Outside Spring, register it under `META-INF/services/com.adhar.kit.starter.AdharFacadeCustomizer`. It runs once, when `getInstance()` creates the instance.

```java
@Bean
AdharFacadeCustomizer stubMetrics(MetricsFacade stub) {
    return facade -> facade.setMetrics(stub);
}
```

`AdharFacade.resetForTesting()` clears the instance between tests. Code that still holds the old instance can break, so never call it from production code.

## Conventions

- Packages are `com.adhar.kit.<module>.*`. The cache and logging modules are the exception: they still use `com.adhar.adharkit.cache` and `com.adhar.adharkit.logging`.
- `AdharCloudEvent` (`com.adhar.kit.commons.event`) is the kit's CloudEvents 1.0 message wrapper.
- Framework-specific dependencies are `<optional>true</optional>`, so you pull in only the runtime you use.

## Next steps

- [Framework Support](/adhar-kit/frameworks): how each runtime gets the facade, and what works there.
- [Modules Overview](/adhar-kit/modules/overview): every module, its gate id and its dependencies.
- [Quick Start](/adhar-kit/quickstart): put these ideas into a running service.
- [Building & Contributing](/adhar-kit/build): the rules a new module follows.
