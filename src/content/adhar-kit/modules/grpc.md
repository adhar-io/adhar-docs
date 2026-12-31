---
title: "gRPC"
section: "Modules"
order: 21
path: "/adhar-kit/modules/grpc"
---

# gRPC

gRPC is a fast way for services to call each other using contracts written in `.proto` files. `adhar-kit-grpc` runs the gRPC server and the client connections (channels) from configuration. A service is a `@GrpcService` bean, and a caller gets a `@GrpcClient` `ManagedChannel`. The module adds error-to-status mapping, default deadlines, built-in retry, TLS and mTLS, optional token checks, load shedding, metrics and trace propagation. Use it when your services talk over gRPC and you do not want to write that setup in each service.

## At a glance

| | |
| --- | --- |
| Artifact | `com.adhar.kit:adhar-kit-grpc` |
| Module toggle | `adhar.kit.modules.grpc` (default `false`) gates `adhar.getGrpc()` |
| Module switch | `adhar.grpc.enabled` (default `true`) gates `GrpcAutoConfiguration`; `adhar.grpc.server.enabled` (default `true`) decides whether the port opens |
| Entry points | `AdharGrpcServer`, `AdharGrpcClientFactory`, `@GrpcService`, `@GrpcClient` |
| Dependencies | Required (brought in for you): `grpc-netty-shaded`, `grpc-protobuf`, `grpc-stub`, `grpc-services`, `protobuf-java`, kept in step by an imported `grpc-bom`. Optional: `micrometer-core` (metrics), `micrometer-observation` (spans) |
| Frameworks | Spring Boot sets up the server, service discovery, client injection and start/stop. Elsewhere, create `AdharGrpcServer` and `AdharGrpcClientFactory` from a `GrpcProperties` yourself |

## Quick start

**1. Add the module.** Generate your stubs with the usual protobuf Maven plugin. Do not pin `io.grpc` versions yourself: mixed `grpc-core` and `grpc-netty-shaded` versions fail at runtime with `NoSuchFieldError`.

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-grpc</artifactId>
    <version>0.1.0</version>
</dependency>
```

**2. Set the server port and name the channels you call, in `application.yaml`.**

```yaml
adhar:
  grpc:
    server:
      port: 9090                     # the port this service listens on
      enable-reflection: false       # do not list services to anyone who asks
    client:
      channels:
        payments:                    # the name you use in @GrpcClient("payments")
          target: payments-headless.payments.svc.cluster.local:9090   # plain host:port
          default-timeout: 2000      # ms, used when the caller sets no deadline
          enable-retry: false        # charge is not safe to repeat (see below)
```

**3. Write a service and a client.**

```java
import com.adhar.kit.grpc.annotation.GrpcService;
import io.grpc.stub.StreamObserver;
import org.springframework.stereotype.Component;

@Component
@GrpcService
public class PaymentService extends PaymentServiceGrpc.PaymentServiceImplBase {   // must extend the generated ImplBase
    @Override
    public void charge(ChargeRequest request, StreamObserver<ChargeResponse> response) {
        if (request.getAmountMinor() <= 0) throw new IllegalArgumentException("amount must be positive"); // → INVALID_ARGUMENT
        response.onNext(ChargeResponse.newBuilder().setPaymentId("p-1").build());
        response.onCompleted();
    }
}
```

```java
import com.adhar.kit.grpc.annotation.GrpcClient;
import io.grpc.ManagedChannel;
import org.springframework.stereotype.Component;
import java.util.concurrent.TimeUnit;

@Component
public class PaymentsClient {
    @GrpcClient("payments")
    private ManagedChannel channel;     // only ManagedChannel fields are filled

