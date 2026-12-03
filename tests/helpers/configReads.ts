/**
 * Upstream's provider writes (1.29.3) read the configuration with its ETag on a captured connection
 * (`captureConnection().getRaw('/config')`) and send it back as If-Match. A test that stubs `apiClient.get` and
 * `apiClient.put` pins that read too: the captured connection is the stubbed client, and `getRaw` answers the
 * test's document with an ETag.
 */
import { apiClient } from '@/services/api/client';

const original = { getRaw: apiClient.getRaw, captureConnection: apiClient.captureConnection };

export function pinConfigReads(data: () => unknown) {
  apiClient.captureConnection = () => apiClient;
  apiClient.getRaw = (async () => ({ data: data(), headers: { etag: '"v1"' } })) as typeof apiClient.getRaw;
}

export function restoreConfigReads() {
  apiClient.getRaw = original.getRaw;
  apiClient.captureConnection = original.captureConnection;
}
