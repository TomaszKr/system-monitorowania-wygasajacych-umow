export type Status = 'expired' | 'critical' | 'warning' | 'active';

export interface Contract {
  id: string;
  title: string;
  counterparty: string;
  description: string | null;
  startDate: string | null;
  endDate: string;
  responsiblePerson: string;
  responsibleEmail: string | null;
  daysLeft: number;
  status: Status;
}

export interface Stats {
  total: number;
  expired: number;
  critical: number;
  warning: number;
  active: number;
}

export interface User {
  id: string;
  email: string;
  role: 'admin' | 'user';
}

export interface NotificationSettings {
  recipientEmails: string[];
  thresholdDays: number[];
  enabled: boolean;
}
