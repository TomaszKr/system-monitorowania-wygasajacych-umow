import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { EMAIL_RE, parseEmails, parseThresholds } from '../format';
import { useToast } from '../toast';
import type { NotificationSettings } from '../types';

interface Form { recipients: string; thresholds: string; enabled: boolean }
interface UserForm { email: string; password: string; role: 'user' | 'admin' }
const input = 'w-full rounded-md border border-slate-300 px-3 py-2';

function NotificationForm() {
  const toast = useToast();
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<Form>();

  useEffect(() => {
    api.get<NotificationSettings>('/notifications/settings')
      .then((r) => reset({ recipients: r.data.recipientEmails.join(', '), thresholds: r.data.thresholdDays.join(', '), enabled: r.data.enabled }))
      .catch((e) => toast('error', errorMessage(e)));
  }, [reset, toast]);

  const onSubmit = async (f: Form) => {
    try {
      const r = await api.put<NotificationSettings>('/notifications/settings', { recipientEmails: parseEmails(f.recipients), thresholdDays: parseThresholds(f.thresholds), enabled: f.enabled });
      reset({ recipients: r.data.recipientEmails.join(', '), thresholds: r.data.thresholdDays.join(', '), enabled: r.data.enabled });
      toast('success', 'Ustawienia powiadomień zostały zapisane');
    } catch (e) {
      toast('error', errorMessage(e));
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4 rounded-xl bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold">Powiadomienia e-mail</h2>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" {...register('enabled')} /> Wysyłaj powiadomienia o wygasających umowach</label>
      <div>
        <label htmlFor="recipients" className="mb-1 block text-sm font-medium">Adresy e-mail powiadomień</label>
        <textarea id="recipients" rows={2} placeholder="Puste = Twój adres logowania. Rozdziel przecinkami." className={input} {...register('recipients', { validate: (v) => parseEmails(v).every((e) => EMAIL_RE.test(e)) || 'Jeden z adresów jest nieprawidłowy' })} />
        {errors.recipients && <p role="alert" className="mt-1 text-sm text-red-600">{errors.recipients.message}</p>}
      </div>
      <div>
        <label htmlFor="thresholds" className="mb-1 block text-sm font-medium">Progi alertów (dni przed wygaśnięciem)</label>
        <input id="thresholds" className={input} placeholder="30, 14, 7" {...register('thresholds', { validate: (v) => !!parseThresholds(v) || 'Podaj liczby całkowite 0–365 oddzielone przecinkami' })} />
        {errors.thresholds && <p role="alert" className="mt-1 text-sm text-red-600">{errors.thresholds.message}</p>}
      </div>
      <button disabled={isSubmitting} className="rounded-md bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-700 disabled:opacity-60">Zapisz ustawienia</button>
    </form>
  );
}

function CreateUserForm() {
  const toast = useToast();
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<UserForm>({ defaultValues: { role: 'user' } });
  const onSubmit = async (f: UserForm) => {
    try {
      await api.post('/users', f);
      toast('success', `Dodano użytkownika ${f.email}`);
      reset({ email: '', password: '', role: 'user' });
    } catch (e) {
      toast('error', errorMessage(e));
    }
  };
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4 rounded-xl bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold">Nowy użytkownik (administrator)</h2>
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="u-email" className="mb-1 block text-sm font-medium">E-mail</label>
          <input id="u-email" type="email" className={input} {...register('email', { required: 'Podaj adres e-mail', pattern: { value: EMAIL_RE, message: 'Nieprawidłowy adres e-mail' } })} />
          {errors.email && <p role="alert" className="mt-1 text-sm text-red-600">{errors.email.message}</p>}
        </div>
        <div>
          <label htmlFor="u-password" className="mb-1 block text-sm font-medium">Hasło (min. 10 znaków)</label>
          <input id="u-password" type="password" autoComplete="new-password" className={input} {...register('password', { required: 'Podaj hasło', minLength: { value: 10, message: 'Co najmniej 10 znaków' } })} />
          {errors.password && <p role="alert" className="mt-1 text-sm text-red-600">{errors.password.message}</p>}
        </div>
        <div>
          <label htmlFor="u-role" className="mb-1 block text-sm font-medium">Rola</label>
          <select id="u-role" className={input} {...register('role')}>
            <option value="user">Użytkownik</option>
            <option value="admin">Administrator</option>
          </select>
        </div>
      </div>
      <button disabled={isSubmitting} className="rounded-md bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-700 disabled:opacity-60">Dodaj użytkownika</button>
    </form>
  );
}

export function SettingsPage() {
  const { user } = useAuth();
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold">Ustawienia</h1>
      {ready && <NotificationForm />}
      {user?.role === 'admin' && <CreateUserForm />}
    </div>
  );
}
