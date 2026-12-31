---
title: "AI"
section: "Modules"
order: 28
path: "/adhar-kit/modules/ai"
---

# AI

`adhar-kit-ai` lets your Spring Boot service call a large language model (LLM) with safety checks already in place. Every call goes through one pipeline: a response cache, request checks, a per-user rate limit, prompt guardrails, removal of personal data from answers, and token and cost metrics. Use it instead of calling a bare Spring AI `ChatModel` (the Spring AI object that talks to a provider such as OpenAI).

## At a glance

| | |
|---|---|
| Artifact | `com.adhar.kit:adhar-kit-ai` (package `com.adhar.kit.ai`) |
| Module toggle | `adhar.kit.modules.ai`, default `false`. It gates `adhar.getAi()` |
| Module switch | `adhar.ai.enabled`, default `true`. `false` removes `AiAutoConfiguration` |
| Ways in | `AiService` (inject it), `AiFacade` (`adhar.getAi()`, `adhar.chat(...)`), `@AiChat` methods, REST endpoints |
| Required dependencies | `spring-ai-model`, Spring Boot web MVC, AOP, cache, actuator, Caffeine, Micrometer, Reactor, `adhar-kit-commons` |
| You add | One model starter (`spring-ai-starter-model-openai`, `-ollama` or `-anthropic`) and `spring-ai-vector-store` |
| Frameworks | Spring Boot only for real calls. Elsewhere `AiFacade.getInstance()` exists, but has no provider, so every model call fails |

## Quick start

**1. Add the module, one model provider and the vector store.** Versions come from `spring-ai-bom` through `adhar-kit-bom`.

```xml
<dependency>
    <groupId>com.adhar.kit</groupId>
    <artifactId>adhar-kit-ai</artifactId>
    <version>0.1.0</version>
</dependency>
<dependency>
    <groupId>org.springframework.ai</groupId>
    <artifactId>spring-ai-starter-model-openai</artifactId>   <!-- exactly one provider -->
</dependency>
<dependency>
    <groupId>org.springframework.ai</groupId>
    <artifactId>spring-ai-vector-store</artifactId>
</dependency>
```

**2. Configure it in `application.yaml`.** Set the provider with Spring AI's own keys. The module's `adhar.ai.open-ai.*`, `adhar.ai.azure.*` and `adhar.ai.ollama.*` keys do not configure a client.

```yaml
spring:
  ai:
    openai:
      api-key: ${OPENAI_API_KEY}     # Spring AI builds the client from this
      chat:
        options:
          model: gpt-4               # the model that really answers
adhar:
  kit:
    modules:
      ai: true                       # lets adhar.getAi() return the facade
  ai:
    open-ai:
      model: gpt-4                   # only a label: recorded on responses and used to look up costs
    rate-limiting:
      requests-per-minute: 30        # per user, per JVM
    caching:
      ttl: 10m                       # how long a cached answer is kept
```

**3. Wire the service layer.** The service classes are plain `@Service` beans, so they exist only when you scan them. They also need three beans: a `ChatModel` and an `EmbeddingModel` (the provider starter gives both) and a `VectorStore` (you give it). If any of them is missing, startup fails.

```java
import com.adhar.kit.ai.config.AiConfiguration;
import org.springframework.ai.embedding.EmbeddingModel;
import org.springframework.ai.vectorstore.SimpleVectorStore;
import org.springframework.ai.vectorstore.VectorStore;

@SpringBootApplication
@ComponentScan(basePackages = {
        "com.example.app",                 // your own packages
        "com.adhar.kit.ai.service",
        "com.adhar.kit.ai.component",
        "com.adhar.kit.ai.security"})
@Import(AiConfiguration.class)             // the ai-chat cache manager and aiTaskExecutor
public class App {

    @Bean
    VectorStore vectorStore(EmbeddingModel embeddings) {
        return SimpleVectorStore.builder(embeddings).build();   // in memory; fine to start with
    }
}
```

Scan only those packages:

