---
title: Changelog
description: Release history for Do11y.
head:
  - - meta
    - property: og:title
      content: Changelog — Do11y
  - - meta
    - property: og:description
      content: Release history for Do11y.
---

# Changelog

## v0.3.0

**Release date:** 2026-12-17

- **Align OpenTelemetry instrumentation path with Browser SDK 0.11.0:** The `@opentelemetry/api-logs` and `@opentelemetry/instrumentation` peer dependencies were replaced by `@opentelemetry/api` (`>=1.10.0 <1.11.0`) and `@opentelemetry/browser-api` (`^0.4.0`). Browser SDK 0.7.0 moved instrumentations to a browser-native `InstrumentationBase`, and Browser SDK 0.9.0 moved the logs API from `@opentelemetry/api-logs` into `@opentelemetry/api@1.10.0`. No backward compatibility with earlier versions. If you use the OpenTelemetry instrumentation path, upgrade `@opentelemetry/browser-sdk` to 0.11.0 and `@opentelemetry/api` to `^1.10.0`.
- **`DocsInstrumentation` is enabled by the Browser SDK:** It now extends the browser-native `InstrumentationBase` from `@opentelemetry/browser-api`. It no longer starts tracking on construction; pass it to `startBrowserSdk()`'s `instrumentations` option (or call `enable()` yourself). The SDK passes its LoggerProvider to the instrumentation.
- **`startLogsSdk()` no longer enables instrumentations:** Browser SDK 0.11.0's `startLogsSdk()` only starts the logs signal. The documented setup now uses `startBrowserSdk({ logs: { exportConfig: { url } }, instrumentations: [new DocsInstrumentation()] })`.
- **Fix Mintlify search tracking:** The Mintlify preset now matches the current search button (`[data-layout-item="search-entry"]` and `button[aria-label*="search" i]`), which no longer uses the `#search-bar-entry` id or a class containing `search`.
- **Update script-tag OTLP CDN packages:** The OTLP destination loads `@opentelemetry/api@1.10.0`, `@opentelemetry/resources@3.1.2`, `@opentelemetry/sdk-logs@3.1.2`, and `@opentelemetry/exporter-logs-otlp-http@0.302.0` from the CDN.

## v0.2.3

**Release date:** 2026-10-23

- **Align OpenTelemetry instrumentation path with Browser SDK 0.6.0:** The `@opentelemetry/api-logs` and `@opentelemetry/instrumentation` peer dependencies now target the `0.223.x` line, matching Browser SDK 0.5.0 and 0.6.0. No backward compatibility with earlier versions. If you use the OpenTelemetry instrumentation path, upgrade `@opentelemetry/browser-sdk` to 0.6.0. The script-tag OTLP destination loads the matching `0.223.0` CDN packages.
- **Register `DocsInstrumentation` through the Browser SDK:** On Browser SDK 0.5.0 and later you can pass `new DocsInstrumentation()` to the SDK's `instrumentations` option instead of calling `registerInstrumentations` yourself. For more information, see [Configure OTel Browser SDK](/destinations#configure-otel-browser-sdk).

## v0.2.2

**Release date:** 2026-09-15

- **Align OpenTelemetry instrumentation path with Browser SDK 0.4.0:** The `@opentelemetry/api-logs` and `@opentelemetry/instrumentation` peer dependencies now target the `0.222.x` line, matching Browser SDK 0.4.0. No backward compatibility with earlier versions. If you use the OpenTelemetry instrumentation path, upgrade `@opentelemetry/browser-sdk` to 0.4.0.

## v0.2.1

**Release date:** 2026-09-14

- **Support self-hosted Supabase support:** The Supabase destination of the Standalone path now accepts any HTTPS URL, so self-hosted Supabase instances and custom domains work without switching to the generic HTTP destination.

## v0.2.0

**Release date:** 2026-09-01

- **Use Do11y with the OpenTelemetry Browser SDK:** If you already bundle your site with a build tool (Vite, Webpack, etc.) and use `@opentelemetry/browser-sdk`, you can now install Do11y as an npm dependency and register `DocsInstrumentation` alongside your other instrumentations. All documentation events flow through your existing OTel pipeline under the same `session.id`. No separate queue, batching, or destination config required. For setup, see [Get started](/destinations). The standalone script still works exactly as before, with the same config options and Supabase, HTTP, and OTLP destinations.
- **Under the hood:** The codebase was refactored into a shared core library, the standalone script build, and the new OTel instrumentation layer, with a new Vitest-based test suite.
- **Breaking change to the data schema:** The `url.query` attribute was replaced by `browser.do11y.url.has_params`. The value semantics are unchanged (`'has_params'` or `null`), but the attribute is renamed and namespaced under `browser.do11y.*`. Update any dashboards, queries, or alerts that reference `url.query`.
- **Pinned OTel SDK versions for the script-tag OTLP destination:** The CDN packages (`@opentelemetry/api-logs`, `@opentelemetry/sdk-logs`, `@opentelemetry/exporter-logs-otlp-http`) are now pinned to `0.221.0`, matching the npm dependencies, so upgrades are deliberate rather than silent.

## v0.1.2

**Release date:** 2026-07-28

- Fix page view and page exit detection on Mintlify documentation sites.
- Improve handling of test-specific fields.

## v0.1.1

**Release date:** 2026-07-10

- **Docsy (Hugo) support:** You can now set up Do11y on Docsy documentation sites with a few meta tags. For more information, see [Install on Docsy](/install/docsy).
- Fix duplicate page views on documentation sites with iframes.

## v0.1.0

**Release date:** 2026-07-09

- **OTel semantic convention alignment.** All event and attribute names now follow [OpenTelemetry semantic conventions](https://opentelemetry.io/docs/specs/semconv/).
  - Event names use the `browser.do11y.*` namespace (e.g., `browser.do11y.page_view`, `browser.do11y.link_click`)
  - Attribute names use OTel standard keys where available (`session.id`, `url.path`, `device.type`, `browser.family`)
  - Custom do11y attributes use `browser.do11y.*` prefix (e.g., `browser.do11y.referrer_category`, `browser.do11y.scroll.threshold`)
- **OTLP destination with OTel Browser SDK.** You can now send Do11y data to an OTLP-compatible backend. The OTLP destination uses the official OpenTelemetry Browser SDK, loaded dynamically from a CDN. The SDK provides proper batching, retries, and backpressure via `BatchLogRecordProcessor`.
- **`bodyTransform` hook for HTTP destinations.** The `http` destination now accepts a `bodyTransform` function to shape the request body. The `supabase` destination uses this internally.
- **Renamed config options.** `httpEndpoint` → `endpoint`, `httpHeaders` → `headers`, `otlpEndpoint` → `otelSdkEndpoint`, `otlpHeaders` → `otelSdkHeaders`.
- **Breaking changes.** No backward compatibility. See the [migration guide](/configuration) for details.

## v0.0.4

**Release date:** 2026-07-03

- **Starlight (Astro) support.** Setting up Do11y on Starlight documentation sites is now much easier. For more information, see [Install on Starlight](/install/starlight).
- Improve programming language detection in copied code blocks on Mintlify

## v0.0.3

**Release date:** 2026-06-19

- Initial release after forking [github.com/axiomhq/do11y](https://github.com/axiomhq/do11y)
- **Longer free data retention.** The default datastore now uses Supabase, so you can keep your data for longer on a free plan.
- **Bring your own backend.** Send, store, and analyze Do11y data using any HTTP-compatible destination. You’re no longer tied to the default datastore.
- Fix code copy button detection and TOC click tracking on VitePress.