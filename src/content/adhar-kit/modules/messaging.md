---
title: "Messaging"
section: "Modules"
order: 20
path: "/adhar-kit/modules/messaging"
---

# Messaging

`adhar-kit-messaging` gives you one way to send and receive messages, `MessagingFacade`, whether the broker is Kafka, RabbitMQ or Dapr pub/sub. Every subscription gets retries, a dead-letter destination and optional duplicate filtering, all set in `application.yaml`. An optional outbox sends a message only when your database transaction commits.

Use it when a Spring Boot service publishes or consumes events and you want that safety net as configuration, not as code in every consumer.

## At a glance

| | |
| --- | --- |
| Artifact | `com.adhar.kit:adhar-kit-messaging` |
| Module toggle | `adhar.kit.modules.messaging` (default `true`) controls `adhar.getMessaging()`; when `false`, that call throws `IllegalStateException` |
| Module switch | `adhar.messaging.enabled` (default `true`) turns the module on or off |
| Facade | Inject the `MessagingFacade` bean. `adhar.getMessaging()` (from `adhar-kit-starter`) returns a separate, unconnected copy unless you hand it the bean. See [Use it from `AdharFacade`](#use-it-from-adharfacade) |
| Other beans | `MessagePublisher`, `MessageListener`, `RequestReplyClient`, `CloudEventAdapter`, `MessagingMetrics`; with the outbox on: `OutboxStore`, `OutboxRelay` |
| Dependencies | Required: `adhar-kit-commons`, `spring-boot-starter`, CloudEvents SDK (`cloudevents-core`, `cloudevents-json-jackson`), `jackson-databind`. Optional, add the ones you use: `spring-kafka`, `spring-rabbit`, `adhar-kit-dapr`, `spring-jdbc`, `micrometer-core` |
| Frameworks | Spring Boot auto-configuration only |

## Use it

A **topic** is a named channel that messages go to. A **consumer group** is a team of readers that share the work: each message goes to one member of the group.

### 1. Add the dependency and a broker

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-messaging</artifactId>
    <version>0.1.0</version>
</dependency>

<!-- Pick a broker; Spring Boot's starter supplies KafkaTemplate and the listener factory -->
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-kafka</artifactId>
</dependency>
<!-- or: org.springframework.boot:spring-boot-starter-amqp -->
```

### 2. Configure it

The broker address comes from Spring Boot (`spring.kafka.*`, `spring.rabbitmq.*`), not from `adhar.messaging.*`. Set up JSON conversion too: the listener does not turn messages into the type you pass to `subscribe`.

```yaml
spring:
  kafka:
    bootstrap-servers: localhost:9092
    producer:
      value-serializer: org.springframework.kafka.support.serializer.JacksonJsonSerializer
    consumer:
      value-deserializer: org.springframework.kafka.support.serializer.JacksonJsonDeserializer
      properties:
        spring.json.trusted.packages: com.example.orders   # packages allowed to be read from JSON
adhar:
  messaging:
    common:
      retry:
        max-attempts: 5      # try a failing message 5 times in total
      dlq:
        enabled: true        # then send it to order-events.dlq
```

On RabbitMQ, declare a JSON `MessageConverter` bean (for example `JacksonJsonMessageConverter`). Both sending (through `RabbitTemplate`) and receiving use it. Without one, the listener uses `SimpleMessageConverter` and hands you `byte[]` or `String`.

### 3. Publish and consume

```java
import com.adhar.kit.messaging.MessagingFacade;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.springframework.stereotype.Service;

@Service
public class OrderEvents {

    public record OrderCreated(String orderId, String customerId) {}

    private final MessagingFacade messaging;
    private String subscriptionId;

    public OrderEvents(MessagingFacade messaging) {
        this.messaging = messaging;
    }

    public void orderCreated(String orderId, String customerId) {
        // The key keeps one customer's events on one Kafka partition, in order.
        messaging.publish("order-events", customerId, new OrderCreated(orderId, customerId));
    }

    @PostConstruct
    void start() {
        if (!messaging.isConnected()) {               // true only when a publisher exists
            throw new IllegalStateException("No messaging broker configured");
        }
        subscriptionId = messaging.subscribe("order-events", "fulfilment",
                OrderCreated.class, event -> reserveStock(event.orderId()));
    }

    @PreDestroy
    void stop() {
        messaging.unsubscribe(subscriptionId);         // stops the listener
    }

    private void reserveStock(String orderId) { /* safe to run twice */ }
}
```

Always pass the consumer group. The three-argument `subscribe` uses the group name `default-group`.

> **Check:** at startup the facade logs one INFO line naming its publisher and listener. `none (stub)` for the listener means no broker was found.

## How it works

```diagram
nkc-messaging-pipeline
```

- **The broker is chosen from the beans you have.** The publisher and the listener are picked separately, each from the first match in the order Kafka, RabbitMQ, Dapr. Your own `MessagePublisher` or `MessageListener` bean replaces the built-in one.
- **Messages are not wrapped in CloudEvents.** **CloudEvents** is a standard envelope for event data. Kafka and RabbitMQ carry your payload as the broker client serialises it, plus a `messageId` header (Kafka) or AMQP message id (RabbitMQ) when `common.trace-enabled` is on. Dapr is different: the sidecar wraps every publish in a CloudEvents 1.0 envelope. To build a CloudEvent yourself, use `Message<T>` with `CloudEventAdapter` or `CloudEventUtils`.
- **Each `subscribe` builds its own chain of steps:** skip duplicates (if on) → retry (if on) → your `Consumer<T>`. When retries run out, the message goes to the dead-letter destination. A **dead-letter destination** (DLQ) is a side channel where failed messages wait so you can inspect them.

| Bean | Created when |
| --- | --- |
| Kafka `MessagePublisher`, `RequestReplyClient` | `KafkaTemplate` on the classpath and as a bean, `adhar.messaging.kafka.enabled` not `false` |
| Kafka `MessageListener` | As above, plus `ConcurrentKafkaListenerContainerFactory` and `KafkaListenerEndpointRegistry` beans |
| RabbitMQ `MessagePublisher`, `RequestReplyClient` | `RabbitTemplate` bean, `adhar.messaging.rabbitmq.enabled` not `false` |
| RabbitMQ `MessageListener` | `ConnectionFactory` bean |
| Dapr `MessagePublisher`, `MessageListener` | `adhar-kit-dapr` on the classpath, a `DaprFacade` bean, and neither `adhar.dapr.enabled` nor `adhar.messaging.dapr.enabled` set to `false` |
| `CloudEventAdapter` | CloudEvents SDK present, `adhar.messaging.cloudevents.enabled` not `false` |
| `MessagingMetrics` | Micrometer on the classpath and a `MeterRegistry` bean |
| `OutboxStore`, `OutboxRelay` | `adhar.messaging.outbox.enabled=true`. JDBC store with a `DataSource`, in-memory otherwise. The relay also needs a `MessagePublisher` |

## More things you can do

### Publish on commit (outbox)

An **outbox** is a table where you write the message in the same transaction as your data. A background job sends it later, so the message goes out only if your data was saved.

```yaml
adhar:
  messaging:
    outbox:
      enabled: true    # publishViaOutbox writes a row instead of calling the broker
```

```java
@Transactional
public void placeOrder(Order order) {
    orders.save(order);
    String entryId = messaging.publishViaOutbox("order-events", order.customerId(),
            new OrderCreated(order.id(), order.customerId()));
}
```

With the JDBC store, the row joins your transaction on the same `DataSource`, so it is rolled back with your data. `OutboxRelay` sends waiting rows in the background. Without an `OutboxStore`, `publishViaOutbox` throws `MessagingException`. For an outbox written through JPA entities, see the [persistence](/adhar-kit/modules/persistence) outbox.

### Request-reply

```java
StockLevel level = messaging.sendAndReceive("stock-queries", new StockQuery("sku-42"), StockLevel.class);
```

`sendAndReceive` waits up to `common.reply.timeout-ms` and throws `MessagingException` on timeout. You write the side that answers:

| Broker | The request goes to | The responder must |
| --- | --- | --- |
| Kafka | Topic `<topic>` with headers `adhar_correlationId` and `adhar_replyTopic` | Publish the reply to the `adhar_replyTopic` value (`<topic>` + `common.reply.topic-suffix`), copying `adhar_correlationId` |
| RabbitMQ | Exchange `rabbitmq.default-exchange`, routing key `<topic>`, via `RabbitTemplate.convertSendAndReceive` | Return a value from a normal Spring AMQP listener (reply-to) |

Dapr has no request-reply client.

### Use it from `AdharFacade`

`adhar.getMessaging()`, `adhar.publish(...)` and `adhar.subscribe(...)` use `MessagingFacade.getInstance()`. That copy has no publisher or listener: publishing throws and subscribing never delivers. Hand the facade the real bean:

```java
import com.adhar.kit.messaging.MessagingFacade;
import com.adhar.kit.starter.AdharFacadeCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
class MessagingWiring {
    @Bean
    AdharFacadeCustomizer messagingCustomizer(MessagingFacade messaging) {
        return facade -> facade.setMessaging(messaging);
    }
}
```

## Configuration

All keys are under `adhar.messaging`. Retry, DLQ and duplicate settings apply to every subscription made through the facade.

| Property | Type | Default | What it does |
| --- | --- | --- | --- |
| `enabled` | boolean | `true` | Turns the whole module on or off |
| `kafka.enabled` | boolean | `true` | Creates the Kafka publisher, listener and request-reply client |
| `kafka.default-topic` | String | `default-topic` | Topic used when a publish names none |
| `kafka.consumer.enable-auto-commit` | boolean | `true` | `true` → `AckMode.BATCH`; `false` → `AckMode.MANUAL`. Also sets the RabbitMQ acknowledge mode |
| `kafka.consumer.group-id` | String | `adhar-consumer-group` | Group for direct `MessageListener` calls without a group; the facade never uses it |
| `rabbitmq.enabled` | boolean | `true` | Creates the RabbitMQ publisher, listener and request-reply client |
| `rabbitmq.default-exchange` | String | `adhar.default` | Exchange used when none is given; also the request-reply exchange |
| `rabbitmq.default-routing-key` | String | `adhar.default` | Routing key used when none is given, and the key every subscription queue is bound with |
| `rabbitmq.default-queue` | String | `adhar.default` | Queue for direct listener calls without a group |
| `rabbitmq.publisher.confirms` | boolean | `false` | Waits for the broker to confirm in `MessagePublisher.publishAsync` |
| `rabbitmq.publisher.exchange-durable` | boolean | `true` | Whether exchanges the listener creates survive a broker restart |
| `rabbitmq.listener.auto-declare` | boolean | `true` | Creates the exchange, queue and binding on `subscribe` |
| `rabbitmq.listener.queue-durable` / `queue-exclusive` / `queue-auto-delete` | boolean | `true` / `false` / `false` | Settings for queues it creates |
| `rabbitmq.listener.prefetch-count` | int | `250` | Unacknowledged messages per consumer |
| `rabbitmq.listener.concurrency` | int | `1` | Consumers per subscription at start |
| `rabbitmq.listener.max-concurrency` | int | `10` | Most consumers a subscription can grow to |
| `dapr.enabled` | boolean | `true` | Creates the Dapr publisher and listener |
| `dapr.pubsub-name` | String | — | Dapr pub/sub component; blank uses the one set in `adhar-kit-dapr` |
| `dapr.default-topic` | String | `default-topic` | Topic used when a publish names none |
| `cloudevents.enabled` | boolean | `true` | Creates `CloudEventAdapter` |
| `common.trace-enabled` | boolean | `true` | Adds a generated `messageId` (and timestamp) to each Kafka/RabbitMQ publish |
| `common.retry.enabled` | boolean | `true` | Retries failing handlers (`RetryingMessageHandler`) |
| `common.retry.max-attempts` | int | `3` | Total tries, counting the first |
| `common.retry.initial-delay-ms` | long | `200` | Wait before the second try |
| `common.retry.backoff-multiplier` | double | `2.0` | How much the wait grows each try |
| `common.retry.max-delay-ms` | long | `5000` | Longest wait |
| `common.dlq.enabled` | boolean | `true` | Sends messages that ran out of retries to a dead-letter destination |
| `common.dlq.topic-suffix` | String | `.dlq` | Dead-letter destination = topic + suffix |
| `common.dedup.enabled` | boolean | `false` | Skips messages already seen (`DeduplicatingMessageHandler`) |
| `common.dedup.ttl-ms` | long | `600000` | How long a message id is remembered |
| `common.reply.timeout-ms` | long | `30000` | How long `sendAndReceive` waits |
| `common.reply.topic-suffix` | String | `.reply` | Kafka reply topic = topic + suffix |
| `outbox.enabled` | boolean | `false` | Creates the outbox store and relay |
| `outbox.table-name` | String | `adhar_outbox` | JDBC table (letters, digits, underscores) |
| `outbox.initialize-schema` | boolean | `true` | Runs `CREATE TABLE IF NOT EXISTS` at startup |
| `outbox.relay-interval-ms` | long | `1000` | Wait between relay runs |
| `outbox.batch-size` | int | `50` | Rows sent per run |
| `outbox.max-attempts` | int | `5` | Tries before a row is marked `DEAD` |

> **Note:** the following keys are accepted but **the module does not read them**, so set the Spring Boot equivalents instead: `kafka.bootstrap-servers`, `kafka.producer.*`, `kafka.consumer.auto-offset-reset`, `kafka.consumer.max-poll-records`, `kafka.properties`, the RabbitMQ connection keys (`host`, `port`, `username`, `password`, `virtual-host`), `rabbitmq.publisher.returns`, `exchange-type`, `exchange-auto-delete`, and `common.default-serialization-format`, `validation-enabled`, `default-timeout-ms`, `default-retries`, `default-backoff-ms`.

## Operations

**Metrics.** With `MessagingMetrics` created, the module counts these, tagged `destination` (`unknown` when null):

| Counter | Goes up when |
| --- | --- |
| `adhar.messaging.publish` / `.publish.failure` | A facade or outbox-relay publish succeeds / fails |
| `adhar.messaging.consume` | Your handler returns normally |
| `adhar.messaging.retry` | A try failed and another is planned |
| `adhar.messaging.consume.failure` | All tries failed |
| `adhar.messaging.dlq` | A message was sent to the dead-letter destination |
| `adhar.messaging.duplicate` | A duplicate was skipped |

Alert on `publish.failure` and `dlq`. The module has no health check.

**Startup line.** The facade logs one INFO line naming its publisher, listener, outbox and request-reply client. `none (stub)` for the listener means `subscribe` stores handlers that never run. Each such call logs one WARN and still returns a normal subscription id.

**When things fail.**

| Situation | What happens |
| --- | --- |
| No `MessagePublisher` | `publish` throws `MessagingException` |
| Broker send fails | Kafka/RabbitMQ publisher logs ERROR and returns `false`; the facade logs WARN and counts `publish.failure`. **`publish` does not throw** |
| Handler throws, retry on | The handler is retried, with waits, on the consumer thread. When tries run out, the message is published to the DLQ (if on and a publisher exists), then the listener sees a failure |
| Failure reaches the Kafka listener | Logged. The offset is committed with the batch anyway (`AckMode.BATCH`) |
| Failure reaches the RabbitMQ listener | `basicReject(requeue=true)`, so the message comes back with no limit, even after it was dead-lettered |
| Failure reaches the Dapr listener | Dapr is asked to redeliver (`RETRY`); unreadable payloads are dropped |
| Retry off | No DLQ step: the exception goes straight to the listener |
| Outbox publish fails | Row marked `FAILED` and retried every run; `DEAD` after `outbox.max-attempts` |

**Shutdown.** Listeners created by `subscribe` are not Spring beans, so Spring does not stop them. Call `unsubscribe` in `@PreDestroy`. `OutboxRelay` stops with the app. It uses `shutdownNow`, so a run in progress is interrupted; progress is saved in the store.

## Limits

- **A message may arrive more than once, or be lost.** With the Kafka defaults, a failed message's offset still commits, so only the DLQ saves it. Setting `enable-auto-commit: false` picks `AckMode.MANUAL`, but nothing acknowledges, so offsets never move forward. Make handlers safe to run twice.
- **Ordering.** Kafka keeps order within a partition. `publish(topic, payload)` sets no key, so use `publish(topic, key, payload)` to keep one entity's messages in order. Retry waits sleep on the poll thread, which stalls the partition; long waits can go past `max.poll.interval.ms`. RabbitMQ subscriptions grow to `max-concurrency` (10) competing consumers, so they are unordered by default. Dead-lettered messages are sent without a key.
- **RabbitMQ layout.** The topic is the exchange, and the consumer group is the queue name. Queues are bound with `default-routing-key`, so a message sent with a different key does not reach facade subscribers. The module never creates the `<topic>.dlq` exchange. Create it yourself, or dead letters are lost.
- **Duplicate filtering is in memory, per instance.** `InMemoryProcessedMessageStore` scans all entries on every message and is not shared across replicas. An id is marked before your handler runs and never unmarked, so a redelivered dead-lettered message is skipped. On RabbitMQ the AMQP message id is not a header, so filtering works only when the producer sets a `ce-id` or `messageId` header. Without one, every message gets a new id and nothing is filtered. Dapr messages always carry `ce-id`.
- **Retry treats every error the same.** Every exception is retried, and the waits have no random jitter.
- **One subscription per topic and group per process.** Two `subscribe` calls with the same topic and group create two listeners in one group; Kafka splits partitions between them. Dapr ignores the group: replicas of an app share one subscription.
- **Outbox.** The relay takes no row locks, so several replicas can send the same row. Sent rows are never deleted. The generated table uses `CLOB`, which PostgreSQL does not support. There, create the table yourself and set `outbox.initialize-schema: false`. The in-memory store is lost on restart.
- **The annotations do nothing.** `@CloudEventPublisher`, `@CloudEventListener` and `@CloudEventHandler` exist, but nothing reads them. Use the facade.
- **`Message<T>` ids are generated.** `id` is always a new UUID and `timestamp` is `Instant.now()`. The builder cannot set either.
- **Testing.** `RetryingMessageHandler` takes a `Sleeper` and `InMemoryProcessedMessageStore` takes a `Clock`, so you can test both without real waits. `adhar-kit-test-commons` provides `KafkaIntegrationTest` and `KafkaTestContainer`. There is no RabbitMQ helper.

## Next steps

- [Persistence](/adhar-kit/modules/persistence) — the JPA transactional outbox.
- [Dapr](/adhar-kit/modules/dapr) — the pub/sub component behind the Dapr transport.
- [Event Sourcing](/adhar-kit/modules/event-sourcing) — distributes domain events over the same brokers.
- [Platform Services](/docs/core-concepts/platform-services) — the Kafka the platform provides.
