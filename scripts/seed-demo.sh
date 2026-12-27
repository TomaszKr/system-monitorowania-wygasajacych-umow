#!/usr/bin/env bash
# Idempotent demo seed: test admin (2FA not required) + demo contracts (5/20/60 days, one expired)
# and a test user who must choose a 2FA method at login. Both get the same password and their 2FA is reset.
# Touches ONLY the demo accounts and contracts titled "[DEMO] ..."; other data is left alone.
# Usage (from the project root, with the stack running):  bash scripts/seed-demo.sh
set -euo pipefail
cd "$(dirname "$0")/.."

# Defaults come from .env.example (test values only); .env may override them.
get() { grep -E "^$1=" "$2" 2>/dev/null | tail -n1 | cut -d= -f2- || true; }
DEMO_ADMIN_EMAIL="${DEMO_ADMIN_EMAIL:-$(get DEMO_ADMIN_EMAIL .env)}"
DEMO_ADMIN_PASSWORD="${DEMO_ADMIN_PASSWORD:-$(get DEMO_ADMIN_PASSWORD .env)}"
DEMO_ADMIN_EMAIL="${DEMO_ADMIN_EMAIL:-$(get DEMO_ADMIN_EMAIL .env.example)}"
DEMO_ADMIN_PASSWORD="${DEMO_ADMIN_PASSWORD:-$(get DEMO_ADMIN_PASSWORD .env.example)}"
DEMO_USER_EMAIL="${DEMO_USER_EMAIL:-$(get DEMO_USER_EMAIL .env)}"
DEMO_USER_EMAIL="${DEMO_USER_EMAIL:-$(get DEMO_USER_EMAIL .env.example)}"
DB_USER="${DB_USER:-$(get DB_USER .env)}"; DB_USER="${DB_USER:-user}"
DB_NAME="${DB_NAME:-$(get DB_NAME .env)}"; DB_NAME="${DB_NAME:-contracts_db}"
TZ_NAME="${TZ:-$(get TZ .env)}"; TZ_NAME="${TZ_NAME:-Europe/Warsaw}"

[ -n "$DEMO_ADMIN_EMAIL" ] && [ -n "$DEMO_ADMIN_PASSWORD" ] && [ -n "$DEMO_USER_EMAIL" ] || { echo "Brak DEMO_ADMIN_EMAIL/DEMO_ADMIN_PASSWORD/DEMO_USER_EMAIL (.env.example)"; exit 1; }

# Hash with the same library/cost as the backend (bcrypt, 12 rounds); password passed via env, not argv.
HASH="$(docker compose exec -T -e DEMO_PW="$DEMO_ADMIN_PASSWORD" backend \
  node -e "require('bcrypt').hash(process.env.DEMO_PW,12).then(h=>process.stdout.write(h))")"
[ -n "$HASH" ] || { echo "Nie udalo sie wygenerowac hasha (czy backend dziala?)"; exit 1; }

docker compose exec -T db psql -v ON_ERROR_STOP=1 -U "$DB_USER" -d "$DB_NAME" \
  -v email="$DEMO_ADMIN_EMAIL" -v user_email="$DEMO_USER_EMAIL" -v hash="$HASH" -v tz="$TZ_NAME" <<'SQL'
BEGIN;
INSERT INTO users (email, password_hash, role, mfa_required)
  VALUES (lower(:'email'), :'hash', 'admin', false), (lower(:'user_email'), :'hash', 'user', true)
  ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = EXCLUDED.role,
    mfa_required = EXCLUDED.mfa_required, mfa_method = NULL, mfa_enabled_at = NULL;
DELETE FROM user_mfa WHERE user_id IN (SELECT id FROM users WHERE email IN (lower(:'email'), lower(:'user_email')));
INSERT INTO notification_settings (user_id)
  SELECT id FROM users WHERE email IN (lower(:'email'), lower(:'user_email')) ON CONFLICT (user_id) DO NOTHING;
DELETE FROM contracts WHERE (title LIKE '[DEMO]%' OR title LIKE 'E2E %')
  AND owner_id = (SELECT id FROM users WHERE email = lower(:'email'));
WITH t AS (SELECT (now() AT TIME ZONE :'tz')::date AS today),
     u AS (SELECT id FROM users WHERE email = lower(:'email'))
INSERT INTO contracts (title, counterparty, description, start_date, end_date, responsible_person, responsible_email, owner_id)
SELECT v.title, v.cp, v.descr, t.today + v.start_off, t.today + v.end_off, v.person, v.mail, u.id
FROM t, u, (VALUES
  ('[DEMO] Licencja oprogramowania księgowego', 'Przykładowa Firma Sp. z o.o.', 'Dane demonstracyjne', -330, 5,  'Anna Testowa',  'anna.testowa@example.test'),
  ('[DEMO] Najem biura',                        'Wynajmujący Demo S.A.',        'Dane demonstracyjne', -345, 20, 'Jan Przykładowy', 'jan.przykladowy@example.test'),
  ('[DEMO] Serwis klimatyzacji',                'Chłodnictwo Demo',             'Dane demonstracyjne', -305, 60, 'Ewa Demonstracyjna', NULL),
  ('[DEMO] Hosting strony WWW',                 'Hosting Demo',                 'Umowa po terminie',   -730, -10, 'Jan Przykładowy', NULL)
) AS v(title, cp, descr, start_off, end_off, person, mail);
COMMIT;
SELECT c.title, c.end_date, (c.end_date - (now() AT TIME ZONE :'tz')::date) AS days_left
FROM contracts c WHERE c.title LIKE '[DEMO]%' ORDER BY c.end_date;
SQL
echo "Seed gotowy. Konta testowe: $DEMO_ADMIN_EMAIL (administrator), $DEMO_USER_EMAIL (wymagane 2FA) (hasło w .env.example: DEMO_ADMIN_PASSWORD)"
