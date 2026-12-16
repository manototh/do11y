---
title: Destinations and setup paths
description: How to choose between setup paths and destinations.
head:
  - - meta
    - property: og:title
      content: Destinations and setup paths — Do11y
  - - meta
    - property: og:description
      content: How to choose between setup paths and destinations.
---

# Destinations and setup paths

Setup paths determine how Do11y runs on your site. Destinations determine where the event data goes.

| | Standalone | OpenTelemetry instrumentation |
|---|---|---|
| **What it is** | One dependency-free `do11y.min.js` file, loaded from a CDN or self-hosted | `DocsInstrumentation`, an npm dependency that plugs into `@opentelemetry/browser-sdk` |
| **Build tooling** | None | Requires a bundler (Vite, Webpack, etc.) and the OpenTelemetry Browser SDK |
| **Transport** | Do11y's own transport | OpenTelemetry Browser SDK pipeline |
| **Supported destinations** | Supabase, HTTP, OTLP | OTLP |
| **Supported frameworks** | All | Docusaurus, Nextra, VitePress, Starlight |

Hosted platforms (Mintlify) and static sites (MkDocs Material, Docsy) can only use the standalone path. Sites that bundle JavaScript (Docusaurus, Nextra, VitePress, Starlight) can use either path. The constraint is the site's build tooling, not Do11y's framework support.

## Standalone path

Configure where to send events with the `destination` option.

| Option | Default | Description |
|---|---|---|
| `destination` | `'supabase'` | Where to send events. `'supabase'`, `'http'`, or `'otlp'`. |

### Standalone + Supabase (recommended)

The Standalone path with the Supabase destination is the easiest way to set up Do11y. It's free, requires no external runtime dependencies, and provides a queryable PostgreSQL store. For this setup, follow the [Get started](/get-started) guide. Everything else is an alternative for teams with specific backend requirements.

| Option | Default | Description |
|---|---|---|
| `supabaseUrl` | `''` | Your Supabase project URL. For example: `https://abc123.supabase.co`. Self-hosted instances and custom domains are supported. |
| `supabaseKey` | `''` | Publishable key. For example: `sb_publishable_1234567890` |
| `supabaseTable` | `'do11y_events'` | Name of the table to insert events into. |

#### Self-hosted Supabase

To send events to a self-hosted Supabase instance:
1. Set `supabaseUrl` to the base URL of your instance. Do11y appends `/rest/v1/<supabaseTable>` to the base URL.
1. Ensure your instance exposes its REST API at the base URL.
1. Give the `anon` role the same table grants as the [Get started](/get-started) setup.

Two requirements come from the browser rather than from Do11y:

- **CORS:** Ensure your instance allows requests from your documentation site's origin.
- **HTTPS:** Ensure your instance uses HTTPS in production. The reason is that a docs site served over HTTPS can't POST to an HTTP Supabase instance. For local development against an instance on `http://localhost:8000`, set `debug: true` to allow the non-HTTPS URL.

### Standalone + generic HTTP

To send events to an HTTPS endpoint, set `destination` to `'http'` and provide the `endpoint`. Optionally, set `headers` and `bodyTransform`. Do11y sends the events as a JSON array.

```js
window.Do11yConfig = {
  destination: 'http',
  endpoint: 'BACKEND_URL',
  headers: {
    'Authorization': 'Bearer API_TOKEN',
  },
};
```

Replace `BACKEND_URL` and `API_TOKEN` with your own values.

| Option | Default | Description |
|---|---|---|
| `endpoint` | `''` | Full URL to POST events to. Must be HTTPS. |
| `headers` | `{}` | Custom headers to include (for example, authorization). |
| `bodyTransform` | `undefined` | Optional function to transform the event array before sending. Receives the events array and returns what you want to serialize as JSON. Example: `(events) => ({ events })`. |

### Standalone + OTLP

To send events to any OpenTelemetry-compatible backend like Grafana, Datadog, or Honeycomb, set `destination` to `'otlp'`, and provide the `otelSdkEndpoint` and optional `otelSdkHeaders`.

```js
window.Do11yConfig = {
  destination: 'otlp',
  otelSdkEndpoint: 'OTLP_ENDPOINT',
  otelSdkHeaders: {
    'Authorization': 'Bearer API_TOKEN',
  },
};
```

