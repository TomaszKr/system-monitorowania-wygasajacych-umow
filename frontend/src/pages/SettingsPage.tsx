import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { EMAIL_RE, parseEmails, parseThresholds } from '../format';
import { useToast } from '../toast';
import type { NotificationSettings } from '../types';
import { btnPrimary, cardCls, errorCls, fieldA11y, inputCls, labelCls, useDocumentTitle } from '../ui';

interface Form { recipients: string; thresholds: string; enabled: boolean }
interface UserForm { email: string; password: string; role: 'user' | 'admin' }
const input = inputCls;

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
    <form onSubmit={handleSubmit(onSubmit)} noValidate className={`space-y-4 ${cardCls}`}>
      <h2 className="text-lg font-semibold">Powiadomienia e-mail</h2>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm sm:min-h-6"><input type="checkbox" className="size-5 shrink-0 accent-primary" {...register('enabled')} /> Wysyłaj powiadomienia o wygasających umowach</label>
      <div>
        <label htmlFor="recipients" className={labelCls}>Adresy e-mail powiadomień</label>
        <textarea id="recipients" {...fieldA11y('recipients', !!errors.recipients)} rows={2} placeholder="Puste = Twój adres logowania. Rozdziel przecinkami." className={input} {...register('recipients', { validate: (v) => parseEmails(v).every((e) => EMAIL_RE.test(e)) || 'Jeden z adresów jest nieprawidłowy' })} />
        {errors.recipients && <p id="recipients-err" role="alert" className={errorCls}>{errors.recipients.message}</p>}
      </div>
      <div>
        <label htmlFor="thresholds" className={labelCls}>Progi alertów (dni przed wygaśnięciem)</label>
        <input id="thresholds" {...fieldA11y('thresholds', !!errors.thresholds, true)} inputMode="numeric" className={input} placeholder="30, 14, 7" {...register('thresholds', { validate: (v) => !!parseThresholds(v) || 'Podaj liczby całkowite 0–365 oddzielone przecinkami' })} />
        {errors.thresholds && <p id="thresholds-err" role="alert" className={errorCls}>{errors.thresholds.message}</p>}
      </div>
      <button disabled={isSubmitting} className={`w-full sm:w-auto ${btnPrimary}`}>Zapisz ustawienia</button>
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
    <form onSubmit={handleSubmit(onSubmit)} noValidate className={`space-y-4 ${cardCls}`}>
      <h2 className="text-lg font-semibold">Nowy użytkownik (administrator)</h2>
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="u-email" className={labelCls}>E-mail</label>
          <input id="u-email" type="email" {...fieldA11y('u-email', !!errors.email, true)} className={input} {...register('email', { required: 'Podaj adres e-mail', pattern: { value: EMAIL_RE, message: 'Nieprawidłowy adres e-mail' } })} />
          {errors.email && <p id="u-email-err" role="alert" className={errorCls}>{errors.email.message}</p>}
        </div>
        <div>
          <label htmlFor="u-password" className={labelCls}>Hasło (min. 10 znaków)</label>
          <input id="u-password" type="password" {...fieldA11y('u-password', !!errors.password, true)} autoComplete="new-password" className={input} {...register('password', { required: 'Podaj hasło', minLength: { value: 10, message: 'Co najmniej 10 znaków' } })} />
          {errors.password && <p id="u-password-err" role="alert" className={errorCls}>{errors.password.message}</p>}
        </div>
        <div>
          <label htmlFor="u-role" className={labelCls}>Rola</label>
          <select id="u-role" className={input} {...register('role')}>
            <option value="user">Użytkownik</option>
            <option value="admin">Administrator</option>
          </select>
        </div>
      </div>
      <button disabled={isSubmitting} className={`w-full sm:w-auto ${btnPrimary}`}>Dodaj użytkownika</button>
    </form>
  );
}

export function SettingsPage() {
  const { user } = useAuth();
  useDocumentTitle('Ustawienia');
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
