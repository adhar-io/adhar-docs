---
title: "Logging"
section: "Modules"
order: 13
path: "/adhar-kit/modules/logging"
---

# Logging

`adhar-kit-logging` makes a Spring Boot service write JSON logs, with a request id and trace id on every line. It hides passwords and tokens before anything is written. It also gives you annotations that log method calls, audits and business events, and an event pipeline (`AppLogEvent`) you can send to your own destinations.

Use it when you need to follow one request across several services, and when a careless `log.info(request)` must not leak a secret.

## At a glance

| | |
|---|---|
| Artifact | `com.adhar.kit:adhar-kit-logging` (Java package `com.adhar.adharkit.logging`) |
| Module toggle | `adhar.kit.modules.logging` (default `true`) controls `adhar.getLogging()`; when `false`, that call throws `IllegalStateException` |
| Module switch | `adhar.logging.enabled` (default `true`) turns the whole module on or off |
| Facade | `adhar.getLogging()` returns a `LoggingFacade` named after `AdharFacade`. For your own logger name use `LoggingFacade.getLogger(MyClass.class)`. Beans you can inject: `AdharLogger`, `AppLogEventPublisher`, `BusinessEventLogger`, `AuditEventLogger`, `PerformanceLogger`, `BatchJobLogger`, `LogDataMasker` |
| Dependencies | Required: `adhar-kit-commons`, Logback, `logstash-logback-encoder`, Jackson, Spring AOP, AspectJ. No Janino. Optional: Spring Boot, Spring Web MVC, Spring Security (user context), Micrometer Tracing Brave bridge (trace ids) |
| Frameworks | Spring Boot: everything on this page (`AdharLoggingAutoConfiguration`, bundled `logback-spring.xml`). Quarkus (4.0+), Micronaut, Helidon and Vert.x: a `LoggingService` adapter for plain logging and MDC only. No aspects, events, filters or masking |

## Use it

The **MDC** (Mapped Diagnostic Context) is a small set of key-value pairs attached to the current thread. Every log line written on that thread carries them, like a name tag.

### 1. Add the dependency

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-logging</artifactId>
    <version>0.1.0</version>
</dependency>
```

Add `spring-boot-starter-security` if you want user ids in the MDC and in `@Audit` records. Add [Tracing](/adhar-kit/modules/tracing) if you want `traceId` / `spanId` from the active span.

### 2. Configure it

The defaults already give you JSON logs and masking. This file shows the settings people change most:

```yaml
spring:
  application:
    name: orders                 # written as app_name on every line
adhar:
  logging:
    masking:
      strategy: PARTIAL          # events keep the last 4 characters of long secrets
      additional-keys: [pin]     # extra keys to hide (event path only, see below)
    rest-api:
      slow-request-threshold-ms: 1000   # slower requests are logged at WARN
    file:
      enabled: false             # stdout only, the usual choice in a container
```

### 3. Log with context

```java
import com.adhar.adharkit.logging.util.AdharLogger;
import org.springframework.stereotype.Service;

import java.util.Map;

@Service
public class OrderService {

    private final AdharLogger log;

    public OrderService(AdharLogger log) {
        this.log = log;
    }

