import axios, { AxiosError } from 'axios';
import { SESSION_EXPIRES_HEADER, deadlineFromHeader, setSessionDeadline } from './session';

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

// Every authenticated response tells how long the session has left (any API call renews it on the server);
// an expired/invalid token on a private call sends the user back to the login screen.
api.interceptors.response.use(
  (r) => {
    const deadline = deadlineFromHeader(r.headers?.[SESSION_EXPIRES_HEADER], Date.now());
    if (deadline !== null) setSessionDeadline(deadline);
    return r;
  },
  (error: AxiosError) => {
    const url = error.config?.url ?? '';
    if (error.response?.status === 401 && !url.startsWith('/auth/')) {
      // The session ran out while the app was not counting (e.g. the computer slept): say so on the login screen.
      if (location.pathname !== '/login') location.assign('/login?session=expired');
    }
    // The administrator turned the 2FA requirement on while the app was open: reload into the setup screen.
    if (error.response?.status === 403 && (error.response.data as { code?: string } | undefined)?.code === 'MFA_SETUP_REQUIRED') location.reload();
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