- **Not `com.adhar.kit.ai.aspect`.** The aspects are already set up. A scanned `AiCacheAspect` replaces the set-up one and has no semantic cache.
- **Not `config`.** It would register a second `AiProperties` bean. Import `AiConfiguration` instead.
- **Not `controller`**, unless you want the REST endpoints.

**4. Send a prompt.** Set `userId` or `tenantId`: that is the rate-limit key. Without either, every caller shares one `"anonymous"` limit.

```java
import com.adhar.kit.ai.model.AiChatRequest;
import com.adhar.kit.ai.service.AiService;
import com.adhar.kit.commons.exception.ServiceException;
import com.adhar.kit.commons.exception.ValidationException;

@Service
public class Summariser {

    private final AiService ai;

    public Summariser(AiService ai) {
        this.ai = ai;
    }

    public String summarise(String userId, String text) {
        AiChatRequest request = AiChatRequest.builder()
                .message("Summarise in three bullet points:\n" + text)  // at most 10,000 characters
                .userId(userId)
                .build();
        try {
            return ai.chat(request).getContent();
        } catch (ValidationException e) {
            return null;   // prompt rejected: too long, personal data, a sensitive word
        } catch (ServiceException e) {
            return null;   // RATE_LIMIT_EXCEEDED, or AI_CHAT_ERROR from the provider (see getCause())
        }
    }
}
```

> **Check:** at startup the log must **not** say *"No Spring AI chat service available; AiFacade left in graceful-degradation mode"*. If it does, the service layer was not scanned.

`AiService` also has `chatStream` (a `Flux`), `chatAsync` (a `Mono`), `embed`, `search`, `ragChat`, `addDocuments`, `chatWithTemplate` and `chatWithTools`.

## How it works

`AiServiceImpl.chat(request)` is the pipeline. The `@AiChat` aspect and the REST controller call it directly. `AiFacade` calls it once it is connected.

```diagram
nkb-ai-pipeline
```

`AiAutoConfiguration` is the only auto-configuration in the module. Everything else is a plain bean that exists only when you scan or import it.

```diagram
nkb-ai-wiring
```

At startup `AiFacadeInitializer` looks for the Spring `AiService`:

- **Found:** it calls `AiFacade.connect(...)`, and `getProvider()` changes from `"default"` to `"spring-ai"`.
- **Not found:** it logs the "graceful-degradation mode" line above. Every model call on the facade then throws `AiFacade.AiException` ("… AI provider not configured"). `listModels()` returns an empty list, `countTokens` returns `text.length() / 4`, and `estimateCost` returns `0.0`.

## More ways to use it

### The facade

```java
AiFacade ai = adhar.getAi();   // needs adhar.kit.modules.ai=true
String answer = ai.chat("You are terse.", "What is a circuit breaker?");

ai.registerPromptTemplate("review", "Review this {language} code:\n{code}");
String prompt = ai.renderPrompt("review", Map.of("language", "Java", "code", source));
```

`PromptTemplateRegistry` also loads every `classpath*:ai/prompts/*.txt` file at startup, named after the file. Even after `connect()`, these facade methods throw `UnsupportedOperationException` (wrapped in `AiException`): `generateImage`, `analyzeImage`, `deleteDocument` and `useModel`.

### Annotations

An *aspect* is code Spring runs around a method that carries an annotation. `@AiChat` replaces the method body with a model call. `{param}` placeholders take the parameter of that name. Nested paths such as `{order.customer.name}` go through getters. A placeholder that cannot be filled becomes an empty string. Compile with `-parameters`.

```java
import com.adhar.kit.ai.annotation.AiCache;
import com.adhar.kit.ai.annotation.AiChat;
import com.adhar.kit.ai.annotation.AiMetrics;

@Service
public class ReviewService {

    @AiChat(systemPrompt = "You are a code reviewer. Reply in markdown.",
            prompt = "Review this {language} code:\n{code}")
    @AiCache(cacheName = "code-review", ttl = 1800, excludeParams = {"requestId"})
    @AiMetrics(metricName = "review.code", latencyAlertThreshold = 8000)
    public String review(String language, String code, String requestId) {
        return null;   // runs only when no AiService bean exists
    }
}
```

