import { createElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { apiClient } from '@/services/api/client';
import { useAuthStore } from '@/stores';
import { MODELS_PATH } from '@/provimux/pages/models/address';
import { ModelsPage } from '@/provimux/pages/models/ModelsPage';
import { fakeProxy, restoreProxy } from './fakeProxy';
import { ownerFixture } from './models';
import { createSheetDom } from './sheetDom';

/**
 * A read's answer: a value, or a function of the path asked (the query included) that answers each read anew,
 * and may throw (a 503).
 */
export type ReadAnswer = unknown | ((path: string) => unknown);

export interface MountOptions {
  /** The configuration the fake proxy starts with: the owner's unless given. */
  config?: unknown;
  /** Answers of the Provimux reads by path, over the owner's fixtures. */
  reads?: Record<string, ReadAnswer>;
}

/**
 * Mount the page with its own address, header and sheets. All reads stay in the fixture: the configuration is the
 * fake proxy's (`proxy`, which records every request and moves its tag with each write), the rest the reads given.
 */
export async function mountModelsPage(address: string, options: MountOptions = {}) {
  const router = createMemoryRouter([{ path: MODELS_PATH, element: createElement(ModelsPage) }], {
    initialEntries: [address],
  });
  const dom = createSheetDom();
  const { connectionStatus } = useAuthStore.getState();
  const teardown = () => {
    dom.teardown();
    router.dispose();
    useAuthStore.setState({ connectionStatus });
    restoreProxy();
  };
  try {
    const proxy = fakeProxy(options.config ?? ownerFixture('config'));
    // A read after a write carries the auth indexes again, as the proxy's does.
    proxy.reinject = true;
    const reads: Record<string, ReadAnswer> = {
      '/credentials': ownerFixture('credentials'),
      '/provimux/model-routes': ownerFixture('model-routes'),
      '/provimux/model-lists': ownerFixture('model-lists'),
      '/provimux/virtual-models': ownerFixture('virtual-models'),
      '/provimux/savings': ownerFixture('usage'),
      '/config/oauth/providers/devin/model-level-cooling': false,
      ...options.reads,
    };
    apiClient.get = (async (path: string) => {
      const answer = reads[path.split('?')[0]];
      return typeof answer === 'function' ? (answer as (path: string) => unknown)(path) : answer;
    }) as typeof apiClient.get;
    useAuthStore.setState({ connectionStatus: 'connected' });
    dom.document.activeElement = dom.body;
    await dom.actAsync(() => dom.render(createElement(RouterProvider, { router })));
    return { dom, router, teardown, proxy };
  } catch (error) {
    teardown();
    throw error;
  }
}
