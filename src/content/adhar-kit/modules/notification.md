---
title: "Notification"
section: "Modules"
order: 23
path: "/adhar-kit/modules/notification"
---

# Notification

`adhar-kit-notification` gives you one `NotificationService` for email, webhooks, SMS, in-app messages and Dapr output bindings. Around every send it adds retries, duplicate blocking, opt-outs, rate limits, digests and a short delivery history.

Use it when a service sends messages such as "your order shipped" and you want each one sent once, with a record of what went out. You set this up in configuration instead of hand-written code.

## At a glance

| | |
| --- | --- |
| Artifact | `com.adhar.kit:adhar-kit-notification` |
| Module toggle | `adhar.kit.modules.notification` (default `false`) turns on `adhar.getNotification()`; while it is off, that call throws `IllegalStateException` |
| Module switch | `adhar.notification.enabled` (default `true`) turns the module on or off |
| Facade | `adhar.getNotification()` → `NotificationFacade`. **Not connected for you**: the module creates no `NotificationFacade` bean, so facade calls throw `IllegalStateException: NotificationService is not configured` until you set one up ([below](#use-the-facade)). Or inject the beans: `NotificationService`, `TemplateNotificationService`, `NotificationHistory`, `NotificationPreferenceStore`, `NotificationDigestService` |
| Dependencies | Required: `adhar-kit-commons`. Optional: `spring-boot-starter-mail` (email), `spring-boot-starter-webflux` (webhook), `adhar-kit-dapr` (Dapr binding channel) |
| Frameworks | Spring Boot (`NotificationAutoConfiguration`). No adapters for other runtimes; the classes are plain Java and you can create them by hand |

## Use it

A **channel** is one way of delivering a message: email, webhook, SMS, in-app or Dapr. An **idempotency key** is a label that says "this is the same message": a second send with the same key is skipped.

### 1. Add the dependencies

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-notification</artifactId>
    <version>0.1.0</version>
</dependency>
<!-- Email channel -->
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-mail</artifactId>
</dependency>
<!-- Webhook channel -->
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-webflux</artifactId>
</dependency>
```

`adhar-kit-starter` already includes `adhar-kit-notification`.

### 2. Configure it

```yaml
spring:
  mail:                          # Spring Boot creates the JavaMailSender from these
    host: smtp.example.com
    port: 587
adhar:
  notification:
    email:
      enabled: true              # off by default
      from: no-reply@example.com
    retry:
      max-retries: 3             # tries after the first quick resend
```

### 3. Send a message

```java
import com.adhar.kit.notification.DefaultNotificationService;
import com.adhar.kit.notification.NotificationService;
import com.adhar.kit.notification.model.Notification;
import com.adhar.kit.notification.model.NotificationType;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Component;

@Component
class OrderNotifications {

    private final NotificationService notifications;

    OrderNotifications(NotificationService notifications) {
        this.notifications = notifications;
    }

    void confirm(String orderId, String email) {
        Notification n = new Notification(
                UUID.randomUUID().toString(),
                NotificationType.EMAIL,
                email,
                "Order " + orderId + " confirmed",
                "Your order " + orderId + " is on its way.",
                // Build the key from the business event, not per call:
                // a retried request or a redelivered message then sends once.
                Map.of(DefaultNotificationService.IDEMPOTENCY_KEY_METADATA, "order-confirmed:" + orderId),
                null); // createdAt defaults to now

        notifications.sendAsync(n).exceptionally(ex -> {
            // Fails only after all retries are used up.
            System.err.println("Confirmation for " + orderId + " failed: " + ex);
            return null;
        });
    }
}
```

Use `sendAsync` on a request thread. `send` always runs on your thread and waits through every retry pause. `sendBatch(list)` calls `send` for each item, logs each failure at ERROR, and carries on with the next item.

> **Check:** `NotificationHistory.getHistory(10)` lists the send. Calling `confirm` again with the same order id is skipped and logged at INFO.

## How it works

A `Notification` is a record that cannot be changed (`id`, `type`, `recipient`, `subject`, `body`, `metadata`, `createdAt`). `DefaultNotificationService.send` picks the first channel in the injected `List<NotificationChannel>` whose `supports(type)` is true. Then it runs these steps in order:

```diagram
nkc-notification-send
```

1. **Find a channel.** If none supports the type, it throws `UnsupportedOperationException` straight away, even for an opted-out recipient or a duplicate key.
2. **Opt-out.** `NotificationPreferenceStore.isOptedOut(recipient, type)`: logs at INFO and stops.
3. **Rate limit.** Only when `rate-limit.enabled`: logs at WARN, records a failure entry `Rate limit exceeded`, and stops.
4. **Duplicate check.** Only when `metadata` has a non-blank `idempotencyKey` (`DefaultNotificationService.IDEMPOTENCY_KEY_METADATA`). A key seen within `ttl-ms` logs at INFO and stops.
5. **Deliver.** `channel.send`, then a history entry. On failure the retry handler takes over.

These steps return `void`, so your code cannot tell a skipped send from a delivered one. Only logs and history show the difference.

`NotificationChannel` is a **sealed interface**: exactly five channels are allowed, and you cannot add a sixth. To change behaviour, replace one of them with your own bean of the same type (each built-in channel steps aside for yours), or replace `NotificationService`.

| Channel | `NotificationType` | Created when | Delivers by |
| --- | --- | --- | --- |
| `InAppNotificationChannel` | `IN_APP` | `in-app.enabled` (default `true`) | One INFO log line only; nothing is stored |
| `EmailNotificationChannel` | `EMAIL` | `email.enabled=true` and a `JavaMailSender` bean (`spring.mail.*`) | `SimpleMailMessage` (plain text); `cc`/`bcc` metadata, comma-separated |
| `WebhookNotificationChannel` | `WEBHOOK` | `webhook.enabled=true` and a `WebClient.Builder` bean | JSON `POST` to `metadata.webhookUrl`, else `webhook.default-url` |
| `SmsNotificationChannel` | `SMS` | `sms.enabled=true` | HTTP gateway call, but see [Limits](#limits): the auto-configured bean ignores `sms.*` |
| `DaprBindingNotificationChannel` | `EMAIL`, `SMS`, `WEBHOOK` | `adhar-kit-dapr` on the classpath, `adhar.dapr.enabled=true` set explicitly, a `DaprFacade` bean, `notification.dapr.enabled` (default `true`) | `DaprFacade.invokeBinding` (`create` for email/SMS, `post` for webhook) |

## More things you can do

### Templates

```java
import com.adhar.kit.notification.TemplateNotificationService;
import com.adhar.kit.notification.model.NotificationTemplate;
import com.adhar.kit.notification.model.NotificationType;
import java.util.Map;

void sendWelcome(TemplateNotificationService templates, String userId, String name) {
    templates.registerTemplate(new NotificationTemplate(
            "welcome", "Welcome message", NotificationType.IN_APP,
            "Welcome, ${name}", "<p>Hello ${name}</p>",
            Map.of("contentType", "text/html")));   // HTML-escape filled-in values

    templates.sendFromTemplate("welcome", userId, Map.of("name", name));
}
```

- Placeholders are `${name}`, replaced word for word. Keys are case-sensitive. A missing key leaves the placeholder in place; a null value becomes empty.
- With `contentType: text/html` or `html: true` in `defaultMetadata`, `TemplateNotificationService` escapes `& < > " '` in the filled-in values (never in the template text). `NotificationTemplate.render(...)` on its own does no escaping.
- With a `MessageSource` bean, the four-argument `sendFromTemplate(id, recipient, vars, locale)` looks up `<id>.subject` and `<id>.body` first, and falls back to the template text.
- A message built from a template has only the template's `defaultMetadata`, so it cannot carry a per-send `idempotencyKey` or `webhookUrl`. When you need those, render with `getTemplate(id).render(vars)` and build the `Notification` yourself.
- An unknown template id throws `IllegalArgumentException`. Templates live in memory on the bean.

### Webhooks

A **webhook** is an HTTP call to another system's URL to tell it something happened.

```yaml
adhar:
  notification:
    webhook:
      enabled: true
      default-url: https://hooks.example.com/billing   # used when metadata has no webhookUrl
```

```java
notifications.send(new Notification(
        UUID.randomUUID().toString(), NotificationType.WEBHOOK,
        "billing-service", "invoice.paid", "{\"invoice\":\"INV-42\"}",
        Map.of("webhookUrl", "https://hooks.example.com/billing"), null));
```

The channel posts `{id, type, recipient, subject, body, metadata, createdAt}` and waits up to `webhook.timeout-ms`. It builds the payload with `Map.of`, so **`recipient`, `subject` and `body` must not be null**. The URL comes from `metadata.webhookUrl` or `webhook.default-url`, never from `recipient`.

### Opt-outs and digests

A **digest** bundles several messages to one person into a single message.

```java
preferences.optOut("user-42", NotificationType.EMAIL);   // NotificationPreferenceStore
digests.submit(notification);                            // NotificationDigestService
```

- `NotificationDigestService` exists when `digest.enabled=true`. It does not catch `send` calls; you call `submit` yourself.
- It groups by recipient and type. When `window-ms` passes or `max-batch-size` is reached, it sends one message. The subject comes from `subject-template`; the body lists `- <subject>: <body>` per item. A group of one is sent unchanged.
- Digest messages carry only `digest` and `digest.count` metadata, so per-item idempotency keys and webhook URLs are dropped.
- `flushAll()` sends everything waiting. Closing the bean flushes too.

### Use the facade

To make `adhar.getNotification()` work, turn on the switch and give it a facade built from the beans:

```yaml
adhar:
  kit:
    modules:
      notification: true
```

```java
import com.adhar.kit.notification.NotificationFacade;
import com.adhar.kit.notification.NotificationHistory;
import com.adhar.kit.notification.NotificationService;
import com.adhar.kit.notification.TemplateNotificationService;
import com.adhar.kit.starter.AdharFacadeCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
class NotificationFacadeWiring {
    @Bean
    AdharFacadeCustomizer notificationFacade(NotificationService service,
                                             TemplateNotificationService templates,
                                             NotificationHistory history) {
        return adhar -> adhar.setNotification(new NotificationFacade(service, templates, history));
    }
}
```

The facade adds `sendEmail`, `sendSms`, `sendInApp`, `sendWebhook`, `sendFromTemplate`, `registerTemplate`, `getHistory(limit)`, `getFailedNotifications()` and `health()`. `adhar.notify(recipient, subject, body)` is `sendEmail`.

> **Warning:** do not use `sendWebhook(url, payload)` or `adhar.webhook(...)` with the built-in webhook channel. They pass the URL as `recipient` and a null subject, so the send fails.

### Publish CloudEvents

The auto-configured service has no event publisher, so no CloudEvents are sent. Define your own `NotificationService` to get `com.adhar.notification.sent` / `com.adhar.notification.failed` events (source `adhar-kit/notification`, data `NotificationEvent`):

```java
@Bean
NotificationService notificationService(List<NotificationChannel> channels,
                                        NotificationRetryHandler retry,
                                        NotificationHistory history,
                                        NotificationPreferenceStore preferences,
                                        ObjectProvider<NotificationRateLimiter> rateLimiter,
                                        NotificationIdempotencyStore idempotency,
                                        ApplicationEventPublisher events) {
    return new DefaultNotificationService(channels, Executors.newVirtualThreadPerTaskExecutor(),
            retry, history, events::publishEvent,
            preferences, rateLimiter.getIfAvailable(), idempotency);
}
```

If the publisher throws, the error is logged at WARN and the send still succeeds.

## Configuration

All keys are under `adhar.notification`.

| Property | Type | Default | What it does |
| --- | --- | --- | --- |
| `enabled` | boolean | `true` | Turns the whole module on or off |
| `async` | boolean | `true` | Where `sendAsync` runs: a new virtual thread per send (`true`) or the caller's thread (`false`). Does not affect `send` |
| `email.enabled` | boolean | `false` | Creates the email channel |
| `email.from` | String | — | Sender address |
| `email.template-path` | String | `classpath:templates/` | Accepted but not read by the module |
| `webhook.enabled` | boolean | `false` | Creates the webhook channel |
| `webhook.default-url` | String | — | URL used when `metadata.webhookUrl` is missing |
| `webhook.timeout-ms` | int | `5000` | How long to wait for the HTTP response |
| `in-app.enabled` | boolean | `true` | Creates the in-app (log-only) channel |
| `sms.enabled` | boolean | `false` | Creates the SMS channel |
| `sms.url` | String | — | Gateway URL; unset means the channel only logs |
| `sms.method` | String | `POST` | HTTP method |
| `sms.content-type` | String | `application/json` | Request content type; a JSON type escapes values in the payload |
| `sms.auth-header-name` | String | `Authorization` | Name of the credential header |
| `sms.auth-header-value` | String | — | Value of the credential header |
| `sms.payload-template` | String | `{"to":"${recipient}","message":"${body}"}` | Request body; can also use `${subject}`, `${id}`, `${metadata.<key>}` |
| `sms.timeout-ms` | int | `5000` | Connect and request timeout |
| `retry.max-retries` | int | `3` | Retries after the first quick resend |
| `retry.backoff-ms` | long | `1000` | First pause, doubled each retry |
| `retry.max-backoff-ms` | long | `30000` | Longest pause |
| `history.max-size` | int | `1000` | Entries kept; oldest removed first |
| `rate-limit.enabled` | boolean | `false` | Creates the limiter (per recipient and type) |
| `rate-limit.max-per-window` | int | `60` | Sends allowed per window |
| `rate-limit.window-ms` | long | `60000` | Length of the sliding window |
| `idempotency.enabled` | boolean | `true` | Creates the in-memory duplicate store |
| `idempotency.ttl-ms` | long | `86400000` | How long a key is remembered (24 h) |
| `digest.enabled` | boolean | `false` | Creates `NotificationDigestService` |
| `digest.window-ms` | long | `60000` | How long a group stays open |
| `digest.max-batch-size` | int | `50` | Group size that sends at once |
| `digest.subject-template` | String | `You have ${count} new notifications` | Digest subject |
| `dapr.enabled` | boolean | `true` | Creates the Dapr binding channel (when Dapr is active) |
| `dapr.email-binding` / `dapr.email-enabled` | String / boolean | `smtp` / `true` | Binding for `EMAIL`; metadata `emailTo`, `subject` |
| `dapr.sms-binding` / `dapr.sms-enabled` | String / boolean | `sms` / `true` | Binding for `SMS`; metadata `toNumber` |
| `dapr.http-binding` / `dapr.webhook-enabled` | String / boolean | `webhook` / `true` | Binding for `WEBHOOK`; `recipient` becomes metadata `path` |

## Operations

- **Retry.** After a failed send, `NotificationRetryHandler` resends at once. Then it tries up to `max-retries` more times, pausing `backoff-ms × 2^n` (at most `max-backoff-ms`). So one failing message reaches the channel up to `max-retries + 2` times. With the defaults, `send` holds the caller for 1 s + 2 s + 4 s, then throws `RuntimeException("Failed to send notification [id=…] after retries")`. Delayed tries run on one shared background thread, `notification-retry-scheduler`.
- **Unchecked failures vanish.** If nobody looks at a failed `sendAsync` future, the failure is lost. Attach `exceptionally` or `whenComplete`.
- **History.** `NotificationHistory.getHistory(limit)` (newest first) and `getFailedNotifications()` are the record of what was sent. Opt-outs and duplicates leave no entry; rate-limited sends leave a failure entry.
- **Health and metrics.** The module adds no health check and no Micrometer meters. If you set up the facade, `NotificationFacade.health()` returns a map (`historySize`, `failedCount`, `templateCount`, …).
- **Shutdown.** Closing the app stops the retry scheduler with `shutdownNow()` (waiting retries are dropped) and sends waiting digests. The `sendAsync` executor is never shut down, so async sends in progress are not waited for.
- **Testing.** Create `DefaultNotificationService` directly with a fake channel and `Runnable::run`. `InMemoryNotificationIdempotencyStore` and `NotificationRateLimiter` accept a `LongSupplier` clock. `NotificationRetryHandler` and `NotificationDigestService` accept your own `ScheduledExecutorService`, which they do not shut down.

## Limits

- **The auto-configured SMS channel ignores `adhar.notification.sms.*`.** It is created with `new SmsNotificationChannel()`, which uses built-in defaults (no URL), so every SMS is only logged. Define the bean yourself to use your gateway:

  ```java
  @Bean
  SmsNotificationChannel smsNotificationChannel(NotificationProperties properties) {
      return new SmsNotificationChannel(properties.getSms());
  }
  ```

- **Email is plain text.** `EmailNotificationChannel` sends a `SimpleMailMessage`, so an HTML body arrives as raw tags. Replace the bean for HTML mail.
- **In-app delivers nothing** except a log line. Replace `InAppNotificationChannel` to store or push messages.
- **One channel per type.** When a built-in channel and the Dapr channel both support a type, the first in the list wins. Turn on only one, or turn the Dapr side off per type (`dapr.email-enabled: false`, …).
- **Everything is in memory, per pod:** history, templates, opt-outs, idempotency keys, rate-limit windows and digest groups. With several replicas, the same idempotency key can send once per pod, and a restart forgets everything. When that matters, replace `NotificationIdempotencyStore`, `NotificationPreferenceStore` or `NotificationHistory` with beans that use shared storage.
- **Memory keeps growing.** The rate limiter never removes per-`recipient|type` windows, and the idempotency store keeps every distinct key for `ttl-ms`. Use them for a known set of recipients, not unlimited public input.
- **`sendAsync` has no limit.** The virtual-thread executor runs any number of sends at once.

## Next steps

- [Messaging](/adhar-kit/modules/messaging) — publish the sent/failed CloudEvents to Kafka or RabbitMQ.
- [Dapr](/adhar-kit/modules/dapr) — deliver through Dapr output bindings.
- [Commons](/adhar-kit/modules/commons) — the `AdharCloudEvent` envelope.
- [Concepts](/adhar-kit/concepts) — module gating, auto-configuration and the facade model.
