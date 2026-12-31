---
title: "Analytics"
section: "Modules"
order: 26
path: "/adhar-kit/modules/analytics"
---

# Analytics

`adhar-kit-analytics` sends product events ("Order Placed", "Page Viewed") to PostHog and reads PostHog feature flags. Each event is checked for consent, cleaned of personal data, and sent later in batches by a background thread, so your request never waits on the HTTP call. Use it for product telemetry and for turning features on per user. For operational numbers, use [Metrics](/adhar-kit/modules/metrics) and [Tracing](/adhar-kit/modules/tracing).

## At a glance

| | |
|---|---|
| Artifact | `com.adhar.kit:adhar-kit-analytics` (package `com.adhar.kit.analytics`) |
| Module toggle | `adhar.kit.modules.analytics`, default `false`. It gates `adhar.getAnalytics()` |
| Module switch | `adhar.analytics.enabled`, default `true`. `false` removes `AnalyticsAutoConfiguration` |
| Facade | `AnalyticsFacade` (one shared instance; also a Spring bean) |
| Required dependencies | Spring Boot (starter, web MVC, AOP), Jackson, `adhar-kit-commons` |
| Optional dependencies | `com.squareup.okhttp3:okhttp` (**needed to send anything**), `poi-ooxml` and `opencsv` for reports, `spring-kafka` for `EventPublisher` |
| Frameworks | Spring Boot reads `adhar.analytics.*` and turns on the annotations. Any other runtime: `AnalyticsFacade.getInstance()` reads `POSTHOG_API_KEY` and `POSTHOG_HOST` |

## Quick start

**1. Add the module and OkHttp.** OkHttp is optional in the module POM, but the PostHog client is built on it.

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-analytics</artifactId>
    <version>0.1.0</version>
</dependency>
<dependency>
    <groupId>com.squareup.okhttp3</groupId>
    <artifactId>okhttp</artifactId>
    <version>4.12.0</version>
</dependency>
```

**2. Give it your PostHog key in `application.yaml`.**

```yaml
adhar:
  kit:
    modules:
      analytics: true                  # lets adhar.getAnalytics() return the facade
  analytics:
    post-hog:
      api-key: ${POSTHOG_API_KEY}      # no key = every call quietly does nothing
      host: https://app.posthog.com    # the default; change it for a self-hosted PostHog
      flush-interval: 10               # seconds between background sends
```

**3. Track an event and read a flag.**

```java
import com.adhar.kit.analytics.AnalyticsFacade;
import org.springframework.stereotype.Service;
import java.util.Map;

@Service
public class CheckoutService {

    private final AnalyticsFacade analytics;
    private final OrderRepository orders;

    public CheckoutService(AnalyticsFacade analytics, OrderRepository orders) {
        this.analytics = analytics;
        this.orders = orders;
    }

    public Receipt checkout(String userId, Cart cart) {
        // User id first, flag key second. Any error returns false.
        boolean newFlow = analytics.isFeatureEnabled(userId, "new-checkout");

        Order order = newFlow ? orders.placeV2(cart) : orders.placeV1(cart);

        // Send after the write: a lost event is fine, an event for an order that never happened is not.
        analytics.track(userId, "Order Placed", Map.of(
                "orderId", order.id(),
                "itemCount", cart.items().size(),
                "variant", newFlow ? "v2" : "v1"));
        return order.receipt();
    }
}
```

> **Check:** `analytics.health()` shows `available: true`. The event shows up in PostHog after the next flush.

## How it works

```diagram
nkb-analytics-pipeline
```

`AnalyticsFacade.getInstance()` creates the shared instance on first use. It reads the API key from the `POSTHOG_API_KEY` environment variable, or else the `posthog.api.key` JVM system property. The host comes from `POSTHOG_HOST` or `posthog.host`, default `https://app.posthog.com`. With no key, `isAvailable()` is `false` and every call silently does nothing.

On Spring Boot, `AnalyticsAutoConfiguration` calls `configure(properties)` on that same instance. This rebuilds the client, sender, flag cache, consent list and scrubber from `adhar.analytics.*`. The bean has `destroyMethod = "shutdown"`, so the queue is flushed when the app stops.

Each step:

1. **Consent.** `track`, `identify`, `alias` and `group` first ask `ConsentGateway.isAllowed(distinctId)`. An opted-out user is silently skipped.
2. **Personal data.** `PiiScrubber.scrub` returns a cleaned copy. A property whose key equals one of `pii.redacted-keys` (any case, exact match) becomes `***REDACTED***`. With pattern detection on, a `String` value that is *entirely* an email, a `ddd-dd-dddd` SSN, 13–19 digits or a phone number is redacted too. `"alice@example.com"` is redacted; `"emailed alice@example.com"` is not.
3. **Queue.** `BatchingEventSender` holds up to `queue-capacity` events. When it is full, `DROP_OLDEST` throws away the oldest event and counts it in `droppedEvents`. `BLOCK` makes the caller wait for room.
4. **Flush.** A background thread named `posthog-batch-flush` empties the queue every `flush-interval` seconds. It POSTs to `/batch/` in chunks of `batch-size`. When an event brings the queue to `batch-size`, that flush runs **on the calling thread**. Only one flush runs at a time.

