---
title: "Persistence"
section: "Modules"
order: 19
path: "/adhar-kit/modules/persistence"
---

# Persistence

`adhar-kit-persistence` is a thin layer over Spring Data JPA and Hibernate. It gives you the database pieces most services write again and again: entities that record who changed them and when, soft delete, one database schema per tenant, and an outbox that saves an event in the same transaction as your data.

Use it when a service owns a relational database and you want these as base classes and settings instead of hand-written code. Each feature stands alone; use one without the others.

## At a glance

| | |
| --- | --- |
| Artifact | `com.adhar.kit:adhar-kit-persistence` |
| Module toggle | `adhar.kit.modules.persistence` (default `true`) controls `adhar.getPersistence()`; when `false`, that call throws `IllegalStateException` |
| Module switch | `adhar.persistence.enabled` (default `true`) gates `PersistenceAutoConfiguration` |
| Facade | `adhar.getPersistence()` → `PersistenceFacade` (connected to `SpringPersistenceAdapter` for you). Main beans: `PersistenceService`, `OutboxPublisher`, `RevisionHistoryReader`, `DaprStateRepository` |
| Dependencies | Required: `adhar-kit-commons`, Spring Data JPA, Flyway, HikariCP, Bean Validation. Optional: `spring-kafka` (Kafka relay), `hibernate-envers`, `micrometer-core`, `spring-security-core` (auditor), `jakarta.servlet-api` (tenant filter), QueryDSL (OpenFeign fork, see below), `adhar-kit-dapr`, PostgreSQL/MySQL drivers |
| Frameworks | Spring Boot. On other runtimes, call `PersistenceFacade.getInstance().setDelegate(...)` with your own `PersistenceService` |

## Use it

**Soft delete** means a "deleted" row is only marked as deleted (`deleted = true`), not removed, so you can restore it. **Optimistic locking** uses a `version` column so two people cannot overwrite each other's changes without noticing.

### 1. Add the dependency

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-persistence</artifactId>
    <version>0.1.0</version>
</dependency>
<!-- Your JDBC driver, e.g. -->
<dependency>
    <groupId>org.postgresql</groupId>
    <artifactId>postgresql</artifactId>
    <scope>runtime</scope>
</dependency>
```

Add `spring-kafka` for the Kafka relay, `hibernate-envers` for revision history, and `spring-security-core` if you keep the default auditor (`adhar-kit-starter` brings it through `adhar-kit-security`).

> **Note:** for QueryDSL, the kit BOM manages OpenFeign's maintained fork, `io.github.openfeign.querydsl:querydsl-jpa` and `querydsl-apt`. The original `com.querydsl` 5.1.0 has a high-severity CVE with no fix. The Java packages stay `com.querydsl`, so only your POM changes: switch the groupId, and drop the `jakarta` classifier from `querydsl-jpa` (keep it on `querydsl-apt`).

### 2. Configure it

```yaml
spring:
  datasource:                       # connection settings are plain Spring Boot
    url: jdbc:postgresql://localhost:5432/orders
    username: orders
    password: ${DB_PASSWORD}
adhar:
  persistence:
    enable-auditing: true           # fill created_by / updated_by (default)
    default-batch-size: 50          # saveAll flushes every 50 entities
```

### 3. Turn on repositories

The module does not add `@EnableJpaRepositories` for you. Declare it yourself, with `SoftDeleteRepositoryImpl` as the base class, so that `SoftDeleteRepository` methods work. Add the outbox package if you use the outbox.

```java
package com.example.orders;

import com.adhar.kit.persistence.repository.SoftDeleteRepositoryImpl;
import org.springframework.boot.persistence.autoconfigure.EntityScan;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;

@Configuration
@EnableJpaRepositories(
        basePackages = {"com.example.orders", "com.adhar.kit.persistence.outbox"},
        repositoryBaseClass = SoftDeleteRepositoryImpl.class)
