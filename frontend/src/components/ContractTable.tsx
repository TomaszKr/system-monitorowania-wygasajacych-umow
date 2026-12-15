import type { ReactNode } from 'react';
import { daysLabel } from '../format';
import type { Contract } from '../types';
import { StatusBadge } from './StatusBadge';

/** Table on wide screens, stacked cards on phones. */
export function ContractTable({ items, actions }: { items: Contract[]; actions?: (c: Contract) => ReactNode }) {
  if (!items.length) return <p className="rounded-lg bg-white p-6 text-center text-slate-500 shadow-sm">Brak umów do wyświetlenia.</p>;
  return (
    <>
      <div className="hidden overflow-hidden rounded-lg bg-white shadow-sm md:block">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-100 text-xs uppercase text-slate-600">
            <tr>
              <th className="px-4 py-3">Umowa</th>
              <th className="px-4 py-3">Kontrahent</th>
              <th className="px-4 py-3">Wygasa</th>
              <th className="px-4 py-3">Odpowiedzialny</th>
              <th className="px-4 py-3">Status</th>
              {actions && <th className="px-4 py-3"><span className="sr-only">Akcje</span></th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((c) => (
              <tr key={c.id} data-testid="contract-row">
                <td className="px-4 py-3 font-medium">{c.title}</td>
                <td className="px-4 py-3">{c.counterparty}</td>
                <td className="px-4 py-3 whitespace-nowrap">{c.endDate} <span className="text-slate-500">({daysLabel(c.daysLeft)})</span></td>
                <td className="px-4 py-3">{c.responsiblePerson}</td>
                <td className="px-4 py-3"><StatusBadge status={c.status} /></td>
                {actions && <td className="px-4 py-3 text-right whitespace-nowrap">{actions(c)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="space-y-3 md:hidden">
        {items.map((c) => (
          <li key={c.id} className="rounded-lg bg-white p-4 shadow-sm">
            <div className="flex items-start justify-between gap-2">
              <p className="font-medium">{c.title}</p>
              <StatusBadge status={c.status} />
            </div>
            <p className="text-sm text-slate-600">{c.counterparty}</p>
            <p className="mt-1 text-sm">Wygasa: {c.endDate} <span className="text-slate-500">({daysLabel(c.daysLeft)})</span></p>
            <p className="text-sm text-slate-600">Odpowiedzialny: {c.responsiblePerson}</p>
            {actions && <div className="mt-2 flex gap-3">{actions(c)}</div>}
          </li>
        ))}
      </ul>
    </>
  );
}
