import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { ContractTable } from '../components/ContractTable';
import type { Contract, Stats } from '../types';

const CARDS: { key: keyof Stats; label: string; cls: string }[] = [
  { key: 'critical', label: 'Do odnowienia: ≤ 7 dni', cls: 'border-red-300 bg-red-50 text-red-800' },
  { key: 'warning', label: 'Do odnowienia: ≤ 30 dni', cls: 'border-amber-300 bg-amber-50 text-amber-900' },
  { key: 'expired', label: 'Wygasłe', cls: 'border-slate-300 bg-slate-100 text-slate-800' },
  { key: 'active', label: 'Aktywne', cls: 'border-emerald-300 bg-emerald-50 text-emerald-800' },
];

export function DashboardPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [items, setItems] = useState<Contract[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([api.get<Stats>('/contracts/stats'), api.get<Contract[]>('/contracts', { params: { expiringInDays: 30 } })])
      .then(([s, c]) => { setStats(s.data); setItems(c.data); })
      .catch((e) => setError(errorMessage(e)));
  }, []);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Dashboard</h1>
      {error && <p role="alert" className="rounded-md bg-red-50 p-3 text-red-700">{error}</p>}
      <section aria-label="Statystyki" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {CARDS.map((c) => (
          <div key={c.key} className={`rounded-lg border p-4 ${c.cls}`} data-testid={`card-${c.key}`}>
            <p className="text-3xl font-bold">{stats ? stats[c.key] : '–'}</p>
            <p className="text-sm">{c.label}</p>
          </div>
        ))}
      </section>
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Umowy wygasające w ciągu 30 dni</h2>
          <Link to="/contracts/new" className="rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-700">Dodaj umowę</Link>
        </div>
        <ContractTable items={items} actions={(c) => <Link className="text-blue-700 underline" to={`/contracts/${c.id}`}>Edytuj</Link>} />
      </section>
    </div>
  );
}