@EntityScan(basePackages = {"com.example.orders", "com.adhar.kit.persistence.outbox"})
public class PersistenceConfig {
}
```

### 4. Write an entity

```java
package com.example.orders;

import com.adhar.kit.persistence.entity.SoftDeletableEntity;
import com.adhar.kit.persistence.repository.SoftDeleteRepository;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;

@Entity
@Table(name = "orders")
public class Order extends SoftDeletableEntity {   // gets id, audit, version and soft-delete columns
    private String customerId;
    public String getCustomerId() { return customerId; }
    public void setCustomerId(String customerId) { this.customerId = customerId; }
}

interface OrderRepository extends SoftDeleteRepository<Order, Long> { }
```

> **Check:** after `orders.save(order)`, the row has `created_at`, `created_by` and `version = 0`. After `orders.delete(order)`, the row is still there with `deleted = true`.

| Base class | Columns it adds |
| --- | --- |
| `BaseEntity` | `id` (`Long`, `IDENTITY`) |
| `AuditableEntity` | `created_at`, `created_by`, `updated_at`, `updated_by` (`LocalDateTime` / `String`), `version` (`@Version`) |
| `SoftDeletableEntity` | `deleted`, `deleted_at`, `deleted_by`, plus `markDeleted()`, `markDeleted(String)`, `restore()`, `isDeleted()` |

`SoftDeleteRepository<T, ID>` (extends `BaseRepository` = `JpaRepository` + `JpaSpecificationExecutor`) adds `findAllActive()` (also with `Sort` or `Pageable`), `findActiveById(id)`, `countActive()`, `softDeleteById(id)`, `findAllDeleted()` and `restore(id)`. With `SoftDeleteRepositoryImpl`, `delete`, `deleteById`, `deleteAll` and `deleteAllById` set `deleted = true` instead of running SQL `DELETE`.

## How it works

```diagram
kit-persistence-layers
```

- **Entities** extend `BaseEntity` → `AuditableEntity` → `SoftDeletableEntity`. Spring Data's auditing listener fills the audit columns. Hibernate's `@SQLRestriction("deleted = false")` hides soft-deleted rows.
- **`PersistenceFacade`** is a `PersistenceService` that does not depend on Spring. On Spring Boot, once all beans exist, it is connected to `SpringPersistenceAdapter` (an `EntityManager` plus the transaction manager).
- **The outbox** writes an `adhar_outbox_event` row inside your transaction. Later, a scheduled `OutboxPublisher` hands due rows to an `OutboxRelay` (Spring application event or Kafka).
- **No database, no JPA.** If `spring.datasource.url` and `spring.datasource.jndi-name` are unset and no embedded database (H2, HSQLDB, Derby) is on the classpath, the module switches off the DataSource, JPA, Spring Data JPA, Flyway and persistence auto-configurations and logs one line. This lets a gateway or event consumer built on the starter start without a database.

## More things you can do

### Save and publish together (outbox)

An **outbox** is a table where an event is saved in the same transaction as your data. A background job sends it later, so the event goes out only if your data was saved.

```yaml
adhar:
  persistence:
    outbox:
      enabled: true
      bridge-enabled: true      # save published OutboxedEvents as outbox rows
      relay: kafka              # or application-event (default)
```

```java
package com.example.orders;

import com.adhar.kit.persistence.outbox.OutboxedEvent;

