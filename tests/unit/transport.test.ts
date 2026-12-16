/**
 * Unit tests — Standalone transport layer.
 *
 * Tests queueEvent, flush, flushSync, retry logic, body transforms,
 * config validation, and OTel SDK initialization.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { setupTestDOM, teardownTestDOM } from '../helpers/mock-dom';
import { mockFetch, restoreFetch, getRequests, setDefaultResponse, setMockResponse, setMockError, clearRequests } from '../helpers/mock-fetch';
import type { Do11yConfig, Do11yEvent } from '@do11y/core/types';
import { ATTR_DO11Y_SCROLL_THRESHOLD, VERSION } from '@do11y/core/constants';

// The transport module uses module-level state (eventQueue, flushTimeout, etc.)
// We import the functions directly and manage state via reset helpers.
import {
  eventQueue,
  queueEvent,
  flush,
  flushSync,
  validateConfig,
  setIsDisabled,
  getIsDisabled,
  getQueueLength,
  cleanup,
  resetTransportState,
  __testing_setOtelLogger,
  __testing_getPendingOtlpCount,
  __testing_setOtelModuleLoader,
} from '@do11y/standalone/transport';

function makeSupabaseConfig(overrides: Partial<Do11yConfig> = {}): Do11yConfig {
  return {
    destination: 'supabase',
    supabaseUrl: 'https://test-project.supabase.co',
    supabaseKey: 'sb-publishable-key-12345',
    supabaseTable: 'do11y_events',
    endpoint: '',
    headers: {},
    bodyTransform: undefined,
    otelSdkEndpoint: '',
    otelSdkHeaders: {},
    otelSdkServiceName: 'do11y',
    otelSdkResourceAttributes: {},
    debug: false,
    flushInterval: 5000,
    maxBatchSize: 10,
    trackOutboundLinks: true,
    trackInternalLinks: true,
    trackScrollDepth: true,
    scrollThresholds: [25, 50, 75, 90],
    allowedDomains: null,
    respectDNT: true,
    maxRetries: 2,
    retryDelay: 10, // short for tests
    rateLimitMs: 0, // disable rate limiting for tests
    framework: 'mintlify',
    trackSectionVisibility: true,
    sectionVisibleThreshold: 3,
    trackTabSwitches: true,
    trackTocClicks: true,
    trackExpandCollapse: true,
    trackFeedback: true,
    trackSearch: true,
    trackCopy: true,
    sessionAttributes: true,
    tabContainerSelector: null,
    tocSelector: null,
    feedbackSelector: null,
    searchSelector: null,
    copyButtonSelector: null,
    codeBlockSelector: null,
    navigationSelector: null,
    footerSelector: null,
    contentSelector: null,
    trackSpaPathChanges: false,
    ...overrides,
  } as Do11yConfig;
}

function makeHttpConfig(overrides: Partial<Do11yConfig> = {}): Do11yConfig {
  return makeSupabaseConfig({
    destination: 'http',
    endpoint: 'https://collector.example.com/v1/events',
    supabaseUrl: '',
    supabaseKey: '',
    ...overrides,
  });
}

describe('transport', () => {
  beforeEach(() => {
    setupTestDOM();
    mockFetch();
    setDefaultResponse(200, {});
    clearRequests();
    resetTransportState();
    setIsDisabled(false);
  });

  afterEach(() => {
    cleanup();
    restoreFetch();
    teardownTestDOM();
  });

  describe('queueEvent', () => {
    beforeEach(() => {
      cleanup();
      clearRequests();
    });

    it('queues an event with required metadata', () => {
      queueEvent(makeSupabaseConfig(), 'browser.do11y.page_view', { foo: 'bar' });
      expect(getQueueLength()).toBe(1);
    });

    it('does not queue events when disabled', () => {
      setIsDisabled(true);
      queueEvent(makeSupabaseConfig(), 'browser.do11y.page_view', {});
      expect(getQueueLength()).toBe(0);
    });

    it('caps queue at 500 events', () => {
      const config = makeSupabaseConfig({ maxBatchSize: 600 });
      for (let i = 0; i < 550; i++) {
        queueEvent(config, 'browser.do11y.page_view', { idx: i });
      }
      expect(getQueueLength()).toBeLessThanOrEqual(500);
    });

    it('respects rate limiting when enabled', () => {
      const config = makeSupabaseConfig({ rateLimitMs: 1000 });
      const uniqueEvent = 'browser.do11y.test_rate_limit';
      queueEvent(config, uniqueEvent, {});
      queueEvent(config, uniqueEvent, {});
      expect(getQueueLength()).toBe(1);
    });

    it('queues each scroll_depth threshold despite rate limiting', () => {
      const config = makeSupabaseConfig({ rateLimitMs: 1000 });
      // A fast scroll crosses several thresholds in a single frame — each
      // milestone must be queued independently instead of being dropped.
      queueEvent(config, 'browser.do11y.scroll_depth', { [ATTR_DO11Y_SCROLL_THRESHOLD]: 25 });
      queueEvent(config, 'browser.do11y.scroll_depth', { [ATTR_DO11Y_SCROLL_THRESHOLD]: 50 });
      queueEvent(config, 'browser.do11y.scroll_depth', { [ATTR_DO11Y_SCROLL_THRESHOLD]: 75 });
      queueEvent(config, 'browser.do11y.scroll_depth', { [ATTR_DO11Y_SCROLL_THRESHOLD]: 90 });
      expect(getQueueLength()).toBe(4);
    });

    it('still rate-limits duplicate scroll_depth thresholds', () => {
      const config = makeSupabaseConfig({ rateLimitMs: 1000 });
      queueEvent(config, 'browser.do11y.scroll_depth', { [ATTR_DO11Y_SCROLL_THRESHOLD]: 25 });
      queueEvent(config, 'browser.do11y.scroll_depth', { [ATTR_DO11Y_SCROLL_THRESHOLD]: 25 });
      expect(getQueueLength()).toBe(1);
    });

    it('auto-flushes when queue exceeds maxBatchSize', () => {
      cleanup();
      clearRequests();
      const config = makeSupabaseConfig({ maxBatchSize: 3, flushInterval: 60000 });
      queueEvent(config, 'browser.do11y.page_view', { n: 1 });
      queueEvent(config, 'browser.do11y.page_view', { n: 2 });
      expect(getRequests().length).toBe(0);
      queueEvent(config, 'browser.do11y.page_view', { n: 3 });
      // flush should have been called; at minimum no crash
      expect(getQueueLength()).toBeLessThan(3);
    });

    it('injects eventName and version into each event (HTTP destination)', () => {
      cleanup();
      clearRequests();
      const config = makeHttpConfig();
      queueEvent(config, 'browser.do11y.test_event', {});
      flush(config);
      const reqs = getRequests();
      expect(reqs.length).toBeGreaterThan(0);
      const body = reqs[0]!.body as Array<Record<string, unknown>>;
      expect(body[0]!.eventName).toBe('browser.do11y.test_event');
      expect(body[0]!['browser.do11y.version']).toBe(VERSION);
    });
  });

  describe('flush', () => {
    beforeEach(() => {
      cleanup();
      clearRequests();
    });

    it('sends events via fetch to Supabase endpoint', () => {
      const config = makeSupabaseConfig();
      queueEvent(config, 'browser.do11y.page_view', {});
      flush(config);

      const reqs = getRequests();
      expect(reqs.length).toBe(1);
      expect(reqs[0]!.url).toContain('test-project.supabase.co');
      expect(reqs[0]!.method).toBe('POST');
    });

    it('sends events via fetch to HTTP endpoint', () => {
      const config = makeHttpConfig();
      queueEvent(config, 'browser.do11y.page_view', {});
      flush(config);

      const reqs = getRequests();
      expect(reqs.length).toBe(1);
      expect(reqs[0]!.url).toBe('https://collector.example.com/v1/events');
    });

    it('uses Supabase body transform ({payload: event})', () => {
      const config = makeSupabaseConfig();
      queueEvent(config, 'browser.do11y.page_view', { key: 'val' });
      flush(config);

      const reqs = getRequests();
      const body = reqs[0]!.body as Array<Record<string, unknown>>;
      expect(Array.isArray(body)).toBe(true);
      // Supabase transform wraps each event in { payload: event }
      expect(body[0]!).toHaveProperty('payload');
      expect((body[0]! as any).payload.eventName).toBe('browser.do11y.page_view');
    });

    it('uses identity body transform for HTTP destination', () => {
      const config = makeHttpConfig();
      queueEvent(config, 'browser.do11y.page_view', { key: 'val' });
      flush(config);

      const reqs = getRequests();
      const body = reqs[0]!.body as Array<Record<string, unknown>>;
      expect(Array.isArray(body)).toBe(true);
      expect(body[0]!).not.toHaveProperty('payload');
      expect(body[0]!).toHaveProperty('eventName');
    });

    it('does nothing when queue is empty', () => {
      flush(makeSupabaseConfig());
      expect(getRequests().length).toBe(0);
    });

    it('includes required Supabase headers', () => {
      const config = makeSupabaseConfig();
      queueEvent(config, 'browser.do11y.page_view', {});
      flush(config);

      const reqs = getRequests();
      expect(reqs[0]!.headers['apikey']).toBe('sb-publishable-key-12345');
      expect(reqs[0]!.headers['Authorization']).toBe('Bearer sb-publishable-key-12345');
      expect(reqs[0]!.headers['Content-Type']).toBe('application/json');
    });

    it('handles network errors gracefully (does not throw)', () => {
      const config = makeSupabaseConfig({ maxRetries: 1, retryDelay: 5 });
      queueEvent(config, 'browser.do11y.page_view', {});
      setMockError('Network error');

      // Should not throw despite the network error
      expect(() => flush(config)).not.toThrow();
      // Events remain queued for retry (retry is async via setTimeout)
      expect(getQueueLength()).toBe(0);
    });

    it('recovers after a transient error and sends subsequent events', () => {
      const config = makeSupabaseConfig({ maxRetries: 1, retryDelay: 5 });
      // First flush with a queued error response
      queueEvent(config, 'browser.do11y.page_view', { n: 1 });
      setMockError('Temporary failure');
      expect(() => flush(config)).not.toThrow();

      // Second flush with a different event should work independently
      clearRequests();
      setDefaultResponse(200, {});
      queueEvent(config, 'browser.do11y.page_view', { n: 2 });
      expect(() => flush(config)).not.toThrow();
    });
  });

  describe('flushSync', () => {
    beforeEach(() => {
      cleanup();
      clearRequests();
    });

    it('sends events synchronously on page unload', () => {
      const config = makeSupabaseConfig();
      queueEvent(config, 'browser.do11y.page_view', {});
      flushSync(config);

      const reqs = getRequests();
      expect(reqs.length).toBe(1);
    });

    it('does nothing when queue is empty', () => {
      flushSync(makeSupabaseConfig());
      expect(getRequests().length).toBe(0);
    });
  });

  describe('validateConfig', () => {
    it('returns true for valid Supabase config', () => {
      expect(validateConfig(makeSupabaseConfig())).toBe(true);
    });

    it('returns true for valid HTTP config', () => {
      expect(validateConfig(makeHttpConfig())).toBe(true);
    });

    it('returns false for Supabase config without URL', () => {
      expect(validateConfig(makeSupabaseConfig({ supabaseUrl: '' }))).toBe(false);
    });

    it('returns false for Supabase config without key', () => {
      expect(validateConfig(makeSupabaseConfig({ supabaseKey: '' }))).toBe(false);
    });

    it('returns true for a self-hosted Supabase URL', () => {
      expect(validateConfig(makeSupabaseConfig({ supabaseUrl: 'https://supabase.example.com' }))).toBe(
        true,
      );
    });

    it('returns true for an HTTP localhost Supabase URL when debug is enabled', () => {
      expect(
        validateConfig(makeSupabaseConfig({ supabaseUrl: 'http://localhost:8000', debug: true })),
      ).toBe(true);
    });

    it('returns false for an HTTP localhost Supabase URL when debug is disabled', () => {
      expect(validateConfig(makeSupabaseConfig({ supabaseUrl: 'http://localhost:8000' }))).toBe(
        false,
      );
    });

    it('returns false for a private-address Supabase URL', () => {
      expect(validateConfig(makeSupabaseConfig({ supabaseUrl: 'https://10.0.0.5' }))).toBe(false);
    });

    it('returns false for a non-URL Supabase value', () => {
      expect(validateConfig(makeSupabaseConfig({ supabaseUrl: 'not-a-url' }))).toBe(false);
    });

    it('logs a hint for self-hosted Supabase URLs when debug is enabled', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        validateConfig(makeSupabaseConfig({ supabaseUrl: 'https://supabase.example.com', debug: true }));
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('Non-hosted Supabase URL'));
      } finally {
        warn.mockRestore();
      }
    });

    it('does not log the self-hosted hint for hosted Supabase URLs', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        expect(validateConfig(makeSupabaseConfig({ debug: true }))).toBe(true);
        expect(warn).not.toHaveBeenCalled();
      } finally {
        warn.mockRestore();
      }
    });

    it('returns false for HTTP config with private address', () => {
      expect(validateConfig(makeHttpConfig({ endpoint: 'http://localhost:8080' }))).toBe(false);
    });

    it('returns false for HTTP config without endpoint', () => {
      expect(validateConfig(makeHttpConfig({ endpoint: '' }))).toBe(false);
    });

    it('returns true for OTLP config with endpoint', () => {
      expect(validateConfig(makeSupabaseConfig({
        destination: 'otlp',
        otelSdkEndpoint: 'https://otel.example.com',
      }))).toBe(true);
    });
  });

  describe('setIsDisabled / getIsDisabled', () => {
    it('defaults to false', () => {
      expect(getIsDisabled()).toBe(false);
    });

    it('returns true after setIsDisabled(true)', () => {
      setIsDisabled(true);
      expect(getIsDisabled()).toBe(true);
    });
  });

  describe('cleanup', () => {
    it('does not throw', () => {
      expect(() => cleanup()).not.toThrow();
    });

    it('can be called multiple times', () => {
      cleanup();
      cleanup();
    });
  });

  describe('otlp destination', () => {
    let mockOtelRecords: Array<{
      eventName: string;
      severityNumber: number;
      timestamp?: number;
      attributes: Record<string, unknown>;
      body: string;
    }>;

    // Fake OTel SDK modules returned by the injected loader. The LoggerProvider
    // resolves to a logger that records into mockOtelRecords, so the REAL
    // initOtelSdk → drainPendingOtlp path can be exercised.
    const fakeOtelModules = () => ({
      logs: { setGlobalLoggerProvider: () => {} },
      resourceFromAttributes: (attributes: Record<string, unknown>) => ({ attributes }),
      LoggerProvider: class {
        getLogger(): { emit: (record: (typeof mockOtelRecords)[number]) => void } {
          return {
            emit: (record) => {
              mockOtelRecords.push({ ...record, attributes: { ...record.attributes } });
            },
          };
        }
      },
      BatchLogRecordProcessor: class {},
      OTLPLogExporter: class {},
    });

    beforeEach(() => {
      mockOtelRecords = [];
      __testing_setOtelLogger({
        emit: (record) => {
          mockOtelRecords.push({ ...record, attributes: { ...record.attributes } });
        },
      });
    });

    afterEach(() => {
      __testing_setOtelLogger(null);
    });

    it('emits events through OTel logger with correct envelope shape', () => {
      const config = makeSupabaseConfig({
        destination: 'otlp',
        otelSdkEndpoint: 'https://otel.example.com',
      });
      queueEvent(config, 'browser.do11y.page_view', { custom_attr: 'hello' });

      expect(mockOtelRecords).toHaveLength(1);
      const record = mockOtelRecords[0]!;
      expect(record.eventName).toBe('browser.do11y.page_view');
      expect(record.severityNumber).toBe(9); // SEVERITY_NUMBER_INFO
      expect(record.timestamp).toBeTypeOf('number');
      expect(Math.abs(record.timestamp! - Date.now())).toBeLessThan(2000);
      expect(record.body).toBe('');
      expect(record.attributes).toBeDefined();
      expect(typeof record.attributes).toBe('object');
    });

    it('does not duplicate eventName or _time into OTLP attributes', () => {
      const config = makeSupabaseConfig({
        destination: 'otlp',
        otelSdkEndpoint: 'https://otel.example.com',
      });
      queueEvent(config, 'browser.do11y.page_view', { custom_attr: 'hello' });

      const record = mockOtelRecords[0]!;
      expect(record.eventName).toBe('browser.do11y.page_view');
      // The event name lives in the top-level field and `_time` in the record
      // timestamp — neither should appear as an attribute.
      expect(record.attributes).not.toHaveProperty('eventName');
      expect(record.attributes).not.toHaveProperty('_time');
      expect(record.attributes).toHaveProperty('custom_attr');
      expect(record.attributes).toHaveProperty('url.path');
      expect(record.attributes).toHaveProperty('session.id');
    });

    it('includes standard attributes in the OTel record', () => {
      const config = makeSupabaseConfig({
        destination: 'otlp',
        otelSdkEndpoint: 'https://otel.example.com',
      });
      queueEvent(config, 'browser.do11y.scroll_depth', {});

      const record = mockOtelRecords[0]!;
      expect(record.attributes['browser.do11y.version']).toBe(VERSION);
      expect(record.attributes).toHaveProperty('session.id');
      expect(record.attributes).toHaveProperty('browser.family');
      expect(record.attributes).toHaveProperty('device.type');
      expect(record.attributes).toHaveProperty('browser.language');
      expect(record.attributes).toHaveProperty('url.path');
    });

    it('merges eventData attributes into the OTel record', () => {
      const config = makeSupabaseConfig({
        destination: 'otlp',
        otelSdkEndpoint: 'https://otel.example.com',
      });
      queueEvent(config, 'browser.do11y.link_click', {
        'browser.do11y.link.type': 'internal',
        'browser.do11y.link.target_url': '/guide',
      });

      const record = mockOtelRecords[0]!;
      expect(record.attributes['browser.do11y.link.type']).toBe('internal');
      expect(record.attributes['browser.do11y.link.target_url']).toBe('/guide');
    });

    it('skips the event queue for OTLP destination', () => {
      const config = makeSupabaseConfig({
        destination: 'otlp',
        otelSdkEndpoint: 'https://otel.example.com',
        maxBatchSize: 1,
      });
      queueEvent(config, 'browser.do11y.page_view', {});

      // OTLP events bypass the queue, so queue should be empty
      expect(getQueueLength()).toBe(0);
    });

    it('buffers events while the SDK is loading instead of falling through to HTTP', async () => {
      // No logger injected; the injected loader resolves async like the real
      // CDN import, so events land in the pending buffer first.
      __testing_setOtelLogger(null);
      __testing_setOtelModuleLoader(async () => fakeOtelModules());
      const config = makeSupabaseConfig({
        destination: 'otlp',
        otelSdkEndpoint: 'https://otel.example.com',
        endpoint: 'https://ingestion.example.com', // must never be used in OTLP mode
        maxBatchSize: 1,
      });
      queueEvent(config, 'browser.do11y.page_view', { custom_attr: 'hello' });

      // Held in the pending OTLP buffer, NOT the HTTP queue, no fetch fired.
      expect(__testing_getPendingOtlpCount()).toBe(1);
      expect(getQueueLength()).toBe(0);
      expect(getRequests()).toHaveLength(0);
      expect(mockOtelRecords).toHaveLength(0);

      // Let the SDK finish loading so the test tears down cleanly.
      await vi.waitFor(() => expect(mockOtelRecords).toHaveLength(1));
    });

    it('replays buffered events once the SDK finishes initializing', async () => {
      __testing_setOtelLogger(null);
      __testing_setOtelModuleLoader(async () => fakeOtelModules());
      const config = makeSupabaseConfig({
        destination: 'otlp',
        otelSdkEndpoint: 'https://otel.example.com',
        endpoint: 'https://ingestion.example.com',
        maxBatchSize: 1,
      });
      queueEvent(config, 'browser.do11y.page_view', { custom_attr: 'hello' });
      queueEvent(config, 'browser.do11y.scroll_depth', { depth: 50 });

      expect(__testing_getPendingOtlpCount()).toBe(2);
      expect(getQueueLength()).toBe(0);
      expect(getRequests()).toHaveLength(0);

      // The REAL initOtelSdk → drainPendingOtlp path replays the buffer.
      await vi.waitFor(() => expect(mockOtelRecords).toHaveLength(2));

      expect(mockOtelRecords[0]!.eventName).toBe('browser.do11y.page_view');
      expect(mockOtelRecords[1]!.eventName).toBe('browser.do11y.scroll_depth');
      expect(mockOtelRecords[0]!.attributes).not.toHaveProperty('_time');
      expect(mockOtelRecords[0]!.attributes).not.toHaveProperty('eventName');
      expect(mockOtelRecords[0]!.attributes).toHaveProperty('custom_attr');
      expect(__testing_getPendingOtlpCount()).toBe(0);
      expect(getQueueLength()).toBe(0);
      expect(getRequests()).toHaveLength(0);
    });

    it('drops buffered events if the SDK fails to initialize (no HTTP fallback)', async () => {
      // The injected loader rejects like a failed CDN import — the REAL
      // ensureOtelSdk catch must clear the buffer and mark init as failed.
      __testing_setOtelLogger(null);
      __testing_setOtelModuleLoader(async () => {
        throw new Error('CDN unreachable');
      });
      const config = makeSupabaseConfig({
        destination: 'otlp',
        otelSdkEndpoint: 'https://otel.example.com',
        endpoint: 'https://ingestion.example.com',
        maxBatchSize: 1,
      });
      queueEvent(config, 'browser.do11y.page_view', {});

      // Wait for the real catch to clear the buffer.
      await vi.waitFor(() => expect(__testing_getPendingOtlpCount()).toBe(0));

      expect(getQueueLength()).toBe(0);
      expect(getRequests()).toHaveLength(0);
      expect(mockOtelRecords).toHaveLength(0);

      // Subsequent events are dropped too (no repeated CDN attempts).
      queueEvent(config, 'browser.do11y.page_view', {});
      expect(__testing_getPendingOtlpCount()).toBe(0);
      expect(getRequests()).toHaveLength(0);
    });

    it('loads the OTel packages pinned to the Browser SDK 0.11.0 line', async () => {
      __testing_setOtelLogger(null);
      const loaded: string[] = [];
      __testing_setOtelModuleLoader(async (spec) => {
        loaded.push(spec);
        return fakeOtelModules();
      });
      const config = makeSupabaseConfig({
        destination: 'otlp',
        otelSdkEndpoint: 'https://otel.example.com',
      });
      queueEvent(config, 'browser.do11y.page_view', {});

      await vi.waitFor(() => expect(mockOtelRecords).toHaveLength(1));

      expect(loaded).toEqual([
        'https://esm.sh/@opentelemetry/api@1.10.0',
        'https://esm.sh/@opentelemetry/resources@3.1.2',
        'https://esm.sh/@opentelemetry/sdk-logs@3.1.2',
        'https://esm.sh/@opentelemetry/exporter-logs-otlp-http@0.302.0',
      ]);
    });

    it('never POSTs a leaked queue to the HTTP endpoint in OTLP mode', () => {
      const config = makeSupabaseConfig({
        destination: 'otlp',
        otelSdkEndpoint: 'https://otel.example.com',
        endpoint: 'https://ingestion.example.com',
      });
      // Simulate a leaked event in the HTTP queue. queueEvent should never put
      // one there in OTLP mode, but flush() must still refuse to send it.
      eventQueue.push({
        _time: new Date().toISOString(),
        eventName: 'browser.do11y.page_view',
        'session.id': 's1',
        'browser.do11y.session_page_count': 1,
        'url.path': '/',
        'url.fragment': null,
        'browser.do11y.page_title': null,
        'browser.do11y.url.has_params': null,
        'browser.do11y.viewport_category': 'desktop',
        'browser.family': 'Chrome',
        'device.type': 'desktop',
        'browser.language': 'en',
        'browser.do11y.timezone_offset': 0,
      } as Do11yEvent);
      flush(config);

      expect(getRequests()).toHaveLength(0);
      expect(getQueueLength()).toBe(0);
    });
  });
});
