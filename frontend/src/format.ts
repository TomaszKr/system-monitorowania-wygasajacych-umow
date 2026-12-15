import type { Status } from './types';

export const STATUS_LABEL: Record<Status, string> = {
  expired: 'Wygasła',
  critical: 'Krytyczna (≤ 7 dni)',
  warning: 'Uwaga (≤ 30 dni)',
  active: 'Aktywna',
};

export const STATUS_CLASS: Record<Status, string> = {
  expired: 'bg-slate-200 text-slate-800 ring-slate-300',
  critical: 'bg-red-100 text-red-800 ring-red-300',
  warning: 'bg-amber-100 text-amber-900 ring-amber-300',
  active: 'bg-emerald-100 text-emerald-800 ring-emerald-300',
};

export function daysLabel(days: number): string {
  if (days < 0) return `${-days} ${-days === 1 ? 'dzień' : 'dni'} temu`;
  if (days === 0) return 'dzisiaj';
  if (days === 1) return 'jutro';
  return `za ${days} dni`;
}

/** Parses "30, 14; 7" into unique numbers sorted descending. Returns null when invalid. */
export function parseThresholds(input: string): number[] | null {
  const parts = input.split(/[\s,;]+/).filter(Boolean);
  if (!parts.length) return null;
  const nums = parts.map(Number);
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 365)) return null;
  return [...new Set(nums)].sort((a, b) => b - a);
}

export function parseEmails(input: string): string[] {
  return [...new Set(input.split(/[\s,;]+/).filter(Boolean).map((e) => e.toLowerCase()))];
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function todayLocalIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
