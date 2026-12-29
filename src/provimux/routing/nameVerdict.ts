import type { ProvimuxVirtualModelsResponse } from '../api/types';
import { MODELS_PATH } from '../pages/models/address';
import { switchState } from '../pages/models/onlyVirtualModelsAnswer';
import { thinkingBase } from '../pages/models/onlyVirtualModelsSetting';

/**
 * What the Routing page says about "Serve only virtual models". Upstream's preview shows what an
 * account offers, not what is served: with the switch on, the gateway refuses a model that isn't a
 * virtual model before any tier is tried, so the page says so near the model field and on the tiers
 * that would serve it.
 *
 * Nothing while the switch is off, does not apply (Home), or the gateway has no virtual-models answer.
 */
export type RoutingNameVerdict =
  /** The switch is on and no model is typed: the rule, in one line. */
  | { kind: 'rule' }
  /** The typed model is not a virtual model served under the rule: it is refused before routing. */
  | { kind: 'refused'; name: string }
  /**
   * The typed model is served under the rule: a virtual model, or (`copyOf`) one under an account's
   * prefix, or (`levelOf`) one with a thinking level (`opus(high)` runs `opus`).
   * `accounts`: the accounts that answer it now, 0 when none does.
   */
  | {
      kind: 'virtual';
      name: string;
      accounts: number;
      copyOf: string | null;
      levelOf?: string | null;
    };

/**
 * The verdict for the model typed in the Routing page's model field, from GET /provimux/virtual-models.
 * A model is served under the rule when it is one of the answer's virtual_models or one of their prefixed
 * copies, compared exactly as the gateway does: what set it (`set_by`) is not read.
 */
export function routingNameVerdict(
  answer: ProvimuxVirtualModelsResponse | null,
  typed: string | null
): RoutingNameVerdict | null {
  if (!answer || switchState(answer) !== 'on') return null;
  const name = typed?.trim() ?? '';
  if (!name) return { kind: 'rule' };
  const base = thinkingBase(name);
  const direct = answer.virtual_models.find((item) => item.name === name);
  if (direct) return { kind: 'virtual', name, accounts: direct.accounts, copyOf: null };
  const prefixed = (id: string) => {
    for (const item of answer.virtual_models) {
      const copy = item.copies.find((c) => c.id === id && thinkingBase(c.id) === c.id);
      if (copy) return { item, copy };
    }
    return null;
  };
  const copy = prefixed(name);
  if (copy) return { kind: 'virtual', name, accounts: copy.copy.accounts, copyOf: copy.item.name };
  if (base !== name && base !== 'auto') {
    const registered = answer.virtual_models
      .flatMap((item) => item.copies)
      .find((c) => c.id === name);
    const baseDirect = answer.virtual_models.find((item) => item.name === base);
    if (baseDirect) {
      return {
        kind: 'virtual',
        name,
        accounts: registered?.accounts ?? baseDirect.accounts,
        copyOf: null,
        levelOf: base,
      };
    }
    const baseCopy = prefixed(base);
    if (baseCopy) {
      return {
        kind: 'virtual',
        name,
        accounts: registered?.accounts ?? baseCopy.copy.accounts,
        copyOf: baseCopy.item.name,
        levelOf: base,
      };
    }
  }
  return { kind: 'refused', name };
}

/**
 * Models, searched for the name when one is typed: a virtual model's row in its own view; a refused name
 * wherever the search finds it (its row under Provider models, with Keep).
 */
export function routingModelsAddress(verdict: RoutingNameVerdict): string {
  if (verdict.kind === 'rule') return MODELS_PATH;
  const params = new URLSearchParams({ q: verdict.name });
  if (verdict.kind === 'virtual') params.set('tab', 'virtual');
  return `${MODELS_PATH}?${params.toString()}`;
}