public record OrderPlaced(String orderId, String customerId) implements OutboxedEvent {
    @Override public String aggregateType() { return "Order"; }
    @Override public String aggregateId()   { return orderId; }
    @Override public String eventType()     { return "OrderPlaced"; }
    @Override public String payload()       { return "{\"customerId\":\"" + customerId + "\"}"; }
}
```

```java
package com.example.orders;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class OrderService {
    private final OrderRepository orders;
    private final ApplicationEventPublisher events;

    public OrderService(OrderRepository orders, ApplicationEventPublisher events) {
        this.orders = orders;
        this.events = events;
    }

    @Transactional // required: the event is saved just before the commit
    public Order place(Order order) {
        Order saved = orders.save(order);
        events.publishEvent(new OrderPlaced(saved.getId().toString(), saved.getCustomerId()));
        return saved;
    }
}
```

Create the `adhar_outbox_event` table yourself (no migration is included). Its columns match `OutboxEvent`: `id` (UUID), `aggregate_type`, `aggregate_id`, `event_type`, `payload` (TEXT), `created_at`, `processed_at`, `status` (`PENDING`/`PROCESSED`/`FAILED`/`DEAD`), `attempts`, `next_attempt_at`, `last_error` (≤2000).

```diagram
nkc-persistence-outbox-states
```

An event can be sent **more than once** (at-least-once). The relay runs before the row is marked `PROCESSED`, and the status change commits with the whole batch, so a crash or shutdown mid-batch sends again. Make consumers ignore repeats of the same `OutboxEvent.id`. `KafkaOutboxRelay` sends that id as the `outbox-event-id` header, with `outbox-aggregate-type`, `outbox-aggregate-id` and `outbox-event-type`, keyed by aggregate id. To send somewhere else, define your own `OutboxRelay` bean.

### The facade

```java
import com.adhar.kit.persistence.PersistenceFacade;
import com.adhar.kit.persistence.specification.SpecificationBuilder;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.jpa.domain.Specification;

PersistenceFacade db = adhar.getPersistence();     // adhar: the injected AdharFacade

Order saved = db.save(order);                       // EntityManager.merge: use the return value
Specification<Order> spec = SpecificationBuilder.of(Order.class)
        .equal("customerId", "c-42")
        .isNull("deletedAt")
        .build();
Page<Order> page = db.findAll(Order.class, spec, PageRequest.of(0, 20));

int n = db.executeInTransaction(() ->
        db.bulkUpdate(Order.class, "UPDATE Order o SET o.customerId = ?1 WHERE o.customerId = ?2",
                "c-43", "c-42"));