Things to know:

- **No `AiService` bean means your method body runs**, after a warning in the log. A `null` from an `@AiChat` method usually means "no provider".
- **Calling the method from the same class skips every AI aspect.** `this.review(...)` runs the raw body. Call annotated methods from another bean.
- **Order**, outermost first: `@AiMetrics` (order 10), `@AiCache` (50), then `@AiChat` and `@AiEmbedding` (100). A cache hit is still timed.
- **`async = true`** returns a `CompletableFuture<String>` that runs on the common fork-join pool.
- **`@AiCache`** keeps one Caffeine cache per `cacheName`. The first method to use a name sets its `ttl` (seconds) and `maxEntries`. `null` results are not cached. `condition`, `keyGenerator` and `cacheProvider` are not read.
- **`@AiEmbedding`** sends the first `String` argument (or the first `List` with `batch = true`) to `AiFacade.embed` or `embedBatch`. Unlike `@AiChat`, it throws when no provider is connected.

### Tools

A *tool* is a function the model may ask you to run, such as "get the weather". `ToolCallingService` runs that back-and-forth with the `ChatModel` and stops after `adhar.ai.tools.max-iterations` rounds. It calls the model directly, so tool calls skip the cache, rate limit and guardrails.

```java
AiTool weather = AiTool.of("get_weather", "Current weather for a city",
        "{\"type\":\"object\",\"properties\":{\"city\":{\"type\":\"string\"}}}",
        args -> weatherClient.current((String) args.get("city")));

ToolCallResult result = aiService.chatWithTools("Is it raining in Pune?", List.of(weather));
```

A tool that throws does not fail the call. The model gets `ERROR: tool '<name>' failed: …` instead.

### Guardrails

A *guardrail* is a check on the prompt before it is sent. To add one, publish a `Guardrail` bean. `GuardrailChain` runs them all in `getOrder()` order. The built-in ones use 10 (content-safety), 20 (pii) and 30 (sensitive-data).

```java
@Bean
Guardrail noInternalHosts() {
    return new Guardrail() {
        public String getName() { return "no-internal-hosts"; }
        public int getOrder() { return 40; }
        public void validateRequest(GuardrailRequest request) {
            if (request.content().contains(".internal")) {
                throw new ValidationException("INTERNAL_HOST", "Prompt names an internal host");
            }
        }
    };
}
```

The built-in checks all throw `ValidationException`:

| Check | Code | Rejects |
|---|---|---|
| content-safety | `CONTENT_VIOLATION` | Phrases such as "how to hack" or "create virus" |
| content-safety | `CONTENT_TOO_LONG` | Over 50,000 characters |
| pii | `PII_DETECTED` | An email, SSN, card or phone pattern. Only when `security.validate-api-keys` is `true`; otherwise it only warns |
| sensitive-data | `SENSITIVE_CONTENT` | Any of these words anywhere, any case: `password`, `secret`, `token`, `api_key`, `private_key`, `confidential`, `restricted`, `classified` |

The word match is broad: "Explain how OAuth tokens work" is rejected.

## Monitoring and failures

**Metrics.** `AiMetricsCollector` (it needs a `MeterRegistry`) records:

| Meter | Type | Recorded when |
|---|---|---|
| `ai.chat.requests.total`, `ai.chat.response.time` | counter, timer | Every chat, including streamed and RAG calls |
| `ai.chat.requests{provider,model}` | counter | Every chat |
| `ai.rag.requests.total`, `ai.rag.requests{knowledge_base}` | counter | Every `ragChat` |
| `ai.errors.total`, `ai.errors{type,provider,operation}` | counter | `AI_CHAT_ERROR` and `AI_STREAM_ERROR` failures |
| `ai.cost.total.usd`, `ai.tokens.total` | gauge | Registered on the first costed response |
| `<metricName>.latency`, `<metricName>.total{success}` | timer, counter | Each `@AiMetrics` method (default base `ai.operation`) |

