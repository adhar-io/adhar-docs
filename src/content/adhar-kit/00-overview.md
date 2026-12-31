---
title: "Overview"
section: "Get Started"
order: 1
path: "/adhar-kit"
---

# Overview

**Adhar Kit** is a set of Java libraries for the jobs every service needs besides its business logic: logging, metrics, tracing, retries, caching, security, database access, messaging and more. You add one dependency and inject one object, `AdharFacade`. Then you call `adhar.count(...)` or `adhar.cached(...)` instead of wiring six different libraries yourself.

## At a glance

| | |
|---|---|
| What it is | 30 Maven artifacts: 28 library modules, plus `adhar-kit-bom` and `adhar-kit-parent` |
| Coordinates | `com.adhar.kit:<artifactId>:0.1.0` |
| Entry point | `com.adhar.kit.starter.AdharFacade`, in `adhar-kit-starter` |
| Java | 25 or later. The jars are built for Java 25 |
| Spring Boot | 4.2 or later, `status:complete`. The starter sets everything up for you |
| Quarkus 4, Micronaut 5, Helidon 4.5, Vert.x 5 | `status:complete`. See [Framework Support](/adhar-kit/frameworks) for what is Spring Boot only |
| License | Apache 2.0 |
| Source | [github.com/adhar-io/adhar-kit](https://github.com/adhar-io/adhar-kit) |

## A taste

```java
import com.adhar.kit.starter.AdharFacade;
import org.springframework.stereotype.Service;

@Service
public class OrderService {
    private final AdharFacade adhar;

    public OrderService(AdharFacade adhar) { this.adhar = adhar; }

    public Order createOrder(OrderRequest request) {
        if (!adhar.hasPermission("order:create")) throw new SecurityException("order:create");
        adhar.logInfo("Creating order for user {}", adhar.currentUserId());
        adhar.count("orders.created");

        // traced + timed + circuit breaker + fallback in one call
        return adhar.safe("create-order",
            () -> adhar.transactional(() -> {
                Order order = adhar.save(new Order(adhar.currentUserId()));
                adhar.publish("order-events", order);
                return order;
            }),
            () -> queueForLater(request));
    }
}
```

`Order`, `OrderRequest` and `queueForLater` are your own code. That one constructor parameter replaces six: a metrics registry, a tracer, a circuit-breaker registry, a repository, a message template and a security helper. `save` and `transactional` need a configured database.

## How it works

```diagram
kit-facade-layers
```

- **A facade is a simple front door to a library.** Each module has one: `MetricsFacade`, `CacheFacade`, `SecurityFacade`, `CircuitBreakerFacade` and so on. You can use any module on its own, without the starter.
- **`AdharFacade` is one front door to all of them.** It has one getter per module (`getMetrics()`, `getCache()`, `getAi()`, …). It also has shortcuts that combine modules, such as `safe(...)` (traced, timed, circuit breaker and fallback) and `cached(...)` (read from the cache, or compute and store).
- **Modules switch on and off.** On Spring Boot, `adhar.kit.modules.<id>` in `application.yaml` decides which getters work. A switched-on module is built the first time you use it. A switched-off one throws an error that names the setting.
- **It works with any framework.** `AdharFacade` is a plain class with no framework annotations. A small adapter per framework hands it to your container.

[Concepts](/adhar-kit/concepts) explains each idea in more detail.

## What is in the box

| Group | Modules |
|---|---|
| Foundation | commons, core, config, logging, metrics, tracing, cache, resilience, health, persistence |
| Integration | messaging, grpc, graphql, notification, docs |
| Platform and advanced | security, event-sourcing, analytics, batch, temporal, ai, dapr, kubernetes, perf-profiler |
| Tooling | starter, maven-plugin, test-commons, rewrite |
| Build | bom, parent |

The [Modules Overview](/adhar-kit/modules/overview) describes each module, its switch and what it depends on.

## Three ways to add it

| You want | Add | Read |
|---|---|---|
| Everything, behind `AdharFacade` | `adhar-kit-starter` | [Quick Start](/adhar-kit/quickstart) |
| Only some modules | the `adhar-kit-bom` import, then each module | [Modules Overview](/adhar-kit/modules/overview#picking-only-what-you-need) |
| The kit's build settings for a new service | `adhar-kit-parent` as your parent POM | [Quick Start](/adhar-kit/quickstart#choose-how-to-depend-on-the-kit) |

## How it relates to the Adhar Platform

Adhar Kit is a library inside your application. The [Adhar Platform](/docs) is the infrastructure your application can run on. You can use either one without the other. The kit runs on a laptop or on any Kubernetes cluster. The platform's Spring Boot templates (web, hexagonal, batch and Temporal worker) already use `adhar-kit-parent` and `adhar-kit-starter`, so a new service from one of them starts with the kit set up. The gateway template uses `adhar-kit-parent` and picks single modules. The other templates, Quarkus included, do not use the kit.

## Where to go next

Read the Get Started pages in order:

1. [Quick Start](/adhar-kit/quickstart): a running Spring Boot service that uses `AdharFacade`.
2. [Concepts](/adhar-kit/concepts): facades, switches, auto-configuration and which setting wins.
3. [Framework Support](/adhar-kit/frameworks): what you get on runtimes other than Spring Boot.
4. [Building & Contributing](/adhar-kit/build): build the kit from source and add a module.

Then use the [Modules Overview](/adhar-kit/modules/overview) and the [FAQ](/adhar-kit/faq) as reference.
