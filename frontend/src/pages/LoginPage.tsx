import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import type { User } from '../types';
import { alertCls, btnPrimary, cardCls, errorCls, fieldA11y, inputCls, labelCls, useDocumentTitle } from '../ui';

interface Form { email: string; password: string }

export function LoginPage() {
  const { user, signIn, endReason } = useAuth();
  const [params] = useSearchParams();
  // Signed out by the idle countdown (auth context) or by a 401 after the session ran out (full reload, query flag).
  const expired = endReason === 'expired' || params.get('session') === 'expired';
  const nav = useNavigate();
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const [error, setError] = useState('');
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<Form>();
  useDocumentTitle(registrationOpen ? 'Utwórz konto' : 'Logowanie');

  useEffect(() => {
    api.get<{ registrationOpen: boolean }>('/auth/status').then((r) => setRegistrationOpen(r.data.registrationOpen)).catch(() => undefined);
  }, []);

  if (user) return <Navigate to="/dashboard" replace />;

  const onSubmit = async (data: Form) => {
    setError('');
    try {
      // The backend sets the HttpOnly session cookie; the body carries only the user.
      const r = await api.post<{ user: User }>(registrationOpen ? '/auth/register' : '/auth/login', data);
      signIn(r.data.user);
      nav('/dashboard');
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
      </main>
    </div>
  );
}