    public String charge(String orderId, long amountMinor) {
        var stub = PaymentServiceGrpc.newBlockingStub(channel).withDeadlineAfter(2, TimeUnit.SECONDS);
        return stub.charge(ChargeRequest.newBuilder()
                .setOrderId(orderId).setAmountMinor(amountMinor).build()).getPaymentId();
    }
}
```

> **Check:** `grpc_health_probe -addr=localhost:9090` prints `status: SERVING` once the app has started. It uses the standard health service, so it works with reflection off.

## How it works

On the server, `GrpcServiceRegistrar` hands every `@GrpcService` bean to `AdharGrpcServer`. A `SmartLifecycle` in the last phase starts it, so the port opens after the rest of the app is ready. On the client, `GrpcClientBeanPostProcessor` fills `@GrpcClient` fields from `AdharGrpcClientFactory`, which builds one channel per name and reuses it.

```diagram
kit-grpc-server-client
```

Each of your services is wrapped in this chain of *interceptors* (code that runs around every call), outermost first:

| Order | Interceptor | Present when |
| --- | --- | --- |
| 1 | `MetricsServerInterceptor` | A `MeterRegistry` bean and `observability.enable-metrics` |
| 2 | `ConcurrencyLimitServerInterceptor` | `concurrency.enabled` |
| 3 | `AuthServerInterceptor` | `auth.enabled` |
| 4 | `TracingServerInterceptor` | `observability.enable-tracing` |
| 5 | `LoggingInterceptor` | Always |
| 6 | `ExceptionHandlerInterceptor` | Always |

The health and reflection services are added without this chain. Client channels always get `DeadlineClientInterceptor`, plus tracing and metrics interceptors under the same switches.

## More ways to use it

### Errors become status codes

`ExceptionHandlerInterceptor` maps an exception that leaves your handler on the call's thread:

| Exception | Status |
| --- | --- |
| `IllegalArgumentException`, `NullPointerException` | `INVALID_ARGUMENT` |
| `IllegalStateException` | `FAILED_PRECONDITION` |
| `SecurityException` | `PERMISSION_DENIED` |
| `UnsupportedOperationException` | `UNIMPLEMENTED` |
| Simple class name containing `Timeout` / `NotFound` / `AlreadyExists` | `DEADLINE_EXCEEDED` / `NOT_FOUND` / `ALREADY_EXISTS` |
| Anything else | `INTERNAL`, description `Internal server error: <message>` |

An exception on a thread you started never reaches the interceptor; call `responseObserver.onError(...)` yourself. A `@GrpcService` bean that is not a `BindableService` is skipped with a WARN. The annotation's `value`, `enableInterceptors` and `interceptors` attributes are not read.

### Client rules

- **Only `ManagedChannel` fields are filled.** A stub-typed field is logged at WARN and stays `null`. Constructor parameters are not filled.
- **Build the stub when you call, not in `@PostConstruct`.** The field is filled after `@PostConstruct` runs, so it is still `null` there.
- `@GrpcClient`'s `timeout`, `enableRetry` and `maxRetries` attributes are not read. Configure the channel instead.
- **`target` is plain `host:port`.** The factory splits on `:`, so `dns:///payments:9090` fails with `NumberFormatException`. A missing port means `9090`.
- **A typo connects to the wrong place.** A channel name with no configuration logs `No channel configuration found` and connects to `client.default-target` (`localhost:9090`) instead of failing.
- For `round_robin` to spread load, point the target at a headless Service, so DNS returns pod IPs.

### Deadlines and retry

A *deadline* is the time by which a call must finish. `DeadlineClientInterceptor` applies `default-timeout` only when the caller set no deadline. `withDeadlineAfter` always wins, and `<= 0` turns the default off. On the server, a passed deadline cancels the gRPC `Context` but does not interrupt your thread. In long handlers, check `io.grpc.Context.current().isCancelled()` between stages.

Retry is gRPC's built-in retry policy, set through the channel's service config: `max-retry-attempts` (raised to at least 2), growing waits, and `retryable-status-codes`.

> **Warning:** retry is **on by default**, and `UNAVAILABLE` is retried. So a write that is not safe to repeat can happen twice. Set `enable-retry: false` on such a channel.

### TLS and mTLS

*mTLS* means both sides show a certificate, so the server also knows who the client is.

