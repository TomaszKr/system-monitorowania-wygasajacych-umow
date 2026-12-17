import { useEffect } from 'react';

/* Shared class names (mobile-first: 44 px touch targets and 16 px inputs on phones, which also
   prevents iOS auto-zoom; denser from the `sm` breakpoint). Colours come from tokens in index.css. */
export const inputCls = 'w-full rounded-md border border-field bg-surface px-3 py-2.5 text-base text-fg sm:py-2 sm:text-sm';
export const btnPrimary =
  'inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 py-2 font-medium text-on-primary hover:bg-primary-hover disabled:opacity-60 sm:min-h-10';
export const btnSecondary =
  'inline-flex min-h-11 items-center justify-center rounded-md border border-field bg-surface px-4 py-2 text-fg hover:bg-surface-2 sm:min-h-10';
export const cardCls = 'rounded-xl bg-surface p-4 shadow-sm ring-1 ring-border sm:p-6';
export const labelCls = 'mb-1 block text-sm font-medium';
export const errorCls = 'mt-1 text-sm text-danger';
export const alertCls = 'rounded-md bg-danger-bg p-3 text-sm text-danger';
/** Inline text action (Edytuj/Usuń): 44 px tall in phone cards, >= 24 px in the desktop table (WCAG 2.5.8). */
export const actionCls = 'inline-flex min-h-11 items-center px-1 underline underline-offset-2 md:min-h-6';

/** Links an input to its error message for assistive tech (WCAG 1.3.1 / 3.3.1). Error <p> must have id `${id}-err`. */
export function fieldA11y(id: string, hasError: boolean, required = false) {
  return {
    'aria-invalid': hasError || undefined,
    'aria-describedby': hasError ? `${id}-err` : undefined,
    'aria-required': required || undefined,
  };
}

const APP = 'Monitor umów';

/** Unique page title per route (WCAG 2.4.2). */
export function useDocumentTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} · ${APP}` : APP;
  }, [title]);
}
