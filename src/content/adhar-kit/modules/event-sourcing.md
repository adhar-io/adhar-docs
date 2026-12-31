---
title: "Event Sourcing"
section: "Modules"
order: 25
path: "/adhar-kit/modules/event-sourcing"
---

# Event Sourcing

*Event sourcing* means you store every change as an event ("OrderCreated", "OrderCancelled") instead of only the latest state. You rebuild the current state by replaying the events, like a bank balance worked out from the list of transactions. `adhar-kit-event-sourcing` gives you the event store (in-memory, JPA or Dapr), an `AggregateRoot` base class, a repository that replays and snapshots, read models (projections), catch-up subscriptions, event upgraders and step-by-step sagas. Use it when the history itself is the record you must keep, or when reads and writes need different models.

## At a glance

| | |
| --- | --- |
| Artifact | `com.adhar.kit:adhar-kit-event-sourcing` |
| Module toggle | `adhar.kit.modules.event-sourcing` (default `false`) gates `adhar.getEventStore()` (see [The facade](#the-facade) before you use it) |
| Module switch | `adhar.event-sourcing.enabled` (default `true`) gates `EventSourcingAutoConfiguration` |
| Entry points | `AggregateRepository`, `RetryingAggregateRepository`, `EventStore`, `ProjectionManager`, `SagaManager` (Spring beans); `EventSourcingFacade` |
| Dependencies | Required: `adhar-kit-commons`, `jackson-databind`. Optional: `spring-boot-starter-data-jpa` (JPA store), `spring-kafka` (Kafka bus), `adhar-kit-dapr` (Dapr store and bus) |
| Frameworks | Spring Boot sets up every bean. Elsewhere, create the classes yourself; they are plain Java |

## Quick start

**1. Add the module.**

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-event-sourcing</artifactId>
    <version>0.1.0</version>
</dependency>
```

**2. Pick a store in `application.yaml`.**

```yaml
adhar:
  event-sourcing:
    event-store-type: in-memory   # fine to start; events are lost on restart. Use jpa or dapr to keep them
    snapshot-interval: 100        # save a snapshot every 100 versions
    retry-max-attempts: 3         # tries in executeWithRetry when another writer got there first
```

For durable storage, add `spring-boot-starter-data-jpa` and a datasource, and set `event-store-type: jpa`.

**3. Write an aggregate.** An *aggregate* is one thing whose history you keep, such as one order. Extend `AggregateRoot`, give it a no-argument constructor, and change state only in `apply`.

```java
import com.adhar.kit.eventsourcing.core.AggregateRoot;
import com.adhar.kit.eventsourcing.core.DomainEvent;
import java.time.Instant;
import java.util.UUID;

public class Order extends AggregateRoot {
    private String status;

    public static Order create(String id) {
        Order order = new Order();
        order.applyEvent(new DomainEvent(UUID.randomUUID().toString(), id, "Order",
                1, "OrderCreated", "{}", Instant.now()));                 // first event is version 1
        return order;
    }

    public void cancel(String reason) {
        if ("SHIPPED".equals(status)) throw new IllegalStateException("already shipped");
        applyEvent(new DomainEvent(UUID.randomUUID().toString(), getAggregateId(), "Order",
                getVersion() + 1, "OrderCancelled", "{\"reason\":\"" + reason + "\"}", Instant.now()));
    }

    @Override
    protected void apply(DomainEvent event) {
        setAggregateId(event.aggregateId());    // required: applyEvent does not set the id
        switch (event.eventType()) {
            case "OrderCreated" -> status = "NEW";
            case "OrderCancelled" -> status = "CANCELLED";
            default -> { }
        }
    }
}
```

This code follows two rules:

- **`applyEvent` does not set the aggregate id.** Set it in `apply`, or a loaded aggregate saves under a `null` id.
- **`applyEvent` sets `version = event.version()` and never adds one.** So each new event must carry `getVersion() + 1`.

**4. Save and change it.**

```java
import com.adhar.kit.eventsourcing.repository.AggregateRepository;
import com.adhar.kit.eventsourcing.repository.RetryingAggregateRepository;
import org.springframework.stereotype.Service;

@Service
public class OrderService {
    private final AggregateRepository repository;
    private final RetryingAggregateRepository orders;

    public OrderService(AggregateRepository repository, RetryingAggregateRepository orders) {
        this.repository = repository;
        this.orders = orders;
    }

    public void open(String orderId) {
        repository.save(Order.create(orderId));
    }

    public void cancel(String orderId, String reason) {
        orders.executeWithRetry(orderId, Order.class, order -> order.cancel(reason));
    }
}
```

> **Check:** after `open("o-1")` and `cancel("o-1", "test")`, `eventStore.getEvents("o-1")` returns two events, versions 1 and 2.

`AggregateRoot` is not thread-safe. One instance belongs to one command on one thread.

## How it works

A command loads an aggregate by replaying its events, decides, and creates new events. `AggregateRepository.save` adds them to the stream under an *expected version*, then publishes each one to the `EventBus`. The bus feeds projections, sagas and catch-up subscriptions.

```diagram
kit-event-sourcing-flow
```

Three rules hold it together:

1. **Events never change and are only added.** To undo something, add an event that reverses it.
2. **The version guards against two writers.** `saveEvents(id, events, expectedVersion)` throws `ConcurrencyException(aggregateId, expected, actual)` when another writer saved first.
3. **Snapshots and projections are derived.** You can delete both and rebuild them from the stream.

`event-store-type` picks the store. The default is `in-memory`. `jpa` falls back to in-memory when the app has no `EntityManagerFactory`. An unknown value creates no `EventStore`, so startup fails.

| Store | What survives a restart | Two-writer check |
| --- | --- | --- |
| `in-memory` (default) | Nothing | A `synchronized` check-and-add per aggregate. Correct within one JVM |
| `jpa` | Events, snapshots, projection positions, saga state | Reads the stream, compares the last `version`, then `saveAll`. **This races:** no lock, no transaction, no unique constraint on `(aggregate_id, version)` |
| `dapr` | Events only (one document per aggregate, key `es:<aggregateId>`) | Version compare plus an ETag conditional write. Safe across replicas when the state component supports ETags |

### `executeWithRetry`

It reloads the aggregate, runs your command and saves, up to `retry-max-attempts` times:

- It retries **only** `ConcurrencyException`. Anything else is thrown on the first attempt.
- There is no wait between attempts.
- When attempts run out, it throws the last `ConcurrencyException`.
- **Your command runs again on every attempt.** Keep it free of outside effects (mail, API calls).

`AggregateRepository.load(id, type)` throws `IllegalStateException` when the stream is empty and no snapshot was restored.

## More ways to use it

### A projection

A *projection* turns events into a read model, such as an order-summary table.

```java
import com.adhar.kit.eventsourcing.core.DomainEvent;
import com.adhar.kit.eventsourcing.projection.Projection;
import java.util.Set;

public class OrderSummaryProjection implements Projection {
    @Override public String getName() { return "order-summary"; }
    @Override public Set<String> interestedEventTypes() { return Set.of("OrderCreated", "OrderCancelled"); }
    @Override public void handle(DomainEvent event) {
        // insert-or-update, safe to repeat: a rebuild applies every event again over existing data
    }
}
```

Projection beans are not found automatically. Register each one: `projectionManager.register(new OrderSummaryProjection())`. Rebuild with `projectionManager.rebuild("order-summary", eventStore)`.

### A saga

A *saga* is a multi-step process across services. If a step fails, earlier steps are undone in reverse.

```java
import com.adhar.kit.eventsourcing.saga.SagaDefinition;
import com.adhar.kit.eventsourcing.saga.SagaStep;

sagaManager.register(SagaDefinition.builder("checkout")
        .startEventType("OrderPlaced")
        .step(SagaStep.of("reserve-stock", ctx -> stock.reserve(ctx.correlationId()),
                                           ctx -> stock.release(ctx.correlationId())))   // undo
        .step(SagaStep.builder("charge")
                .action(ctx -> payments.request(ctx.correlationId()))
                .awaitEventType("PaymentCaptured")    // wait for this event
                .failureEventType("PaymentFailed")    // or fail on this one
                .build())
        .build());
```

- A step with `awaitEventType` pauses until that event arrives. Otherwise the next step runs at once.
- Events match a saga by their `aggregateId`. A saga with a `null` correlation id matches every event.
- On failure (the action throws, or `failureEventType` arrives), earlier steps are undone in reverse. The failing step itself is not undone.
- An undo that throws does not stop the others, but the final status is `FAILED` instead of `COMPENSATED`.

### Snapshots and upcasters

- **Snapshots** save the state at one version, so loading does not replay everything. Override `createSnapshotState()` and `restoreFromSnapshot(state, version)`. Both throw by default, which turns snapshots off for that type. The state is a `String` you write and read yourself. `AggregateRepository.save` writes one when the version passes a multiple of `snapshot-interval`.
- **Upcasters** upgrade old event formats as they are read. Publish `EventUpcaster` beans (`supports(eventType, version)`, `upcast(event)`). The stores apply the `UpcasterChain` on read. The bus never does. So a projection fed live sees raw events, while the same projection rebuilt from the store sees upgraded ones.

### The facade

`EventSourcingFacade` offers `saveEvents`, `getEvents`, `getEventsAfterVersion`, `publish`, `subscribe`, `publishCloudEvent`, `loadAggregate(id, Supplier)`, `saveAggregate` and `health()`.

> **Warning:** `adhar.getEventStore()` returns `EventSourcingFacade.getInstance()`, which **has no store**. Its `saveEvents` and `publish` throw `IllegalStateException`, and reads return empty lists. On Spring Boot, inject the beans above, or build a working facade and install it:

```java
@Bean
AdharFacadeCustomizer eventStoreFacade(EventStore store, EventBus bus, AggregateRepository repo) {
    return facade -> facade.setEventStore(new EventSourcingFacade(store, bus, repo));
}
```

## Monitoring and failures

- **No metrics and no health indicator.** Watch the logs, or `EventSourcingFacade.health()` (`enabled`, `eventStoreType`, `eventBusType`). Add [Metrics](/adhar-kit/modules/metrics) to the write path if you need conflict counts.
- **Publishing is not part of the save.** `save` stores the events, then publishes them one by one. A failure between the two loses the notification, not the events. Drive important subscribers from the stream (`CatchUpSubscription`, `rebuild`).
- **Each bus handles failure differently.** `SimpleEventBus` delivers on the caller's thread and catches each handler's exception. `KafkaEventBus` keys by `aggregateId` (so events of one aggregate stay in order) and does not wait for the send. `DaprEventBus` has no incoming listener: wire a Dapr subscription and call `dispatch(message)`; a handler that throws stops the rest for that event.
- **Projection errors are dropped.** A `handle` that throws is logged and skipped, with no retry. Fix the handler, then rebuild.
- **Rebuild does not empty the read model.** It also loads the whole stream into memory, and runs while the projection still gets live events. Empty the read model first, and make `handle` safe to repeat.

## Configuration

| Property | Type | Default | What it does |
| --- | --- | --- | --- |
| `adhar.event-sourcing.enabled` | boolean | `true` | Registers the module's beans |
| `adhar.event-sourcing.event-store-type` | string | `in-memory` | `in-memory`, `jpa` or `dapr` |
| `adhar.event-sourcing.snapshot-interval` | int | `100` | Version step that triggers a snapshot; `0` turns snapshots off |
| `adhar.event-sourcing.retry-max-attempts` | int | `3` | Attempts in `executeWithRetry`; at least 1 |
| `adhar.event-sourcing.kafka.enabled` | boolean | `false` | Uses `KafkaEventBus`; needs `spring-kafka` and a `KafkaTemplate` bean |
| `adhar.event-sourcing.kafka.topic` | string | `adhar.event-sourcing.events` | Topic events are sent to and read from |
| `adhar.event-sourcing.kafka.group-id` | string | `adhar-event-sourcing` | Consumer group of the bus listener |
| `adhar.event-sourcing.dapr.enabled` | boolean | `true` | Uses `DaprEventBus` when `adhar.dapr.enabled=true` and a `DaprFacade` bean exists; `false` falls back to `SimpleEventBus` |
| `adhar.event-sourcing.dapr.pubsub-name` | string | `pubsub` | Dapr pub/sub component |
| `adhar.event-sourcing.dapr.topic` | string | `adhar.event-sourcing.events` | Dapr topic |
| `adhar.event-sourcing.dapr.state-store` | string | `statestore` | Dapr state store for the `dapr` event store |

The module picks the bus in this order: an enabled Kafka bus, then Dapr, then the in-process `SimpleEventBus`. Every bean is `@ConditionalOnMissingBean`, so your own `EventStore`, `EventBus`, `SnapshotStore`, `ProjectionCheckpointStore` or `SagaStateStore` replaces the default.

With `jpa`, the module turns on `@EnableJpaRepositories(basePackages = "com.adhar.kit.eventsourcing")` and adds its entities to the scanned packages. The tables (`domain_events`, `aggregate_snapshots`, `projection_checkpoints`, `saga_instances`) come from your Hibernate DDL setting; no migration script ships.

## Limits

- The JPA two-writer check races. Send writes for one aggregate one at a time, or add `CREATE UNIQUE INDEX ... ON domain_events (aggregate_id, version)` yourself. The check also reads the whole stream on every save.
- The `dapr` store keeps only events. Snapshots, projection positions and saga state stay in memory. It does not implement `getAllEvents()`, so `rebuild` and `CatchUpSubscription` throw `UnsupportedOperationException`.
- `JpaSnapshotStore` never deletes old snapshots. `JpaProjectionCheckpointStore` has no locking, so two replicas can overwrite each other's position.
- `EventBus` has no `unsubscribe`. `CatchUpSubscription.stop()` does not remove its bus subscription.
- Events read back from the JPA store carry the row UUID as `eventId`, not the id you created.

## Next steps

- [Persistence](/adhar-kit/modules/persistence) — the JPA setup behind the `jpa` store
- [Messaging](/adhar-kit/modules/messaging) — carrying events between services
- [Dapr](/adhar-kit/modules/dapr) — the state store and pub/sub behind the `dapr` store type
- [Concepts](/adhar-kit/concepts) — module toggles and the facade