```yaml
adhar:
  grpc:
    client:
      channels:
        payments:
          enable-tls: true                  # the channel uses the files below
    security:
      enabled: true                         # both enabled and enable-tls are needed for server TLS
      enable-tls: true
      enable-mtls: true
      client-auth: REQUIRE                  # without this, client certificates are NOT required
      cert-chain: /etc/tls/tls.crt
      private-key: /etc/tls/tls.key
      trust-cert-collection: /etc/tls/ca.crt
```

### Without Spring

```java
GrpcProperties props = new GrpcProperties();
props.getServer().setPort(9090);
AdharGrpcServer server = new AdharGrpcServer(props).addService(new PaymentService());
server.start();

ManagedChannel channel = new AdharGrpcClientFactory(props).getChannel("payments");
```

`GrpcFacade` (`adhar.getGrpc()`) is a placeholder: `call`, `callAsync` and `serverStream` log a warning and return `null`. Use generated stubs.

## Monitoring and failures

- **Metrics** (needs `micrometer-core` and a `MeterRegistry` bean): counters `grpc.server.calls` and `grpc.client.calls`, timers `grpc.server.duration` and `grpc.client.duration`, all tagged `method` and `status` (the `Status.Code` name), and gauge `grpc.server.calls.inflight`.
- **Tracing:** `TracingServerInterceptor` reads the W3C `traceparent` header, puts the context on the gRPC `Context` (`TRACE_CONTEXT_KEY`) and copies `traceId`/`spanId` into the MDC (the logging context). Spans are recorded only when `micrometer-observation` and an `ObservationRegistry` bean are present (`MicrometerGrpcObserver`).
- **Health:** the standard gRPC health service, through `getHealthStatusManager()`. The [Health](/adhar-kit/modules/health) module has a `GrpcHealthIndicator`.
- **Auth:** tokens come from the `authorization` header (the `Bearer` prefix is optional) or `x-api-key`. A failure ends the call with `UNAUTHENTICATED`. The caller is on `AuthServerInterceptor.PRINCIPAL_CONTEXT_KEY`.
- **Load shedding:** a call over the global or per-service limit ends at once with `RESOURCE_EXHAUSTED`. There is no queue.
- **Shutdown:** the server stops taking calls, lets running calls finish for `shutdown-grace-period`, then forces shutdown. Channels get a fixed 30 seconds each.

## Configuration

