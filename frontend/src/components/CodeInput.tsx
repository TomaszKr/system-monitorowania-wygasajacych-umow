import { errorCls, fieldA11y, inputCls, labelCls } from '../ui';

interface Props {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  /** Recovery codes contain letters; one-time codes get the numeric keypad and autofill. */
  recovery?: boolean;
  /** Only where the field is the single thing to do on a freshly opened screen. */
  autoFocus?: boolean;
}

export function CodeInput({ id, label, value, onChange, error, recovery, autoFocus }: Props) {
  return (
    <div>
      <label htmlFor={id} className={labelCls}>{label}</label>
      <input
        id={id}
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        inputMode={recovery ? 'text' : 'numeric'}
        autoComplete={recovery ? 'off' : 'one-time-code'}
        autoCapitalize={recovery ? 'characters' : undefined}
        spellCheck={false}
        maxLength={recovery ? 32 : 9}
        placeholder={recovery ? 'XXXX-XXXX-XXXX-XXXX' : '123456'}
        {...fieldA11y(id, !!error, true)}
        className={`${inputCls} font-mono tracking-widest`}
      />
      {error && <p id={`${id}-err`} role="alert" className={errorCls}>{error}</p>}
    </div>
  );
}
