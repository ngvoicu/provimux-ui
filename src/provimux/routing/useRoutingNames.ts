import { useMemo } from 'react';
import { provimuxApi } from '../api/provimuxApi';
import { useProvimuxResource } from '../pages/shared/useProvimuxResource';
import { routingNameVerdict, type RoutingNameVerdict } from './nameVerdict';

/** As often as Models reads virtual models: a switch turned on elsewhere shows here within 30 s. */
const POLL_MS = 30_000;
const fetchVirtualModels = (client: Parameters<typeof provimuxApi.virtualModels>[0]) =>
  provimuxApi.virtualModels(client);

/**
 * "Serve only virtual models" for the Routing page's typed model: read from GET /provimux/virtual-models
 * on open and every 30 s while visible. The page's own header refresh stays upstream's. null while the
 * switch is off, does not apply, or the endpoint is missing (404 on a stock or older gateway) or has not
 * answered: the page is then unchanged.
 */
export function useProvimuxRoutingNames(model: string | null): RoutingNameVerdict | null {
  const virtualModels = useProvimuxResource('virtualModels', fetchVirtualModels, POLL_MS, undefined, {
    headerRefresh: false,
  });
  return useMemo(() => routingNameVerdict(virtualModels.data, model), [virtualModels.data, model]);
}
