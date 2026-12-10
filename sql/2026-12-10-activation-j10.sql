-- 10/12/2026 : sequence d'emails des nouveaux comptes passee a J+3 / J+10.
-- Tampon d'idempotence de l'email J+10 (cron /api/cron/activation-nouveaux).
-- Deja appliquee en production le 10/12/2026 (migration activation_j10).
ALTER TABLE public.entreprises ADD COLUMN IF NOT EXISTS activation_j10_envoye_le timestamptz;
