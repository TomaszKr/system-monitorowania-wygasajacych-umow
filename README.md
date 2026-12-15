# System Monitorowania Wygasających Umów

Aplikacja webowa do pilnowania terminów ważności umów. Codziennie sprawdza daty wygaśnięcia i wysyła alerty e-mail przy progach 30, 14 i 7 dni (progi są konfigurowalne).

## Architektura

| Usługa | Technologia | Rola |
|---|---|---|
| `nginx` | nginx-unprivileged 1.27 | jedyny publiczny punkt wejścia (`127.0.0.1:${HTTP_PORT:-8090}`), nagłówki bezpieczeństwa, limit prób logowania, `/api` → backend, `/` → frontend |
| `frontend` | React 19, TypeScript, Vite, Tailwind 4, React Router, Axios, React Hook Form | SPA: logowanie, dashboard, umowy, ustawienia |
| `backend` | NestJS 11, TypeORM, Passport JWT, bcrypt, Nodemailer, `@nestjs/schedule` | API `/api/*`, cron powiadomień |
| `db` | PostgreSQL 17 (alpine) | dane; nieudostępniona na zewnątrz |
| `mailpit` (profil `dev`/`test`) | Mailpit 1.27 | lokalny odbiornik SMTP, żadna wiadomość nie opuszcza komputera |

Schemat bazy: [docs/erd.md](docs/erd.md). Migracje TypeORM uruchamiają się przy starcie backendu.

## Uruchomienie

```bash
cp .env.example .env          # uzupełnij DB_PASSWORD i JWT_SECRET (losowe, długie)
docker compose up -d --build  # z COMPOSE_PROFILES=dev dodatkowo startuje Mailpit
```

Aplikacja: <http://127.0.0.1:8090>. Podgląd e-maili (profil `dev`): <http://127.0.0.1:8025> (port zmienia `MAILPIT_UI_PORT`).

Przy pierwszym wejściu formularz logowania proponuje utworzenie konta administratora (rejestracja otwarta tylko dla pierwszego użytkownika). Alternatywnie ustaw `ADMIN_EMAIL` i `ADMIN_PASSWORD` w `.env`. Kolejnych użytkowników dodaje administrator w *Ustawieniach*.

> Uwaga: nie ma otwartej rejestracji po utworzeniu pierwszego konta (`POST /api/auth/register` zwraca 403).

### Dane trwałe

Postgres zapisuje dane w lokalizacji z `PG_DATA_SOURCE` (domyślnie `../../data/vol/contract-monitor/postgres`, czyli katalog `data/` w `app_factory`). Kontener `db-init` odmawia startu, jeśli lokalizacja nie obsługuje uprawnień Uniksa (np. exFAT, NTFS), zamiast zapisywać dane w złym miejscu. Szczegóły i sposób montowania obrazu ext4: `app_factory/docs/deployment/volumes.md`.

## Powiadomienia

- Zadanie cron uruchamia się raz dziennie (`CRON_SCHEDULE`, domyślnie `0 8 * * *` w strefie `TZ`).
- Dla każdej umowy wybierany jest najpilniejszy osiągnięty próg (np. 5 dni do końca → alert „7 dni”), więc alert dojdzie nawet po dniu przestoju.
- Deduplikacja: tabela `notification_logs` ma unikalny klucz (umowa, data końca, próg). Ten sam alert nie wyjdzie dwa razy; nieudany jest ponawiany przy kolejnym przebiegu; zmiana daty końca uruchamia alerty od nowa.
- Odbiorcy: adresy z ustawień użytkownika (domyślnie jego e-mail) oraz e-mail osoby odpowiedzialnej za umowę.
- Ręczne uruchomienie (admin): `POST /api/notifications/run`.

## API (skrót)

`POST /api/auth/login`, `GET /api/auth/me`, `GET|POST /api/contracts`, `GET|PATCH|DELETE /api/contracts/:id`, `GET /api/contracts/stats`, `GET|PUT /api/notifications/settings`, `POST /api/notifications/run` (admin), `GET /api/notifications/logs` (admin), `GET|POST /api/users` (admin), `GET /api/health`. Filtry listy: `q`, `status` (`active|warning|critical|expired`), `expiringInDays`.

## Testy

```bash
docker compose --profile test run --rm backend-test    # Jest: jednostkowe + e2e (Supertest) na tymczasowej bazie i Mailpit
docker compose --profile test run --rm frontend-test   # Vitest
```

Testy e2e obejmują kody 200/201/204/400/401/403/404, izolację danych między użytkownikami oraz realną wysyłkę e-maila (weryfikowaną w API Mailpit).

### E2E w przeglądarce (Playwright) i dane demo

```bash
bash scripts/seed-demo.sh                 # idempotentnie: konto testowe (admin) + 4 umowy [DEMO] (5, 20, 60 dni, po terminie)
docker compose --profile e2e run --rm --build e2e   # 8 scenariuszy; zrzuty PNG w ${E2E_SCREENSHOTS_DIR:-./e2e/screenshots}
```

Dane konta testowego (`DEMO_ADMIN_EMAIL`, `DEMO_ADMIN_PASSWORD`) to wartości przykładowe z `.env.example`. Aby wystawić aplikację w sieci lokalnej (np. test z telefonu), ustaw `HTTP_BIND=0.0.0.0` w `.env` (domyślnie `127.0.0.1`) – tylko z danymi demo.

## Ograniczenia znane na dziś

- Token JWT jest przechowywany w `localStorage` (ograniczone CSP z nginx); rozważyć ciasteczko `HttpOnly`.
- Brak odświeżania tokenu (ważność `JWT_EXPIRES_IN`, domyślnie 8 h).
- Brak testów przeglądarkowych E2E interfejsu (poza ręcznym sprawdzeniem renderowania).
- Brak potoku CI (`.github/workflows` nie został dodany).
