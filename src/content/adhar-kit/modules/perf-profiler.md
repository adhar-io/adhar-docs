---
title: "Perf Profiler"
section: "Modules"
order: 31
path: "/adhar-kit/modules/perf-profiler"
---

# Perf Profiler

`adhar-kit-perf-profiler` measures how long your methods take inside a running service. Put `@Profiled` on a method or class and you get a Micrometer timer per method, percentiles over a rolling time window, slow-call events, JVM memory and thread-blocking snapshots, and on-demand JFR recordings you can turn into a flame graph. All of it is under `/actuator/profiling`.

Use it when you need per-method timings from a live pod without attaching an outside profiler. Sampling and a cap on tracked methods keep the cost small, so it can stay on in production.

## At a glance

| | |
|---|---|
| Artifact | `com.adhar.kit:adhar-kit-perf-profiler` |
| Module toggle | `adhar.kit.modules.perf-profiler` (default `false`) turns on `adhar.getProfiler()`; while it is off, that call throws `IllegalStateException` |
| Module switch | `adhar.profiler.enabled` (default `true`) turns the module on or off |
| Facade | `adhar.getProfiler()` → `ProfilerFacade`. It is **not** a Spring bean and does not share the module's registry (see [Use one registry](#use-one-registry-for-both-paths)). Beans you can inject: `ProfilingRegistry`, `ProfilingAspect`, `MemoryProfiler`, `JfrRecordingManager`, `FlameGraphExporter`, `ThreadContentionCollector`, `ProfilingActuatorEndpoint` |
| Dependencies | Required: `micrometer-core`, `HdrHistogram`, `adhar-kit-commons`. Optional (you add them): `spring-boot-starter-aspectj` for `@Profiled`, `spring-boot-starter-actuator` for the endpoint |
| Frameworks | Spring Boot only. `ProfilerFacade` is a plain class you can create on any runtime |

## Use it

**p99** is the time that 99 out of 100 calls finish within. **JFR** (Java Flight Recorder) is a recorder built into the JVM. A **flame graph** is a picture of where the CPU time goes.

### 1. Add the dependencies

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-perf-profiler</artifactId>
    <version>0.1.0</version>
</dependency>
<!-- The module marks these optional: add them yourself. -->
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-aspectj</artifactId>
</dependency>
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-actuator</artifactId>
</dependency>
```

### 2. Configure it

```yaml
management:
  endpoints:
    web:
      exposure:
        include: health,metrics,profiling   # show /actuator/profiling
adhar:
  profiler:
    sample-rate: 0.1             # time 10% of calls (use 1.0 in development)
    p99-alert-threshold-ms: 0    # 0 = off; set it while investigating
    jfr:
      settings: profile          # JFR preset: default or profile
```

### 3. Annotate methods

```java
import com.adhar.kit.profiler.annotation.Profiled;
import org.springframework.stereotype.Service;

@Service
@Profiled(slowThresholdMs = 1000)                 // every public method
public class ReportService {

    @Profiled(value = "report.pdf-render", slowThresholdMs = 200, histogram = true)
    public byte[] renderPdf(ReportSpec spec) {    // timer: adhar.profiler.report.pdf-render
        return render(spec);
    }

    public Report generate(ReportSpec spec) {     // timer: adhar.profiler.ReportService.generate
        return new Report(spec, renderPdf(spec)); // call inside the same class: renderPdf is NOT profiled here
    }
}
```

> **Check:** after a few calls, `curl localhost:8080/actuator/profiling/hotspots?top=5` lists `ReportService.generate`.

`@Profiled` attributes:

| Attribute | Default | What it does |
|---|---|---|
| `value` | `""` | Last part of the timer name. Empty means `ClassName.method`. The registry key is always `ClassName.method` |
| `slowThresholdMs` | `500` | A call slower than this logs a WARN and publishes a `SlowCallEvent` |
| `logSlow` | `true` | Turns the slow-call log and event on or off |
| `histogram` | `false` | Adds `publishPercentileHistogram()` to the timer, so your metrics backend can work out percentiles |

Every timer has the tags `class` (simple name), `method`, `success` (`true`/`false`), and, on failure, `error` (exception simple name).

## How it works

```diagram
nkc-perf-profiler-paths
```

- `PerfProfilerAutoConfiguration` creates everything when `MeterRegistry` is on the classpath and `adhar.profiler.enabled` is not `false`. The endpoint is added only when Actuator is present.
- `ProfilingAspect` wraps `@Profiled` methods, and every **public** method of a `@Profiled` class. An annotation on the method beats the one on the class. The aspect works through the Spring proxy, so a call from inside the same bean is not profiled.
- Each sampled call is recorded twice. The Micrometer timer keeps nanosecond precision and goes to your metrics backend. `ProfilingRegistry` keeps whole-millisecond totals for the current window, plus a limited history of past windows.
- `ProfilerFacade.profile(name, ...)` is a separate path. It times a block with `System.currentTimeMillis()` and records it under the key `manual.<name>`. It makes no Micrometer timer and ignores `sample-rate`.

## More things you can do

### React to slow calls

```java
import com.adhar.kit.profiler.event.SlowCallEvent;
import com.adhar.kit.profiler.event.SlowCallThresholdBreachedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

