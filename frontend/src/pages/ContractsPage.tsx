import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { ContractTable } from '../components/ContractTable';
import { useToast } from '../toast';
import type { Contract, Status } from '../types';

export function ContractsPage() {
  const toast = useToast();
  const [items, setItems] = useState<Contract[]>([]);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'' | Status>('');
  const [loading, setLoading] = useState(true);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    api.get<Contract[]>('/contracts', { params: { q: q || undefined, status: status || undefined } })
      .then((r) => setItems(r.data))
      .catch((e) => toast('error', errorMessage(e)))
      .finally(() => setLoading(false));
  }, [q, status, toast]);

  useEffect(() => {
    const t = setTimeout(load, 250); // debounce typing
    return () => clearTimeout(t);
  }, [load]);

  const remove = async (id: string) => {
    try {
      await api.delete(`/contracts/${id}`);
      setConfirmId(null);
      toast('success', 'Umowa została usunięta');
      load();
    } catch (e) {
      toast('error', errorMessage(e));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Umowy</h1>
        <Link to="/contracts/new" className="rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-700">Dodaj umowę</Link>
      </div>
      <div className="flex flex-wrap gap-3">
        <div>
          <label htmlFor="q" className="sr-only">Szukaj</label>
          <input id="q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Szukaj: nazwa, kontrahent, osoba" className="w-72 max-w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div>
          <label htmlFor="status" className="sr-only">Status</label>
          <select id="status" value={status} onChange={(e) => setStatus(e.target.value as '' | Status)} className="rounded-md border border-slate-300 px-3 py-2 text-sm">
            <option value="">Wszystkie statusy</option>
            <option value="critical">Krytyczne (≤ 7 dni)</option>
            <option value="warning">Uwaga (≤ 30 dni)</option>
            <option value="active">Aktywne</option>
            <option value="expired">Wygasłe</option>
          </select>
        </div>
      </div>
      {loading ? <p className="text-slate-500">Ładowanie…</p> : (
        <ContractTable
          items={items}
          actions={(c) => (
            <>
              <Link className="text-blue-700 underline" to={`/contracts/${c.id}`}>Edytuj</Link>
              {confirmId === c.id ? (
                <span className="ml-3 inline-flex gap-2">
                  <button className="font-medium text-red-700 underline" onClick={() => remove(c.id)}>Potwierdź usunięcie</button>
                  <button className="text-slate-600 underline" onClick={() => setConfirmId(null)}>Anuluj</button>
                </span>
              ) : (
                <button className="ml-3 text-red-700 underline" onClick={() => setConfirmId(c.id)}>Usuń</button>
              )}
            </>
          )}
        />
      )}
    </div>
  );
}
