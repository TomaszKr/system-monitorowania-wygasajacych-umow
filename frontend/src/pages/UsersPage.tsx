import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Navigate } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { EMAIL_RE } from '../format';
import { useToast } from '../toast';
import { MFA_LABEL, type AdminUser } from '../types';
import { btnPrimary, btnSecondary, cardCls, errorCls, fieldA11y, inputCls, labelCls, useDocumentTitle } from '../ui';

interface UserForm { email: string; password: string; role: 'user' | 'admin'; mfaRequired: boolean }
const EMPTY: UserForm = { email: '', password: '', role: 'user', mfaRequired: true };

function CreateUserForm({ onCreated }: { onCreated: () => void }) {
  const toast = useToast();
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<UserForm>({ defaultValues: EMPTY });
  const onSubmit = async (f: UserForm) => {
    try {
      await api.post('/users', f);
      toast('success', `Dodano użytkownika ${f.email}`);
      reset(EMPTY);
      onCreated();
    } catch (e) {
      toast('error', errorMessage(e));
    }
  };
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className={`space-y-4 ${cardCls}`}>
      <h2 className="text-lg font-semibold">Nowy użytkownik</h2>
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="u-email" className={labelCls}>E-mail</label>
          <input id="u-email" type="email" autoComplete="off" {...fieldA11y('u-email', !!errors.email, true)} className={inputCls} {...register('email', { required: 'Podaj adres e-mail', pattern: { value: EMAIL_RE, message: 'Nieprawidłowy adres e-mail' } })} />
          {errors.email && <p id="u-email-err" role="alert" className={errorCls}>{errors.email.message}</p>}
        </div>
        <div>
          <label htmlFor="u-password" className={labelCls}>Hasło (min. 10 znaków)</label>
          <input id="u-password" type="password" {...fieldA11y('u-password', !!errors.password, true)} autoComplete="new-password" className={inputCls} {...register('password', { required: 'Podaj hasło', minLength: { value: 10, message: 'Co najmniej 10 znaków' } })} />
          {errors.password && <p id="u-password-err" role="alert" className={errorCls}>{errors.password.message}</p>}
        </div>
        <div>
          <label htmlFor="u-role" className={labelCls}>Rola</label>
          <select id="u-role" className={inputCls} {...register('role')}>
            <option value="user">Użytkownik</option>
            <option value="admin">Administrator</option>
          </select>
        </div>
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm sm:min-h-6">
        <input type="checkbox" className="size-5 shrink-0 accent-primary" {...register('mfaRequired')} /> Wymagaj logowania dwuetapowego od nowego użytkownika
      </label>
      <button disabled={isSubmitting} className={`w-full sm:w-auto ${btnPrimary}`}>Dodaj użytkownika</button>
    </form>
  );
}

function mfaState(u: AdminUser) {
  if (u.mfaMethod) return `Włączone: ${MFA_LABEL[u.mfaMethod]}`;
  return u.mfaRequired ? 'Użytkownik wybierze metodę przy najbliższym wejściu' : 'Wyłączone';
}

function UserRow({ u, self, onChanged }: { u: AdminUser; self: boolean; onChanged: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const run = async (action: () => Promise<unknown>, message: string) => {
    setBusy(true);
    try {
      await action();
      toast('success', message);
      onChanged();
    } catch (e) {
      toast('error', errorMessage(e));
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  return (
    <li data-testid="user-row" className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="font-medium break-all">{u.email}{self && ' (Ty)'}</p>
        <p className="text-sm text-muted">{u.role === 'admin' ? 'Administrator' : 'Użytkownik'} · {mfaState(u)}</p>
      </div>
      <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm sm:min-h-6">
          <input
            type="checkbox"
            className="size-5 shrink-0 accent-primary"
            checked={u.mfaRequired}
            disabled={busy}
            aria-label={`Wymagaj logowania dwuetapowego: ${u.email}`}
            onChange={(e) => {
              const required = e.target.checked;
              void run(() => api.patch(`/users/${u.id}/2fa`, { required }), required ? `Logowanie dwuetapowe jest wymagane dla ${u.email}` : `Logowanie dwuetapowe nie jest już wymagane dla ${u.email}`);
            }}
          />
          Wymagaj logowania dwuetapowego
        </label>
        {u.mfaMethod && !self && !confirming && (
          <button type="button" className={btnSecondary} onClick={() => setConfirming(true)} aria-label={`Zresetuj logowanie dwuetapowe: ${u.email}`}>Zresetuj</button>
        )}
        {confirming && (
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            <p className="text-sm">Usunąć metodę i kody odzyskiwania?</p>
            <button type="button" disabled={busy} className={btnPrimary} onClick={() => run(() => api.delete(`/users/${u.id}/2fa`), `Zresetowano logowanie dwuetapowe: ${u.email}`)}>Potwierdź reset</button>
            <button type="button" className={btnSecondary} onClick={() => setConfirming(false)}>Anuluj</button>
          </div>
        )}
      </div>
    </li>
  );
}

export function UsersPage() {
  const { user } = useAuth();
  const toast = useToast();
  const admin = user?.role === 'admin';
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  useDocumentTitle('Użytkownicy');

  const load = useCallback(() => {
    if (admin) api.get<AdminUser[]>('/users').then((r) => setUsers(r.data)).catch((e) => toast('error', errorMessage(e)));
  }, [admin, toast]);
  useEffect(load, [load]);

  if (!admin) return <Navigate to="/settings" replace />;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold">Użytkownicy</h1>
      <section aria-labelledby="accounts-heading" className={`space-y-4 ${cardCls}`}>
        <h2 id="accounts-heading" className="text-lg font-semibold">Konta i logowanie dwuetapowe</h2>
        <p className="text-sm text-muted">
          Gdy wymóg jest włączony, użytkownik bez ustawionej metody musi ją wybrać, zanim przejdzie do aplikacji. Wyłączenie wymogu nie usuwa metody już ustawionej. „Zresetuj” usuwa ją, np. po zgubieniu telefonu.
        </p>
        {users === null ? <p role="status" className="text-muted">Ładowanie…</p> : (
          <ul className="divide-y divide-border">
            {users.map((u) => <UserRow key={u.id} u={u} self={u.id === user.id} onChanged={load} />)}
          </ul>
        )}
      </section>
      <CreateUserForm onCreated={load} />
    </div>
  );
}
