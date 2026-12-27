import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { useToast } from '../toast';
import { MFA_LABEL, type MfaStatus, type User } from '../types';
import { alertCls, btnPrimary, btnSecondary, cardCls, inputCls, labelCls } from '../ui';
import { MfaSetup } from './MfaSetup';
import { RecoveryCodes } from './RecoveryCodes';

type View = 'summary' | 'setup' | 'disable' | 'regenerate';

/** The user's own two-factor settings. */
export function SecuritySection() {
  const { user, signIn } = useAuth();
  const toast = useToast();
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [view, setView] = useState<View>('summary');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api.get<MfaStatus>('/auth/2fa').then((r) => setStatus(r.data)).catch((e) => toast('error', errorMessage(e)));
  }, [toast]);
  useEffect(load, [load]);

  const show = (v: View) => {
    setPassword('');
    setError('');
    setCodes(null);
    setView(v);
  };
  const finish = (message: string, updated?: User) => {
    if (updated) signIn(updated);
    toast('success', message);
    show('summary');
    load();
  };

  const submitPassword = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (view === 'disable') {
        const r = await api.post<{ user: User }>('/auth/2fa/disable', { password });
        finish('Logowanie dwuetapowe zostało wyłączone', r.data.user);
      } else {
        const r = await api.post<{ recoveryCodes: string[] }>('/auth/2fa/recovery-codes', { password });
        setCodes(r.data.recoveryCodes);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (!user) return null;
  return (
    <section aria-labelledby="security-heading" className={`space-y-4 ${cardCls}`}>
      <h2 id="security-heading" className="text-lg font-semibold">Logowanie dwuetapowe</h2>
      {view === 'setup' && (
        <MfaSetup email={user.email} current={user.mfaMethod} askPassword onCancel={() => show('summary')} onDone={(u) => finish('Logowanie dwuetapowe jest włączone', u)} />
      )}
      {codes && <RecoveryCodes codes={codes} onDone={() => finish('Nowe kody odzyskiwania są aktywne')} />}
      {!codes && (view === 'disable' || view === 'regenerate') && (
        <form onSubmit={submitPassword} noValidate className="space-y-4">
          <p className="text-sm">
            {view === 'disable' ? 'Po wyłączeniu do zalogowania wystarczy samo hasło.' : 'Dotychczasowe kody odzyskiwania przestaną działać.'}
          </p>
          <div>
            <label htmlFor="mfa-confirm-password" className={labelCls}>Potwierdź hasłem</label>
            <input id="mfa-confirm-password" type="password" autoComplete="current-password" aria-required className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          {error && <p role="alert" className={alertCls}>{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button disabled={busy || !password} className={btnPrimary}>{view === 'disable' ? 'Wyłącz' : 'Wygeneruj nowe kody'}</button>
            <button type="button" onClick={() => show('summary')} className={btnSecondary}>Anuluj</button>
          </div>
        </form>
      )}
      {view === 'summary' && status && (
        <>
          <p className="text-sm">
            {status.method ? <>Włączone: <strong>{MFA_LABEL[status.method]}</strong>. Pozostałe kody odzyskiwania: {status.recoveryCodesLeft}.</> : 'Wyłączone. Do zalogowania wystarczy samo hasło.'}
          </p>
          {status.method && status.required && <p className="text-sm text-muted">Administrator wymaga tego zabezpieczenia. Możesz zmienić metodę, ale nie wyłączyć logowania dwuetapowego.</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => show('setup')} className={status.method ? btnSecondary : btnPrimary}>{status.method ? 'Zmień metodę' : 'Włącz'}</button>
            {status.method && <button type="button" onClick={() => show('regenerate')} className={btnSecondary}>Nowe kody odzyskiwania</button>}
            {status.method && !status.required && <button type="button" onClick={() => show('disable')} className={btnSecondary}>Wyłącz</button>}
          </div>
        </>
      )}
    </section>
  );
}
