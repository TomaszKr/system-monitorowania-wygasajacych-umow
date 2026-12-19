import axios, { AxiosError } from 'axios';

/* The session JWT lives in an HttpOnly cookie (`cm_session`, Path=/api) set by the backend:
   JS never reads or stores it, the browser sends it automatically (same origin).
   X-Requested-With is required by the backend for cookie-authenticated state changes (CSRF). */
export const api = axios.create({
  baseURL: '/api',
  timeout: 15000,
  headers: { 'X-Requested-With': 'XMLHttpRequest' },
});

/** Older versions kept the JWT in localStorage; drop any leftover copy. */
export function removeLegacyToken() {
  try {
    localStorage.removeItem('cm_token');
  } catch {
    /* storage unavailable: nothing to clean */
  }
}

// An expired/invalid token on a private call sends the user back to the login screen.
api.interceptors.response.use(
  (r) => r,
  (error: AxiosError) => {
    const url = error.config?.url ?? '';
    if (error.response?.status === 401 && !url.startsWith('/auth/')) {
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
