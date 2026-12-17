import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { ContractTable } from '../components/ContractTable';
import type { Contract, Stats } from '../types';
import { actionCls, alertCls, btnPrimary, useDocumentTitle } from '../ui';

const CARDS: { key: keyof Stats; label: string; cls: string }[] = [
  { key: 'critical', label: 'Do odnowienia: ≤ 7 dni', cls: 'border-critical-ring bg-critical-bg text-critical-fg' },
  { key: 'warning', label: 'Do odnowienia: ≤ 30 dni', cls: 'border-warning-ring bg-warning-bg text-warning-fg' },
  { key: 'expired', label: 'Wygasłe', cls: 'border-expired-ring bg-expired-bg text-expired-fg' },
  { key: 'active', label: 'Aktywne', cls: 'border-active-ring bg-active-bg text-active-fg' },
];

export function DashboardPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [items, setItems] = useState<Contract[]>([]);
  const [error, setError] = useState('');
  useDocumentTitle('Dashboard');

  useEffect(() => {
    Promise.all([api.get<Stats>('/contracts/stats'), api.get<Contract[]>('/contracts', { params: { expiringInDays: 30 } })])
      .then(([s, c]) => { setStats(s.data); setItems(c.data); })
      .catch((e) => setError(errorMessage(e)));
  }, []);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Dashboard</h1>
      {error && <p role="alert" className={alertCls}>{error}</p>}
      <section aria-label="Statystyki" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {CARDS.map((c) => (
          <div key={c.key} className={`rounded-lg border p-3 sm:p-4 ${c.cls}`} data-testid={`card-${c.key}`}>
            <p className="text-2xl font-bold sm:text-3xl">{stats ? stats[c.key] : '–'}</p>
            <p className="text-sm">{c.label}</p>
          </div>
        ))}
      </section>
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Umowy wygasające w ciągu 30 dni</h2>
          <Link to="/contracts/new" className={`text-sm ${btnPrimary}`}>Dodaj umowę</Link>
        </div>
        <ContractTable items={items} actions={(c) => <Link className={`text-link ${actionCls}`} to={`/contracts/${c.id}`}>Edytuj</Link>} />
      </section>
    </div>
  );
}
