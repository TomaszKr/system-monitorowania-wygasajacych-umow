import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { SecuritySection } from '../components/SecuritySection';
import { EMAIL_RE, parseEmails, parseThresholds } from '../format';
import { useToast } from '../toast';
import type { NotificationSettings } from '../types';
import { btnPrimary, btnSecondary, cardCls, errorCls, fieldA11y, inputCls, labelCls, useDocumentTitle } from '../ui';

interface Form { recipients: string; thresholds: string; enabled: boolean }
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

export function SettingsPage() {
  const { user } = useAuth();
  useDocumentTitle('Ustawienia');
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold">Ustawienia</h1>
      {ready && <NotificationForm />}
      <SecuritySection />
      {user?.role === 'admin' && (
        <section aria-labelledby="users-heading" className={`space-y-4 ${cardCls}`}>
          <h2 id="users-heading" className="text-lg font-semibold">Użytkownicy</h2>
          <p className="text-sm">Dodawanie kont i wymóg logowania dwuetapowego dla poszczególnych osób.</p>
          <Link to="/users" className={btnSecondary}>Zarządzaj użytkownikami</Link>
        </section>
      )}
    </div>
  );
}
