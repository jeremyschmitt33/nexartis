// Server-side only.
import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Adresse a laquelle ecrire a un compte, pour les emails automatiques.
 *
 * POURQUOI (10/12/2026) : `entreprises.email` est vide pour une partie des
 * comptes (11 sur 23 en production ce jour-la), car ce champ n'est rempli
 * que si l'artisan complete son profil. Les crons sautaient ces comptes
 * sans rien dire. L'adresse de connexion (auth.users) existe toujours :
 * on l'utilise quand celle de l'entreprise est vide.
 *
 * Renvoie null si aucune adresse n'est trouvee (le cron ignore alors le compte).
 */
export async function emailDuCompte(
  supabase: SupabaseClient,
  ent: { email: string | null; user_id: string | null },
): Promise<string | null> {
  const direct = ent.email?.trim()
  if (direct) return direct
  if (!ent.user_id) return null
  try {
    const { data, error } = await supabase.auth.admin.getUserById(ent.user_id)
    if (error) return null
    return data.user?.email?.trim() || null
  } catch {
    return null
  }
}