Feature flags take their own path:

```diagram
nkb-analytics-flags
```

## More ways to use it

| Method | Sends |
|---|---|
| `track(userId, event[, properties])` | A capture event |
| `trackPageView(userId, page[, properties])` | `$pageview` with `$current_url` |
| `identify(userId[, properties])` | `$identify`, with the properties under `$set` |
| `alias(distinctId, alias)` | `$create_alias` |
| `group(userId, groupId, properties)` | `$groupidentify`; `$group_type` defaults to `company` |
| `trackAsCloudEvent(userId, event, properties)` | A normal `track`, and also returns an `AdharCloudEvent` envelope |
| `isFeatureEnabled(userId, key[, personProperties])` | Nothing; returns `boolean` |
| `getFeatureFlag(userId, key[, personProperties])` | Nothing; returns the variant as a `String`, or `null` |
| `preloadFeatureFlags(userId)` / `reloadFeatureFlags()` | Fills the flag cache for one user / empties the whole cache |
| `flush()` / `shutdown()` | Sends the queue now / flushes, closes the client, and turns every later call into a no-op |

Change consent at runtime with `analytics.getConsentGateway().optOut(id)` and `optIn(id)`. The list lives in memory, per JVM. `configure()` resets it to `consent.opted-out-ids`.

### Local flag evaluation

With `post-hog.local-evaluation-enabled: true`, the `personProperties` methods ask `LocalFlagEvaluator` first. It works out rollout percentages and property rules inside your app. For a flag it cannot decide, it falls back to PostHog's `/decide` call. The module does not download flag definitions. Load them yourself with `LocalFlagEvaluator.setDefinitions(...)` or `addDefinition(...)`; the evaluator is a Spring bean.

### Annotations

An *aspect* is code Spring runs around a method that carries an annotation. These four track for you:

```java
import com.adhar.kit.analytics.annotation.TrackEvent;

@Service
public class OrderService {

    @TrackEvent(event = "Order Placed", userIdParam = "userId",
                includeReturnValue = true, returnValueProperty = "orderId")
    public String placeOrder(String userId, Cart cart) {
        return orders.save(cart).getId();
    }
}
```

| Annotation | Turned on by | What it does |
|---|---|---|
| `@TrackEvent` | Auto-configuration (`annotations.track-event-enabled`) | Tracks when the method succeeds (`trackOnEntry`, `trackOnFailure` are opt-in). With no `properties()`, every parameter except `userIdParam` and `excludeProperties()` becomes a property. `{param}` works in the event name |
| `@TrackGroup` | Auto-configuration (`annotations.track-group-enabled`) | Calls `group(...)` from `userIdParam` and `groupIdParam` before the method, then tracks `eventName` (default "User Added to Group") |
| `@AliasUser` | Auto-configuration (`annotations.alias-user-enabled`) | Calls `alias(...)` from `distinctIdParam` and `aliasParam` before the method; `trackEvent = true` also tracks `eventName` |
| `@FeatureFlag` | **Component scan only** (`com.adhar.kit.analytics.aspect`) | Records `$feature_flag_called`. A disabled flag still runs the method unless `requireEnabled = true`; then it calls `fallbackMethod` or returns the type's zero value |

Things to know:

- **Calling the method from the same class tracks nothing.** `this.placeOrder(...)` skips the aspect.
- **No user id, no event.** If `userIdParam` is `null`, the aspect logs a warning and runs the method untracked.
- **No API key still runs the method.** `@FeatureFlag` then runs the guarded method, while `isFeatureEnabled` returns `false`.
- **The fallback skips the proxy.** It is called by reflection on the target, so annotations on it do not apply.
- **`async` changes nothing.** `@TrackEvent(async = …)` behaves the same either way, because properties are always built on the caller's thread.
- **Order.** `@FeatureFlag` is `@Order(50)` and wraps the other three, which are `@Order(100)`.

## Monitoring and failures

**Health.** `health()` returns `available`, `provider` (`posthog`), `featureFlagsCacheSize` (users with cached flags), `pendingEvents` and `droppedEvents`. `droppedEvents` counts only events thrown away because the queue was full.

**Failures.** No public method throws. Errors are logged and the call returns.

- **A failed send is lost.** `OkHttpPostHogClient` logs a non-2xx response (`PostHog API call to /batch/ failed: <code>`) or a network error (`Failed to call PostHog endpoint`) and returns normally. So during a PostHog outage those batches are lost. The retry buffer and spill file are not used for them. Retry and spill handle only exceptions that escape the client.
- **Retry and spill.** A batch whose send throws is retried after `initial-backoff × multiplier^(attempt-1)`, capped at `max-backoff`. After `max-attempts`, or when the buffer holds `max-batches`, it is written to the spill file (if on) or dropped with the WARN `Dropping analytics batch`. On shutdown, waiting batches are spilled or dropped.
- **Flags fail closed** (an error means "off"). A failed `/decide` call returns no flags, and the facade caches "off" for every asked key for the TTL. `getFeatureFlag` returns `null`.