```

| Methods | What they do |
| --- | --- |
| `save`, `saveAll`, `findById`, `findAll`, `query`, `count`, `delete…`, `existsById` | Run in the adapter's class-level `@Transactional` (`REQUIRED`). `query`/`bulkUpdate`/`bulkDelete` take JPQL with numbered `?1` parameters |
| `saveAll(iterable)` / `saveAllInBatch(list, batchSize)` | Flush and clear every `default-batch-size` / `batchSize` entities |
| `executeInTransaction(supplier)` / `executeReadOnly(supplier)` | `@Transactional` / `@Transactional(readOnly = true)` |
| `executeInTransaction(supplier, isolationLevel)` / `executeInNewTransaction(runnable)` | `TransactionTemplate` with that isolation / `REQUIRES_NEW` |
| `merge`, `refresh`, `detach`, `isManaged`, `flush` | Direct `EntityManager` calls |
| `getQueryStats()` / `resetQueryStats()` | In-process `QueryStats` (`totalQueries`, `avgLatencyMs`, `maxLatencyMs`, `slowQueryCount`, `errorCount`) |

Before the facade is connected, every call except `getQueryStats` throws `IllegalStateException` ("No PersistenceService configured - refusing to fake persistence operations"). It is connected after all beans are created, so do not call the facade from another bean's constructor or `@PostConstruct`.

### Tenants, lock retries, history, Dapr

- **One schema per tenant.** A **tenant** is one customer whose data is kept apart from others'. Set `adhar.persistence.multitenancy.enabled: true`. Hibernate gets `SchemaMultiTenantConnectionProvider` and a resolver that reads `TenantContext`. `TenantWebFilter` copies the `X-Tenant-ID` header into `TenantContext` and clears it after the request. Outside HTTP, call `TenantContext.setTenant(id)` and `TenantContext.clear()` yourself.
- **Retry on lock conflicts.** Use `OptimisticLockRetryTemplate.withDefaults()` (3 tries, 50 ms first wait, ×2.0) or `new OptimisticLockRetryTemplate(maxAttempts, Duration, multiplier)`, then call `execute(supplier)`. It retries only `ObjectOptimisticLockingFailureException` and `jakarta.persistence.OptimisticLockException`. The supplier must have no side effects.
- **Envers history.** With `hibernate-envers` on the classpath, annotate entities with `org.hibernate.envers.Audited` and inject `RevisionHistoryReader`: `getRevisions(class, id)`, `findAtRevision(class, id, rev)`, `findLatest(class, id)`.
- **Dapr state store.** With `adhar-kit-dapr`, `adhar.dapr.enabled=true` and a `DaprFacade` bean, `DaprStateRepository` offers `save(entity, id)`, `findById(type, id)`, `saveWithVersion` / `findWithVersion` (ETag), `existsById`, `deleteById`. Keys are `<SimpleClassName>:<id>`.

## Configuration

| Property | Type | Default | What it does |
| --- | --- | --- | --- |
| `adhar.persistence.enabled` | boolean | `true` | Turns `PersistenceAutoConfiguration` on or off. Spring Boot's own DataSource and JPA setup is not affected |
| `adhar.persistence.disable-without-database` | boolean | `true` | Switches off JDBC/JPA setup when no database is configured; `false` keeps Spring Boot's fail-at-startup |
| `adhar.persistence.enable-auditing` | boolean | `true` | `@EnableJpaAuditing` with the `auditorAware` bean |
| `adhar.persistence.default-batch-size` | int | `50` | How often `saveAll` flushes and clears |
| `adhar.persistence.metrics.slow-query-threshold-ms` | long | `500` | Queries slower than this log a WARN and count as slow |
| `adhar.persistence.multitenancy.enabled` | boolean | `false` | Hibernate schema-per-tenant and `TenantWebFilter` |
| `adhar.persistence.multitenancy.strategy` | enum | `SCHEMA` | Only `SCHEMA` works; `DATABASE` and `DISCRIMINATOR` set up nothing |
| `adhar.persistence.outbox.enabled` | boolean | `false` | Outbox publisher and relay |
| `adhar.persistence.outbox.bridge-enabled` | boolean | `false` | Saves published `OutboxedEvent`s as outbox rows |
| `adhar.persistence.outbox.relay` | string | `application-event` | `application-event` or `kafka` (needs a `KafkaTemplate<String, String>` bean) |
| `adhar.persistence.outbox.kafka.topic` | string | `adhar.outbox.events` | Topic for `KafkaOutboxRelay` |
| `adhar.persistence.outbox.poll-interval-ms` | long | `5000` | Wait between publisher runs |
| `adhar.persistence.outbox.batch-size` | int | `100` | Rows read per run |
| `adhar.persistence.outbox.max-attempts` | int | `5` | Tries before `DEAD` |
| `adhar.persistence.outbox.initial-backoff-ms` | long | `1000` | First retry wait |
| `adhar.persistence.outbox.backoff-multiplier` | double | `2.0` | How much the wait grows each try |
| `adhar.persistence.outbox.max-backoff-ms` | long | `60000` | Longest wait |
| `adhar.persistence.envers.enabled` | boolean | `true` | Creates `RevisionHistoryReader` when Envers is present |
| `adhar.persistence.diagnostics.n-plus-one.enabled` | boolean | `false` | Turns on the N+1 detector (a `StatementInspector`) |
| `adhar.persistence.diagnostics.n-plus-one.threshold` | int | `10` | Times one statement repeats on a thread before a WARN |
| `adhar.persistence.dapr.enabled` | boolean | `true` | Creates `DaprStateRepository` (when Dapr is on) |
| `adhar.persistence.dapr.state-store` | string | `statestore` | Dapr state store component name |

> **Note:** these keys are accepted but **nothing reads them**: `enable-soft-delete`, `metrics.enabled`, `migration.*`, `connection-pool.*`, and the old flat `multi-tenancy-strategy`. The old `enable-multi-tenancy` creates a `TenantIdentifierResolver` bean that Hibernate never uses. Configure Flyway and HikariCP with `spring.flyway.*` and `spring.datasource.hikari.*`.

## Operations

- **Metrics.** With a `MeterRegistry`, `PersistenceMetricsCollector` adds untagged meters: timers `adhar.persistence.query.duration` and `adhar.persistence.transaction.duration` (p50/p95/p99), counters `adhar.persistence.errors` and `adhar.persistence.slow.queries`. Only calls through `PersistenceFacade`/`SpringPersistenceAdapter` are measured, not your Spring Data repositories.
- **Outbox thread.** `pollAndPublish` is a `@Scheduled` method on Spring's shared scheduler. Runs happen one at a time and share the thread with your other `@Scheduled` tasks. `KafkaOutboxRelay` waits on the send with no timeout; set producer delivery timeouts, or give the app a larger `TaskScheduler`.
- **Several instances.** The publisher reads rows with `PESSIMISTIC_WRITE` and `SKIP LOCKED`, so instances do not grab the same rows. If the database rejects that once, the publisher logs a warning and reads without locks until restart. After that, two publishers can send the same event twice.
- **Shutdown.** The publisher has no shutdown hook. An interrupted run rolls back its status changes, and those events are sent again on the next start.
- **Re-sending dead rows.** `DEAD` rows stay where they are. Fix the cause, then set `status = 'PENDING'` and `next_attempt_at` to now.

## Limits

- **Soft delete hides rows only in Hibernate-generated SELECTs.** Native SQL, bulk JPQL `UPDATE`/`DELETE`, and entities already loaded in the same transaction (`findById` from the first-level cache) still see deleted rows. Add `deleted = false` to native queries. Use `flush()` and `clear()` in tests.
- **`SoftDeleteRepository` needs `repositoryBaseClass = SoftDeleteRepositoryImpl.class`.** `findAllDeleted()` and `restore(id)` exist only there (as native SQL on the entity's table).
- **No transaction, no outbox row.** The bridge listens with `@TransactionalEventListener(BEFORE_COMMIT)`. An `OutboxedEvent` published outside a transaction, or from a `this.method()` call that skips the proxy, is dropped with only a DEBUG log.
- **`TenantContext` belongs to one thread.** It is a plain `ThreadLocal`, so `@Async` methods, `CompletableFuture`s, scheduled tasks and virtual threads do not get it. Without a tenant, `getTenant()` returns `default`, which becomes the schema name. The connection provider sets the schema when it hands out a connection and does not reset it when the connection returns.
- **Default auditor.** `AuditorAwareImpl` returns the Spring Security user name, or `system` when nobody is logged in. Without `spring-security-core`, set `enable-auditing: false` or define your own `AuditorAware<String>` bean named `auditorAware`.
- **`BaseEntity` equality** compares ids across all subclasses (`instanceof BaseEntity`), and `hashCode()` is `getClass().hashCode()`.
- **The N+1 detector never resets** on pooled threads. Use it in development only.
- **The marker annotations do nothing.** `@Audited`, `@SoftDelete`, `@MultiTenant`, `@Repository`, `@Query`, `@Modifying`, `@Param` and `@Cacheable` in `com.adhar.kit.persistence.annotation` have no processor. Use the Spring Data, Hibernate and Envers annotations.

## Next steps

- [Messaging](/adhar-kit/modules/messaging) — consume the events the outbox relays.
- [Event Sourcing](/adhar-kit/modules/event-sourcing) — when the event stream, not the row, is the source of truth.
- [Cache](/adhar-kit/modules/cache) — read-through caching in front of this layer.
- [Dapr](/adhar-kit/modules/dapr) — the sidecar behind `DaprStateRepository`.
