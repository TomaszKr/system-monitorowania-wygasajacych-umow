import { useEffect, useRef, useState } from 'react';
import { useToast } from '../toast';
import { btnPrimary, btnSecondary } from '../ui';

/** Shows new recovery codes. The server keeps only their hashes, so this is the only chance to save them. */
export function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const toast = useToast();
  const [saved, setSaved] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      toast('success', 'Skopiowano kody');
    } catch {
      toast('error', 'Przeglądarka nie pozwoliła skopiować kodów. Pobierz plik albo przepisz je ręcznie.');
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([`Monitor umów: kody odzyskiwania\n\n${codes.join('\n')}\n`], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'monitor-umow-kody-odzyskiwania.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="space-y-4">
      <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold outline-none">Zapisz kody odzyskiwania</h2>
      <p className="text-sm text-muted">
        Gdy stracisz telefon lub dostęp do poczty, zalogujesz się jednym z tych kodów. Każdy działa tylko raz. Nie pokażemy ich ponownie.
      </p>
      <ul data-testid="recovery-codes" className="grid gap-2 rounded-md bg-surface-2 p-3 font-mono text-sm sm:grid-cols-2">
        {codes.map((c) => <li key={c}>{c}</li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={copy} className={btnSecondary}>Kopiuj</button>
        <button type="button" onClick={download} className={btnSecondary}>Pobierz plik</button>
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm sm:min-h-6">
        <input type="checkbox" className="size-5 shrink-0 accent-primary" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        Mam zapisane kody w bezpiecznym miejscu
      </label>
      <button type="button" disabled={!saved} onClick={onDone} className={`w-full sm:w-auto ${btnPrimary}`}>Gotowe</button>
    </section>
  );
}
