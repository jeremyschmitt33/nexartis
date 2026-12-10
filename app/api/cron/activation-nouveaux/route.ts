import { NextRequest, NextResponse } from 'next/server'
import { constantTimeEqual } from '@/lib/security/constant-time'
import { createClient } from '@supabase/supabase-js'
import { sendActivationEmail, isOptedOut } from '@/lib/email'
import { emailDuCompte } from '@/lib/email-compte'
import { accesOuvert, joursRestants, type AbonnementEtat } from '@/lib/abonnement'

/**
 * Cron quotidien — sequence d'activation des nouveaux comptes.
 *
 * ------------------------------------------------------------------------
 * POURQUOI (27/08/2026)
 * ------------------------------------------------------------------------
 * Mesure faite sur la base de production ce jour-la : sur 18 comptes,
 *   - 10 ne se sont connectes QU'UN SEUL JOUR (inscription puis plus rien) ;
 *   -  8 n'ont jamais cree le moindre devis ;
 *   -  4 seulement ont depasse deux devis.
 * Le rappel de fin d'essai (cron echeances-abonnement) arrive donc chez des
 * gens qui ont oublie Nexartis depuis une semaine. Le point de rupture est
 * ailleurs : le LENDEMAIN de l'inscription. C'est ce que traite ce cron.
 *
 * ------------------------------------------------------------------------
 * REGLES (revues le 10/12/2026 a la demande de Jeremy)
 * ------------------------------------------------------------------------
 * Sequence : email de bienvenue a l'inscription (route send-welcome), puis :
 *   - J+3  : compte cree il y a 3 a 5 jours -> "comment se passe la prise en
 *     main ?". Texte adapte selon qu'il a deja fait un devis ou non.
 *   - J+10 : compte cree il y a 10 a 12 jours -> "ou en etes-vous ?", qui
 *     invite a repondre. Texte adapte de la meme facon.
 *   - L'ancien J+1 est supprime (trop rapproche de l'email de bienvenue).
 *   - Uniquement les comptes dont l'acces est encore ouvert.
 *   - Un compte desinscrit des emails d'information (email_optouts) ne recoit rien.
 *   - Fenetres larges (3-5 j, 10-12 j) pour absorber une execution manquee.
 *   - Adresse : celle de l'entreprise, sinon celle de connexion (emailDuCompte).
 *     Avant le 10/12/2026, les comptes sans email d'entreprise etaient sautes.
 *
 * Idempotence : colonnes activation_j3_envoye_le / activation_j10_envoye_le
 * (activation_j1_envoye_le n'est plus utilisee). Tampon pose apres envoi reussi.
 *
 * Securite : CRON_SECRET via header Authorization: Bearer ...
 * Planifie via vercel.json -> "0 7 * * *".
 */

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

const MAX_EMAILS = 100

type EntrepriseRow = {
  id: string
  user_id: string
  nom: string | null
  email: string | null
  logo_url: string | null
  abonnement_type: string | null
  trial_started_at: string | null
  abonnement_expire_at: string | null
  created_at: string | null
  stripe_subscription_id: string | null
  activation_j3_envoye_le: string | null
  activation_j10_envoye_le: string | null
}

/** Jours entiers ecoules depuis une date ISO. */
function joursDepuis(iso: string | null): number | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return Math.floor((Date.now() - d.getTime()) / 86_400_000)
}

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get('authorization')
  const expected = `Bearer ${process.env.CRON_SECRET}`
  if (!process.env.CRON_SECRET || !constantTimeEqual(authHeader || '', expected)) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 })
  }

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json({ ok: false, error: 'missing_supabase_env' }, { status: 500 })
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } },
  )

  // On ne balaie que les comptes recents : au-dela de 13 jours, la sequence
  // n'a plus lieu d'etre (c'est l'echeance qui prend le relais).
  const depuis = new Date(Date.now() - 13 * 86_400_000).toISOString()

  const { data, error } = await supabase
    .from('entreprises')
    .select(
      'id, user_id, nom, email, logo_url, abonnement_type, trial_started_at, abonnement_expire_at, created_at, stripe_subscription_id, activation_j3_envoye_le, activation_j10_envoye_le',
    )
    .gte('created_at', depuis)

  if (error) {
    console.error('[cron/activation] select error:', error.message)
    return NextResponse.json({ ok: false, error: 'select_failed' }, { status: 200 })
  }

  const lignes = (data ?? []) as EntrepriseRow[]
  let envoyes = 0
  let ignores = 0
  const echecs: string[] = []

  for (const ent of lignes) {
    if (envoyes >= MAX_EMAILS) break
    const age = joursDepuis(ent.created_at)
    if (age === null) { ignores++; continue }

    // Quelle etape ce compte attend-il, d'apres son age et ses tampons ?
    let etape: 3 | 10 | null = null
    if (age >= 3 && age <= 5 && !ent.activation_j3_envoye_le) etape = 3
    else if (age >= 10 && age <= 12 && !ent.activation_j10_envoye_le) etape = 10

    if (etape === null) { ignores++; continue }

    // Acces deja ferme : c'est le cron echeances-abonnement qui lui parle.
    const etat = ent as unknown as AbonnementEtat
    if (!accesOuvert(etat)) { ignores++; continue }

    const destinataire = await emailDuCompte(supabase, ent)
    if (!destinataire) { ignores++; continue }
    if (await isOptedOut(destinataire)) { ignores++; continue }

    // A-t-il deja cree un devis ? Le texte de l'email en depend.
    const { count, error: devisErr } = await supabase
      .from('devis')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', ent.user_id)

    if (devisErr) {
      console.error(`[cron/activation] comptage devis KO pour ${ent.id}:`, devisErr.message)
      ignores++
      continue
    }
    const ok = await sendActivationEmail({
      to: { email: destinataire, name: ent.nom || undefined },
      entrepriseNom: ent.nom,
      logoUrl: ent.logo_url,
      etape,
      nbDevis: count ?? 0,
      joursEssaiRestants: joursRestants(etat),
    })

    if (!ok) { echecs.push(ent.id); continue }

    const champ = etape === 3 ? 'activation_j3_envoye_le' : 'activation_j10_envoye_le'
    const { error: updErr } = await supabase
      .from('entreprises')
      .update({ [champ]: new Date().toISOString() })
      .eq('id', ent.id)

    if (updErr) {
      console.error(`[cron/activation] tampon non ecrit pour ${ent.id}:`, updErr.message)
      echecs.push(ent.id)
    }

    envoyes++
  }

  console.log(`[cron/activation] ${envoyes} email(s), ${ignores} ignore(s), ${echecs.length} echec(s)`)

  return NextResponse.json({
    ok: true,
    examines: lignes.length,
    envoyes,
    ignores,
    echecs: echecs.length,
  })
}
