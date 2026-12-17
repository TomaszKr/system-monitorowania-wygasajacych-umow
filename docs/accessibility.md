# UI: mobile-first, motywy, dostępność (WCAG 2.2 AA)

## Mobile-first

- Style bazowe są dla telefonu; od `sm` (640 px) i `md` (768 px) układ się zagęszcza.
- Telefon: nawigacja jako dolny pasek (`fixed`, cele 56 px, `safe-area-inset-bottom`); od `md` ta sama `<nav>` jest w nagłówku.
- Telefon: umowy jako karty, od `md` tabela. Przyciski formularzy na pełną szerokość, pola 16 px (bez auto-zoomu iOS), cele dotykowe ≥ 44 px.
- `scroll-padding-bottom` na telefonie, żeby fokus nie chował się pod dolnym paskiem (2.4.11).

## Motyw jasny / ciemny / systemowy

- Przełącznik „Motyw” (grupa radio: Jasny, Ciemny, Systemowy) w nagłówku i na ekranie logowania. Obsługa strzałkami.
- Wybór zapisywany w `localStorage` pod kluczem `theme` (`light`/`dark`); brak klucza = systemowy (`prefers-color-scheme`, zmiany na żywo).
- `public/theme-init.js` ustawia klasę `dark` na `<html>` przed pierwszym renderem (bez mignięcia). Jest plikiem zewnętrznym, bo CSP w nginx blokuje skrypty inline.
- Kolory są tokenami w `frontend/src/index.css` (`@theme` + nadpisania w `.dark`), komponenty używają klas `bg-surface`, `text-muted`, `border-field` itd. Nowe kolory dodawaj jako tokeny w obu motywach.

## Weryfikacja WCAG 2.2 AA

| Co | Jak | Gdzie |
|---|---|---|
| Kontrast tekstu ≥ 4,5:1, obramowań pól i fokusu ≥ 3:1 (1.4.3, 1.4.11), oba motywy | test jednostkowy liczący kontrast wszystkich par tokenów | `frontend/src/contrast.test.ts` |
| Reguły axe-core dla tagów `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa` | Playwright + `@axe-core/playwright`: logowanie, dashboard, umowy, formularz z błędami, ustawienia; motyw jasny i ciemny; 390 px i 1280 px. Test wymaga, by axe faktycznie ocenił kontrast (nie tylko „incomplete”) | `e2e/tests/ui.spec.ts` (raport: `axe-report.json` obok zrzutów) |
| Reflow 320 px (1.4.10) | brak poziomego przewijania na wszystkich ekranach | `ui.spec.ts`, test 15 |
| Odstępy tekstu (1.4.12), 640 px (= 200% z 1280) | wstrzyknięte odstępy WCAG przy 390, 640 i 1280 px: brak poziomego przewijania i uciętych przycisków/etykiet/odznak | `ui.spec.ts`, test 19 |
| Błędy powiązane z polami (1.3.1, 3.3.1) | `aria-invalid`, `aria-describedby` → komunikat, `aria-required` przy polach z „*” | `ui.ts` (`fieldA11y`), asercja w `visitAll` |
| Rozmiar celów (2.5.8) | nawigacja, akcje w kartach ≥ 44 px, przełącznik motywu ≥ 40 px | `ui.spec.ts`, test 16 |
| Pomijanie bloków, tytuły stron, widoczny fokus (2.4.1, 2.4.2, 2.4.7) | link „Przejdź do treści”, unikalny `<title>` na trasę, obrys 3 px (też na przełączniku motywu, w obu motywach) | `ui.spec.ts`, testy 17–18 |
| Motyw: systemowy, nadpisanie, trwałość, klawiatura | `ui.spec.ts`, testy 9–12 | |

Czego automaty nie sprawdzają (do testu ręcznego): czytnik ekranu (NVDA/VoiceOver/Orca), powiększenie 200% w prawdziwej przeglądarce (automat sprawdza jego odpowiednik: szerokość 640 px), zrozumiałość komunikatów. Wynik axe bez naruszeń nie oznacza pełnej zgodności z WCAG.