    public void ship(String orderId) {
        // orderId is in the MDC only while the lambda runs, then removed again.
        log.withContext(Map.of("orderId", orderId), () ->
                log.info(OrderService.class, "Shipping order {}", orderId));
    }
}
```

> **Check:** the console line is JSON with `app_name` and `orderId` fields. Called during an HTTP request, it also has `correlationId`.

`AdharLogger` also has `put` / `get` / `remove` / `putAll`, `setCorrelationId`, `setUserId`, `getTraceId`, `getSpanId`, and `infoJson(Class, String, Object)` (plus `debugJson`, `warnJson`, `errorJson`) to log an object as JSON. Put `@InjectLogger` on a field of type `org.slf4j.Logger`, `LoggingFacade` or `AdharLogger` in any Spring bean and it is filled for you.

## How it works

```diagram
nkc-logging-paths
```

Log data takes one of two paths. A request filter sets the context that both paths read.

- **SLF4J path (normal log lines).** Your log statements, and the `@Loggable`, `@LogExecutionTime`, `@LogExceptions`, `@Audit` and `@LogMetrics` annotations, write to SLF4J. `MaskingJsonEncoder`, set up in the module's `logback-spring.xml`, hides secrets in the message, sensitive MDC keys and exception messages as each line is written.
- **Event path (structured events).** `@BusinessEvent`, `@LogOperation`, `@TrackPerformance`, `@LogBatchJob`, the typed event loggers and `RestApiLoggingFilter` build an `AppLogEvent`. `AppLogEventPublisher` fills `correlationId`, `traceId`, `spanId`, `userId` and `tenantId` from the MDC. It masks the message, error message and metadata with `LogDataMasker`. Then it calls every `AppLogEventSink` bean. The default `Slf4jAppLogEventSink` logs the event as JSON on the logger `ADHAR_EVENT.<TYPE>` at the event's severity.
- **Request context.** In a servlet app, `MdcLoggingFilter` runs first on every request. It sets `correlationId` from the request header (or a new UUID) and sends it back in a `correlationId` response header. It adds `requestId`, `requestMethod`, `requestUri`, `clientIp`, `userAgent`, the user id (from Spring Security) and trace ids from `traceparent` or B3 headers. It clears the MDC when the request ends.

The two paths hide secrets differently:

| | SLF4J path | Event path |
|---|---|---|
| Masker | `MaskingJsonEncoder` (created by logback) | `LogDataMasker` (Spring bean) |
| Keys | The 11 defaults only | Defaults + `masking.additional-keys` |
| Value patterns (`mask-credit-cards`, `mask-ssn`, `mask-emails`, `custom-patterns`) | Not applied | Applied |
| Replacement | Always `********` | `FULL`, `PARTIAL` or `HASH` per `masking.strategy` |

The default keys, matched ignoring case, are `password`, `secret`, `token`, `authorization`, `credential`, `creditCard`, `ssn`, `socialSecurity`, `accountNumber`, `apiKey`, `privateKey`.

## Annotations

```java
import com.adhar.adharkit.logging.annotation.BusinessEvent;
import com.adhar.adharkit.logging.annotation.Loggable;
import com.adhar.adharkit.logging.annotation.Sensitive;
import com.adhar.adharkit.logging.annotation.TrackPerformance;
import org.springframework.stereotype.Service;

@Service
public class PaymentService {

    @Loggable(logArgs = true)                                           // log entry, exit and errors
    @BusinessEvent(value = "payment.captured", category = "billing", tags = {"web"})
    @TrackPerformance(slowThresholdMs = 500)                            // event if slower than 500 ms
    public String capture(String accountId, @Sensitive(showLast = 4) String cardNumber) {
        return "receipt-" + accountId;
    }
}
```

| Annotation | Put it on | What it writes | Main attributes (defaults) |
|---|---|---|---|
| `@Loggable` | method, class | Entry/exit/exception lines on the class's logger | `level` (`INFO`), `logArgs` (`false`), `logResult` (`false`), `sampleRate` (`1.0`) |
| `@LogExecutionTime` | method, class | How long the call took | `level`, `thresholdMs` (`0`), `includeArgs`, `sampleRate` |
| `@LogExceptions` | method, class | The exception, then rethrows it | `level` (`ERROR`), `includeArgs` (`true`), `includeStackTrace` (`true`) |
| `@Audit` | method, class | JSON line on logger `AUDIT.<class>` | `eventType`, `level`, `includeArgs` (`true`), `includeResult` (`false`), `includeUser` (`true`), `tags` |
| `@LogMetrics` | method, class | JSON line on logger `METRICS.<class>` (no Micrometer meters) | `metricName`, `includeExecutionTime` (`true`), `tags`, `sampleRate` |
| `@BusinessEvent` | method | `BUSINESS` event, `SUCCESS` or `FAILURE` | `value`, `category`, `includeArgs`, `includeResult`, `tags` |
| `@LogOperation` | method, class | `OPERATION` event | same as `@BusinessEvent` |
| `@TrackPerformance` | method, class | Stats in `PerformanceLogger`; a `PERFORMANCE` event when slow | `slowThresholdMs` (`-1` = use `performance.slow-threshold-ms`) |
| `@LogBatchJob` | method | `BATCH` events: started, then completed or failed | `value` (job name) |
| `@Sensitive` | parameter | Hides that argument in `@Loggable` output | `mask` (`***`), `showFirst` (`0`), `showLast` (`0`) |
| `@InjectLogger` | field | Fills the logger field | `value` (logger name) |

Event annotations record `durationMs`, publish even when the method fails, and rethrow the original exception. Arguments and results are kept on events only when they are strings (masked), numbers or booleans. Other objects appear as `[ClassName]`.

## Typed event loggers

Use these when you want an event from code rather than from an annotation.

```java
import com.adhar.adharkit.logging.audit.AuditEventLogger;
import com.adhar.adharkit.logging.batch.BatchJobLogger;
import com.adhar.adharkit.logging.batch.BatchJobRun;
import com.adhar.adharkit.logging.event.BusinessEventLogger;
import org.springframework.stereotype.Component;

