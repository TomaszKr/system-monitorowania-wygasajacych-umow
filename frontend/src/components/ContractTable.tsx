import type { ReactNode } from 'react';
import { daysLabel } from '../format';
import type { Contract } from '../types';
import { StatusBadge } from './StatusBadge';

/** Mobile-first: stacked cards on phones, a table from the `md` breakpoint. */
export function ContractTable({ items, actions }: { items: Contract[]; actions?: (c: Contract) => ReactNode }) {
  if (!items.length) return <p className="rounded-lg bg-surface p-6 text-center text-muted shadow-sm ring-1 ring-border">Brak umów do wyświetlenia.</p>;
  return (
    <>
      <ul className="space-y-3 md:hidden">
        {items.map((c) => (
          <li key={c.id} className="rounded-lg bg-surface p-4 shadow-sm ring-1 ring-border">
            <div className="flex items-start justify-between gap-2">
              <p className="font-medium break-words">{c.title}</p>
              <StatusBadge status={c.status} />
            </div>
            <p className="text-sm text-muted">{c.counterparty}</p>
            <p className="mt-1 text-sm">Wygasa: {c.endDate} <span className="text-muted">({daysLabel(c.daysLeft)})</span></p>
            <p className="text-sm text-muted">Odpowiedzialny: {c.responsiblePerson}</p>
            {actions && <div className="mt-2 flex flex-wrap items-center gap-x-4 border-t border-border pt-1">{actions(c)}</div>}
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto rounded-lg bg-surface shadow-sm ring-1 ring-border md:block">
        <table className="w-full text-left text-sm">
          <thead className="bg-surface-2 text-xs uppercase text-muted">
            <tr>
              <th scope="col" className="px-4 py-3">Umowa</th>
              <th scope="col" className="px-4 py-3">Kontrahent</th>
              <th scope="col" className="px-4 py-3">Wygasa</th>
              <th scope="col" className="px-4 py-3">Odpowiedzialny</th>
              <th scope="col" className="px-4 py-3">Status</th>
              {actions && <th scope="col" className="px-4 py-3"><span className="sr-only">Akcje</span></th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {items.map((c) => (
              <tr key={c.id} data-testid="contract-row">
                <td className="px-4 py-3 font-medium">{c.title}</td>
                <td className="px-4 py-3">{c.counterparty}</td>
                <td className="px-4 py-3 whitespace-nowrap">{c.endDate} <span className="text-muted">({daysLabel(c.daysLeft)})</span></td>
                <td className="px-4 py-3">{c.responsiblePerson}</td>
                <td className="px-4 py-3"><StatusBadge status={c.status} /></td>
                {actions && <td className="px-4 py-2 text-right whitespace-nowrap">{actions(c)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
