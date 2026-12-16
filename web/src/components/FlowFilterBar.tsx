// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { type Chip, type FilterState, isActive, toggle } from '../flowFilter';

const GROUPS: { group: Chip['group']; title: string }[] = [
  { group: 'verdict', title: 'Verdict' },
  { group: 'dir', title: 'Direction' },
  { group: 'proto', title: 'Protocol' },
  { group: 'vm', title: 'VM' },
];

/**
 * The filter bar: a search box, then one row of chips per group that has any. Chips are real buttons with
 * aria-pressed, so the state is not carried by colour alone. The bar says how many events match.
 */
export default function FlowFilterBar({
  chips,
  filter,
  onChange,
  matching,
  total,
}: {
  chips: Chip[];
  filter: FilterState;
  onChange: (f: FilterState) => void;
  matching: number;
  total: number;
}) {
  return (
    <div className="flow-filter" role="group" aria-label="Connection filters">
      <div className="toolbar">
        <label>
          Search
          <input value={filter.q} onChange={(e) => onChange({ ...filter, q: e.target.value })} placeholder="address, port or name" aria-label="Search connections" />
        </label>
        <p className="flow-count" role="status">
          {matching === total ? `${total} events` : `${matching} of ${total} events match`}
        </p>
        {isActive(filter) && (
          <button type="button" onClick={() => onChange({ verdict: [], dir: [], proto: [], vm: [], q: '' })}>
            Clear filters
          </button>
        )}
      </div>
      {GROUPS.map(({ group, title }) => {
        const mine = chips.filter((c) => c.group === group);
        if (mine.length === 0) return null;
        return (
          <div className="flow-chips" key={group} role="group" aria-label={title}>
            <span className="flow-chips-title">{title}</span>
            {mine.map((c) => (
              <button
                type="button"
                key={c.value}
                className={`flow-chip${c.on ? ' is-on' : ''}${c.group === 'verdict' ? ` is-${c.value}` : ''}`}
                aria-pressed={c.on}
                onClick={() => onChange(toggle(filter, c.group, c.value))}
              >
                {c.label} <span className="flow-chip-count">{c.count}</span>
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );
}