import java.util.List;

@Component
public class AccountEvents {

    private final AuditEventLogger audit;
    private final BusinessEventLogger business;
    private final BatchJobLogger batch;

    public AccountEvents(AuditEventLogger audit, BusinessEventLogger business, BatchJobLogger batch) {
        this.audit = audit;
        this.business = business;
        this.batch = batch;
    }

    public void changeEmail(String actor, String accountId, String oldEmail, String newEmail) {
        audit.event("account.email.changed")
                .actor(actor)
                .resource("account", accountId)
                .change("email", oldEmail, newEmail)   // values masked by LogDataMasker
                .success();                            // or .failure(e) / .denied()
    }

    public void reindex(List<String> ids) {
        try (var op = business.startOperation("search.reindex")) {
            op.metadata("count", ids.size());
            // ... work; call op.failure(e) in a catch block, or close() reports SUCCESS
        }
        try (BatchJobRun run = batch.startJob("nightly-reindex")) {
            ids.forEach(id -> run.itemProcessed());   // PROGRESS event every progress-log-interval items
        }
    }
}
```

## Send events somewhere else

A **sink** is a destination for events. Declare an `AppLogEventSink` bean to add one:

```java
import com.adhar.adharkit.logging.event.AppLogEventSink;
import com.adhar.adharkit.logging.event.Slf4jAppLogEventSink;
import com.adhar.adharkit.logging.properties.AdharLoggingProperties;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
class EventSinks {

    @Bean
    AppLogEventSink kafkaSink(AuditForwarder forwarder) {   // AuditForwarder is your class
        return event -> forwarder.send(event.toMap());       // already enriched and masked
    }