Replace `OTLP_ENDPOINT` and `API_TOKEN` with your own values.

If you use the OTLP destination, your Do11y implementation relies on external dependencies. Do11y dynamically loads the [OpenTelemetry Browser SDK](https://github.com/open-telemetry/opentelemetry-browser) via a CDN and sends events as OTel LogRecords. The event name goes in the top-level `event_name` field, the event's `_time` becomes the record timestamp, and all other fields become attributes.

| Option | Default | Description |
|---|---|---|
| `otelSdkEndpoint` | `''` | Your OTLP collector URL. For example: `https://otlp.grafana.com/otlp`. The `/v1/logs` path is appended automatically. |
| `otelSdkHeaders` | `{}` | Custom headers for the OTLP request (for example, authorization). |
| `otelSdkServiceName` | `'do11y'` | Value of the `service.name` resource attribute. |
| `otelSdkResourceAttributes` | `{}` | Extra resource attributes to attach to every exported LogRecord. |

#### CORS and the OTel Collector

OTLP endpoints are designed for backend-to-backend communication and most cloud services don't return CORS headers. This means browsers block cross-origin requests directly to them.

The standard OTel solution is to run a local [OpenTelemetry Collector](https://opentelemetry.io/docs/collector/) that accepts CORS requests from your docs domain and forwards them to your backend. You can configure the collector with a [CORS HTTP receiver](https://github.com/open-telemetry/opentelemetry-collector-contrib/tree/main/receiver/corsreceiver):

Add the following to your `otel-collector-config.yaml`:

```yaml
receivers:
  otlp:
    protocols:
      http:
        cors:
          allowed_origins:
            - ALLOWED_DOCS_DOMAIN
          allowed_headers:
            - Content-Type
            - Authorization

exporters:
  otlphttp:
    endpoint: https://BACKEND_ENDPOINT/otlp
    headers:
      Authorization: "API_TOKEN"

service:
  pipelines:
    logs:
      receivers: [otlp]
      exporters: [otlphttp]
```

Replace `ALLOWED_DOCS_DOMAIN`, `BACKEND_ENDPOINT`, and `API_TOKEN` with your backend's values.

If you can't run a collector, use a lightweight CORS proxy such as [cors-anywhere](https://github.com/Rob--W/cors-anywhere) or a Cloudflare Worker that adds the required headers.

## OpenTelemetry instrumentation

### Install package

Install the Do11y npm package:

::: code-group

```bash [npm]
npm install @manototh/do11y
```

```bash [yarn]
yarn add @manototh/do11y
``` 

```bash [pnpm]
pnpm add @manototh/do11y
```

:::

Install the [OTel Browser SDK](https://github.com/open-telemetry/opentelemetry-browser/tree/main/packages/sdk) and its peer dependency `@opentelemetry/api@^1.10.0`. Do11y's instrumentation entry also declares optional peer dependencies on `@opentelemetry/api` (`>=1.10.0 <1.11.0`) and `@opentelemetry/browser-api` (`^0.4.0`); install them explicitly if your package manager does not provide them through the Browser SDK.

### Configure OTel Browser SDK

`DocsInstrumentation` emits events through the OTel API. The destination is whatever exporter you configure on the OTel SDK.

Pass Do11y to the SDK's `instrumentations` option:

```ts
import { startBrowserSdk } from '@opentelemetry/browser-sdk';
import { DocsInstrumentation } from '@manototh/do11y/instrumentation';

startBrowserSdk({
  serviceName: 'my-docs-site',
  logs: {
    exportConfig: {
      url: 'https://otel-collector.example.com/v1/logs',
    },
  },
  instrumentations: [
    new DocsInstrumentation({ framework: 'docusaurus' }),
  ],
});
```

The SDK enables the instrumentations you pass and gives each one its LoggerProvider. `startLogsSdk()` starts only the logs signal and does not enable instrumentations; use `startBrowserSdk()` (or call `enable()` on the instrumentation yourself) when using `DocsInstrumentation`.

Do11y supports the latest version of the OpenTelemetry Browser SDK. No backward compatibility is guaranteed with earlier versions.
