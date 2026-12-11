/**
 * Where "Serve only virtual models" stands, as the policy line draws it and the preview sheet reads it. Pure.
 */
import { switchState } from './onlyVirtualModelsAnswer';
import type { VirtualModelsState } from './OnlyVirtualModels';
import type { RuleApplying } from './ruleApplied';

export interface PolicyState {
  /** What the gateway applies now. */
  applied: ReturnType<typeof switchState>;
  /** The page's last write is not applied yet (within the limit, or past it). Never where it does not apply. */
  pending: NonNullable<RuleApplying> | null;
  /** Where the switch stands: the file while a write waits to be applied, else what the gateway applies. */
  where: ReturnType<typeof switchState>;
  /** Turning it on shows the preview first: it is off, in the file and at the gateway. */
  previews: boolean;
}

export function policyOf(
  state: Pick<VirtualModelsState, 'answer' | 'setting' | 'applying'>
): PolicyState {
  const applied = switchState(state.answer);
  const pending = applied !== 'not-applied' ? (state.applying ?? null) : null;
  const where = pending ? (state.setting.enabled ? 'on' : 'off') : applied;
  return { applied, pending, where, previews: where === 'off' && applied === 'off' };
}