| Property | Type | Default | What it does |
| --- | --- | --- | --- |
| `adhar.grpc.enabled` | boolean | `true` | Registers the module's beans |
| `adhar.grpc.enable-service-registrar` | boolean | `true` | Finds `@GrpcService` beans |
| `adhar.grpc.enable-client-injection` | boolean | `true` | Fills `@GrpcClient` fields |
| `adhar.grpc.server.enabled` | boolean | `true` | `false` keeps the beans but opens no port |
| `adhar.grpc.server.port` | int | `9090` | Listen port (all network interfaces) |
| `adhar.grpc.server.max-inbound-message-size` | int | `4194304` | Largest request, in bytes |
| `adhar.grpc.server.max-inbound-header-list-size` | int | `8192` | Largest metadata, in bytes |
| `adhar.grpc.server.keep-alive-time` / `keep-alive-timeout` | int (s) | `300` / `20` | Server keep-alive pings |
| `adhar.grpc.server.permit-keep-alive-time` | int (s) | `300` | Shortest client ping interval accepted |
| `adhar.grpc.server.permit-keep-alive-without-calls` | boolean | `false` | Allows client pings when no call is running |
| `adhar.grpc.server.enable-reflection` | boolean | `true` | Lets tools list the services |
| `adhar.grpc.server.enable-health-check` | boolean | `true` | Exposes the standard gRPC health service |
| `adhar.grpc.server.shutdown-grace-period` | int (s) | `30` | Time to finish running calls before `shutdownNow()` |
| `adhar.grpc.client.default-target` | string | `localhost:9090` | Target when a channel has none |
| `adhar.grpc.client.defaults.*` | | | Channel settings for names with no configuration |
| `adhar.grpc.client.channels.<name>.target` | string | — | `host:port` |
| `...channels.<name>.default-timeout` | long (ms) | `60000` | Deadline when the caller sets none |
| `...channels.<name>.enable-retry` | boolean | `true` | Built-in retry |
| `...channels.<name>.max-retry-attempts` | int | `3` | Total attempts (at least 2) |
| `...channels.<name>.initial-backoff-millis` / `max-backoff-millis` | long | `1000` / `10000` | First and longest wait between attempts |
| `...channels.<name>.backoff-multiplier` | double | `2.0` | How much the wait grows |
| `...channels.<name>.retryable-status-codes` | list | `UNAVAILABLE, DEADLINE_EXCEEDED, RESOURCE_EXHAUSTED, ABORTED` | Codes that are retried |
| `...channels.<name>.enable-load-balancing` / `load-balancing-policy` | boolean / string | `true` / `round_robin` | How calls are spread over servers |
| `...channels.<name>.enable-tls` | boolean | `false` | TLS using the `adhar.grpc.security.*` files |
| `...channels.<name>.max-inbound-message-size` | int | `4194304` | Largest response, in bytes |
| `...channels.<name>.keep-alive-time` / `keep-alive-timeout` / `keep-alive-without-calls` | int / int / boolean | `300` / `20` / `false` | Client keep-alive pings |
| `...channels.<name>.user-agent` | string | `adhar-grpc-client/1.0.0` | User agent |
| `adhar.grpc.security.enabled` + `enable-tls` | boolean | `false` | Both must be `true` for server TLS |
| `adhar.grpc.security.enable-mtls` | boolean | `false` | Server needs `trust-cert-collection`; clients send `cert-chain`/`private-key` |
| `adhar.grpc.security.client-auth` | string | `NONE` | `NONE`, `OPTIONAL` or `REQUIRE` |
| `adhar.grpc.security.cert-chain` / `private-key` / `trust-cert-collection` | string | — | File or `classpath:` paths |
| `adhar.grpc.auth.enabled` | boolean | `false` | Adds `AuthServerInterceptor` |
| `adhar.grpc.auth.shared-secret` | string | — | Uses `StaticTokenAuthenticator` with this secret |
| `adhar.grpc.observability.enable-metrics` | boolean | `true` | Metrics interceptors |
| `adhar.grpc.observability.enable-tracing` | boolean | `true` | Tracing interceptors |
| `adhar.grpc.concurrency.enabled` | boolean | `false` | Turns away calls over the limits |
| `adhar.grpc.concurrency.global-limit` | int | `200` | Calls at once, across all services |
| `adhar.grpc.concurrency.service-limits` | map | empty | Per fully-qualified service name |

These keys are accepted but **nothing reads them**: `server.address` (the server listens on all interfaces), `server.executor-thread-pool-size`, `observability.enable-logging`, `observability.log-level`, `observability.enable-health-check`. To quieten per-call logging, set the log level of `com.adhar.kit.grpc.interceptor.LoggingInterceptor`.

## Limits

- `auth.enabled: true` without `shared-secret` (and without your own `GrpcAuthenticator` bean) installs `PermitAllGrpcAuthenticator`, which **lets every call in**.
- `enable-mtls: true` alone does not require client certificates: `client-auth` defaults to `NONE`. Set `client-auth: REQUIRE`.
- `GrpcFacade` is not implemented.
- `adhar-kit-test-commons` has no gRPC helper; test with `grpc-inprocess` and `grpc-testing`.
- The server listens on port `9090` unless you set `adhar.grpc.server.port`, so tests that run side by side clash. Give integration tests their own port, or use the in-process transport.

## Next steps

- [Health](/adhar-kit/modules/health) — channel state in readiness
- [Metrics](/adhar-kit/modules/metrics) and [Tracing](/adhar-kit/modules/tracing) — where the interceptors report
- [Resilience](/adhar-kit/modules/resilience) — circuit breaking around remote calls
