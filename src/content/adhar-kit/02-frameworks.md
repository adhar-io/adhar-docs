---
title: "Framework Support"
section: "Get Started"
order: 3
path: "/adhar-kit/frameworks"
---

# Framework Support

`AdharFacade` is a plain Java class, so any framework can hand it to your code. `adhar-kit-starter` ships a small adapter for Spring Boot, Quarkus, Micronaut, Helidon and Vert.x. Spring Boot gets the whole kit. The other runtimes get the facade object, but several modules do not work there yet. This page shows what works on each one.

## At a glance

| Runtime | Minimum | Status | How you get `AdharFacade` |
|---|---|---|---|
| Spring Boot | 4.2 | `status:complete` | Constructor injection; set up for you |
| Quarkus | 4.0 | `status:in-progress` | `@Inject`, from a CDI producer |
| Micronaut | 4.8 | `status:in-progress` | `@Inject`, from a factory you write |
| Helidon MP / SE | 4.2 | `status:in-progress` | `@Inject` (MP) or `HelidonSeBootstrap.adhar()` (SE) |
| Vert.x | 4.5 | `status:in-progress` | `VertxAdharFacadeBootstrap.adhar()` |
| No container | — | `status:in-progress` | `AdharFacade.getInstance()` |

The minimums are the ones the kit declares. The kit itself is built and tested against newer lines: Spring Boot 4.2.0, Quarkus 4.0.1, Micronaut 5.0.2, Helidon 4.5.0 and Vert.x 5.1.2. Only Spring Boot and Quarkus are built on their minimum line. For the others, test on the version you run.

The kit's own tests cover the Spring Boot wiring. The other adapters have no tests in the kit repository.

## How the facade reaches your code

```diagram
nka-framework-adapters
```

The adapters live in `adhar-kit-starter`, in the packages `starter.spring`, `starter.quarkus`, `starter.micronaut`, `starter.helidon` and `starter.vertx`. Each framework is an `<optional>true</optional>` dependency. Every adapter returns the same single instance for the whole process. So a `static` helper or a `main` method that calls `AdharFacade.getInstance()` gets the same object the container injected.

## What works outside Spring Boot

> **Warning:** The starter always puts Spring Boot on the classpath. Modules it needs, such as `adhar-kit-core`, `adhar-kit-persistence` and `adhar-kit-security`, depend on Spring Boot starters. `FrameworkDetector` looks for Spring Boot first. So in a Quarkus, Micronaut, Helidon or Vert.x application that uses the starter, `adhar.currentFramework()` reports `SPRING_BOOT`. Module facades then take their Spring code path, without the Spring beans that path expects.

With the starter in a non-Spring application:

