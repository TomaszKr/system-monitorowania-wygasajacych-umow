# Schemat bazy danych (ERD)

Źródło prawdy: migracje w `backend/src/migrations/`.

```mermaid
erDiagram
    users ||--o{ contracts : "owner_id"
    users ||--|| notification_settings : "user_id"
    users ||--o| user_mfa : "user_id"
    contracts ||--o{ notification_logs : "contract_id"
    users ||--o{ audit_logs : "user_id (SET NULL)"

    users {
        uuid id PK
        varchar email UK
        varchar password_hash
        varchar role "admin|user"
        boolean mfa_required "domyslnie true"
        varchar mfa_method "totp|email|NULL"
        timestamptz mfa_enabled_at
        timestamptz created_at
    }
    user_mfa {
        uuid user_id PK,FK
        text totp_secret "AES-256-GCM"
        int totp_last_step
        varchar pending_method "totp|email|NULL"
        text pending_secret "AES-256-GCM"
        varchar email_code_hash
        timestamptz email_code_sent_at
        text_array recovery_codes "SHA-256"
        int failed_attempts
        timestamptz locked_until
    }
    contracts {
        uuid id PK
        varchar title
        varchar counterparty
        text description
        date start_date
        date end_date "indeks idx_contracts_end_date"
        varchar responsible_person
        varchar responsible_email
        uuid owner_id FK "indeks idx_contracts_owner"
        timestamptz created_at
        timestamptz updated_at
    }
    notification_settings {
        uuid id PK
        uuid user_id FK,UK
        text_array recipient_emails
        int_array threshold_days "domyslnie 30,14,7"
        boolean enabled
        timestamptz updated_at
    }
    notification_logs {
        uuid id PK
        uuid contract_id FK
        date end_date
        int threshold_days
        text_array recipients
        varchar status "pending|sent|failed"
        text error
        timestamptz sent_at
    }
    audit_logs {
        uuid id PK
        uuid user_id FK
        varchar action
        varchar entity
        uuid entity_id
        jsonb details
        timestamptz created_at
    }
```

Klucz deduplikacji alertów: `UNIQUE (contract_id, end_date, threshold_days)` w `notification_logs`.
Relacja jeden-do-wielu: użytkownik → umowy (`contracts.owner_id`, `ON DELETE CASCADE`).
