import { useState, type FormEvent } from 'react';
import { api, errorMessage } from '../api';
import type { MfaMethod, MfaSetupStart, User } from '../types';
import { alertCls, btnPrimary, btnSecondary, inputCls, labelCls } from '../ui';
import { CodeInput } from './CodeInput';
import { RecoveryCodes } from './RecoveryCodes';

const METHODS: { value: MfaMethod; title: string; text: string }[] = [
  { value: 'totp', title: 'Google Authenticator', text: 'Aplikacja na telefonie pokazuje kod zmieniany co 30 sekund. Działa bez internetu, także w innych aplikacjach TOTP. Zalecane.' },
  { value: 'email', title: 'Kod e-mail', text: 'Przy każdym logowaniu wyślemy jednorazowy kod na Twój adres.' },
];

interface Props {
  email: string;
  /** Currently active method, if any. */
  current: MfaMethod | null;
  /** Outside the forced setup the server asks for the password again. */
  askPassword: boolean;
  /** Called after the recovery codes were confirmed, with the user as the server now sees it. */
  onDone: (user: User) => void;
  onCancel?: () => void;
}

/** Choice of the second factor: method, confirmation with a first code, recovery codes. */
export function MfaSetup({ email, current, askPassword, onDone, onCancel }: Props) {
  const [method, setMethod] = useState<MfaMethod | null>(null);
  const [password, setPassword] = useState('');
  const [start, setStart] = useState<MfaSetupStart | null>(null);
  const [code, setCode] = useState('');
  const [result, setResult] = useState<{ user: User; recoveryCodes: string[] } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>) => {
    setError('');
    setBusy(true);
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const begin = () =>
    run(async () => {
      const r = await api.post<MfaSetupStart>('/auth/2fa/setup', { method, ...(askPassword ? { password } : {}) });
      setCode('');
      setStart(r.data);
      if (r.data.method === 'email' && !r.data.codeSent) setError('Nie udało się wysłać wiadomości. Spróbuj ponownie albo wybierz Google Authenticator.');
    });

  const confirm = () =>
    run(async () => {
      setResult((await api.post<{ user: User; recoveryCodes: string[] }>('/auth/2fa/enable', { code })).data);
    });

  const submit = (action: () => Promise<void>) => (e: FormEvent) => {
    e.preventDefault();
    void action();
  };

  if (result) return <RecoveryCodes codes={result.recoveryCodes} onDone={() => onDone(result.user)} />;

  if (!start) {
    return (
      <form onSubmit={submit(begin)} noValidate className="space-y-4">
        <fieldset className="space-y-3">
          <legend className="mb-2 text-sm font-medium">Jak chcesz potwierdzać logowanie?</legend>
          {METHODS.map((m) => {
            const active = m.value === 'email' && current === 'email';
            return (
              <label key={m.value} className={`flex gap-3 rounded-lg border p-3 ${active ? 'border-border' : 'cursor-pointer border-field hover:bg-surface-2'}`}>
                <input type="radio" name="mfa-method" value={m.value} disabled={active} checked={method === m.value} onChange={() => setMethod(m.value)} aria-describedby={`mfa-${m.value}-desc`} aria-label={m.title} className="mt-0.5 size-5 shrink-0 accent-primary" />
                <span>
                  <span className="block font-medium">{m.title}{current === m.value && ' (włączone)'}</span>
                  <span id={`mfa-${m.value}-desc`} className="block text-sm text-muted">{m.text}</span>
                </span>
              </label>
            );
          })}
        </fieldset>
        {askPassword && (
          <div>
            <label htmlFor="mfa-password" className={labelCls}>Potwierdź hasłem</label>
            <input id="mfa-password" type="password" autoComplete="current-password" aria-required className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
        )}
        {error && <p role="alert" className={alertCls}>{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button disabled={busy || !method || (askPassword && !password)} className={btnPrimary}>Dalej</button>
          {onCancel && <button type="button" onClick={onCancel} className={btnSecondary}>Anuluj</button>}
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={submit(confirm)} noValidate className="space-y-4">
      {start.method === 'totp' ? (
        <>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>Zainstaluj na telefonie Google Authenticator.</li>
            <li>W aplikacji dotknij „+” i zeskanuj kod QR.</li>
            <li>Wpisz poniżej 6 cyfr, które pokazuje aplikacja.</li>
          </ol>
          <img src={start.qrDataUrl} width={240} height={240} alt="Kod QR do zeskanowania w Google Authenticator" className="mx-auto rounded-md bg-white" />
          <div className="text-sm">
            <p className="text-muted">Nie możesz zeskanować? Wpisz w aplikacji ten klucz (typ: oparty na czasie):</p>
            <p data-testid="totp-secret" className="mt-1 rounded-md bg-surface-2 p-2 text-center font-mono break-all select-all">{start.secret.match(/.{1,4}/g)!.join(' ')}</p>
          </div>
        </>
      ) : (
        <p className="text-sm">Wpisz kod wysłany na adres <strong className="break-all">{email}</strong>. Jest ważny 10 minut.</p>
      )}
      <CodeInput id="mfa-setup-code" label="Kod z 6 cyfr" value={code} onChange={setCode} />
      {error && <p role="alert" className={alertCls}>{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button disabled={busy || !code.trim()} className={btnPrimary}>Potwierdź</button>
        {start.method === 'email' && <button type="button" disabled={busy} onClick={begin} className={btnSecondary}>Wyślij kod ponownie</button>}
        <button type="button" disabled={busy} onClick={() => { setStart(null); setError(''); }} className={btnSecondary}>Wstecz</button>
      </div>
      {start.method === 'email' && <p className="text-sm text-muted">Nowy kod wysyłamy najwyżej raz na minutę. Wcześniejszy działa, dopóki nie przyjdzie następny.</p>}
    </form>
  );
}
