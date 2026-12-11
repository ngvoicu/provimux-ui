/**
 * Who serves a name, for its closed row: its accounts grouped by service and kind, in the order they are tried.
 * The lines are the ones `accountsOf` counts, so the groups add up to `NameItem.accounts`. Pure.
 */
import type { RouteLine } from './catalog';
import { accountOf, tried } from './catalogLines';
import type { AccountGroup } from './onlyVirtualModelsAnswer';

export function lineGroups(lines: readonly RouteLine[], servedKnown: boolean): AccountGroup[] {
  const groups: Array<{ group: AccountGroup; accounts: Set<string> }> = [];
  for (const line of lines) {
    if (!tried(line) || (servedKnown && line.state === 'idle')) continue;
    const found = groups.find(
      ({ group }) =>
        group.access === line.access && group.provider === line.provider && group.host === line.host
    );
    if (found) found.accounts.add(accountOf(line));
    else {
      groups.push({
        group: { access: line.access, provider: line.provider, host: line.host, count: 1 },
        accounts: new Set([accountOf(line)]),
      });
    }
  }
  return groups.map(({ group, accounts }) => ({ ...group, count: accounts.size }));
}