| Feature | What happens |
|---|---|
| `adhar.kit.modules.*` switches | Not read. Every module is on, unless you [create the instance yourself](#gating-modules-outside-spring-boot). |
| Module auto-configuration, banner, `/actuator/adhar` | None. These are Spring Boot features. |
| `getMetrics()`, `count(...)` | Records to Micrometer's global registry, `Metrics.globalRegistry`. |
| `getTracing()`, `traced(...)` | Runs the code without a span (tracing does nothing). `traced` still records the timer. |
| `getResilience()`, `resilient(...)`, `safe(...)` | Throws `UnsupportedOperationException`. |
| Persistence, messaging and security shortcuts (`save`, `publish`, `hasPermission`, …) | Throw `No … configured` until you set a delegate, for example `PersistenceFacade.getInstance().setDelegate(...)`. On Spring Boot, each module's auto-configuration sets it for you. |
| `getHealth()`, `isHealthy()` | A default service backed by a simple registry. |
| Logging, cache, config, `getUtils()` | Work the same as on Spring Boot. |

Tracing and resilience work on Spring Boot because `SpringAdharFacadeConfiguration` builds adapters from the `Tracer` and `CircuitBreakerRegistry` beans. `adhar-kit-tracing` and `adhar-kit-resilience` register those beans.

### Modules without the starter

If you add single modules instead of the starter, Spring Boot is not on the classpath unless a module brings it. Then `MetricsFacade`, `TracingFacade`, `CircuitBreakerFacade` and `HealthFacade` pick an adapter for the detected runtime. Several of those adapters exist in the source but are left out of the published jars:

| Facade | Quarkus | Micronaut | Helidon | Vert.x |
|---|---|---|---|---|
| `MetricsFacade` | Adapter included | Adapter included | Not in jar: throws | Not in jar: throws |
| `TracingFacade` | Throws `UnsupportedOperationException` | Throws `UnsupportedOperationException` | Not in jar: throws | Not in jar: throws |
| `CircuitBreakerFacade` | Not in jar: throws | Not in jar: throws | Not in jar: throws | Not in jar: throws |
| `HealthFacade` | Default, registry-backed | Default, registry-backed | Falls back to the default | Falls back to the default |

"Not in jar" means the module's `pom.xml` leaves that adapter package out of compilation. The facade then fails with `IllegalStateException` (`Failed to create adapter …` or `… adapter not available`).

## How the runtime is detected

`FrameworkDetector` looks for one known class per framework, in a fixed order. It remembers the first match:

| Order | `Framework` | Class it looks for |
|---|---|---|
| 1 | `SPRING_BOOT` | `org.springframework.boot.SpringApplication` |
| 2 | `QUARKUS` | `io.quarkus.runtime.Quarkus` |
| 3 | `MICRONAUT` | `io.micronaut.context.ApplicationContext` |
| 4 | `HELIDON` | `io.helidon.webserver.WebServer` or `io.helidon.microprofile.cdi.Main` |
| 5 | `VERTX` | `io.vertx.core.Vertx` |
| — | `OTHER` | none found |

Read the result with `adhar.currentFramework()`. The first match wins, so a Spring Boot application that also contains Vert.x reports `SPRING_BOOT`. Module facades such as `MetricsFacade` use the same result to pick their implementation.

Detection does not create beans. Each container only turns on its own adapter. `SpringAdharFacadeConfiguration` has `@ConditionalOnClass(name = "org.springframework.boot.SpringApplication")`, and the CDI producers only work inside a CDI container.

## Per-framework setup

### Spring Boot

Auto-configuration registers the bean. Inject it in the constructor. See the [Quick Start](/adhar-kit/quickstart) for a full service.

```java
@Service
public class OrderService {
    private final AdharFacade adhar;
    public OrderService(AdharFacade adhar) { this.adhar = adhar; }
}
```

### Quarkus

You need Quarkus 4.0 or later. `QuarkusAdharFacadeProducer` is a `@Singleton` class with an `@ApplicationScoped` `@Produces` method. Quarkus's CDI container (ArC) finds it through the `META-INF/beans.xml` in the starter jar.

```java
@ApplicationScoped
public class OrderService {
    @Inject AdharFacade adhar;
}
```

The same jar also has `HelidonAdharFacadeProducer` and `MicronautAdharFacadeFactory`, which make the same type. Both are marked as CDI 5 *reserve* beans (`@Reserve`): a reserve bean steps aside when another bean of the same type exists. So on Quarkus 4 the Quarkus producer wins and `@Inject AdharFacade` is not ambiguous.

> **Note:** Quarkus 3 uses CDI 4, which ignores `@Reserve`. There, `@Inject AdharFacade` fails with `AmbiguousResolutionException`. Move to Quarkus 4; the `quarkus-latest` recipe in [Rewrite](/adhar-kit/modules/rewrite) migrates a 3.x app.

### Micronaut

The starter has `MicronautAdharFacadeFactory`, but it is not compiled with Micronaut's annotation processor. So the jar has no bean definitions for Micronaut to find. Write the factory in your own code, where your build runs the processor:

```java
import com.adhar.kit.starter.AdharFacade;
import io.micronaut.context.annotation.Factory;
import jakarta.inject.Singleton;

@Factory
public class AdharFacadeFactory {
    @Singleton
    AdharFacade adharFacade() {
        return AdharFacade.getInstance();
    }
}
```

Then inject it as usual: `@Inject AdharFacade adhar;`.

### Helidon MP

`HelidonAdharFacadeProducer` is the same CDI producer pattern as on Quarkus:

```java
@ApplicationScoped
public class OrderService {
    @Inject AdharFacade adhar;
}
```

If CDI reports an unsatisfied `AdharFacade`, add your own `@ApplicationScoped` class with a `@Produces` method that returns `AdharFacade.getInstance()`.

### Helidon SE

There is no container. Call the bootstrap once and pass the result around:

```java
public static void main(String[] args) {
    AdharFacade adhar = HelidonSeBootstrap.adhar();
    adhar.logInfo("Starting on {}", adhar.currentFramework());
}
```

### Vert.x

`VertxAdharFacadeBootstrap` has three methods:

- `adhar()` returns the single instance.
- `installInto(vertx)` stores it in `vertx.sharedData()`, in the local map `com.adhar.kit.starter.AdharFacade`.
- `from(vertx)` reads it back, and stores it first if needed.

```java
public class OrderVerticle extends AbstractVerticle {
    private final AdharFacade adhar = VertxAdharFacadeBootstrap.adhar();
}
```

### No container

```java
AdharFacade adhar = AdharFacade.getInstance();
```

`getInstance()` creates the instance with every module on. It also applies each `AdharFacadeCustomizer` registered under `META-INF/services/com.adhar.kit.starter.AdharFacadeCustomizer`.

## Gating modules outside Spring Boot

Only the Spring adapter reads `adhar.kit.*` from `application.yaml`. Everywhere else, the first call to `getInstance` decides which modules are on. Create the instance yourself before the container asks for it, for example at the top of `main`:

```java
AdharFacade.getInstance(AdharModuleAccess.of(Map.of(
        "ai", false,
        "dapr", false)));
```

Later `getInstance()` calls, including the adapters', return this instance.

## Migrating between frameworks

Calls on `AdharFacade` do not use framework types. So a move to another framework changes the startup code, the build and the framework's own annotations. It also hits any kit module that does not work yet on the new runtime (see the table above). Framework-specific code, such as Spring Data repositories or Panache entities, still has to be rewritten by hand.

`adhar-kit-rewrite` has OpenRewrite recipes for the simple annotation changes, such as `SpringToQuarkus` and `SpringToMicronaut`, and `quarkus-latest` to move a Quarkus 3 app to 4. See [Rewrite](/adhar-kit/modules/rewrite).

## Next steps

- [Concepts](/adhar-kit/concepts): switches and which setting wins.
- [Quick Start](/adhar-kit/quickstart): a complete service on Spring Boot.
- [Modules Overview](/adhar-kit/modules/overview): what each module adds.
- [FAQ](/adhar-kit/faq): Gradle, native image and other questions.
