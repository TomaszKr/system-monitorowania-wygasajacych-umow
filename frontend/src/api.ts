import axios, { AxiosError } from 'axios';

const TOKEN_KEY = 'cm_token';

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

export const api = axios.create({ baseURL: '/api', timeout: 15000 });

// Attach the JWT to every request.
api.interceptors.request.use((config) => {
  const token = tokenStore.get();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// An expired/invalid token on a private call sends the user back to the login screen.
api.interceptors.response.use(
  (r) => r,
  (error: AxiosError) => {
    const url = error.config?.url ?? '';
    if (error.response?.status === 401 && !url.startsWith('/auth/')) {
      tokenStore.clear();
      if (location.pathname !== '/login') location.assign('/login');
    }
    return Promise.reject(error);
  },
);

/** Human readable message from a Nest error body. */
export function errorMessage(err: unknown): string {
  const data = (err as AxiosError<{ message?: string | string[] }>)?.response?.data;
  if (data?.message) return Array.isArray(data.message) ? data.message.join('; ') : data.message;
  if ((err as AxiosError)?.code === 'ECONNABORTED') return 'Przekroczono czas oczekiwania na serwer';
  return 'Wystąpił błąd. Spróbuj ponownie.';
}
