import { useEffect, useState, type FormEvent } from 'react';
import type { AxiosError } from 'axios';
import { useForm } from 'react-hook-form';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { CodeInput } from '../components/CodeInput';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { useToast } from '../toast';
import type { LoginResult, MfaMethod, User } from '../types';
import { actionCls, alertCls, btnPrimary, cardCls, errorCls, fieldA11y, inputCls, labelCls, useDocumentTitle } from '../ui';

interface Form { email: string; password: string }

interface SecondStepProps {
  method: MfaMethod;
  codeSent: boolean;
  onSuccess: (user: User) => void;
  /** Back to the password, with a message when the server ended the attempt. */
  onBack: (message?: string) => void;
}

/** Second login step. The proof of the password sits in an HttpOnly cookie; only the code is sent from here. */
function SecondStep({ method, codeSent, onSuccess, onBack }: SecondStepProps) {
  const toast = useToast();
  const [recovery, setRecovery] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState(codeSent ? '' : 'Nie udało się wysłać wiadomości z kodem. Spróbuj ponownie albo użyj kodu odzyskiwania.');
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>) => {
    setError('');
    setBusy(true);
    try {
      await action();
    } catch (e) {
      if ((e as AxiosError).response?.status === 401) onBack(errorMessage(e));
      else setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => onSuccess((await api.post<{ user: User }>('/auth/2fa/verify', { code })).data.user));
  };
  const resend = () =>
    run(async () => {
      const r = await api.post<{ codeSent: boolean }>('/auth/2fa/resend');
      if (r.data.codeSent) toast('success', 'Kod jest w Twojej poczcie. Nowy wysyłamy najwyżej raz na minutę.');
      else setError('Nie udało się wysłać wiadomości z kodem. Spróbuj ponownie za chwilę.');
    });

  const hint = recovery
    ? 'Wpisz jeden z kodów zapisanych podczas konfiguracji. Każdy działa tylko raz.'
    : method === 'totp'
      ? 'Otwórz Google Authenticator i wpisz kod dla Monitora umów.'
      : 'Wpisz kod wysłany na Twój adres e-mail. Jest ważny 10 minut.';
  return (
    <form onSubmit={submit} noValidate className={`w-full max-w-sm space-y-4 ${cardCls}`}>
      <h1 className="text-xl font-semibold">Potwierdź logowanie</h1>
      <p className="text-sm text-muted">{hint}</p>
      <CodeInput key={String(recovery)} id="mfa-code" label={recovery ? 'Kod odzyskiwania' : 'Kod z 6 cyfr'} value={code} onChange={setCode} recovery={recovery} autoFocus />
      {error && <p role="alert" className={alertCls}>{error}</p>}
      <button disabled={busy || !code.trim()} className={`w-full ${btnPrimary}`}>Potwierdź</button>
      <div className="flex flex-wrap gap-x-4 text-sm">
        {method === 'email' && !recovery && <button type="button" disabled={busy} onClick={resend} className={actionCls}>Wyślij kod ponownie</button>}
        <button type="button" onClick={() => { setRecovery(!recovery); setCode(''); setError(''); }} className={actionCls}>
          {recovery ? 'Użyj zwykłego kodu' : 'Użyj kodu odzyskiwania'}
        </button>
        <button type="button" onClick={() => onBack()} className={actionCls}>Wróć do logowania</button>
      </div>
    </form>
  );
}

export function LoginPage() {
  const { user, signIn, endReason } = useAuth();
  const [params] = useSearchParams();
  // Signed out by the idle countdown (auth context) or by a 401 after the session ran out (full reload, query flag).
  const expired = endReason === 'expired' || params.get('session') === 'expired';
  const nav = useNavigate();
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const [error, setError] = useState('');
  const [secondStep, setSecondStep] = useState<{ method: MfaMethod; codeSent: boolean } | null>(null);
  const { register, handleSubmit, resetField, formState: { errors, isSubmitting } } = useForm<Form>();
  useDocumentTitle(secondStep ? 'Potwierdź logowanie' : registrationOpen ? 'Utwórz konto' : 'Logowanie');

  useEffect(() => {
    api.get<{ registrationOpen: boolean }>('/auth/status').then((r) => setRegistrationOpen(r.data.registrationOpen)).catch(() => undefined);
  }, []);

  if (user) return <Navigate to="/dashboard" replace />;

  const enter = (u: User) => {
    signIn(u);
    nav('/dashboard');
  };

  const onSubmit = async (data: Form) => {
    setError('');
    try {
      // The backend sets the HttpOnly session cookie; the body carries only the user.
      const r = await api.post<LoginResult>(registrationOpen ? '/auth/register' : '/auth/login', data);
      if (r.data.mfa) {
        resetField('password');
        setSecondStep({ method: r.data.mfa.method, codeSent: r.data.mfa.codeSent ?? true });
        return;
      }
      enter(r.data.user);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="flex min-h-dvh flex-col px-3 py-3 sm:px-4">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold">Monitor umów</span>
        <ThemeSwitcher showLabels />
      </div>
      <main className="flex flex-1 items-start justify-center pt-8 sm:items-center sm:pt-0">
        {secondStep ? (
          <SecondStep {...secondStep} onSuccess={enter} onBack={(message) => { setSecondStep(null); setError(message ?? ''); }} />
        ) : (
        <form onSubmit={handleSubmit(onSubmit)} noValidate className={`w-full max-w-sm space-y-4 ${cardCls}`}>
          <h1 className="text-xl font-semibold">{registrationOpen ? 'Utwórz konto administratora' : 'Logowanie'}</h1>
          {expired && !registrationOpen && (
            <p role="status" className="rounded-md bg-warning-bg p-3 text-sm text-warning-fg ring-1 ring-warning-ring">
              Sesja wygasła z powodu braku aktywności. Zaloguj się ponownie.
            </p>
          )}
          {registrationOpen && <p className="text-sm text-muted">To pierwsze uruchomienie. Konto utworzone teraz zostanie administratorem.</p>}
          <div>
            <label htmlFor="email" className={labelCls}>E-mail</label>
            <input id="email" type="email" autoComplete="username" inputMode="email" {...fieldA11y('email', !!errors.email, true)} className={inputCls} {...register('email', { required: 'Podaj adres e-mail', pattern: { value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, message: 'Nieprawidłowy adres e-mail' } })} />
            {errors.email && <p id="email-err" role="alert" className={errorCls}>{errors.email.message}</p>}
          </div>
          <div>
            <label htmlFor="password" className={labelCls}>Hasło</label>
            <input id="password" type="password" autoComplete={registrationOpen ? 'new-password' : 'current-password'} {...fieldA11y('password', !!errors.password, true)} className={inputCls} {...register('password', { required: 'Podaj hasło', minLength: registrationOpen ? { value: 10, message: 'Co najmniej 10 znaków' } : undefined })} />
            {errors.password && <p id="password-err" role="alert" className={errorCls}>{errors.password.message}</p>}
          </div>
          {error && <p role="alert" className={alertCls}>{error}</p>}
          <button disabled={isSubmitting} className={`w-full ${btnPrimary}`}>
            {registrationOpen ? 'Utwórz konto' : 'Zaloguj'}
          </button>
        </form>
        )}
      </main>
    </div>
  );
}
