import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { ContractTable } from '../components/ContractTable';
import { useToast } from '../toast';
import type { Contract, Status } from '../types';
import { actionCls, btnPrimary, inputCls, useDocumentTitle } from '../ui';

export function ContractsPage() {
  const toast = useToast();
  const [items, setItems] = useState<Contract[]>([]);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'' | Status>('');
  const [loading, setLoading] = useState(true);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  useDocumentTitle('Umowy');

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
        <Link to="/contracts/new" className={`text-sm ${btnPrimary}`}>Dodaj umowę</Link>
      </div>
      <div className="grid gap-3 sm:flex sm:flex-wrap">
        <div className="sm:w-72">
          <label htmlFor="q" className="sr-only">Szukaj</label>
          <input id="q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Szukaj: nazwa, kontrahent, osoba" type="search" className={inputCls} />
        </div>
        <div>
          <label htmlFor="status" className="sr-only">Status</label>
          <select id="status" value={status} onChange={(e) => setStatus(e.target.value as '' | Status)} className={inputCls}>
            <option value="">Wszystkie statusy</option>
            <option value="critical">Krytyczne (≤ 7 dni)</option>
            <option value="warning">Uwaga (≤ 30 dni)</option>
            <option value="active">Aktywne</option>
            <option value="expired">Wygasłe</option>
          </select>
        </div>
      </div>
      {loading ? <p role="status" className="text-muted">Ładowanie…</p> : (
        <ContractTable
          items={items}
          actions={(c) => (
            <>
              <Link className={`text-link ${actionCls}`} to={`/contracts/${c.id}`}>Edytuj</Link>
              {confirmId === c.id ? (
                <span className="inline-flex flex-wrap gap-x-3 md:ml-3">
                  <button type="button" className={`font-medium text-danger ${actionCls}`} onClick={() => remove(c.id)}>Potwierdź usunięcie</button>
                  <button type="button" className={`text-muted ${actionCls}`} onClick={() => setConfirmId(null)}>Anuluj</button>
                </span>
              ) : (
                <button type="button" className={`text-danger md:ml-3 ${actionCls}`} onClick={() => setConfirmId(c.id)}>Usuń</button>
              )}
            </>
          )}
        />
      )}
    </div>
  );
}