    // The default sink steps aside when any AppLogEventSink exists; declare it to keep the JSON lines.
    @Bean
    Slf4jAppLogEventSink slf4jAppLogEventSink(AdharLoggingProperties props, ObjectMapper mapper) {
        return new Slf4jAppLogEventSink(props, mapper);
    }
}
```

## Configuration

All keys are under `adhar.logging`. The bundled `logback-spring.xml` reads the `console`, `file`, `async`, `json-encoder`, `logstash`, `syslog` and `levels` groups. The Java beans read the rest.

| Property | Type | Default | What it does |
|---|---|---|---|
| `enabled` | boolean | `true` | Turns the whole module on or off |
| `aspects.enabled` | boolean | `true` | Turns on every logging annotation |
| `events.enabled` | boolean | `true` | When `false`, `AppLogEventPublisher.publish` does nothing |
| `events.logger-prefix` | String | `ADHAR_EVENT` | Logger name prefix for `Slf4jAppLogEventSink` |
| `masking.enabled` | boolean | `true` | Turns `LogDataMasker` on or off; also creates the `MaskingJsonEncoder` bean |
| `masking.strategy` | `FULL` \| `PARTIAL` \| `HASH` | `FULL` | How the event path hides a value. `PARTIAL` keeps the last 4 characters of values longer than 8. `HASH` writes `sha256:` + 16 hex characters |
| `masking.additional-keys` | Set&lt;String&gt; | empty | More keys to hide (event path) |
| `masking.mask-credit-cards` / `mask-ssn` / `mask-emails` | boolean | `true` / `true` / `false` | Hides values that look like these (event path) |
| `masking.custom-patterns` | List&lt;String&gt; | empty | Your own regexes to hide (event path) |
| `mdc.enabled` | boolean | `true` | Creates `MdcLoggingFilter` (servlet apps) |
| `mdc.include-correlation-id` / `include-user-info` / `include-tenant-id` / `include-session-id` / `include-request-id` | boolean | `true` | Which MDC fields to set |
| `mdc.correlation-id-field` / `user-id-field` / `tenant-id-field` / `session-id-field` / `request-id-field` | String | `correlationId` / `userId` / `tenantId` / `sessionId` / `requestId` | MDC key names. The correlation field is also the request and response header name |
| `tracing.enabled` | boolean | `true` | Copies trace ids into the MDC |
| `tracing.include-trace-id` / `include-span-id` / `include-parent-id` / `include-sampled` | boolean | `true` | Which trace fields to set |
| `tracing.trace-id-field` / `span-id-field` / `parent-id-field` / `sampled-field` | String | `traceId` / `spanId` / `parentId` / `sampled` | MDC key names |
| `rest-api.enabled` | boolean | `true` | `RestApiLoggingFilter`: one `API` event per request |
| `rest-api.interceptor-enabled` | boolean | `true` | `RestApiLoggingInterceptor`: one DEBUG `API` event per controller call |
| `rest-api.include-headers` / `include-request-payload` / `include-response-payload` | boolean | `false` | Records headers and bodies (masked) |
| `rest-api.include-query-string` | boolean | `true` | Records the query string |
| `rest-api.max-payload-length` | int | `2048` | How many body characters to keep |
| `rest-api.slow-request-threshold-ms` | long | `3000` | Slower requests are logged at WARN |
| `rest-api.exclude-paths` | List&lt;String&gt; | `/actuator/**`, `/health/**`, `/static/**`, `/webjars/**`, `/favicon.ico` | Paths (Ant patterns) to skip |
| `rest-api.masked-headers` | Set&lt;String&gt; | `authorization`, `cookie`, `set-cookie`, `proxy-authorization`, `x-api-key` | Headers that are always hidden |
| `performance.enabled` | boolean | `true` | Creates `PerformanceLogger` |
| `performance.slow-threshold-ms` | long | `1000` | Slow operations are logged at WARN |
| `performance.log-all-operations` | boolean | `false` | Writes a DEBUG event for every timed operation |
| `batch.enabled` | boolean | `true` | Creates `BatchJobLogger` |
| `batch.progress-log-interval` | long | `1000` | Items between `PROGRESS` events |
| `batch.max-item-errors-logged` | int | `10` | Most `ITEM_FAILED` events per run |
| `audit.enabled` | boolean | `true` | Creates `AuditEventLogger` |
| `audit.include-changes` | boolean | `true` | Keeps the before/after values from `change(...)` |
| `console.enabled` / `console.json` | boolean | `true` / `true` | Console output; JSON or plain text |
| `file.enabled` / `file.json` | boolean | `true` / `true` | Rolling file `<logging.file.path>/<spring.application.name>.json.log` (path default `logs`) |
| `file.max-size` / `max-history` / `total-size-cap` | String / int / String | `100MB` / `7` / `1GB` | When files roll over and how many to keep |
| `async.queue-size` / `discarding-threshold` / `max-flush-time` | int | `1024` / `0` / `1000` | Queue in front of the file output |
| `json-encoder.include-mdc` | boolean | `true` | Writes MDC fields into each JSON line |
| `json-encoder.*-field-name` | String | `timestamp`, `level`, `logger`, `thread`, `message`, `exception` | JSON field names |
| `logstash.enabled` / `host` / `port` / `tcp` | boolean / String / int / boolean | `false` / `localhost` / `5000` / `true` | Sends to Logstash (masked) |
| `syslog.enabled` / `host` / `port` / `facility` | boolean / String / int / String | `false` / `localhost` / `514` / `LOCAL0` | Sends to syslog (**not** masked) |
| `levels.use-environment-specific` | boolean | `true` | Per-profile levels for `org.springframework`, `org.hibernate`, `com.adhar.adharkit` under profiles `dev,default`, `test`, `prod,staging` |

> **Note:** `graylog.*`, `levels.root` and `levels.packages` are accepted but nothing reads them. Set root and package levels with Spring Boot's `logging.level.*`.

## Operations

- **Output.** JSON lines on stdout and in the rolling file carry `app_name` (`spring.application.name`), `env` (`adhar.environment`, default `local`) and the MDC. Route the `ADHAR_EVENT.*`, `AUDIT.*` and `METRICS.*` loggers with normal logback configuration.
- **Events are sent on your thread.** `publish` runs every sink in order on the calling thread, so a slow sink slows the business method. If a sink throws, the error is logged at WARN and the next sink still runs.
- **A full file queue waits; it does not drop.** `discarding-threshold: 0` means a full queue blocks the thread that logs. A stuck disk can stall request threads. Console output is written directly, with no queue.
- **Logging errors stay out of your code.** Sink errors are swallowed, JSON conversion falls back to `toString()`, and annotations rethrow only the method's own exception.
- **Volume per request.** With the defaults, every HTTP request that is not excluded writes an INFO `API` event and a DEBUG handler event.
- **No health check or metrics.** `PerformanceLogger.snapshot()` and `logSummary()` give in-memory stats per operation. `@LogMetrics` writes log lines, not Micrometer meters. Use [Metrics](/adhar-kit/modules/metrics) for counters.

## Limits

- **Your own `logback-spring.xml` replaces the module's.** Normal log lines are then not masked unless you copy the `MaskingJsonEncoder` encoder blocks across.
- **Logback 1.6 ignores `<if condition="...">`.** It runs neither branch, so a file built that way ends up with no appenders. Use the kit's `PropertyIsTrueCondition` instead (it treats `true` in any case as true). Put the `<condition>` directly **before** its `<if>`, not inside it:

  ```xml
  <condition class="com.adhar.adharkit.logging.logback.PropertyIsTrueCondition">
      <key>CONSOLE_ENABLED</key>
  </condition>
  <if>
      <then> ... </then>
  </if>
  ```

- **`masking.additional-keys` and the value patterns do not reach normal log lines.** Logback creates its own `MaskingJsonEncoder` with the 11 default keys. To hide more keys there, use an encoder subclass that calls `addMaskedKeys(...)`.
- **Key masking matches `key=value` and `key: value`, not JSON.** A `"password":"x"` pair inside a `@Loggable` argument written as JSON is not masked. Mark sensitive parameters `@Sensitive`.
- **`@Loggable(maskFields = ...)` does nothing, and `logResult` output is not masked.** The annotation masks only `@Sensitive` parameters.
- **`@Loggable` swaps `correlationId` in the MDC** for a new UUID during the call, then puts the old one back. Lines logged inside the method do not carry the request's correlation id.
- **`@Audit` is not an `AppLogEvent`.** It writes its own JSON line on `AUDIT.<class>`. It ignores `events.enabled` and your sinks. It hides string arguments containing `password`, `secret`, `token`, `key` or `credential`. Use `AuditEventLogger` for audits that go through sinks.
- **Calls inside the same class skip the annotations.** A `this.method()` call skips every aspect without warning. Call through the injected bean.
- **`events.enabled: false` silently drops** every `@BusinessEvent`, `@LogOperation`, `@TrackPerformance`, `@LogBatchJob`, typed-logger and API event.
- **Turning off `performance.enabled` or `batch.enabled` while aspects are on** removes `PerformanceLogger` or `BatchJobLogger`, which `TrackPerformanceAspect` and `LogBatchJobAspect` need. Set `aspects.enabled: false` too, or keep them on.
- **User context reads Spring Security.** `mdc.include-user-info` and `@Audit(includeUser = true)` use `SecurityContextHolder`. Without Spring Security on the classpath, set them to `false`.
- **`BusinessEventLogger.OperationScope` reports `SUCCESS` on close** unless you call `failure(e)` first.
- **Masking costs CPU.** `LogDataMasker` runs one regex per key and per value pattern over each string, including nested maps. Keep patterns tight, use `sampleRate` on busy methods, and keep large payloads out of event metadata.
- **The MDC belongs to one thread.** Across `@Async` or executor hops, use [Core](/adhar-kit/modules/core)'s `ContextPropagatingExecutor` to carry it.

## Next steps

- [Tracing](/adhar-kit/modules/tracing) — supplies the `traceId` / `spanId` these logs carry
- [Metrics](/adhar-kit/modules/metrics) — counters and timers alongside the logs
- [Commons](/adhar-kit/modules/commons) — the shared base the module builds on
- [Observability](/docs/operations/observability) — how logs reach Loki and Grafana on the platform