@Component
class LatencyAlerts {

    @EventListener
    void onBreach(SlowCallThresholdBreachedEvent e) {   // fires once per breach; needs p99-alert-threshold-ms > 0
        System.out.printf("p99 of %s is %.1fms (> %dms)%n",
                e.getMethodKey(), e.getP99Ms(), e.getThresholdMs());
    }

    @EventListener
    void onSlowCall(SlowCallEvent e) {                  // one per slow call
        System.out.printf("%s took %dms%n", e.getMethodKey(), e.getDurationMs());
    }
}
```

### Use one registry for both paths

`adhar.getProfiler()` returns `ProfilerFacade.getInstance()`, which builds its own `ProfilingRegistry`. As a result, blocks timed with `adhar.profiled(...)` never reach `/actuator/profiling`, and `@Profiled` methods never reach `adhar.getProfiler().getReport()`. Point the facade at the module's beans, and set `adhar.kit.modules.perf-profiler: true`:

```java
import com.adhar.kit.profiler.ProfilerFacade;
import com.adhar.kit.profiler.memory.MemoryProfiler;
import com.adhar.kit.profiler.registry.ProfilingRegistry;
import com.adhar.kit.starter.AdharFacadeCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
class ProfilerWiring {

    @Bean
    ProfilerFacade profilerFacade(ProfilingRegistry registry, MemoryProfiler memory) {
        return new ProfilerFacade(registry, memory);
    }

