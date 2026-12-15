import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Navigate, useNavigate } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import type { User } from '../types';

interface Form { email: string; password: string }

export function LoginPage() {
  const { user, signIn } = useAuth();
  const nav = useNavigate();
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const [error, setError] = useState('');
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<Form>();

  useEffect(() => {
    api.get<{ registrationOpen: boolean }>('/auth/status').then((r) => setRegistrationOpen(r.data.registrationOpen)).catch(() => undefined);
  }, []);

  if (user) return <Navigate to="/dashboard" replace />;

  const onSubmit = async (data: Form) => {
    setError('');
    try {
      const r = await api.post<{ accessToken: string; user: User }>(registrationOpen ? '/auth/register' : '/auth/login', data);
      signIn(r.data.accessToken, r.data.user);
      nav('/dashboard');
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="w-full max-w-sm space-y-4 rounded-xl bg-white p-6 shadow">
        <h1 className="text-xl font-semibold">{registrationOpen ? 'Utwórz konto administratora' : 'Logowanie'}</h1>
        {registrationOpen && <p className="text-sm text-slate-600">To pierwsze uruchomienie. Konto utworzone teraz zostanie administratorem.</p>}
        <div>
          <label htmlFor="email" className="mb-1 block text-sm font-medium">E-mail</label>
          <input id="email" type="email" autoComplete="username" className="w-full rounded-md border border-slate-300 px-3 py-2" {...register('email', { required: 'Podaj adres e-mail', pattern: { value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, message: 'Nieprawidłowy adres e-mail' } })} />
          {errors.email && <p role="alert" className="mt-1 text-sm text-red-600">{errors.email.message}</p>}
        </div>
        <div>
          <label htmlFor="password" className="mb-1 block text-sm font-medium">Hasło</label>
          <input id="password" type="password" autoComplete={registrationOpen ? 'new-password' : 'current-password'} className="w-full rounded-md border border-slate-300 px-3 py-2" {...register('password', { required: 'Podaj hasło', minLength: registrationOpen ? { value: 10, message: 'Co najmniej 10 znaków' } : undefined })} />
          {errors.password && <p role="alert" className="mt-1 text-sm text-red-600">{errors.password.message}</p>}
        </div>
        {error && <p role="alert" className="rounded-md bg-red-50 p-2 text-sm text-red-700">{error}</p>}
        <button disabled={isSubmitting} className="w-full rounded-md bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-700 disabled:opacity-60">
          {registrationOpen ? 'Utwórz konto' : 'Zaloguj'}
        </button>
      </form>
    </div>
  );
}
