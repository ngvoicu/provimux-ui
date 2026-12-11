import { createElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { apiClient } from '@/services/api/client';
import { useAuthStore } from '@/stores';
import { MODELS_PATH } from '@/provimux/pages/models/address';
import { ModelsPage } from '@/provimux/pages/models/ModelsPage';
import { fakeProxy, restoreProxy } from './fakeProxy';
import { ownerFixture } from './models';
import { createSheetDom } from './sheetDom';

/** Mount the page with its own address, header and sheets. All reads stay in the fixture. */
export async function mountModelsPage(address: string) {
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
    fakeProxy(ownerFixture('config'));
    const reads: Record<string, unknown> = {
      '/credentials': ownerFixture('credentials'),
      '/provimux/model-routes': ownerFixture('model-routes'),
      '/provimux/model-lists': ownerFixture('model-lists'),
      '/provimux/virtual-models': ownerFixture('virtual-models'),
      '/provimux/savings': ownerFixture('usage'),
      '/config/oauth/providers/devin/model-level-cooling': false,
    };
    apiClient.get = async <T>(path: string) => reads[path.split('?')[0]] as T;
    useAuthStore.setState({ connectionStatus: 'connected' });
    dom.document.activeElement = dom.body;
    await dom.actAsync(() => dom.render(createElement(RouterProvider, { router })));
    return { dom, router, teardown };
  } catch (error) {
    teardown();
    throw error;
  }
}