    @Bean
    AdharFacadeCustomizer useSharedProfiler(ProfilerFacade profiler) {
        return facade -> facade.setProfiler(profiler);
    }
}
```

Then time a block of code that has no method to annotate:

```java
Report report = adhar.profiled("report-generation", () -> build(spec)); // key: manual.report-generation
```

`ProfilerFacade` methods: `profile(name, Supplier<T>)`, `profile(name, Runnable)`, `getReport()`, `getHotspots(topN)`, `getMethodStats(key)` (returns `Optional<MethodProfile>`: counts, total, min, max, errors), `getMemorySnapshot()`, `getHeapUsageMb()`, `getThreadCount()`, `reset()`, `isEnabled()` / `setEnabled(boolean)`, and `health()`. For one method's percentiles, call `ProfilingRegistry.getMethodStats(key)`, which returns `Optional<ProfilingReport.MethodStats>` (avg, min, max, p95, p99).

### Capture a flame graph

The JFR recording starts only when you ask. These calls start it, save a flame graph, and stop it:

```bash
curl -X POST http://localhost:8080/actuator/profiling/jfr-start
# ... let the workload run ...
curl http://localhost:8080/actuator/profiling/flamegraph > app.collapsed
curl -X POST http://localhost:8080/actuator/profiling/jfr-stop
```

The output is collapsed-stack text (`root;caller;leaf <samples>` per line, built from `jdk.ExecutionSample` events). Open it with `flamegraph.pl` or speedscope.

## Configuration

| Property | Type | Default | What it does |
|---|---|---|---|
| `adhar.profiler.enabled` | boolean | `true` | Turns the whole module on or off |
| `adhar.profiler.sample-rate` | double | `1.0` | Share of `@Profiled` calls that are timed; kept between 0.0 and 1.0 |
| `adhar.profiler.max-tracked-methods` | int | `1000` | Most distinct registry keys; `<= 0` means no limit |
| `adhar.profiler.p99-alert-threshold-ms` | long | `0` | Publishes `SlowCallThresholdBreachedEvent` when a method's p99 goes above this; `0` turns it off |
| `adhar.profiler.window-duration` | Duration | `5m` | Length of the rolling window |
| `adhar.profiler.history-windows` | int | `5` | Finished windows kept in history |
| `adhar.profiler.default-slow-threshold-ms` | long | `500` | **Not read by anything.** Set `slowThresholdMs` on the annotation |
| `adhar.profiler.log-slow-by-default` | boolean | `true` | **Not read by anything.** Set `logSlow` on the annotation |
| `adhar.profiler.jfr.enabled` | boolean | `false` | **Not read:** nothing starts the recording at startup. Use `POST .../jfr-start` |
| `adhar.profiler.jfr.settings` | String | `default` | JFR preset, `default` or `profile`. An unknown name starts a recording with no preset |
| `adhar.profiler.jfr.max-size-mb` | long | `100` | Disk space for the recording; `<= 0` means no limit |
| `adhar.profiler.jfr.max-age` | Duration | `1h` | How old recorded data may get; zero or negative means no limit |
| `adhar.profiler.jfr.dump-directory` | String | `<java.io.tmpdir>/adhar-profiler-jfr` | Where dump files are written |
| `adhar.profiler.jfr.max-dump-files` | int | `5` | Dump files kept; oldest deleted first (at least 1) |
| `adhar.profiler.contention.time-monitoring-enabled` | boolean | `false` | Turns on, at startup, JVM-wide measurement of the time threads spend blocked |
| `adhar.profiler.contention.top-threads` | int | `10` | Threads reported when no `top` is given |

## Operations

### Endpoint

The endpoint id is `profiling`. It shows method names and memory figures, so protect it like any Actuator endpoint other than health.

| Request | Returns |
|---|---|
| `GET /actuator/profiling` | Full `ProfilingReport` for the current window (top 10 slowest) |
| `GET /actuator/profiling/hotspots?top=10` | Slowest methods by average time |
| `GET /actuator/profiling/percentiles` | Per-method avg/min/max/p95/p99 |
| `GET /actuator/profiling/windows` | Current report plus window history |
| `GET /actuator/profiling/memory` | Heap, non-heap, GC counts and times, thread counts |
| `GET /actuator/profiling/contention?top=10` | Threads that wait for locks the most, with changes since the last snapshot |
| `GET /actuator/profiling/jfr` | Recording status and saved dump files |
| `GET /actuator/profiling/flamegraph` | Collapsed stacks from a fresh dump, or the latest saved one |
| `POST /actuator/profiling/jfr-start` \| `jfr-stop` \| `jfr-dump` | Control the recording |
| `DELETE /actuator/profiling` | Clear statistics and window history |

An unknown section or action returns `{"error": "..."}` with status 200, not 404. `flamegraph` with no recording or dump returns `{"error": "No JFR dump available: start the JFR recording first"}`.

### Cost per call

| Per call | Work done |
|---|---|
| Not sampled | One `ThreadLocalRandom` draw, then the method |
| Sampled, over the cap | Signature lookup, two `nanoTime()` reads, timer lookup and `record` |
| Sampled and tracked | Plus a `ConcurrentHashMap.compute` and a synchronized histogram write |
| p99 alerting on | Plus two percentile calculations per recorded call |

All callers of the same method briefly share one lock in the registry; different methods do not. Keep `sample-rate` at `1.0` in development and load tests, and lower it in production. Leave `p99-alert-threshold-ms` at `0` and JFR stopped until you are investigating.

### When things fail

- A method that throws is still timed, with `success=false` and an `error` tag. The exception passes through unchanged.
- With no `MeterRegistry` on the classpath, the whole module is skipped, endpoint included.
- When the JVM has no JFR, `jfr-start` returns a "not started" status instead of failing.
- On shutdown, `JfrRecordingManager.close()` stops the recording without saving it. Dump first if you need the data.

## Limits

- **Calls inside the same bean are invisible.** `this.method()` skips the aspect: no timer, no registry entry, no warning. Non-public methods of a `@Profiled` class are never profiled. Subclasses do not inherit `@Profiled`.
- **The registry counts whole milliseconds.** Fractions of a millisecond are cut off. The histogram covers 1 ms to 1 hour at two significant digits. Fast methods show p95/p99 of `0`; use the Micrometer timer with `histogram = true` for them.
- **A new window clears live data.** At each rollover the current stats move to history and the live map is emptied. `getMethodStats` and hotspots show the current window only. Read `/windows` for trends.
- **The p99 alert re-arms only after recovery.** After a breach, the event fires again only once a recorded call sees p99 at or below the threshold. A new window does not re-arm it.
- **The cap counts every method seen since startup.** `max-tracked-methods` is not reset by a new window or by `DELETE /actuator/profiling`. Past the cap, new methods still get Micrometer timers, so changing `value()` names still add metric series. One WARN is logged when the cap is first reached.
- **Slow-call logging is not throttled.** A method that is always slow logs and publishes a `SlowCallEvent` on every call. Raise `slowThresholdMs`, or set `logSlow = false` and use the p99 event.
- **Sampled counts are partial.** With `sample-rate` below 1.0, call counts include only the sampled calls.
- **`setEnabled(false)` stops only the facade path.** It never affects the aspect. To stop profiling, set `adhar.profiler.enabled: false` or `sample-rate: 0.0`.
- **Every `GET /flamegraph` writes a dump** while a recording runs, which pushes older dumps out of `jfr.dump-directory`.
- **Blocked-time figures must be turned on.** Without `contention.time-monitoring-enabled`, blocked and waited times read `-1` and threads are ranked by counts.
- **Data lives in one process.** Nothing is saved or shared across replicas.

## Next steps

- [Metrics](/adhar-kit/modules/metrics) — the Micrometer registry the timers publish to.
- [Tracing](/adhar-kit/modules/tracing) — per-request spans, which complement per-method aggregates.
- [Concepts](/adhar-kit/concepts) — module toggles, auto-configuration and the facade model.
- [Observability](/docs/operations/observability) — where the platform collects this data.