**Shutdown.** `shutdown()` stops the scheduler (waiting up to 2 seconds), flushes once more, spills the retry buffer and closes the client. Outside Spring, call `AnalyticsFacade.getInstance().shutdown()` yourself, or queued events are lost.

## Configuration

All keys are under `adhar.analytics` (`AnalyticsProperties`). The PostHog block is the field `postHog`, so the key is `post-hog`.

| Property | Type | Default | What it does |
|---|---|---|---|
| `adhar.analytics.enabled` | boolean | `true` | Turns `AnalyticsAutoConfiguration` on or off |
| `...post-hog.api-key` | String | — | PostHog project key. Without it, `configure()` keeps the environment or system-property key, if any |
| `...post-hog.host` | String | `https://app.posthog.com` | PostHog address. Used only when `api-key` is set too |
| `...post-hog.batch-size` | int | `100` | Events per POST. Also the queue size that triggers a flush on the caller |
| `...post-hog.flush-interval` | int (seconds) | `10` | How often the background thread sends, in whole seconds. `0` or less sends every 50 ms |
| `...post-hog.batching-enabled` | boolean | `true` | `false` sends each event right away, on the caller's thread |
| `...post-hog.queue-capacity` | int | `10000` | Most events the queue holds |
| `...post-hog.overflow-policy` | enum | `DROP_OLDEST` | What happens when the queue is full: `DROP_OLDEST` or `BLOCK` |
| `...post-hog.feature-flag-cache-ttl-seconds` | long | `60` | How long `/decide` results are cached |
| `...post-hog.local-evaluation-enabled` | boolean | `false` | Lets the `personProperties` methods use `LocalFlagEvaluator` |
| `...post-hog.retry-enabled` | boolean | `true` | Keeps batches whose send throws, to try again |
| `...post-hog.retry-max-attempts` | int | `3` | Tries before a batch is spilled or dropped |
| `...post-hog.retry-initial-backoff-millis` | long | `500` | Wait before the first retry |
| `...post-hog.retry-backoff-multiplier` | double | `2.0` | How much the wait grows per try |
| `...post-hog.retry-max-backoff-millis` | long | `30000` | Longest wait |
| `...post-hog.retry-max-batches` | int | `1000` | Most batches the retry buffer holds |
| `...post-hog.spill-enabled` | boolean | `false` | Writes batches that leave the retry buffer to `analytics-spill.jsonl`, and resends them on the next start |
| `...post-hog.spill-directory` | String | — | Where the spill file goes. Required with `spill-enabled`; a folder that cannot be created fails startup |
| `...consent.opted-out-ids` | List | empty | User ids that are never sent |
| `...pii.redacted-keys` | Set | `password`, `passwd`, `secret`, `token`, `apikey`, `api_key`, `ssn`, `creditcard`, `credit_card`, `cardnumber`, `card_number` | Property keys always redacted. Setting the list replaces the defaults |
| `...pii.pattern-detection-enabled` | boolean | `true` | Also redacts values that are entirely an email, SSN, card or phone number |
| `...annotations.track-event-enabled` | boolean | `true` | Turns on `@TrackEvent` |
| `...annotations.track-group-enabled` | boolean | `true` | Turns on `@TrackGroup` |
| `...annotations.alias-user-enabled` | boolean | `true` | Turns on `@AliasUser` |

These keys are accepted but **nothing reads them**: `post-hog.personal-api-key`, `annotations.enabled`, the other `annotations.*-enabled` flags and all of `event-tracking.*`. In particular, nothing tracks HTTP requests or exceptions for you.

## Limits

- **Each event is sent at most once, from memory.** The queue is in memory, and `DROP_OLDEST` throws events away without telling the caller.
- **A flag miss blocks the caller.** The first `isFeatureEnabled` for a user makes a `/decide` call on the calling thread. The flag cache has no size limit, so many different anonymous ids make it grow.
- **The spill file is not a durable queue.** It is one file that only grows. It is trimmed only when the next start resends it, and only when retries are on.
- **Personal-data matching is exact-key and whole-value only.** Free text that contains an email or phone number passes through. Clean it before you add it as a property.
- **`@TrackPageView`, `@IdentifyUser`, `@TrackSession` and `@EnableAnalytics` do nothing.** The annotations exist, but no code handles them.
- **Some extras need a component scan.** `EventAggregator` (counts, funnels, retention over a `List<AnalyticsEvent>` you pass in) is a bean. `ReportGenerator` (CSV and Excel) and `EventPublisher` (Kafka topic `analytics-events`) exist only when scanned, and need POI and OpenCSV, or `spring-kafka`. Use OpenCSV 5.12.0 or later (the version the module builds with): older releases bring a `commons-beanutils` with a HIGH CVE.

## Next steps

- [Concepts](/adhar-kit/concepts) — module toggles, facades and auto-configuration
- [Metrics](/adhar-kit/modules/metrics) — operational counters, as opposed to product events
- [Messaging](/adhar-kit/modules/messaging) — publishing events over Kafka
- [Modules Overview](/adhar-kit/modules/overview) — the rest of the kit
