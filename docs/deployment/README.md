# Wdrożenie

Uruchomienie opisuje [README](../../README.md#szybki-start).

## Porty

| Port na hoście | Usługa | Uwagi |
|---|---|---|
| `${HTTP_BIND:-127.0.0.1}:${HTTP_PORT:-8090}` | `nginx` | aplikacja i API |
| `127.0.0.1:${MAILPIT_UI_PORT:-8025}` | `mailpit` | tylko profile `dev` i `test` |

Pozostałe usługi są dostępne wyłącznie w sieci Compose.

## HTTPS i ciasteczko sesji

Sesja to ciasteczko `cm_session` (HttpOnly, SameSite=Strict, Path=/api). Gdy aplikacja jest wystawiona przez reverse proxy z TLS, ustaw w `.env` `COOKIE_SECURE=true` i odtwórz kontener backendu (`docker compose up -d backend`). Przeglądarka będzie wtedy wysyłać ciasteczko wyłącznie po HTTPS. Przy `COOKIE_SECURE=true` i dostępie po zwykłym HTTP logowanie nie zadziała, bo przeglądarka odrzuci ciasteczko (wyjątek: `localhost`). Proxy musi zachować ścieżkę `/api` i przekazywać nagłówki `Cookie` i `X-Requested-With`, a w odpowiedziach `Set-Cookie` (backend odnawia w nim token aktywnej sesji) i `X-Session-Expires-In` (licznik do wylogowania).

Czas sesji ustawiają dwie zmienne w `.env` (po zmianie: `docker compose up -d backend`): `JWT_EXPIRES_IN` (domyślnie `15m`) to limit bezczynności (licznik w nagłówku aplikacji, każda akcja liczy go od nowa), a `SESSION_MAX_AGE` (domyślnie `7d`) to twardy limit od zalogowania. Nieprawidłowa wartość `SESSION_MAX_AGE` zatrzymuje start backendu z komunikatem w logach.

## Logowanie dwuetapowe

- **Po aktualizacji** wymóg jest włączony dla wszystkich istniejących kont. Każdy użytkownik, także z otwartą sesją, przy najbliższej akcji wybiera metodę. Administrator, który chce kogoś zwolnić, najpierw ustawia własną, a potem wyłącza wymóg na liście użytkowników.
- **Zegar serwera** musi być zsynchronizowany (NTP). Kody z aplikacji tolerują różnicę do ok. 30 sekund.
- **Poczta**: metoda „kod e-mail” wymaga działającego SMTP. Przy awarii poczty zostają kody odzyskiwania.
- **Klucz szyfrujący**: sekrety Google Authenticator są zaszyfrowane kluczem z `MFA_ENCRYPTION_KEY`, a gdy jest pusty, z `JWT_SECRET`. Zmiana używanego klucza sprawia, że kody z aplikacji przestają być przyjmowane; użytkownicy logują się kodem odzyskiwania i ustawiają metodę od nowa albo resetuje ją administrator. Ustawienie `MFA_ENCRYPTION_KEY` po raz pierwszy też jest taką zmianą. Do odtworzenia bazy z kopii potrzebny jest ten sam klucz.
- **Jedyny administrator stracił telefon i kody odzyskiwania**: osoba z dostępem do serwera usuwa jego metodę w bazie. Przy następnym logowaniu wystarczy hasło i system poprosi o wybór metody.

```bash
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -v email=admin@example.com' <<'SQL'
BEGIN;
DELETE FROM user_mfa WHERE user_id = (SELECT id FROM users WHERE email = :'email');
UPDATE users SET mfa_method = NULL, mfa_enabled_at = NULL WHERE email = :'email';
COMMIT;
SQL
```

## Dane trwałe

Jedyne dane trwałe to baza PostgreSQL. Jej lokalizację wskazuje `PG_DATA_SOURCE` w `.env`:

- **katalog** (w `.env.example`: `./data/postgres`, ignorowany przez Git), który musi leżeć na systemie plików obsługującym uprawnienia Uniksa, np. ext4 lub xfs;
- **`cm_pg_tmp`**, czyli wolumen zarządzany przez Dockera, gdy repozytorium leży na exFAT lub NTFS.

Kontener `db-init` sprawdza uprawnienia i przerywa start, jeśli lokalizacja ich nie obsługuje.

Gdy zmienna nie jest ustawiona, `docker-compose.yml` używa katalogu poza repozytorium (`../../data/vol/contract-monitor/postgres`), dlatego warto ustawić ją jawnie.

Zmiana `PG_DATA_SOURCE` w działającej instalacji **nie przenosi danych**: baza w nowym miejscu będzie pusta. Najpierw zrób kopię zapasową.

## Logi

Logi kontenerów (`docker compose logs`) są rotowane przez sterownik `json-file` (blok `x-logging` w `docker-compose.yml`). Każda usługa trzyma najwyżej `LOG_MAX_FILE` plików po `LOG_MAX_SIZE` (domyślnie 2 x 5 MB = 10 MB). Pięć usług działających stale (`db`, `backend`, `frontend`, `nginx`, `mailpit`) daje łącznie ok. 50 MB. Wartości zmienisz w `.env`; zmiana działa po odtworzeniu kontenerów (`docker compose up -d`).

Ograniczenie: Docker nie ma limitu wieku logów, więc limit „7 dni" nie jest egzekwowany wprost. Rozmiar jest ograniczony zawsze, a przy typowym, niewielkim ruchu 10 MB na usługę starcza zwykle na wiele dni. Przy bardzo gadatliwej usłudze starsze wpisy znikną wcześniej niż po 7 dniach.

## Kopia zapasowa i odtworzenie

Kopia (przy działającej bazie):

```bash
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > backup.dump
```

Odtworzenie do nowej, pustej bazy o nazwie `restored`:

```bash
docker compose stop backend
docker compose exec -T db sh -c 'createdb -U "$POSTGRES_USER" restored'
docker compose exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d restored --no-owner' < backup.dump
```

Następnie ustaw `DB_NAME=restored` w `.env` i uruchom `docker compose up -d --wait`.

Plik kopii zawiera dane umów, skróty haseł i zaszyfrowane sekrety logowania dwuetapowego, więc przechowuj go poza repozytorium.

## Aktualizacja

Przed aktualizacją zrób kopię zapasową, a potem:

```bash
docker compose up -d --build --wait
```

Migracje bazy wykonują się przy starcie backendu. Po zmianie `nginx/nginx.conf` wykonaj też `docker compose restart nginx`. Jeśli korzystasz z Mailpit, dodaj `--profile dev`.
