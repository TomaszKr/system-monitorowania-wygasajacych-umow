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
  mfaMethod: MfaMethod | null;
  mfaRequired: boolean;
  /** Required by the administrator but not set up yet: the server refuses everything else. */
  mfaSetupRequired: boolean;
}

/** Second login factor: authenticator app or a code sent by e-mail. */
export type MfaMethod = 'totp' | 'email';
export const MFA_LABEL: Record<MfaMethod, string> = { totp: 'Google Authenticator', email: 'kod e-mail' };

/** Row of the administrator's user list. */
export type AdminUser = Omit<User, 'mfaSetupRequired'>;

export interface MfaStatus {
  method: MfaMethod | null;
  required: boolean;
  recoveryCodesLeft: number;
}

export type MfaSetupStart = { method: 'totp'; secret: string; otpauthUrl: string; qrDataUrl: string } | { method: 'email'; codeSent: boolean };

/** Login answer: a user (signed in) or a request for the second factor. */
export type LoginResult = { user: User; mfa?: undefined } | { mfa: { method: MfaMethod; codeSent?: boolean } };

export interface NotificationSettings {
  recipientEmails: string[];
  thresholdDays: number[];
  enabled: boolean;
}
