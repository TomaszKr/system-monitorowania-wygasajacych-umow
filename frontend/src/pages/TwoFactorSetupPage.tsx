import { useAuth } from '../auth';
import { MfaSetup } from '../components/MfaSetup';
import { SessionTimer } from '../components/SessionTimer';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { cardCls, useDocumentTitle } from '../ui';

/** Shown instead of the app until the user sets up the second factor their administrator requires. */
export function TwoFactorSetupPage() {
  const { user, signIn, signOut } = useAuth();
  useDocumentTitle('Ustaw logowanie dwuetapowe');
  if (!user) return null;
  return (
    <div className="flex min-h-dvh flex-col px-3 py-3 sm:px-4">
      <header className="flex items-center justify-between gap-2">
        <span className="truncate font-semibold">Monitor umów</span>
        <div className="flex items-center gap-1 sm:gap-2">
          <SessionTimer />
          <ThemeSwitcher />
          <button type="button" className="min-h-10 rounded-md border border-field px-2 text-sm text-fg hover:bg-surface-2 sm:px-3" onClick={() => signOut()}>
            Wyloguj
          </button>
        </div>
      </header>
      <main className="flex flex-1 items-start justify-center py-6 sm:items-center">
        <div className={`w-full max-w-md space-y-4 ${cardCls}`}>
          <h1 className="text-xl font-semibold">Ustaw logowanie dwuetapowe</h1>
          <p className="text-sm text-muted">Administrator wymaga dodatkowego potwierdzenia przy logowaniu na konto <span className="break-all">{user.email}</span>. Wybierz metodę, aby przejść do aplikacji.</p>
          <MfaSetup email={user.email} current={null} askPassword={false} onDone={signIn} />
        </div>
      </main>
    </div>
  );
}
