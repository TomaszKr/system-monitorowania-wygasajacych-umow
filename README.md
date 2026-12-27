# System Monitorowania Wygasających Umów

Aplikacja webowa do pilnowania terminów ważności umów. Przechowuje rejestr umów, pokazuje na dashboardzie te, którym kończy się termin, i codziennie wysyła alerty e-mail przy progach 30, 14 i 7 dni (progi są konfigurowalne).

## Funkcje

- Rejestr umów (tytuł, kontrahent, opis, daty, osoba odpowiedzialna): dodawanie, edycja, usuwanie, wyszukiwanie i filtrowanie.
- Statusy według liczby dni do końca: aktywna (ponad 30), ostrzeżenie (do 30), krytyczna (do 7), po terminie.
- Powiadomienia e-mail z konfigurowalnymi progami i listą odbiorców, bez duplikatów.
- Konta z rolami `admin` i `user`; użytkownik widzi własne umowy, administrator wszystkie.
- Logowanie dwuetapowe: Google Authenticator (lub inna aplikacja TOTP) albo kod e-mail, wymuszane osobno dla każdego konta przez administratora (szczegóły: [Logowanie dwuetapowe](#logowanie-dwuetapowe)).
- Sesja w ciasteczku HttpOnly: token JWT nie jest dostępny dla JavaScriptu ani zapisywany w `localStorage` (szczegóły: [Bezpieczeństwo sesji](#bezpieczeństwo-sesji)).
- Automatyczne wylogowanie po 15 minutach bezczynności: licznik obok e-maila w nagłówku, przycisk „Odśwież sesję”, każda akcja w systemie liczy czas od nowa.
- Interfejs mobile-first (na telefonie dolny pasek nawigacji i karty zamiast tabeli), motyw jasny, ciemny lub systemowy, sprawdzany pod kątem WCAG 2.2 AA ([docs/accessibility.md](docs/accessibility.md)).

## Wymagania

Docker z Docker Compose v2. Node.js i PostgreSQL nie muszą być zainstalowane na komputerze. Wszystkie polecenia uruchamia się w katalogu głównym repozytorium.

## Szybki start

```bash
cp .env.example .env
# w .env ustaw DB_PASSWORD i JWT_SECRET (losowe, długie), np. z: openssl rand -hex 32
# UID i GID ustaw na wyniki poleceń: id -u, id -g
docker compose --profile dev up -d --build --wait
```

Dane bazy trafiają domyślnie do `./data/postgres`, co wymaga systemu plików z uprawnieniami Uniksa (np. ext4, xfs). Jeśli repozytorium leży na exFAT lub NTFS, przed startem ustaw w `.env` `PG_DATA_SOURCE=cm_pg_tmp` (szczegóły: [docs/deployment](docs/deployment/README.md#dane-trwałe)).

- Aplikacja: <http://127.0.0.1:8090>
- Podgląd wysłanych e-maili (Mailpit, profil `dev`): <http://127.0.0.1:8025>

Przy pierwszym wejściu formularz logowania proponuje utworzenie konta administratora. Rejestracja jest otwarta tylko dla pierwszego użytkownika (później `POST /api/auth/register` zwraca 403), a kolejne konta dodaje administrator w *Ustawienia → Zarządzaj użytkownikami*. Po pierwszym logowaniu system prosi o wybór metody logowania dwuetapowego. Zamiast tego można przed pierwszym startem ustawić w `.env` zmienne `ADMIN_EMAIL` i `ADMIN_PASSWORD`.

Zatrzymanie bez utraty danych: `docker compose --profile dev stop`.

## Konfiguracja

Zmienne w pliku `.env` (wzór z komentarzami: [.env.example](.env.example)):

| Zmienna | Znaczenie |
|---|---|
| `DB_PASSWORD`, `JWT_SECRET` | sekrety, wymagane |
| `DB_USER`, `DB_NAME` | użytkownik i nazwa bazy |
| `PG_DATA_SOURCE` | gdzie leżą dane bazy, patrz [docs/deployment](docs/deployment/README.md) |
| `UID`, `GID` | użytkownik, z którym działa baza i testy w przeglądarce |
| `HTTP_BIND`, `HTTP_PORT` | adres i port aplikacji (domyślnie `127.0.0.1:8090`) |
| `MAILPIT_UI_PORT` | port podglądu e-maili (domyślnie 8025) |
| `JWT_EXPIRES_IN` | ważność tokenu sesji, czyli limit bezczynności i start licznika w nagłówku (domyślnie `15m`); każda akcja (żądanie API) liczy go od nowa |
| `SESSION_MAX_AGE` | twardy limit sesji od zalogowania, którego odnawianie nie przekroczy (domyślnie `7d`; format `3600`, `30m`, `12h`, `7d`) |
| `COOKIE_SECURE` | `true` dodaje do ciasteczka sesji flagę `Secure` (tylko HTTPS); ustaw za reverse proxy z TLS, domyślnie `false` |
| `MFA_ENCRYPTION_KEY` | opcjonalny klucz szyfrujący sekrety Google Authenticator w bazie; pusty = wyprowadzany z `JWT_SECRET` (skutki zmiany: [docs/deployment](docs/deployment/README.md#logowanie-dwuetapowe)) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | opcjonalne konto administratora przy pierwszym starcie |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | serwer poczty; w `.env.example` lokalny Mailpit |
| `TZ`, `CRON_SCHEDULE` | strefa czasowa i harmonogram sprawdzania umów |

Mailpit działa tylko w profilach `dev` i `test`. Bez nich ustaw własny serwer SMTP.

## Architektura

| Usługa | Technologia | Rola |
|---|---|---|
| `nginx` | nginx-unprivileged 1.27 | jedyny punkt wejścia do aplikacji, nagłówki bezpieczeństwa, limity prób logowania i podawania kodów, `/api` → backend, `/` → frontend |
| `frontend` | React 19, TypeScript, Vite, Tailwind 4, React Router, Axios, React Hook Form | SPA: logowanie, dashboard, umowy, ustawienia, użytkownicy |
| `backend` | NestJS 11, TypeORM, Passport JWT, bcrypt, Nodemailer, `@nestjs/schedule` | API `/api/*`, sesja w ciasteczku HttpOnly, cron powiadomień |
| `db` | PostgreSQL 17 (alpine) | dane; niedostępna z zewnątrz |
| `db-init` | Alpine | jednorazowo przed startem bazy: sprawdza i przygotowuje katalog danych |
| `mailpit` (profile `dev`, `test`) | Mailpit 1.27 | lokalny odbiornik SMTP, wiadomości nie opuszczają komputera |
| `db-test`, `backend-test`, `frontend-test` (profil `test`) | Jest, Vitest | testy; backend używa tymczasowej bazy |
| `e2e` (profil `e2e`) | Playwright | testy w przeglądarce |

Migracje TypeORM uruchamiają się przy starcie backendu. Schemat bazy: [docs/erd.md](docs/erd.md).

### Struktura repozytorium

```
backend/    API (NestJS): src/ z modułami, test/ z testami integracyjnymi
frontend/   interfejs (React)
e2e/        testy przeglądarkowe (Playwright)
nginx/      konfiguracja reverse proxy
scripts/    dane demonstracyjne
docs/       schemat bazy i wdrożenie
```

## Powiadomienia

- Zadanie cron uruchamia się raz dziennie (`CRON_SCHEDULE`, domyślnie `0 8 * * *` w strefie `TZ`).
- Dla każdej umowy wybierany jest najpilniejszy osiągnięty próg (np. 5 dni do końca → alert „7 dni”), więc alert dojdzie nawet po dniu przestoju.
- Deduplikacja: tabela `notification_logs` ma unikalny klucz (umowa, data końca, próg). Ten sam alert nie wyjdzie dwa razy; nieudany jest ponawiany przy kolejnym przebiegu; zmiana daty końca uruchamia alerty od nowa.
- Odbiorcy: adresy z ustawień właściciela umowy (domyślnie jego e-mail) oraz e-mail osoby odpowiedzialnej za umowę.
- Ręczne uruchomienie (admin): `POST /api/notifications/run`.

## Logowanie dwuetapowe

- Każde konto ma wymóg logowania dwuetapowego, domyślnie włączony (także dla kont założonych przed tą funkcją). Użytkownik bez ustawionej metody po podaniu hasła widzi tylko ekran wyboru: **Google Authenticator** (kod QR lub klucz do przepisania) albo **kod e-mail**. Metoda zaczyna działać po wpisaniu pierwszego poprawnego kodu.
- Administrator włącza i wyłącza wymóg dla konta w *Ustawienia → Zarządzaj użytkownikami*. Zmiana działa od razu, także w otwartych sesjach. Wyłączenie wymogu nie usuwa metody już ustawionej: użytkownik może ją wtedy sam wyłączyć w *Ustawieniach*. Bez wymogu logowanie dwuetapowe jest dobrowolne.
- Wymóg egzekwuje serwer: do czasu wyboru metody API odpowiada 403 z kodem `MFA_SETUP_REQUIRED` (poza `auth/*`).
- Po ustawieniu metody użytkownik dostaje 10 jednorazowych kodów odzyskiwania na wypadek utraty telefonu lub poczty. Bez nich pomaga administrator przyciskiem „Zresetuj”; użytkownik wybiera wtedy metodę od nowa.
- Samo poprawne hasło nie daje sesji: przeglądarka dostaje ciasteczko `cm_mfa` (HttpOnly, 10 minut, tylko dla `/api/auth/2fa`), a `cm_session` dopiero po poprawnym kodzie. Włączenie, zmiana lub wyłączenie metody kończy pozostałe sesje tego konta, a reset przez administratora wszystkie.
- Kody działają raz. Kod e-mail jest ważny 10 minut, nowy wysyłany jest najwyżej raz na minutę. Po 5 błędnych próbach (kod lub hasło w ustawieniach 2FA) drugi etap jest zablokowany na 15 minut.
- Zmiana metody, jej wyłączenie i nowe kody odzyskiwania wymagają ponownego podania hasła. Zdarzenia trafiają do `audit_logs`.
- Klucze Google Authenticator są w bazie zaszyfrowane (AES-256-GCM), kody odzyskiwania i kody e-mail zapisane tylko jako skróty. Kod QR powstaje na serwerze aplikacji, bez usług zewnętrznych.

## Bezpieczeństwo sesji

- Po zalogowaniu, w tym po drugim etapie, jeśli jest ustawiony (lub po rejestracji pierwszego konta) backend ustawia ciasteczko `cm_session` z tokenem JWT: `HttpOnly`, `SameSite=Strict`, `Path=/api`, czas życia równy ważności tokenu (`JWT_EXPIRES_IN`), `Secure` przy `COOKIE_SECURE=true`.
- Odnawianie sesji (sliding session): każde żądanie API uwierzytelnione ciasteczkiem (czyli każda akcja w systemie: wejście na stronę, wyszukiwanie, zapis) dostaje w odpowiedzi nowe ciasteczko z tokenem ważnym znów `JWT_EXPIRES_IN` (domyślnie 15 min). Odnowienie jest ograniczone do jednego na 5 s (seria żądań po jednym kliknięciu używa tego samego tokenu). Token wydany przy dłuższym `JWT_EXPIRES_IN` (np. dawne `8h`) jest przy pierwszej akcji zastępowany krótszym.
- Licznik do wylogowania: każda odpowiedź uwierzytelniona ciasteczkiem niesie nagłówek `X-Session-Expires-In` (sekundy do końca sesji, względnie, więc zły zegar komputera nie przesuwa licznika). Frontend pokazuje odliczanie obok e-maila (na telefonie bez e-maila), w ostatniej minucie wyróżnione i raz ogłaszane czytnikom ekranu. Przycisk „Odśwież sesję” (`POST /api/auth/refresh`) zaczyna 15 minut od nowa. Ruch myszy ani pisanie bez żądania do serwera nie przedłużają sesji: o ważności decyduje serwer.
- Po upływie czasu aplikacja sama wylogowuje użytkownika i pokazuje na ekranie logowania „Sesja wygasła z powodu braku aktywności”. Wcześniej pyta serwer (`GET /api/auth/session`, które NIE odnawia sesji), bo sesję mogła przedłużyć inna karta; karty dzielą termin wygaśnięcia przez `localStorage` (sam termin, nie token). Wylogowanie w jednej karcie kończy sesję we wszystkich.
- Twardy limit: token zawiera czas logowania (`auth_time`), a odnowiony token nigdy nie sięga dalej niż `auth_time + SESSION_MAX_AGE` (domyślnie 7 dni). Potem trzeba zalogować się ponownie. Przy odnowieniu rola i e-mail są brane z bazy, więc zmiana roli trafia do nowego tokenu. Żądania z nagłówkiem `Authorization: Bearer` i wylogowanie nie odnawiają sesji.
- Token nie wraca w treści odpowiedzi i frontend go nie przechowuje. Skrypt wstrzyknięty na stronę (XSS) nie może go odczytać ani wynieść. Token pozostawiony w `localStorage` przez starszą wersję aplikacji jest usuwany przy starcie.
- Ochrona CSRF: `SameSite=Strict` oraz wymagany nagłówek `X-Requested-With: XMLHttpRequest` przy żądaniach `POST`, `PUT`, `PATCH` i `DELETE` uwierzytelnianych ciasteczkiem (bez niego 403). Frontend wysyła go zawsze; obca strona nie może go ustawić bez CORS, którego aplikacja nie włącza.
- Wylogowanie (`POST /api/auth/logout`) usuwa ciasteczko. Token jest bezstanowy, więc skopiowany wcześniej pozostaje ważny do wygaśnięcia.
- Po aktualizacji z wersji przechowującej token w `localStorage` każdy użytkownik musi zalogować się raz ponownie.

## API

Endpointy `health`, `auth/status`, `auth/register`, `auth/login`, `auth/logout`, `auth/2fa/verify` i `auth/2fa/resend` są publiczne; pozostałe wymagają sesji. Przeglądarka przesyła ją w ciasteczku `cm_session`. Klienci API (np. skrypty) mogą zamiast tego wysłać ten sam token w nagłówku `Authorization: Bearer <token>`, odczytany z nagłówka `Set-Cookie` odpowiedzi logowania. Żądania z nagłówkiem `Authorization` nie wymagają `X-Requested-With`. Konto używane przez skrypt musi mieć wyłączony wymóg logowania dwuetapowego i nieustawioną metodę, inaczej skrypt musi podawać kod.

```bash
curl -c sesja.txt -H 'Content-Type: application/json' -d '{"email":"...","password":"..."}' http://127.0.0.1:8090/api/auth/login
curl -b sesja.txt http://127.0.0.1:8090/api/contracts
# zmiany danych z ciasteczkiem wymagają nagłówka CSRF:
curl -b sesja.txt -X PUT -H 'X-Requested-With: XMLHttpRequest' -H 'Content-Type: application/json' -d '{"enabled":true}' http://127.0.0.1:8090/api/notifications/settings
```

| Endpoint | Opis |
|---|---|
| `GET /api/health` | stan aplikacji i bazy |
| `GET /api/auth/status` | czy otwarta jest rejestracja pierwszego konta |
| `POST /api/auth/register` | utworzenie pierwszego konta (też ustawia ciasteczko sesji) |
| `POST /api/auth/login` | logowanie: ustawia ciasteczko sesji i zwraca `{ user }`; przy ustawionym 2FA zwraca `{ mfa: { method, codeSent } }` i ciasteczko `cm_mfa` |
| `POST /api/auth/2fa/verify` | drugi etap: `{ code }` (kod lub kod odzyskiwania), ustawia ciasteczko sesji |
| `POST /api/auth/2fa/resend` | drugi etap: ponowna wysyłka kodu e-mail |
| `GET /api/auth/2fa` | metoda, wymóg i liczba pozostałych kodów odzyskiwania |
| `POST /api/auth/2fa/setup`, `POST /api/auth/2fa/enable` | wybór metody `{ method, password }` (hasło zbędne przy wymuszonej konfiguracji) i jej potwierdzenie `{ code }` |
| `POST /api/auth/2fa/disable`, `POST /api/auth/2fa/recovery-codes` | wyłączenie (gdy nie jest wymagane) i nowe kody odzyskiwania, oba z `{ password }` |
| `POST /api/auth/logout` | wylogowanie: usuwa ciasteczko sesji (204) |
| `GET /api/auth/me` | zalogowany użytkownik |
| `GET /api/auth/session` | `{ expiresIn }`: sekundy do wygaśnięcia sesji, bez jej odnawiania |
| `POST /api/auth/refresh` | „Odśwież sesję”: nowy token na pełne `JWT_EXPIRES_IN`, zwraca `{ expiresIn }` |
| `GET`, `POST /api/contracts` | lista (filtry `q`, `status` = `active`, `warning`, `critical` lub `expired`, `expiringInDays`) i dodawanie |
| `GET`, `PATCH`, `DELETE /api/contracts/:id` | szczegóły, edycja, usunięcie |
| `GET /api/contracts/stats` | liczniki na dashboard |
| `GET`, `PUT /api/notifications/settings` | ustawienia powiadomień |
| `POST /api/notifications/run`, `GET /api/notifications/logs` | (admin) ręczne sprawdzenie i historia alertów |
| `GET`, `POST /api/users` | (admin) użytkownicy; `POST` przyjmuje opcjonalne `mfaRequired` (domyślnie `true`) |
| `PATCH /api/users/:id/2fa` | (admin) `{ required }`: włącza lub wyłącza wymóg logowania dwuetapowego |
| `DELETE /api/users/:id/2fa` | (admin) reset metody innego użytkownika, np. po zgubieniu telefonu |

## Testy

```bash
docker compose --profile test run --rm --build backend-test    # Jest: jednostkowe i integracyjne (Supertest)
docker compose --profile test run --rm --build frontend-test   # Vitest (w tym kontrast kolorów obu motywów)
```

Testy integracyjne backendu używają tymczasowej bazy i Mailpit; sprawdzają kody odpowiedzi, atrybuty ciasteczka sesji, odnawianie sesji przy każdej akcji, nagłówek `X-Session-Expires-In`, `auth/session` bez odnawiania, `auth/refresh`, twardy limit sesji, ochronę CSRF, wylogowanie, izolację danych między użytkownikami i wysyłkę e-maila. Logowanie dwuetapowe ma osobny plik `backend/test/mfa.e2e-spec.ts` (m.in. próby obejścia, ponowne użycie kodu, blokada przy równoległych próbach), a algorytm TOTP jest sprawdzany wektorami z RFC 6238.

### Testy w przeglądarce i dane demo

Wymagają działającej aplikacji. `scripts/seed-demo.sh` tworzy konto testowe administratora (bez wymogu 2FA), konto zwykłego użytkownika z wymaganym logowaniem dwuetapowym i cztery umowy oznaczone `[DEMO]` (5, 20 i 60 dni do końca oraz jedna po terminie). Ponowne uruchomienie resetuje 2FA obu kont. Można go uruchamiać wielokrotnie.

```bash
bash scripts/seed-demo.sh
docker compose --profile e2e run --rm --build e2e   # 33 scenariusze (+ S4, S7, S8, patrz niżej), w tym logowanie dwuetapowe (M1–M5, wymaga profilu dev), sesja w ciasteczku, motywy i axe-core (WCAG 2.2 AA)
```

Scenariusze S4 (odnawianie aktywnej sesji i wygasanie bezczynnej), S7 (automatyczne wylogowanie przez licznik z komunikatem) i S8 (aktywność w innej karcie przedłuża sesję) są domyślnie pomijane, bo wymagają backendu z krótką sesją (30 s). Trwają ok. 2,5 minuty:

```bash
docker compose -f docker-compose.yml -f e2e/short-session.override.yml --profile e2e run --rm -e E2E_SESSION_SECONDS=30 e2e npx playwright test tests/session.spec.ts
docker compose up -d --wait   # przywraca backend z JWT_EXPIRES_IN z .env
```

Zrzuty ekranu trafiają do `./e2e/screenshots` (zmienisz to przez `E2E_SCREENSHOTS_DIR`). Dane logowania kont testowych to `DEMO_ADMIN_EMAIL` i `DEMO_USER_EMAIL` ze wspólnym hasłem `DEMO_ADMIN_PASSWORD`, domyślnie wartości z `.env.example`. Są publiczne, więc seeda nie uruchamiaj na instalacji z prawdziwymi danymi.

## Ograniczenia

- Osoba znająca samo hasło do konta, które nie ma jeszcze ustawionej metody, może ją ustawić pierwsza. Po wdrożeniu warto dopilnować, żeby wszyscy szybko wybrali metodę.
- Kod e-mail chroni słabiej niż aplikacja: kto ma dostęp do skrzynki, dostanie kod.
- Brak unieważniania tokenu po stronie serwera: wylogowanie usuwa tylko ciasteczko w przeglądarce, a skopiowany token działa do wygaśnięcia. Odnawianie sesji wydłuża ten czas (skradzione ciasteczko używane aktywnie działa do `SESSION_MAX_AGE`).
- Licznik bezczynności liczy tylko akcje docierające do serwera. Wypełnianie długiego formularza bez zapisu przez ponad 15 minut kończy się wylogowaniem i utratą wpisanych danych; przed upływem czasu warto użyć „Odśwież sesję”.
- Aplikacja serwuje HTTP; dostęp spoza komputera wymaga reverse proxy z TLS.
- Brak potoku CI.
- Brak automatycznych kopii zapasowych (ręczna: [docs/deployment](docs/deployment/README.md)).
