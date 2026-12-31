---
title: "Cache"
section: "Modules"
order: 16
path: "/adhar-kit/modules/cache"
---

# Cache

`adhar-kit-cache` keeps the results of slow, repeated reads in memory so the next call is fast. You get named in-process caches on Caffeine, annotations that add caching to a method, protection against many callers loading the same key at once, an optional shared second level in Redis or a Dapr state store, and hit-rate metrics. Use it when a read is expensive and repeats, and you want to see the hit rate rather than guess it.

## At a glance

| | |
|---|---|
| Artifact | `com.adhar.kit:adhar-kit-cache` (package `com.adhar.adharkit.cache`) |
| Module toggle | `adhar.kit.modules.cache` (default `true`) gates `adhar.getCache()` and `adhar.cached(...)` |
| Module switches | `adhar.cache.enabled` (Redis and Kafka cache managers), `adhar.cache.aspects.enabled` (annotations). Both default `true` |
| Facade | `CacheFacade` (one named cache), `CacheManager` (the list of all of them) |
| Required dependencies | `adhar-kit-commons`, Caffeine, Jackson |
| Optional dependencies | `aspectjweaver` (annotations), `micrometer-core` (metrics), `spring-boot-starter-data-redis` (Redis), `spring-kafka` (Kafka sync), `adhar-kit-dapr` (Dapr state store) |
| Frameworks | `CacheFacade` and `CacheManager` work anywhere. Annotations, Redis, Kafka and Dapr wiring are Spring Boot auto-configuration. `CacheService` adapters exist for Quarkus 4 (`QuarkusCacheAdapter`, a CDI bean; see [On Quarkus](#on-quarkus)), Micronaut (`MicronautCacheAdapter`), Helidon and Vert.x (create them yourself) |

## Quick start

**1. Add the module and AspectJ.** Without `aspectjweaver`, `AdharCacheAspectsAutoConfiguration` does not load and the annotations do nothing.

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-cache</artifactId>
    <version>0.1.0</version>
</dependency>
<dependency>
    <groupId>org.aspectj</groupId>
    <artifactId>aspectjweaver</artifactId>
</dependency>
```

**2. Start with in-process caches only.** If Lettuce (the Redis client) is on the classpath and no Redis is set up, the module tries `localhost:6379`. Turn that off until you want Redis.

```yaml
adhar:
  cache:
    aspects:
      enabled: true      # the caching annotations (the default)
    redis:
      enabled: false     # no Redis cache manager for now
```

**3. Cache a method.**

```java
import com.adhar.adharkit.cache.annotation.CacheEvict;
import com.adhar.adharkit.cache.annotation.Cacheable;
import java.util.concurrent.TimeUnit;
import org.springframework.stereotype.Service;

@Service
public class ProductService {

    private final ProductRepository repo;

    public ProductService(ProductRepository repo) {
        this.repo = repo;
    }

    @Cacheable(cacheName = "products", key = "#id",
               ttl = 5, ttlUnit = TimeUnit.MINUTES,
               sync = true)                         // only one caller loads a missing key
    public Product find(String id) {
        return repo.get(id);
    }

    @CacheEvict(cacheName = "products", key = "#product.id")   // drop the old copy on update
    public void update(Product product) {
        repo.save(product);
    }
}
```

> **Check:** call `find("p-1")` twice from another bean. The second call returns without reaching the repository.

## How it works

The module has two separate paths. Do not mix them up, because they are set up differently.

```diagram
nkb-cache-paths
```

- **Adhar annotations** (`com.adhar.adharkit.cache.annotation.*`) are *aspects*: Spring runs them around your method. They store values in the Caffeine `CacheManager`. A cache named in an annotation and one built in code with `CacheFacade.builder()` are the same cache if the names match. Both show up in the metrics.
- **Spring's own `@Cacheable`** (`org.springframework.cache.annotation`) uses whichever Spring `CacheManager` the module registers: Dapr, Redis, or Kafka-synced local maps. `adhar.cache.provider` and the classpath decide which (see the table under Configuration).

`@MultiLevelCache` joins the two. Level 1 (L1) is the Caffeine cache in this pod. Level 2 (L2) is a `SecondLevelCache` bean, usually shared by all pods.

```diagram
nkb-cache-multilevel
```

The L2 bean is picked in this order:

1. your own `SecondLevelCache` bean,
2. `DaprSecondLevelCache`, when `adhar-kit-dapr` is on the classpath,
3. `SpringCacheSecondLevelCache` over the Redis cache manager,
4. `InMemorySecondLevelCache`. Only this one is per pod.

## More ways to use it

### A cache in code

```java
import com.adhar.adharkit.cache.CacheFacade;
import java.time.Duration;

CacheFacade users = CacheFacade.builder()
    .cacheName("users")
    .maximumSize(10_000)
    .expireAfterWrite(Duration.ofMinutes(10))
    .recordStats(true)          // off by default; the metrics read these stats
    .build();

users.put("u-123", user);
User cached = users.get("u-123", User.class);             // null on a miss or a type mismatch
User loaded = users.get("u-456", id -> repo.find(id));    // get, or load once and store
```

Through the facade, "read the cache, else load and store" is one call: `adhar.cached("users", id, User.class, () -> repo.find(id))`.

### On Quarkus

`QuarkusCacheAdapter` is a `CacheService` over the Quarkus cache extension (`quarkus-cache`). Inject it as a CDI bean. It reads and writes through the backend's own operations, Caffeine or Redis:

- `put` overwrites an existing key.
- A miss is not stored as `null`.
- `putIfAbsent` is atomic.
- `size` works for Caffeine caches.
- `quarkus-redis-cache` is optional. The adapter touches Redis types only when that extension is present.

A per-entry TTL (`put(cache, key, value, ttl)`) on a Caffeine cache needs one opt-in per cache. Without it, the cache-level expiry applies:

```properties
quarkus.cache.caffeine."users".per-item-expiration=true
```

### Lock and two levels

```java
@CacheLock(lockKey = "#sku", waitTime = 5)                 // seconds
@MultiLevelCache(l1Cache = "price-l1", l2Cache = "price-l2",
                 key = "#sku", l1Ttl = 5, l2Ttl = 60)       // minutes
public Price price(String sku) {
    return pricing.evaluate(sku);
}
```

### All annotations

| Annotation | What it does | Main attributes (defaults) |
|---|---|---|
| `@Cacheable` | Returns the cached value; otherwise runs the method and stores a non-null result | `cacheName` (method name), `key`, `condition`, `unless`, `ttl` (`-1`), `ttlUnit` (`MINUTES`), `sync` (`false`) |
| `@CachePut` | Always runs, then stores the result | `cacheName`, `key`, `condition`, `unless`, `ttl`, `ttlUnit` |
| `@CacheEvict` | Removes one key or all entries | `cacheName`, `key`, `allEntries` (`false`), `beforeInvocation` (`false`), `condition` |
| `@CacheLock` | One caller computes per key; the rest wait for its result | `lockKey`, `waitTime` (`10` s), `failFast` (`false`), `leaseTime` (not read) |
| `@MultiLevelCache` | Tries L1, then L2, then the method. Copies L2 hits into L1 | `l1Cache`, `l2Cache`, `key`, `l1Ttl` (`5` min), `l2Ttl` (`60` min), `writeThrough` (`true`) |
| `@CachePartition` | Get-or-compute in a per-tenant cache named `<cacheName><separator><tenant>` | `cacheName`, `tenantParam`, `key`, `ttl` (`10` min) |
| `@CacheRefresh` | Calls the method again on a schedule and stores the result | `cacheName`, `refreshInterval` (`10` min), `initialDelay` (`1` min), `refreshAsync` |
| `@CacheWarmup` | Fills a cache when the app is ready (`ApplicationReadyEvent`) | `cacheName`, `warmupMethod`, `async` (`true`), `delay` (`0` ms) |
| `@CacheCircuitBreaker` | After repeated failures or slow calls, stops calling and serves `fallbackMethod` | `cacheName`, `fallbackMethod`, `failureThreshold` (`5`), `timeout` (`5000` ms), `waitDurationInOpenState` (`60000` ms) |
| `@CacheRateLimit` | Caps calls per second and at once; throws `CacheRateLimitExceededException` after `timeout` | `maxConcurrent` (`10`), `maxPerSecond` (`100`), `timeout` (`5000` ms) |
| `@CacheMonitor` | Hit/miss counters, a latency timer and alert counters | `metricsPrefix` (`cache`), `alertOnHitRateBelow` (`0.5`), `alertOnEvictionRateAbove` (`0.5`) |

`key`, `condition` and `unless` are SpEL (Spring's small expression language). Use `#<param>` (needs `-parameters`), `#p0`/`#a0`, `#result`, or `#root.methodName`/`#root.args`. A blank `key` becomes `Class.method:<hash of args>`. With `adhar.cache.partitioning.enabled=true`, every generated key starts with the tenant from the `KeyPartitionResolver` bean (default: the thread-local `TenantContextHolder`).

### Things to know

| Topic | Behaviour |
|---|---|
| Many callers, one key | `get(key, loader)` and `@Cacheable(sync = true)` run one loader per key; other callers wait. In `sync` mode, `unless` and result-based `condition` are not checked |
| `@CacheLock` scope | An in-JVM map, not a lock shared between pods. When a waiting caller's `waitTime` runs out, it computes the value itself. Set `failFast = true` to get `CacheLockAcquisitionException` instead |
| TTL | An annotation's `ttl` counts only when that annotation creates the cache. A later method naming the same cache gets the existing TTL |
| `refreshAfterWrite` | Needs a loader. Use `CacheFacade.loadingBuilder().loader(...)`; on the plain builder Caffeine rejects it at `build()`. A refresh serves the old value and reloads in the background |
| Expiry is lazy | Caffeine removes expired entries during other operations. `size()` is an estimate; call `cleanUp()` to force it, for example in tests |
| Same-class calls | Every annotation works through a Spring proxy. `this.find(id)` from inside the same class skips the cache. `@CacheRefresh` also calls the raw method, skipping other annotations on it |
| Annotation order | Only `@CacheRateLimit` (outermost) and `@CacheCircuitBreaker` declare an order. Do not rely on the order of other stacked annotations |
| One list per process | `CacheManager.getInstance()` and the `CacheFacade` list are shared by the whole process. Building a cache with a name already in use replaces the old entry |

## Monitoring and failures

**Metrics.** With `micrometer-core` present, `CacheMetricsBinder` publishes these for every cache in `CacheManager`, tagged `cache=<name>`:

| Meter | Type | Source |
|---|---|---|
| `adhar.cache.gets{result=hit\|miss}` | function counter | `stats().hitCount()` / `missCount()` |
| `adhar.cache.evictions` | function counter | `stats().evictionCount()` |
| `adhar.cache.hit.ratio` | gauge | `stats().hitRate()` |
| `adhar.cache.size` | gauge | `estimatedSize()` |

Stats exist only on caches built with `recordStats(true)`. The builders default to `false`. Caches made by `CacheManager.getOrCreateCache`, and by annotations with a `ttl`, do record stats. `@CacheMonitor` adds `<prefix>.gets{method,result}`, `<prefix>.latency{method}` and `<prefix>.alerts{method,type=hit-rate|eviction-rate}`. `CacheManager.getHealthMetrics()` returns totals (caches, entries, average hit rate, evictions) for a health endpoint of your own.

**Failures.**

| Event | Result |
|---|---|
| Dapr L2 read fails | Logged at WARN, treated as a miss |
| Redis or in-memory L2 read fails | The exception reaches the caller |
| Kafka send fails | Logged at ERROR; the local change stays |
| `@CacheRefresh` loader throws | Logged at WARN; the schedule goes on |
| `@CacheWarmup` method throws | Logged at WARN; startup goes on |
| Shutdown | Refresh and warmup pools (`adhar-cache-refresh-N`, `adhar-cache-warmup-N`, two daemon threads each) stop with `shutdownNow()`; work in progress is dropped |

**Tests.** The cache lists are shared by the whole process, so call `CacheFacade.clearAll()` between tests. Call `cleanUp()` instead of sleeping to wait for expiry. Annotations do nothing on `new ProductService(...)`. Test through a Spring context, or set `adhar.cache.aspects.enabled=false` to test the plain method.

## Configuration

`AdharCacheProperties` (`adhar.cache.*`) and `AdharCacheDaprProperties` (`adhar.cache.dapr.*`):

| Property | Type | Default | What it does |
|---|---|---|---|
| `adhar.cache.enabled` | boolean | `true` | Turns on the Redis and Kafka Spring cache managers |
| `adhar.cache.provider` | String | `auto` | `dapr` keeps Spring's `@Cacheable` in a Dapr state store. `auto` picks Redis, then Kafka, then Spring Boot's default |
| `adhar.cache.time-to-live` | Duration | `30m` | Entry lifetime for the Redis and Dapr cache managers |
| `adhar.cache.allow-null-values` | boolean | `true` | Also cache `null` results (Redis, Dapr, Kafka managers) |
| `adhar.cache.aspects.enabled` | boolean | `true` | Turns on the annotations |
| `adhar.cache.partitioning.enabled` | boolean | `false` | Starts every generated key with the current tenant |
| `adhar.cache.partitioning.separator` | String | `::` | Text between tenant and key. `@CachePartition` uses it too |
| `adhar.cache.redis.enabled` | boolean | `true` | Registers `RedisCacheManager` when a Redis connection exists |
| `adhar.cache.redis.host` / `port` | String / int | `localhost` / `6379` | Backup connection, used only when the app has no `RedisConnectionFactory` |
| `adhar.cache.redis.password` / `database` / `ssl` | String / int / boolean | — / `0` / `false` | Backup connection settings |
| `adhar.cache.redis.read-timeout` | Duration | `5s` | Command timeout of the backup connection |
| `adhar.cache.redis.key-prefix` | String | `adhar-cache:` | Prefix for Redis cache names |
| `adhar.cache.kafka.enabled` | boolean | `false` | Kafka-synced local caches (opt-in) |
| `adhar.cache.kafka.bootstrap-servers` | String | `spring.kafka.bootstrap-servers` | Brokers for the module's own Kafka clients |
| `adhar.cache.kafka.group-id` | String | `adhar-cache-group` | Group id base. A random suffix per instance means every instance gets every message |
| `adhar.cache.kafka.topic-prefix` | String | `adhar-cache` | Topics `<prefix>-put`, `-evict`, `-clear` |
| `adhar.cache.kafka.partitions` / `replication-factor` / `auto-create-topics` | int / short / boolean | `3` / `1` / `true` | Topic creation |
| `adhar.cache.kafka.properties` | Map | — | Extra Kafka client properties |
| `adhar.cache.dapr.enabled` | boolean | `true` | Wires the Dapr L2 and Dapr cache manager (also needs `adhar.dapr.enabled`, default `true`) |
| `adhar.cache.dapr.state-store` | String | the Dapr module's state store | State store that holds the caches |
| `adhar.cache.dapr.key-prefix` | String | `cache:` | Prefix of every cache key in the store |
| `adhar.cache.dapr.time-to-live.<cache>` | Map of Duration | — | Lifetime per cache, overriding `adhar.cache.time-to-live` |
| `adhar.cache.dapr.generation-ttl` | Duration | `2s` | How long a pod trusts its last-read *generation* (a counter that `clear()` increases). A `clear()` therefore reaches other pods within this time |

These keys are accepted but **nothing reads them**: `adhar.cache.max-size`, `redis.connect-timeout`, `redis.use-key-expiration-events` and `redis.properties`. The old key `adhar.kit.cache.dapr.state-store` still works and logs a deprecation warning.

Which Spring `CacheManager` is used:

| Condition | Spring `CacheManager` |
|---|---|
| You define one | Yours |
| `adhar.cache.provider=dapr` and `adhar-kit-dapr` present | `DaprCacheManager` |
| A `RedisConnectionFactory` exists (Spring Boot's, or the backup one when Lettuce is on the classpath) | `RedisCacheManager` |
| `adhar.cache.kafka.enabled=true` and `spring-kafka` present | `KafkaCacheManager` |
| Otherwise | Spring Boot's default |

## Limits

- `InMemorySecondLevelCache` is per pod. `@MultiLevelCache` is shared between pods only with Dapr, Redis or your own `SecondLevelCache`.
- `SpringCacheSecondLevelCache` ignores `l2Ttl`; the Redis manager's `adhar.cache.time-to-live` decides expiry. If the named Spring cache does not exist, every L2 call does nothing.
- Kafka mode keeps local `ConcurrentHashMap`s with no size limit and no expiry. An instance skips its own messages (by `sourceInstanceId`).
- With Lettuce on the classpath and no Redis connection set up, `RedisConfig` connects to `localhost:6379`. Set `adhar.cache.redis.enabled=false` if you want only Caffeine.
- Nothing removes a Caffeine (L1) entry on other pods. Kafka sync covers only Spring's `@Cacheable`. Keep `l1Ttl` short for data that changes.
- `@CacheLock` and `@CacheCircuitBreaker` state is per JVM.
- Both builders default `maximumSize` to 1000. `adhar.cached(...)` creates a missing cache with that limit, no expiry and no stats. Build the cache yourself first when you need a TTL.

## Next steps

- [Metrics](/adhar-kit/modules/metrics) — where the cache meters land
- [Dapr](/adhar-kit/modules/dapr) — the state store behind the Dapr L2
- [Resilience](/adhar-kit/modules/resilience) — the same protection patterns for outbound calls
- [Concepts](/adhar-kit/concepts) — module toggles and the facade