`AiMetricsCollector.getSummary()` gives running token and cost totals. The two gauges are set once, from a snapshot, and do not follow later changes. `ai.embedding.*`, `ai.rate_limit.exceeded` and `ai.vector_store.*` exist, but nothing increases them.

**Health.** `AiFacade.health()` returns `available`, `provider` and the adapter status. `GET /api/v1/ai/health` sends a real "Hello" chat on every call. That costs tokens and uses the `"anonymous"` rate limit, so do not use it as a liveness probe.

**Failures.** There is no retry, circuit breaker or fallback. A provider failure looks different at each entry point:

| Entry point | What you get |
|---|---|
| `AiService` | `ServiceException("AI_CHAT_ERROR")`; look at `getCause()` |
| `AiFacade` | `AiFacade.AiException` |
| `@AiChat` | `RuntimeException("AI chat failed: …")` |

Wrap calls with [Resilience](/adhar-kit/modules/resilience) if you need retries.

## On an Adhar platform

The module has no Adhar-specific code: it talks to whatever provider the Spring AI starter is set up for. To use the platform's models, or its external provider, use the OpenAI starter and point it at the platform's **AI gateway** instead of a vendor:

- **Address.** Inside the cluster the gateway is `http://adhar-ai-gateway.adhar-system.svc.cluster.local:8080`, and it speaks the OpenAI API under `/v1`. Set the Spring AI OpenAI base URL to it.
- **Model.** Name a model the gateway routes, such as `local/default`, in the Spring AI chat options. The gateway picks the backend from that name; your service never holds a provider key. See [Adhar AI → The AI gateway](/docs/core-concepts/adhar-ai#the-ai-gateway).
- **Token.** The gateway refuses any call without a valid token. The value Spring AI sends as its API key must be a Keycloak token, or the ServiceAccount token of an [`AgentWorkload`](/docs/reference/ai-api#agentworkload) (audience `agentgateway`). Any other ServiceAccount is refused. The module does not fetch or refresh this token for you.
- **The module's own checks still run.** If you also set `model` on an `AiChatRequest`, add that name to `adhar.ai.security.allowed-models`, or the request is rejected before it leaves your service. Add an `adhar.ai.costs.models.<name>` row if you want cost figures for it.

The gateway then applies the platform's masking, budgets and tracing on top of the module's own guardrails and rate limit.

## Configuration

All keys are under `adhar.ai` (`AiProperties`). These are the keys the code reads:

| Property | Type | Default | What it does |
|---|---|---|---|
| `adhar.ai.enabled` | boolean | `true` | Turns `AiAutoConfiguration` on or off |
| `adhar.ai.annotations.enabled` | boolean | `true` | Turns on `@AiChat` and `@AiEmbedding` |
| `adhar.ai.cache.enabled` | boolean | `true` | Turns on `@AiCache`. Not the same key as `caching.enabled` |
| `adhar.ai.metrics.enabled` | boolean | `true` | Turns on `@AiMetrics` (needs a `MeterRegistry`) |
| `adhar.ai.caching.enabled` | boolean | `true` | Creates the Caffeine `aiCacheManager` behind the `ai-chat` and `ai-embeddings` caches |
| `adhar.ai.caching.ttl` | Duration | `30m` | How long a cached response lives |
| `adhar.ai.caching.max-size` | int | `1000` | Entries per response cache |
| `adhar.ai.caching.semantic.enabled` | boolean | `false` | Lets `@AiCache` also match prompts that *mean* the same thing (by embedding similarity). Needs exactly one `EmbeddingModel` bean |
| `adhar.ai.caching.semantic.similarity-threshold` | double | `0.95` | How similar (cosine) a prompt must be to count as a hit |
| `adhar.ai.caching.semantic.max-entries` | int | `1000` | Embeddings kept per cache (least recently used go first) |
| `adhar.ai.rate-limiting.enabled` | Boolean | `true` | Turns the rate limit on |
| `adhar.ai.rate-limiting.requests-per-minute` | Integer | `60` | Per user or tenant, per JVM |
| `adhar.ai.rate-limiting.requests-per-hour` | Integer | `1000` | Per user or tenant, per JVM |
| `adhar.ai.rate-limiting.requests-per-day` | Integer | `10000` | Per user or tenant, per JVM |
| `adhar.ai.security.enabled` | Boolean | `true` | Runs the prompt guardrails |
| `adhar.ai.security.validate-api-keys` | Boolean | `true` | Despite the name, makes `PII_DETECTED` throw instead of warn |
| `adhar.ai.security.allowed-models` | String[] | `gpt-3.5-turbo, gpt-4, llama2` | Models a request may name. Also what `GET /models` returns |
| `adhar.ai.guardrails.enabled` | boolean | `true` | Registers the built-in guardrails and `GuardrailChain` |
| `adhar.ai.tools.enabled` | boolean | `true` | Registers `ToolCallingService` (needs a `ChatModel`). `AiServiceImpl` needs it too |
| `adhar.ai.tools.max-iterations` | int | `5` | Most tool-calling rounds per call |
| `adhar.ai.open-ai.model` | String | `gpt-3.5-turbo` | Model name put on a response when the request names none. Picks the cost row |
| `adhar.ai.costs.models.<model>.prompt-cost-per1k` | double | `gpt-3.5-turbo` `0.0005`, `gpt-4` `0.03` | USD per 1,000 prompt tokens |
| `adhar.ai.costs.models.<model>.completion-cost-per1k` | double | `gpt-3.5-turbo` `0.0015`, `gpt-4` `0.06` | USD per 1,000 answer tokens |
| `adhar.ai.costs.default-cost.*` | double | `0.0` | Used for a model not in the table |

These keys are accepted but **nothing reads them**, so setting them changes nothing: `provider`, `default-model`, `max-tokens`, `temperature`, `timeout`, `max-retries`, `open-ai.api-key`/`base-url`/…, `azure.*`, `ollama.*`, `vector-store.*`, `rate-limiting.window-size`, `caching.provider`, `security.log-requests`, `security.audit-enabled`, `metrics.track-*`, `metrics.export-prometheus` and the `annotations.ai-*-enabled` flags.

The cost table is your own estimate. It does not follow any vendor's price list.

## Limits

- **Request options do not reach the provider.** The prompt is built from the messages only. Temperature, `maxTokens` and stop sequences (on `AiChatRequest` or `@AiChat`) are ignored. The request `model` is used only for the allow-list check, the cache key and the cost. The `spring.ai.*` options decide the real model and settings.
- **The `ai-chat` cache key is message plus model.** System prompt, history and options are not part of it. Two requests that differ only there get the same answer. Set a `sessionId` to skip the cache. A cache hit also skips the checks, rate limit and guardrails.
- **Rate limits are per JVM.** Three replicas allow three times the quota. The counter keeps one entry per user for the life of the process.
- **Streaming is not tracked.** `chatStream` is not cached, its chunks are not cleaned of personal data, and it records zero tokens.
- **RAG is basic.** *RAG* means "look up related documents and add them to the prompt". `ragChat` always fetches 5 documents and ignores the knowledge base name (it is only a tag on the response). `search` reports a score of `0.0`. Facade `queryDocuments` reports a confidence of `1.0`.
- **`@AiRag`, `@AiVision`, `@AiImageGeneration` and `@AiFunction` do nothing.** The annotations exist, but no code handles them.
- **One provider at a time.** Two model starters create two `ChatModel` beans, and `AiServiceImpl` cannot pick one. Two `EmbeddingModel` beans also turn the semantic cache off.
- **The REST endpoints have no login of their own.** If you scan `com.adhar.kit.ai.controller`, protect `/api/v1/ai/**` with [Security](/adhar-kit/modules/security).

## Next steps

- [Concepts](/adhar-kit/concepts) — module toggles, facades and auto-configuration
- [Cache](/adhar-kit/modules/cache) — general caching next to `@AiCache`
- [Metrics](/adhar-kit/modules/metrics) — where the `ai.*` meters land
- [Resilience](/adhar-kit/modules/resilience) — retries and circuit breakers around model calls
