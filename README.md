# System Monitorowania Wygasających Umów

## Opis
Projekt jest nowoczesną aplikacją webową, która pozwala firmom na efektywne zarządzanie terminami ważności ich kontraktów. System automatycznie monitoruje daty wygaśnięcia i wysyła alerty e-mail, co zapobiega nieplanowanym przerwom w świadczeniu usług lub utracie korzystnych warunków umowy.

## Wymagania
- Docker & Docker Compose
- Node.js 22+ (do lokalnego rozwoju)
- PostgreSQL 17
- Dostęp do serwera SMTP (do wysyłki e-maili)

## Instalacja
1. Sklonuj repozytorium:
   ```bash
   git clone https://github.com/user/contract-monitor.git
   cd contract-monitor
   ```
2. Stwórz plik `.env` w głównym katalogrze i wypełnij go danymi:
   ```env
   NETWORK_PREFIX=172.20.0
   DB_PASSWORD=secret_password
   JWT_SECRET=my_super_secret_key
   SMTP_HOST=smtp.example.com
   SMTP_USER=user@example.com
   SMTP_PASS=password
   ```
3. Uruchom aplikację za pomocą Docker Compose:
   ```bash
   docker-compose up -d --build
   ```

## Użycie
- Aplikacja jest dostępna pod adresem `http://localhost`.
- Po pierwszym uruchomieniu utwórz konto administratora poprzez endpoint `/api/auth/register` lub skrypt inicjalizacyjny.
- Dodaj umowy w zakładce "Umowy", określając datę końcową i osobę odpowiedzialną.
- Monitoruj nadchodzące terminy w panelu "Dashboard".

## Architektura
System opiera się na architekturze klient-serwer:
- **Frontend**: React z TypeScript i Tailwind CSS (SPA).
- **Backend**: NestJS (Node.js) z architekturą modułową.
- **Baza danych**: PostgreSQL do przechowywania relacyjnych danych o umowach i użytkownikach.
- **Reverse Proxy**: Nginx zarządzający ruchem i bezpieczeństwem.
- **Task Scheduler**: Wbudowany moduł Cron w NestJS do obsługi powiadomień.

## Wkład w projekt
1. Stwórz fork projektu.
2. Stwórz nową gałąź (`git checkout -b feature/AmazingFeature`).
3. Zastosuj zmiany i zacommituj (`git commit -m 'Add some AmazingFeature'`).
4. Push na gałąź (`git push origin feature/AmazingFeature`).
5. Otwórz Pull Request.