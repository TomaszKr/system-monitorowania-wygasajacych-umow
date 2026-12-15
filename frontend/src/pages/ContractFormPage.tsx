import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { EMAIL_RE, todayLocalIso } from '../format';
import { useToast } from '../toast';
import type { Contract } from '../types';

interface Form {
  title: string;
  counterparty: string;
  description: string;
  startDate: string;
  endDate: string;
  responsiblePerson: string;
  responsibleEmail: string;
}

const input = 'w-full rounded-md border border-slate-300 px-3 py-2';

export function ContractFormPage() {
  const { id } = useParams();
  const editing = !!id;
  const nav = useNavigate();
  const toast = useToast();
  const [original, setOriginal] = useState<string | null>(null);
  const [serverError, setServerError] = useState('');
  const { register, handleSubmit, reset, getValues, formState: { errors, isSubmitting } } = useForm<Form>();

  useEffect(() => {
    if (!id) return;
    api.get<Contract>(`/contracts/${id}`)
      .then((r) => {
        const c = r.data;
        setOriginal(c.endDate);
        reset({ title: c.title, counterparty: c.counterparty, description: c.description ?? '', startDate: c.startDate ?? '', endDate: c.endDate, responsiblePerson: c.responsiblePerson, responsibleEmail: c.responsibleEmail ?? '' });
      })
      .catch((e) => { toast('error', errorMessage(e)); nav('/contracts'); });
  }, [id, reset, nav, toast]);

  const onSubmit = async (f: Form) => {
    setServerError('');
    const body = { ...f, description: f.description || null, startDate: f.startDate || null, responsibleEmail: f.responsibleEmail || null };
    try {
      if (editing) await api.patch(`/contracts/${id}`, body);
      else await api.post('/contracts', body);
      toast('success', editing ? 'Zapisano zmiany' : 'Dodano umowę');
      nav('/contracts');
    } catch (e) {
      setServerError(errorMessage(e));
    }
  };

  const field = (name: keyof Form, label: string, node: React.ReactNode) => (
    <div>
      <label htmlFor={name} className="mb-1 block text-sm font-medium">{label}</label>
      {node}
      {errors[name] && <p role="alert" className="mt-1 text-sm text-red-600">{errors[name]?.message}</p>}
    </div>
  );

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-2xl font-semibold">{editing ? 'Edycja umowy' : 'Nowa umowa'}</h1>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4 rounded-xl bg-white p-6 shadow-sm">
        {field('title', 'Nazwa umowy *', <input id="title" className={input} {...register('title', { required: 'Podaj nazwę umowy', maxLength: { value: 200, message: 'Maksymalnie 200 znaków' } })} />)}
        {field('counterparty', 'Kontrahent *', <input id="counterparty" className={input} {...register('counterparty', { required: 'Podaj kontrahenta', maxLength: { value: 200, message: 'Maksymalnie 200 znaków' } })} />)}
        <div className="grid gap-4 sm:grid-cols-2">
          {field('startDate', 'Data rozpoczęcia', <input id="startDate" type="date" className={input} {...register('startDate', { validate: (v) => !v || !getValues('endDate') || v <= getValues('endDate') || 'Data rozpoczęcia nie może być późniejsza niż data wygaśnięcia' })} />)}
          {field('endDate', 'Data wygaśnięcia *', <input id="endDate" type="date" className={input} {...register('endDate', {
            required: 'Wybierz datę wygaśnięcia',
            validate: (v) => (editing && v === original) || v > todayLocalIso() || 'Data wygaśnięcia musi być w przyszłości',
          })} />)}
        </div>
        {field('responsiblePerson', 'Osoba odpowiedzialna *', <input id="responsiblePerson" className={input} {...register('responsiblePerson', { required: 'Podaj osobę odpowiedzialną', maxLength: { value: 200, message: 'Maksymalnie 200 znaków' } })} />)}
        {field('responsibleEmail', 'E-mail osoby odpowiedzialnej (dostanie alerty)', <input id="responsibleEmail" type="email" className={input} {...register('responsibleEmail', { pattern: { value: EMAIL_RE, message: 'Nieprawidłowy adres e-mail' } })} />)}
        {field('description', 'Opis', <textarea id="description" rows={3} className={input} {...register('description', { maxLength: { value: 5000, message: 'Maksymalnie 5000 znaków' } })} />)}
        {serverError && <p role="alert" className="rounded-md bg-red-50 p-2 text-sm text-red-700">{serverError}</p>}
        <div className="flex gap-3">
          <button disabled={isSubmitting} className="rounded-md bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-700 disabled:opacity-60">Zapisz</button>
          <Link to="/contracts" className="rounded-md border border-slate-300 px-4 py-2 hover:bg-slate-100">Anuluj</Link>
        </div>
      </form>
    </div>
  );
}
