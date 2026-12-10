// -------------------------------------------------------------------
// Brevo transactional email service for Nexartis
// Server-side only — do NOT import from client components
// -------------------------------------------------------------------

import crypto from 'crypto'
import { createClient } from '@supabase/supabase-js'

const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email'
const SENDER = { name: 'Nexartis', email: 'no-reply@nexartis.fr' }
const SITE_URL = 'https://nexartis.fr'
/**
 * Adresse de reponse des emails envoyes AU NOM DE NEXARTIS (bienvenue,
 * activation, echeance, geste commercial...). Sans elle, un utilisateur qui
 * clique sur « Repondre » ecrit a no-reply@nexartis.fr (corrige le 10/12/2026).
 * Ne PAS l'utiliser pour les devis/factures envoyes au nom d'un artisan.
 */
const NEXARTIS_REPLY_TO = { email: 'contact.nexartis@gmail.com', name: 'Jérémy - Nexartis' }

// -------------------------------------------------------------------
// Desinscription des emails marketing (lien signe + opt-out par email)
// -------------------------------------------------------------------

function unsubscribeSignature(email: string): string {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.BREVO_API_KEY || 'nexartis-unsub'
  return crypto.createHmac('sha256', secret).update(email.trim().toLowerCase()).digest('hex').slice(0, 32)
}

/** Construit l'URL de desinscription signee pour un email donne. */
export function buildUnsubscribeUrl(email: string): string {
  const e = Buffer.from(email.trim().toLowerCase()).toString('base64url')
  return `${SITE_URL}/api/unsubscribe?e=${e}&s=${unsubscribeSignature(email)}`
}

/** Verifie un lien de desinscription. Retourne l'email si valide, sinon null. */
export function verifyUnsubscribe(emailB64: string, sig: string): string | null {
  if (!emailB64 || !sig) return null
  let email: string
  try {
    email = Buffer.from(emailB64, 'base64url').toString('utf8')
  } catch {
    return null
  }
  if (!email) return null
  const expected = unsubscribeSignature(email)
  if (sig.length !== expected.length) return null
  try {
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null
  } catch {
    return null
  }
  return email.trim().toLowerCase()
}

/** Vrai si l'email s'est desinscrit des emails marketing. Fail-open (false) si lecture impossible. */
export async function isOptedOut(email: string): Promise<boolean> {
  try {
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } },
    )
    const { data } = await supabase
      .from('email_optouts')
      .select('email')
      .eq('email', email.trim().toLowerCase())
      .maybeSingle()
    return !!data
  } catch {
    return false
  }
}

// -------------------------------------------------------------------
// Core send function
// -------------------------------------------------------------------

interface SendEmailParams {
  to: { email: string; name?: string }
  subject: string
  html: string
  senderName?: string
  listUnsubscribeUrl?: string
  /** Adresse qui recoit les reponses (champ replyTo de Brevo). */
  replyTo?: { email: string; name?: string }
}

export async function sendEmail({ to, subject, html, senderName, listUnsubscribeUrl, replyTo }: SendEmailParams) {
  const apiKey = process.env.BREVO_API_KEY
  if (!apiKey) throw new Error('BREVO_API_KEY is not configured')

  const res = await fetch(BREVO_API_URL, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'api-key': apiKey,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      sender: { name: senderName || SENDER.name, email: SENDER.email },
      to: [{ email: to.email, name: to.name || to.email }],
      subject,
      htmlContent: html,
      ...(replyTo ? { replyTo } : {}),
      ...(listUnsubscribeUrl
        ? {
            headers: {
              'List-Unsubscribe': `<${listUnsubscribeUrl}>`,
              'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
            },
          }
        : {}),
    }),
  })

  if (!res.ok) {
    const err = await res.json()
    throw new Error(err.message || `Brevo error ${res.status}`)
  }

  return res.json()
}

// -------------------------------------------------------------------
// Shared layout — style Obat
// -------------------------------------------------------------------

interface LayoutOptions {
  logoUrl?: string
  entrepriseNom?: string
  /** Si present, ajoute un lien de desinscription dans le pied de page (emails marketing uniquement). */
  unsubscribeUrl?: string
}

function header(opts: LayoutOptions): string {
  const entName = opts.entrepriseNom || 'Nexartis'
  const logoImg = opts.logoUrl
    ? `<img src="${opts.logoUrl}" alt="${entName}" style="max-height:80px;max-width:250px;object-fit:contain;display:block;margin:0 auto 8px;" />`
    : ''

  return `<div style="padding:28px 32px;text-align:center;background:#ffffff;">
  ${logoImg}
  <div style="font-size:22px;font-weight:700;color:#1e293b;line-height:1.3;">${entName}</div>
</div>
<div style="height:1px;background:#e5e7eb;margin:0 32px;"></div>`
}

function footer(unsubscribeUrl?: string): string {
  const unsub = unsubscribeUrl
    ? `<p style="margin:8px 0 0;font-size:11px;color:#9ca3af;line-height:1.5;">Vous recevez cet email d'information en tant qu'utilisateur de Nexartis. <a href="${unsubscribeUrl}" style="color:#9ca3af;text-decoration:underline;">Se désinscrire de ces emails</a>.</p>`
    : ''
  return `<div style="background:#f8fafc;padding:16px 32px;border-top:1px solid #e5e7eb;text-align:center;">
  <p style="margin:0;font-size:11px;color:#9ca3af;">Envoyé via Nexartis — nexartis.fr</p>
  ${unsub}
</div>`
}

function layout(body: string, opts: LayoutOptions = {}) {
  return `<!DOCTYPE html>
<html lang="fr">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;background:#f4f6f9;">
  <div style="max-width:600px;margin:0 auto;padding:32px 16px;">
    <div style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,0.06);">
      ${header(opts)}
      <div style="padding:32px;">
        ${body}
      </div>
      ${footer(opts.unsubscribeUrl)}
    </div>
  </div>
</body>
</html>`
}

// -------------------------------------------------------------------
// Helpers
// -------------------------------------------------------------------

function fmt(n: number) {
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(n)
}

function btn(text: string, url: string) {
  return `<div style="text-align:center;margin:28px 0;">
  <a href="${url}" style="display:inline-block;background:#2563eb;color:#ffffff;font-weight:700;font-size:14px;text-decoration:none;padding:12px 32px;border-radius:8px;">${text}</a>
</div>`
}

function signature(entrepriseNom: string) {
  return `<p style="font-size:15px;color:#1e293b;line-height:1.7;margin-top:24px;">Cordialement,<br><strong>${entrepriseNom}</strong></p>`
}

// -------------------------------------------------------------------
// Document email template builder (used by send-devis & send-facture routes)
// -------------------------------------------------------------------

export interface DocumentEmailParams {
  type: 'devis' | 'facture'
  numero: string
  clientNom: string
  montantTTC: number
  dateValidite?: string
  dateEcheance?: string
  messagePersonnalise?: string
  entreprise: {
    nom?: string
    logo_url?: string
  }
}

export function buildDocumentEmailHtml(params: DocumentEmailParams): string {
  const {
    type,
    numero,
    clientNom,
    montantTTC,
    dateValidite,
    dateEcheance,
    messagePersonnalise,
    entreprise,
  } = params

  const entNom = entreprise.nom || 'Nexartis'
  const isDevis = type === 'devis'
  const label = isDevis ? 'devis' : 'facture'
  const ctaLabel = isDevis ? 'Voir le devis' : 'Voir la facture'

  const defaultMessage = isDevis
    ? `Veuillez trouver ci-joint votre devis n° ${numero} d'un montant de ${fmt(montantTTC)}.${dateValidite ? ` Ce devis est valable jusqu'au ${dateValidite}.` : ''}`
    : `Veuillez trouver ci-joint votre facture n° ${numero} d'un montant de ${fmt(montantTTC)}${dateEcheance ? `, à régler avant le ${dateEcheance}` : ''}.`

  const body = `
    <p style="font-size:15px;color:#1e293b;line-height:1.7;">Bonjour ${clientNom},</p>
    <p style="font-size:15px;color:#475569;line-height:1.7;">
      ${messagePersonnalise || defaultMessage}
    </p>
    <p style="font-size:15px;color:#475569;line-height:1.7;">N'hésitez pas à nous contacter pour toute question relative à ce ${label}.</p>
    ${btn(ctaLabel, `https://nexartis.fr/dashboard/${isDevis ? 'devis' : 'factures'}`)}
    ${signature(entNom)}`

  return layout(body, {
    logoUrl: entreprise.logo_url,
    entrepriseNom: entNom,
  })
}

// -------------------------------------------------------------------
// 1. Welcome email
// -------------------------------------------------------------------

export async function sendWelcomeEmail(user: { email: string; name: string }) {
  const body = `
    <h2 style="margin:0 0 16px;font-size:26px;color:#0f1a3a;font-weight:800;letter-spacing:-0.01em;line-height:1.25;">Bienvenue sur Nexartis, ${user.name} 👋</h2>

    <p style="font-size:15px;color:#475569;line-height:1.75;margin:0 0 14px;">
      Merci d'avoir choisi Nexartis. Vous rejoignez une communauté d'artisans qui ont décidé d'arrêter de perdre du temps sur leurs devis, leurs factures et la paperasse — pour se concentrer sur ce qui compte vraiment : <strong>leur métier et leurs clients</strong>.
    </p>

    <!-- Encart période d'essai -->
    <div style="background:linear-gradient(135deg,#fff7ed 0%,#ffedd5 100%);border:1px solid #fdba74;border-radius:12px;padding:20px 22px;margin:24px 0;text-align:center;">
      <p style="margin:0 0 6px;font-size:12px;color:#9a3412;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;">Votre essai gratuit a démarré</p>
      <p style="margin:0 0 6px;font-size:30px;color:#0f1a3a;font-weight:800;line-height:1;">14 jours offerts</p>
      <p style="margin:0;font-size:13px;color:#9a3412;line-height:1.6;">
        Sans carte bancaire, sans engagement.<br>Toutes les fonctionnalités sont débloquées.
      </p>
    </div>

    <!-- Étapes pour bien démarrer -->
    <h3 style="margin:30px 0 14px;font-size:17px;color:#0f1a3a;font-weight:700;">Vos 4 premières étapes</h3>

    <!-- Étape 1 : profil (PRIORITAIRE) -->
    <div style="background:#fff8f0;border:1px solid #f5c8a0;border-left:4px solid #e87a2a;border-radius:8px;padding:16px 20px;margin:12px 0;">
      <p style="margin:0 0 6px;font-size:14px;color:#9a3412;font-weight:700;">⚙️ 1. Remplissez votre profil entreprise <span style="font-size:12px;font-weight:600;color:#c2410c;">— étape clé</span></p>
      <p style="margin:0;font-size:13px;color:#5f4a3a;line-height:1.7;">
        <strong>C'est l'étape la plus importante.</strong> Renseignez votre SIRET, adresse, assurance décennale, médiateur, IBAN, logo et conditions de paiement dans <strong>Paramètres → Entreprise</strong>. Toutes ces informations alimenteront automatiquement vos devis et factures avec les mentions légales obligatoires. Sans cela, vos documents seront incomplets — avec, ils seront parfaitement conformes en une seule saisie.
      </p>
    </div>

    <!-- Étape 2 -->
    <div style="background:#f8fafc;border:1px solid #e5e7eb;border-radius:8px;padding:14px 18px;margin:10px 0;">
      <p style="margin:0 0 4px;font-size:14px;color:#0f1a3a;font-weight:700;">✏️ 2. Ajoutez signature et logo</p>
      <p style="margin:0;font-size:13px;color:#64748b;line-height:1.6;">
        Dans <strong>Paramètres → Ma signature</strong> et <strong>Paramètres → Entreprise</strong>. Ils s'afficheront sur tous vos documents pour un rendu professionnel sans rien faire.
      </p>
    </div>

    <!-- Étape 3 -->
    <div style="background:#f8fafc;border:1px solid #e5e7eb;border-radius:8px;padding:14px 18px;margin:10px 0;">
      <p style="margin:0 0 4px;font-size:14px;color:#0f1a3a;font-weight:700;">👥 3. Créez votre premier client</p>
      <p style="margin:0;font-size:13px;color:#64748b;line-height:1.6;">
        Menu <strong>Clients → Nouveau client</strong>. Saisi une fois, il sera réutilisable sur tous vos devis et factures futurs.
      </p>
    </div>

    <!-- Étape 4 -->
    <div style="background:#f8fafc;border:1px solid #e5e7eb;border-radius:8px;padding:14px 18px;margin:10px 0;">
      <p style="margin:0 0 4px;font-size:14px;color:#0f1a3a;font-weight:700;">📄 4. Lancez votre premier devis</p>
      <p style="margin:0;font-size:13px;color:#64748b;line-height:1.6;">
        Cliquez sur <strong>+ Créer</strong> en haut à gauche puis "Nouveau devis". Votre client reçoit un document propre, signable en ligne en deux clics.
      </p>
    </div>

    <!-- CTA principal -->
    <div style="text-align:center;margin:32px 0 28px;">
      <a href="https://nexartis.fr/dashboard/parametres" style="display:inline-block;background:#e87a2a;color:#ffffff;font-weight:700;font-size:15px;text-decoration:none;padding:14px 36px;border-radius:10px;box-shadow:0 4px 14px rgba(232,122,42,0.35);">Commencer par mon profil →</a>
      <p style="margin:10px 0 0;font-size:12px;color:#9ca3af;">Temps estimé : 5 minutes</p>
    </div>

    <!-- Encart accompagnement -->
    <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;padding:18px 22px;margin:28px 0;">
      <p style="margin:0 0 8px;font-size:15px;color:#0c4a6e;font-weight:700;">💬 Une question ? Un blocage ? Une suggestion ?</p>
      <p style="margin:0 0 8px;font-size:14px;color:#475569;line-height:1.7;">
        <strong>Nous sommes là pour vous accompagner.</strong> Que ce soit pour prendre en main l'outil, configurer une fonctionnalité ou nous remonter un bug, écrivez-nous directement à <a href="mailto:contact.nexartis@gmail.com" style="color:#2563eb;text-decoration:underline;font-weight:600;">contact.nexartis@gmail.com</a>. Vous pouvez aussi simplement répondre à cet email.
      </p>
      <p style="margin:0;font-size:13px;color:#64748b;line-height:1.6;">
        Chaque message est lu et reçoit une réponse personnelle. Pas de chatbot, pas de ticket numéroté — juste un échange direct entre artisans.
      </p>
    </div>

    <!-- Encart utilisateur actif -->
    <div style="background:#fef9f3;border:1px solid #fde6c8;border-radius:8px;padding:14px 18px;margin:20px 0 28px;">
      <p style="margin:0;font-size:13px;color:#9a3412;line-height:1.65;font-style:italic;">
        💡 Les utilisateurs qui participent activement à l'amélioration de Nexartis (retours, suggestions, signalements) bénéficient régulièrement d'avantages exclusifs sur leur abonnement.
      </p>
    </div>

    <p style="font-size:15px;color:#475569;line-height:1.7;margin:24px 0 8px;">
      Encore merci pour votre confiance. Bons chantiers et bienvenue dans l'équipe Nexartis 🚀
    </p>

    <p style="font-size:14px;color:#0f1a3a;line-height:1.6;margin-top:24px;border-top:1px solid #e5e7eb;padding-top:20px;">
      <strong style="font-size:15px;">Jérémy Schmitt</strong><br/>
      <span style="color:#64748b;font-size:13px;">Fondateur — Nexartis</span>
    </p>`

  return sendEmail({
    to: { email: user.email, name: user.name },
    subject: 'Bienvenue sur Nexartis — votre essai de 14 jours a démarré 🎉',
    html: layout(body, {
      entrepriseNom: 'Nexartis',
      logoUrl: 'https://nexartis.fr/images/logo-nexartis.png',
    }),
    replyTo: NEXARTIS_REPLY_TO,
  })
}

// -------------------------------------------------------------------
// 1bis. Subscription extended email (V3.0c.18)
// Envoye automatiquement lors d'une prolongation d'abonnement depuis l'admin.
// -------------------------------------------------------------------

export async function sendSubscriptionExtendedEmail(user: {
  email: string
  name: string
  newExpireAt: string // ISO date string
  abonnementType?: string // trial | actif | suspendu | lifetime
}) {
  const isLifetime = user.abonnementType === 'lifetime'
  const formattedDate = isLifetime
    ? ''
    : new Date(user.newExpireAt).toLocaleDateString('fr-FR', {
        day: '2-digit', month: 'long', year: 'numeric',
      })

  const headline = isLifetime
    ? 'Votre abonnement Nexartis est désormais à vie 🎉'
    : 'Votre abonnement Nexartis a été prolongé ✨'

  const dateBlock = isLifetime
    ? `<p style="margin:0;font-size:14px;color:#475569;line-height:1.6;">
        Plus aucune date d'expiration. Vous pouvez utiliser Nexartis sans limite de temps.
      </p>`
    : `<p style="margin:0 0 6px;font-size:14px;color:#0c4a6e;font-weight:700;">Nouvelle date de validité</p>
      <p style="margin:0;font-size:18px;color:#1e293b;font-weight:700;line-height:1.4;">
        ${formattedDate}
      </p>`

  const body = `
    <h2 style="margin:0 0 12px;font-size:22px;color:#1e293b;">${headline}</h2>

    <p style="font-size:15px;color:#475569;line-height:1.7;">
      Bonjour ${user.name},
    </p>

    <p style="font-size:15px;color:#475569;line-height:1.7;">
      ${isLifetime
        ? 'Nous avons activé l\'accès à vie à votre compte Nexartis. Vous bénéficiez de toutes les fonctionnalités présentes et futures, sans engagement de durée.'
        : 'Bonne nouvelle : votre abonnement Nexartis vient d\'être prolongé. Vous pouvez continuer à utiliser toutes les fonctionnalités sans interruption.'}
    </p>

    <!-- Encart date -->
    <div style="background:#eff6ff;border-left:4px solid #5ab4e0;border-radius:8px;padding:14px 18px;margin:22px 0;">
      ${dateBlock}
    </div>

    ${btn('Accéder à mon espace', 'https://nexartis.fr/dashboard/abonnement')}

    <p style="font-size:14px;color:#475569;line-height:1.7;margin-top:24px;">
      Merci de votre confiance, et bons chantiers !
    </p>

    <p style="font-size:14px;color:#1e293b;line-height:1.6;margin-top:20px;">
      <strong>Jérémy Schmitt</strong><br/>
      <span style="color:#64748b;">Fondateur — Nexartis</span>
    </p>

    <!-- Encart contact discret -->
    <div style="background:#fef9f3;border:1px solid #fde6c8;border-radius:8px;padding:14px 18px;margin:24px 0 0;">
      <p style="margin:0;font-size:13px;color:#475569;line-height:1.6;">
        Une question sur votre abonnement ou un bug à signaler ? Répondez à cet email ou écrivez à <a href="mailto:contact.nexartis@gmail.com" style="color:#2563eb;text-decoration:underline;font-weight:600;">contact.nexartis@gmail.com</a> — je lis chaque message.
      </p>
    </div>`

  return sendEmail({
    to: { email: user.email, name: user.name },
    subject: isLifetime
      ? 'Nexartis — Votre abonnement est désormais à vie'
      : 'Nexartis — Votre abonnement a été prolongé',
    html: layout(body, { entrepriseNom: 'Nexartis' }),
    replyTo: NEXARTIS_REPLY_TO,
  })
}

// -------------------------------------------------------------------
// 1ter. Geste commercial — mois offerts (V3.0c.20)
// Envoye automatiquement quand l'admin clique sur "+1 mois" / "+3 mois offerts".
// -------------------------------------------------------------------

export async function sendGesteCommercialEmail(user: {
  email: string
  name: string
  moisOfferts: number // 1 ou 3
  newExpireAt: string // ISO date string
}) {
  // Respect de la desinscription : on n'envoie pas d'email marketing a un opt-out.
  if (await isOptedOut(user.email)) {
    return { skipped: true as const, reason: 'opted_out' as const }
  }
  const formattedDate = new Date(user.newExpireAt).toLocaleDateString('fr-FR', {
    day: '2-digit', month: 'long', year: 'numeric',
  })
  const sMois = user.moisOfferts > 1 ? 's' : ''

  const body = `
    <h2 style="margin:0 0 16px;font-size:26px;color:#0f1a3a;font-weight:800;letter-spacing:-0.01em;line-height:1.25;">Un petit cadeau pour vous 🎁</h2>

    <p style="font-size:15px;color:#475569;line-height:1.75;margin:0 0 14px;">
      Bonjour ${user.name},
    </p>

    <p style="font-size:15px;color:#475569;line-height:1.75;margin:0 0 14px;">
      Vous bénéficiez aujourd'hui d'un <strong>geste commercial</strong> de notre part. Considérez cela comme un merci pour votre confiance et votre engagement à nos côtés.
    </p>

    <!-- Encart mois offerts -->
    <div style="background:linear-gradient(135deg,#fff7ed 0%,#ffedd5 100%);border:1px solid #fdba74;border-radius:12px;padding:24px 22px;margin:24px 0;text-align:center;">
      <p style="margin:0 0 6px;font-size:12px;color:#9a3412;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;">Cadeau de bienvenue</p>
      <p style="margin:0 0 8px;font-size:36px;color:#0f1a3a;font-weight:800;line-height:1;">+${user.moisOfferts} mois offert${sMois}</p>
      <p style="margin:0;font-size:13px;color:#9a3412;line-height:1.6;">
        Nouvelle validité de votre abonnement<br>
        <strong style="font-size:15px;color:#0f1a3a;">jusqu'au ${formattedDate}</strong>
      </p>
    </div>

    <!-- Encart nouveautés -->
    <h3 style="margin:30px 0 12px;font-size:17px;color:#0f1a3a;font-weight:700;">✨ Profitez-en pour découvrir les nouveautés</h3>

    <p style="font-size:14px;color:#475569;line-height:1.7;margin:0 0 14px;">
      Nous venons de pousser une grosse mise à jour qui change la donne sur le rendu de vos documents :
    </p>

    <div style="background:#f8fafc;border:1px solid #e5e7eb;border-radius:8px;padding:16px 20px;margin:12px 0;">
      <p style="margin:0 0 8px;font-size:14px;color:#0f1a3a;font-weight:700;">📄 Vos devis et factures, version pro</p>
      <p style="margin:0;font-size:13px;color:#64748b;line-height:1.65;">
        Refonte visuelle complète : nouveau bandeau navy + orange, cartes émetteur / destinataire modernisées, tableau hiérarchisé avec pastilles, Net à payer en évidence, mentions légales automatiques. Vos clients verront tout de suite la différence.
      </p>
    </div>

    <div style="background:#f8fafc;border:1px solid #e5e7eb;border-radius:8px;padding:16px 20px;margin:12px 0;">
      <p style="margin:0 0 8px;font-size:14px;color:#0f1a3a;font-weight:700;">📊 Facturation de situation enfin disponible</p>
      <p style="margin:0;font-size:13px;color:#64748b;line-height:1.65;">
        Pour vos chantiers longs, vous pouvez désormais facturer en plusieurs tranches (Situation #1, #2, #3…) directement depuis le formulaire de nouvelle facture. Plus besoin de tout recopier.
      </p>
    </div>

    <!-- CTA -->
    <div style="text-align:center;margin:28px 0;">
      <a href="https://nexartis.fr/dashboard/devis" style="display:inline-block;background:#e87a2a;color:#ffffff;font-weight:700;font-size:15px;text-decoration:none;padding:14px 36px;border-radius:10px;box-shadow:0 4px 14px rgba(232,122,42,0.35);">Découvrir les nouveautés →</a>
    </div>

    <!-- Encart traction -->
    <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;padding:18px 22px;margin:28px 0;">
      <p style="margin:0 0 8px;font-size:15px;color:#0c4a6e;font-weight:700;">🚀 De plus en plus d'artisans nous rejoignent</p>
      <p style="margin:0;font-size:14px;color:#475569;line-height:1.7;">
        Chaque semaine, de nouveaux artisans rejoignent Nexartis. Électriciens, plombiers, paysagistes, maçons, couvreurs… Tous trouvent enfin un outil <strong>simple, rapide et conforme</strong>, pensé par et pour des artisans français. Bonne nouvelle : vous y êtes déjà.
      </p>
    </div>

    <p style="font-size:15px;color:#475569;line-height:1.7;margin:24px 0 8px;">
      Profitez bien de votre cadeau, et continuez à nous faire vos retours — c'est grâce à vous que Nexartis devient meilleur chaque semaine.
    </p>

    <p style="font-size:14px;color:#0f1a3a;line-height:1.6;margin-top:24px;border-top:1px solid #e5e7eb;padding-top:20px;">
      <strong style="font-size:15px;">Jérémy Schmitt</strong><br/>
      <span style="color:#64748b;font-size:13px;">Fondateur — Nexartis</span>
    </p>

    <!-- Encart contact discret -->
    <div style="background:#fef9f3;border:1px solid #fde6c8;border-radius:8px;padding:14px 18px;margin:20px 0 0;">
      <p style="margin:0;font-size:13px;color:#475569;line-height:1.6;">
        Une question ? Un bug ? Répondez à cet email ou écrivez à <a href="mailto:contact.nexartis@gmail.com" style="color:#2563eb;text-decoration:underline;font-weight:600;">contact.nexartis@gmail.com</a> — je lis chaque message personnellement.
      </p>
    </div>`

  const unsubUrl = buildUnsubscribeUrl(user.email)
  return sendEmail({
    to: { email: user.email, name: user.name },
    subject: `🎁 ${user.moisOfferts} mois offert${sMois} sur Nexartis + nouveautés à découvrir`,
    html: layout(body, {
      entrepriseNom: 'Nexartis',
      logoUrl: 'https://nexartis.fr/images/logo-nexartis.png',
      unsubscribeUrl: unsubUrl,
    }),
    listUnsubscribeUrl: unsubUrl,
    replyTo: NEXARTIS_REPLY_TO,
  })
}

// -------------------------------------------------------------------
// 2. Quote sent email
// -------------------------------------------------------------------

export async function sendQuoteEmail(
  client: { email: string; name: string },
  quote: { number: string; totalAmount: number; pdfUrl?: string },
  entreprise?: { nom?: string; logo_url?: string },
) {
  const entNom = entreprise?.nom || 'Nexartis'
  const body = `
    <p style="font-size:15px;color:#1e293b;line-height:1.7;">Bonjour ${client.name},</p>
    <p style="font-size:15px;color:#475569;line-height:1.7;">
      Veuillez trouver ci-joint votre devis n° ${quote.number} d'un montant de ${fmt(quote.totalAmount)}.
    </p>
    <div style="background:#f8fafc;border:1px solid #e5e7eb;border-radius:8px;padding:16px 20px;margin:20px 0;">
      <table style="width:100%;border-collapse:collapse;">
        <tr>
          <td style="font-size:14px;color:#64748b;padding:6px 0;">Numéro</td>
          <td style="font-size:14px;color:#1e293b;font-weight:600;text-align:right;padding:6px 0;">${quote.number}</td>
        </tr>
        <tr>
          <td style="font-size:14px;color:#64748b;padding:6px 0;">Montant TTC</td>
          <td style="font-size:14px;color:#1e293b;font-weight:600;text-align:right;padding:6px 0;">${fmt(quote.totalAmount)}</td>
        </tr>
      </table>
    </div>
    ${btn('Voir le devis', quote.pdfUrl || 'https://nexartis.fr/dashboard/devis')}
    ${signature(entNom)}`

  return sendEmail({
    to: { email: client.email, name: client.name },
    subject: `Devis n° ${quote.number} — ${entNom}`,
    html: layout(body, { logoUrl: entreprise?.logo_url, entrepriseNom: entNom }),
    senderName: entNom,
  })
}

// -------------------------------------------------------------------
// 3. Invoice sent email
// -------------------------------------------------------------------

export async function sendInvoiceEmail(
  client: { email: string; name: string },
  invoice: { number: string; totalAmount: number; dueDate: string; pdfUrl?: string },
  entreprise?: { nom?: string; logo_url?: string },
) {
  const entNom = entreprise?.nom || 'Nexartis'
  const dueDateFmt = new Date(invoice.dueDate).toLocaleDateString('fr-FR')

  const body = `
    <p style="font-size:15px;color:#1e293b;line-height:1.7;">Bonjour ${client.name},</p>
    <p style="font-size:15px;color:#475569;line-height:1.7;">
      Veuillez trouver ci-joint votre facture n° ${invoice.number} d'un montant de ${fmt(invoice.totalAmount)}, à régler avant le ${dueDateFmt}.
    </p>
    <div style="background:#f8fafc;border:1px solid #e5e7eb;border-radius:8px;padding:16px 20px;margin:20px 0;">
      <table style="width:100%;border-collapse:collapse;">
        <tr>
          <td style="font-size:14px;color:#64748b;padding:6px 0;">Numéro</td>
          <td style="font-size:14px;color:#1e293b;font-weight:600;text-align:right;padding:6px 0;">${invoice.number}</td>
        </tr>
        <tr>
          <td style="font-size:14px;color:#64748b;padding:6px 0;">Montant TTC</td>
          <td style="font-size:14px;color:#1e293b;font-weight:600;text-align:right;padding:6px 0;">${fmt(invoice.totalAmount)}</td>
        </tr>
        <tr>
          <td style="font-size:14px;color:#64748b;padding:6px 0;">Échéance</td>
          <td style="font-size:14px;color:#1e293b;font-weight:600;text-align:right;padding:6px 0;">${dueDateFmt}</td>
        </tr>
      </table>
    </div>
    ${btn('Voir la facture', invoice.pdfUrl || 'https://nexartis.fr/dashboard/factures')}
    ${signature(entNom)}`

  return sendEmail({
    to: { email: client.email, name: client.name },
    subject: `Facture n° ${invoice.number} — ${entNom}`,
    html: layout(body, { logoUrl: entreprise?.logo_url, entrepriseNom: entNom }),
    senderName: entNom,
  })
}

// -------------------------------------------------------------------
// 4. Quote accepted notification (to artisan)
// -------------------------------------------------------------------

export async function sendQuoteAcceptedEmail(
  artisan: { email: string; name: string },
  client: { name: string },
  quote: { number: string },
) {
  const body = `
    <h2 style="margin:0 0 8px;font-size:20px;color:#1e293b;">Devis accepté !</h2>
    <p style="font-size:15px;color:#475569;line-height:1.7;">Bonjour ${artisan.name},</p>
    <p style="font-size:15px;color:#475569;line-height:1.7;">
      Bonne nouvelle ! <strong>${client.name}</strong> a accepté votre devis n° <strong>${quote.number}</strong>.
    </p>
    <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:16px 20px;margin:20px 0;text-align:center;">
      <p style="margin:0;font-size:16px;color:#16a34a;font-weight:700;">Devis n° ${quote.number} — Accepté</p>
      <p style="margin:6px 0 0;font-size:14px;color:#15803d;">Client : ${client.name}</p>
    </div>
    ${btn('Voir le devis', 'https://nexartis.fr/dashboard/devis')}
    <p style="font-size:13px;color:#94a3b8;margin-top:24px;">
      Vous pouvez maintenant convertir ce devis en facture depuis votre espace Nexartis.
    </p>`

  return sendEmail({
    to: { email: artisan.email, name: artisan.name },
    subject: `Devis n° ${quote.number} accepté par ${client.name}`,
    html: layout(body, { entrepriseNom: 'Nexartis' }),
  })
}

// -------------------------------------------------------------------
// 5. Payment received confirmation
// -------------------------------------------------------------------

export async function sendPaymentReceivedEmail(
  client: { email: string; name: string },
  invoice: { number: string; amount: number },
  entreprise?: { nom?: string; logo_url?: string },
) {
  const entNom = entreprise?.nom || 'Nexartis'
  const body = `
    <p style="font-size:15px;color:#1e293b;line-height:1.7;">Bonjour ${client.name},</p>
    <p style="font-size:15px;color:#475569;line-height:1.7;">
      Nous confirmons la bonne réception de votre paiement.
    </p>
    <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:16px 20px;margin:20px 0;text-align:center;">
      <p style="margin:0;font-size:14px;color:#16a34a;">Facture n° ${invoice.number}</p>
      <p style="margin:8px 0 0;font-size:22px;color:#15803d;font-weight:700;">${fmt(invoice.amount)}</p>
    </div>
    ${signature(entNom)}`

  return sendEmail({
    to: { email: client.email, name: client.name },
    subject: `Paiement reçu — Facture n° ${invoice.number}`,
    html: layout(body, { logoUrl: entreprise?.logo_url, entrepriseNom: entNom }),
    senderName: entNom,
  })
}

// -------------------------------------------------------------------
// 6. Payment reminder
// -------------------------------------------------------------------

export async function sendPaymentReminderEmail(
  client: { email: string; name: string },
  invoice: { number: string; totalAmount: number; dueDate: string; daysPastDue: number },
  entreprise?: { nom?: string; logo_url?: string },
) {
  const entNom = entreprise?.nom || 'Nexartis'
  const dueDateFmt = new Date(invoice.dueDate).toLocaleDateString('fr-FR')

  const body = `
    <h2 style="margin:0 0 8px;font-size:20px;color:#1e293b;">Rappel de paiement</h2>
    <p style="font-size:15px;color:#1e293b;line-height:1.7;">Bonjour ${client.name},</p>
    <p style="font-size:15px;color:#475569;line-height:1.7;">
      Nous nous permettons de vous rappeler que la facture ci-dessous est en attente de règlement
      depuis <strong>${invoice.daysPastDue} jour${invoice.daysPastDue > 1 ? 's' : ''}</strong>.
    </p>
    <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:8px;padding:16px 20px;margin:20px 0;">
      <table style="width:100%;border-collapse:collapse;">
        <tr>
          <td style="font-size:14px;color:#64748b;padding:6px 0;">Facture</td>
          <td style="font-size:14px;color:#1e293b;font-weight:600;text-align:right;padding:6px 0;">n° ${invoice.number}</td>
        </tr>
        <tr>
          <td style="font-size:14px;color:#64748b;padding:6px 0;">Montant</td>
          <td style="font-size:14px;color:#1e293b;font-weight:600;text-align:right;padding:6px 0;">${fmt(invoice.totalAmount)}</td>
        </tr>
        <tr>
          <td style="font-size:14px;color:#64748b;padding:6px 0;">Échéance</td>
          <td style="font-size:14px;color:#dc2626;font-weight:600;text-align:right;padding:6px 0;">${dueDateFmt}</td>
        </tr>
      </table>
    </div>
    <p style="font-size:15px;color:#475569;line-height:1.7;">
      Si le règlement a déjà été effectué, merci de ne pas tenir compte de ce message.
    </p>
    ${signature(entNom)}`

  return sendEmail({
    to: { email: client.email, name: client.name },
    subject: `Rappel — Facture n° ${invoice.number} en attente`,
    html: layout(body, { logoUrl: entreprise?.logo_url, entrepriseNom: entNom }),
    senderName: entNom,
  })
}

// -------------------------------------------------------------------
// 6bis. Relances automatiques factures impayees J+7 / J+15 / J+30
// -------------------------------------------------------------------
// Envoyees par /api/cron/relances-auto-factures, un seul email par
// palier et par facture. Tons gradues : courtois > ferme > strict.
// Footer rappelle a l'artisan qu'il peut desactiver dans Parametres.
// -------------------------------------------------------------------

interface RelanceFacture {
  id: string
  numero: string
  montant_ttc: number
  date_echeance: string // ISO date
}

interface RelanceEntreprise {
  nom?: string
  logo_url?: string
  email?: string
}

interface RelanceClient {
  email: string
  nom: string
}

type RelanceNiveau = 'j7' | 'j15' | 'j30'

function buildRelanceEmail(
  niveau: RelanceNiveau,
  facture: RelanceFacture,
  entreprise: RelanceEntreprise,
  client: RelanceClient,
): { subject: string; html: string } {
  const entNom = entreprise.nom || 'Nexartis'
  const dueDateFmt = new Date(facture.date_echeance).toLocaleDateString('fr-FR')
  // Lien vers le dashboard artisan (les factures n'ont pas de token public)
  const ctaUrl = 'https://nexartis.fr/dashboard/factures'

  let subject = ''
  let titre = ''
  let intro = ''
  let messageCorps = ''
  let cardTone = '' // couleur du bloc recap
  let cardBorder = ''
  let cardLabel = ''
  let mentionFin = ''
  let ctaLabel = ''

  if (niveau === 'j7') {
    subject = `Petit rappel - Facture n° ${facture.numero}`
    titre = 'Petit rappel sur votre facture'
    intro = `Nous esperons que vous allez bien. Sauf erreur de notre part, votre facture n&deg; <strong>${facture.numero}</strong> arrivee a echeance le <strong>${dueDateFmt}</strong> n'a pas encore ete reglee.`
    messageCorps = "Il s'agit peut-etre simplement d'un oubli. Si le reglement a deja ete effectue ces derniers jours, merci de ne pas tenir compte de ce message."
    cardTone = '#fffbeb'
    cardBorder = '#fde68a'
    cardLabel = "Echeance depassee depuis 7 jours"
    mentionFin = 'Nous restons a votre disposition pour toute question concernant cette facture.'
    ctaLabel = 'Voir la facture'
  } else if (niveau === 'j15') {
    subject = `Rappel - Facture n° ${facture.numero} impayee depuis 15 jours`
    titre = 'Rappel - facture impayee depuis 15 jours'
    intro = `Malgre notre precedent message, votre facture n&deg; <strong>${facture.numero}</strong> echue le <strong>${dueDateFmt}</strong> demeure impayee a ce jour.`
    messageCorps = "Nous vous remercions de bien vouloir proceder au reglement dans les meilleurs delais. Si vous rencontrez une difficulte, n'hesitez pas a nous contacter pour convenir d'un echeancier."
    cardTone = '#fff7ed'
    cardBorder = '#fdba74'
    cardLabel = "Echeance depassee depuis 15 jours"
    mentionFin = "A defaut de reglement sous 15 jours, des penalites de retard pourront s'appliquer conformement a nos conditions generales."
    ctaLabel = 'Regler la facture'
  } else {
    subject = `Dernier rappel avant mise en demeure - Facture n° ${facture.numero}`
    titre = 'Dernier rappel avant mise en demeure'
    intro = `Votre facture n&deg; <strong>${facture.numero}</strong> echue le <strong>${dueDateFmt}</strong> reste impayee malgre nos relances precedentes (J+7 et J+15).`
    messageCorps = 'Nous vous demandons de regulariser votre situation <strong>sous 8 jours</strong>. A defaut, nous serons contraints d&apos;engager une procedure de recouvrement (mise en demeure par lettre recommandee, frais de recouvrement forfaitaires de 40 euros et penalites de retard).'
    cardTone = '#fef2f2'
    cardBorder = '#fecaca'
    cardLabel = "Echeance depassee depuis 30 jours - URGENT"
    mentionFin = "Si un reglement est intervenu dans les dernieres 48h, merci de nous transmettre une preuve de paiement pour que nous puissions cloturer ce dossier."
    ctaLabel = 'Regler immediatement'
  }

  const body = `
    <h2 style="margin:0 0 12px;font-size:22px;color:#1e293b;font-weight:700;">${titre}</h2>
    <p style="font-size:15px;color:#1e293b;line-height:1.7;">Bonjour ${client.nom},</p>
    <p style="font-size:15px;color:#475569;line-height:1.7;">${intro}</p>

    <div style="background:${cardTone};border:1px solid ${cardBorder};border-radius:8px;padding:16px 20px;margin:22px 0;">
      <p style="margin:0 0 10px;font-size:12px;color:#92400e;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">${cardLabel}</p>
      <table style="width:100%;border-collapse:collapse;">
        <tr>
          <td style="font-size:14px;color:#64748b;padding:6px 0;">Facture</td>
          <td style="font-size:14px;color:#1e293b;font-weight:600;text-align:right;padding:6px 0;">n&deg; ${facture.numero}</td>
        </tr>
        <tr>
          <td style="font-size:14px;color:#64748b;padding:6px 0;">Montant TTC</td>
          <td style="font-size:14px;color:#1e293b;font-weight:700;text-align:right;padding:6px 0;">${fmt(facture.montant_ttc)}</td>
        </tr>
        <tr>
          <td style="font-size:14px;color:#64748b;padding:6px 0;">Echeance</td>
          <td style="font-size:14px;color:#dc2626;font-weight:600;text-align:right;padding:6px 0;">${dueDateFmt}</td>
        </tr>
      </table>
    </div>

    <p style="font-size:15px;color:#475569;line-height:1.7;">${messageCorps}</p>

    ${btn(ctaLabel, ctaUrl)}

    <p style="font-size:14px;color:#64748b;line-height:1.7;font-style:italic;">${mentionFin}</p>

    ${signature(entNom)}

    <div style="margin-top:28px;padding-top:18px;border-top:1px solid #e5e7eb;">
      <p style="margin:0;font-size:11px;color:#94a3b8;line-height:1.6;">
        Cet email a ete envoye automatiquement par Nexartis pour le compte de ${entNom}.
        L'artisan peut desactiver ces relances dans ses parametres Nexartis.
      </p>
    </div>`

  return {
    subject,
    html: layout(body, { logoUrl: entreprise.logo_url, entrepriseNom: entNom }),
  }
}

export async function sendRelanceJ7(
  facture: RelanceFacture,
  entreprise: RelanceEntreprise,
  client: RelanceClient,
): Promise<boolean> {
  try {
    const { subject, html } = buildRelanceEmail('j7', facture, entreprise, client)
    await sendEmail({
      to: { email: client.email, name: client.nom },
      subject,
      html,
      senderName: entreprise.nom || 'Nexartis',
    })
    return true
  } catch (err) {
    console.error('[sendRelanceJ7] error', err)
    return false
  }
}

export async function sendRelanceJ15(
  facture: RelanceFacture,
  entreprise: RelanceEntreprise,
  client: RelanceClient,
): Promise<boolean> {
  try {
    const { subject, html } = buildRelanceEmail('j15', facture, entreprise, client)
    await sendEmail({
      to: { email: client.email, name: client.nom },
      subject,
      html,
      senderName: entreprise.nom || 'Nexartis',
    })
    return true
  } catch (err) {
    console.error('[sendRelanceJ15] error', err)
    return false
  }
}

export async function sendRelanceJ30(
  facture: RelanceFacture,
  entreprise: RelanceEntreprise,
  client: RelanceClient,
): Promise<boolean> {
  try {
    const { subject, html } = buildRelanceEmail('j30', facture, entreprise, client)
    await sendEmail({
      to: { email: client.email, name: client.nom },
      subject,
      html,
      senderName: entreprise.nom || 'Nexartis',
    })
    return true
  } catch (err) {
    console.error('[sendRelanceJ30] error', err)
    return false
  }
}

// -------------------------------------------------------------------
// 6ter. Invitation d'un membre d'équipe (multi-utilisateur — Phase 2b)
// -------------------------------------------------------------------
// Envoyé par POST /api/equipe/inviter quand un dirigeant invite un
// collaborateur (commercial ou ouvrier) à rejoindre son entreprise.
// Le bouton pointe vers la page d'activation publique (création du
// mot de passe). Le lien expire au bout de 7 jours.
// -------------------------------------------------------------------

interface InvitationEmailParams {
  to: string
  entrepriseNom: string
  /** Libellé humain du rôle (déjà résolu via ROLE_LABELS côté route). */
  role: string
  /** URL absolue d'activation (ex : https://nexartis.fr/auth/invitation/<token>). */
  inviteUrl: string
  /** Nom de la personne qui invite (facultatif). */
  inviterName?: string
  /** Date d'expiration de l'invitation (ISO ou Date). */
  expiresAt: string | Date
}

export async function sendInvitationEmail(params: InvitationEmailParams) {
  const { to, entrepriseNom, role, inviteUrl, inviterName, expiresAt } = params
  // Échappement HTML (anti-injection / anti-phishing) : entrepriseNom et
  // inviterName sont saisis par l'utilisateur → on ne les injecte JAMAIS bruts
  // dans le HTML de l'email. role vient de ROLE_LABELS (déjà sûr) mais on
  // l'échappe aussi par principe de défense en profondeur.
  const escapeHtml = (s: string) =>
    String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
  const entNom = entrepriseNom || 'votre entreprise' // brut : sujet + nom d'expéditeur (texte simple, pas HTML)
  const entNomSafe = escapeHtml(entNom) // pour le corps HTML
  const roleSafe = escapeHtml(role)
  const expiresFmt = new Date(expiresAt).toLocaleDateString('fr-FR', {
    day: '2-digit', month: 'long', year: 'numeric',
  })
  const invitedByLine = inviterName
    ? `<strong>${escapeHtml(inviterName)}</strong> vous invite à rejoindre`
    : `Vous êtes invité(e) à rejoindre`

  const body = `
    <h2 style="margin:0 0 16px;font-size:24px;color:#0f1a3a;font-weight:800;letter-spacing:-0.01em;line-height:1.25;">Vous êtes invité(e) sur Nexartis</h2>

    <p style="font-size:15px;color:#475569;line-height:1.75;margin:0 0 14px;">
      Bonjour,
    </p>

    <p style="font-size:15px;color:#475569;line-height:1.75;margin:0 0 14px;">
      ${invitedByLine} l'espace de travail de <strong>${entNomSafe}</strong> sur Nexartis,
      l'outil de gestion pensé pour les artisans.
    </p>

    <!-- Encart rôle -->
    <div style="background:#fff8f0;border:1px solid #f5c8a0;border-left:4px solid #e87a2a;border-radius:8px;padding:16px 20px;margin:22px 0;">
      <p style="margin:0 0 4px;font-size:12px;color:#9a3412;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;">Votre accès</p>
      <p style="margin:0;font-size:16px;color:#0f1a3a;font-weight:700;line-height:1.4;">${roleSafe}</p>
    </div>

    <p style="font-size:15px;color:#475569;line-height:1.75;margin:0 0 8px;">
      Pour activer votre compte, cliquez sur le bouton ci-dessous et choisissez votre mot de passe.
    </p>

    ${btn('Activer mon compte', inviteUrl)}

    <!-- Lien de secours en clair : certains clients mail (mobile, pro) bloquent
         les boutons. On donne le lien copiable-collable. inviteUrl est généré
         côté serveur (UUID), pas une saisie utilisateur → href brut sûr. -->
    <p style="font-size:13px;color:#64748b;line-height:1.7;margin:4px 0 0;word-break:break-all;">
      Si le bouton ne fonctionne pas, copiez-collez ce lien dans votre navigateur :<br/>
      <a href="${inviteUrl}" style="color:#2563eb;text-decoration:underline;">${escapeHtml(inviteUrl)}</a>
    </p>

    <p style="font-size:13px;color:#94a3b8;line-height:1.7;margin:20px 0 0;">
      Cette invitation expire le <strong>${expiresFmt}</strong>.<br/>
      Si vous n'êtes pas concerné(e) par cette invitation, vous pouvez ignorer cet email.
    </p>`

  return sendEmail({
    to: { email: to, name: to },
    // L'employé voit « [Entreprise] via Nexartis » comme expéditeur → confiance
    // accrue, moins de risque spam (P0-6).
    senderName: `${entNom} via Nexartis`,
    subject: `Invitation à rejoindre ${entNom} sur Nexartis`,
    html: layout(body, {
      entrepriseNom: 'Nexartis',
      logoUrl: 'https://nexartis.fr/images/logo-nexartis.png',
    }),
  })
}

// -------------------------------------------------------------------
// 7. Alerte admin : nouvelle inscription
// -------------------------------------------------------------------

interface NewSignupAlertParams {
  email: string
  prenom?: string
  nom?: string
  entreprise?: string
  metier?: string
  telephone?: string
  ville?: string
}

export async function sendNewSignupAlert(params: NewSignupAlertParams) {
  const adminEmail = process.env.ADMIN_NOTIFY_EMAIL || 'contact.nexartis@gmail.com'
  const fullName = [params.prenom, params.nom].filter(Boolean).join(' ') || '—'
  const dateFmt = new Date().toLocaleDateString('fr-FR', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  })

  const row = (label: string, value: string | undefined) => `
    <tr>
      <td style="padding:8px 0;font-size:13px;color:#64748b;width:140px;">${label}</td>
      <td style="padding:8px 0;font-size:14px;color:#1e293b;font-weight:600;">${value || '<span style="color:#cbd5e1;font-weight:400;">non renseigné</span>'}</td>
    </tr>`

  const body = `
    <h2 style="margin:0 0 8px;font-size:20px;color:#1e293b;">Nouvelle inscription Nexartis</h2>
    <p style="font-size:14px;color:#64748b;line-height:1.6;margin-bottom:20px;">
      Un nouvel utilisateur vient de s'inscrire sur la plateforme.
    </p>

    <div style="background:#f8fafc;border:1px solid #e5e7eb;border-radius:8px;padding:16px 20px;margin:8px 0 20px;">
      <table style="width:100%;border-collapse:collapse;">
        ${row('Date', dateFmt)}
        ${row('Email', params.email)}
        ${row('Nom complet', fullName)}
        ${row('Entreprise', params.entreprise)}
        ${row('Métier', params.metier)}
        ${row('Téléphone', params.telephone)}
        ${row('Ville', params.ville)}
      </table>
    </div>

    ${btn('Voir dans le panneau admin', 'https://nexartis.fr/dashboard/admin')}

    <p style="font-size:12px;color:#94a3b8;margin-top:24px;line-height:1.6;">
      Vous recevez cet email automatique parce que vous êtes administrateur de Nexartis.
    </p>`

  return sendEmail({
    to: { email: adminEmail, name: 'Admin Nexartis' },
    subject: `Nouvelle inscription : ${fullName !== '—' ? fullName : params.email}`,
    html: layout(body, { entrepriseNom: 'Nexartis' }),
  })
}

// -------------------------------------------------------------------
// 9. Rappel d'expiration d'une certification / assurance (J-30 / J-15)
// -------------------------------------------------------------------
// Envoye par /api/cron/certifications-rappels a l'ARTISAN (email de
// l'entreprise). Un seul email par palier et par certification.
// -------------------------------------------------------------------

export interface RappelCertificationParams {
  to: { email: string; name?: string }
  intitule: string
  organisme?: string | null
  numero?: string | null
  dateExpiration: string // ISO date (YYYY-MM-DD)
  joursRestants: number
  entrepriseNom?: string
  logoUrl?: string
}
export async function sendRappelCertification(params: RappelCertificationParams): Promise<boolean> {
  try {
    const entNom = params.entrepriseNom || 'Nexartis'
    const expFmt = new Date(`${params.dateExpiration.slice(0, 10)}T00:00:00Z`).toLocaleDateString('fr-FR', {
      day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC',
    })
    const j = params.joursRestants
    const urgent = j <= 15
    const cardTone = urgent ? '#fef2f2' : '#fff7ed'
    const cardBorder = urgent ? '#fecaca' : '#fdba74'
    const cardAccent = urgent ? '#b91c1c' : '#c2410c'
    const delaiTxt = j <= 0
      ? "expire aujourd'hui"
      : `expire dans ${j} jour${j > 1 ? 's' : ''}`

    const lignes: string[] = []
    if (params.organisme) {
      lignes.push(`<tr><td style="font-size:14px;color:#64748b;padding:6px 0;">Organisme</td><td style="font-size:14px;color:#1e293b;font-weight:600;text-align:right;padding:6px 0;">${params.organisme}</td></tr>`)
    }
    if (params.numero) {
      lignes.push(`<tr><td style="font-size:14px;color:#64748b;padding:6px 0;">Numero</td><td style="font-size:14px;color:#1e293b;font-weight:600;text-align:right;padding:6px 0;">${params.numero}</td></tr>`)
    }
    lignes.push(`<tr><td style="font-size:14px;color:#64748b;padding:6px 0;">Date d'expiration</td><td style="font-size:14px;color:${cardAccent};font-weight:700;text-align:right;padding:6px 0;">${expFmt}</td></tr>`)

    const body = `
    <h2 style="margin:0 0 12px;font-size:22px;color:#0f1a3a;font-weight:800;">Votre certification expire bientot</h2>
    <p style="font-size:15px;color:#475569;line-height:1.7;">Bonjour,</p>
    <p style="font-size:15px;color:#475569;line-height:1.7;">
      Votre certification / assurance <strong>${params.intitule}</strong> ${delaiTxt}.
      Pensez a la renouveler pour rester couvert et conforme sur vos chantiers.
    </p>

    <div style="background:${cardTone};border:1px solid ${cardBorder};border-radius:8px;padding:16px 20px;margin:22px 0;">
      <p style="margin:0 0 10px;font-size:12px;color:${cardAccent};font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">${params.intitule}</p>
      <table style="width:100%;border-collapse:collapse;">
        ${lignes.join('')}
      </table>
    </div>

    <p style="font-size:15px;color:#475569;line-height:1.7;">
      Une fois renouvelee, pensez a mettre a jour la date dans Nexartis pour reactiver les rappels automatiques.
    </p>

    ${btn('Voir mes certifications', 'https://nexartis.fr/dashboard/parametres#certifications')}

    <div style="margin-top:28px;padding-top:18px;border-top:1px solid #e5e7eb;">
      <p style="margin:0;font-size:11px;color:#94a3b8;line-height:1.6;">
        Cet email a ete envoye automatiquement par Nexartis pour le compte de ${entNom}.
      </p>
    </div>`

    await sendEmail({
      to: { email: params.to.email, name: params.to.name || entNom },
      subject: `Votre certification ${params.intitule} expire bientot`,
      html: layout(body, { logoUrl: params.logoUrl, entrepriseNom: entNom }),
      senderName: 'Nexartis',
    })
    return true
  } catch (err) {
    console.error('[sendRappelCertification] error', err)
    return false
  }
}

// ---------------------------------------------------------------------------
// RAPPELS D'ECHEANCE D'ABONNEMENT (essai gratuit / acces offert)
// Ajoute le 27/08/2026.
//
// Avant cette date, AUCUN email n'avertissait l'utilisateur : l'essai de 14
// jours et les mois offerts se terminaient en silence, et l'artisan
// decouvrait la coupure en pleine journee de chantier, sans comprendre.
// C'est le meilleur levier de conversion identifie sur ce parcours : la
// personne est encore active au moment ou on lui parle.
// ---------------------------------------------------------------------------

export type MotifEcheance = 'trial' | 'offert'
export type EtapeRappel = 7 | 1 | -1

interface RappelEcheanceParams {
  to: { email: string; name?: string }
  entrepriseNom?: string | null
  logoUrl?: string | null
  motif: MotifEcheance
  /** 7 = J-7, 1 = dernier jour, -1 = acces deja termine. */
  etape: EtapeRappel
  /** Date de fin d'acces (ISO). */
  dateFin: string
}

/**
 * Envoie le rappel d'echeance correspondant a l'etape.
 * Renvoie true si l'email est parti (le cron ne pose son tampon qu'alors).
 */
export async function sendRappelEcheance(params: RappelEcheanceParams): Promise<boolean> {
  try {
    const entNom = nomAffichable(params.entrepriseNom)
    const finFmt = new Date(`${params.dateFin.slice(0, 10)}T00:00:00Z`).toLocaleDateString('fr-FR', {
      day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC',
    })
    const estOffert = params.motif === 'offert'
    const nomAcces = estOffert ? 'votre accès offert' : 'votre essai gratuit'

    // Ton progressif : informatif a J-7, direct le dernier jour, factuel apres.
    const urgent = params.etape !== 7
    const cardTone = urgent ? '#fef2f2' : '#eff6ff'
    const cardBorder = urgent ? '#fecaca' : '#bfdbfe'
    const cardAccent = urgent ? '#b91c1c' : '#1d4ed8'

    let titre: string
    let sujet: string
    let intro: string

    if (params.etape === 7) {
      titre = estOffert ? 'Votre accès offert se termine dans 7 jours' : 'Votre essai se termine dans 7 jours'
      sujet = estOffert ? 'Votre accès Nexartis se termine dans 7 jours' : 'Votre essai Nexartis se termine dans 7 jours'
      intro = `Petit point : ${nomAcces} à Nexartis se termine le <strong>${finFmt}</strong>. Vous avez encore une semaine pour en profiter pleinement.`
    } else if (params.etape === 1) {
      titre = estOffert ? "Dernier jour de votre accès offert" : "Dernier jour de votre essai gratuit"
      sujet = estOffert ? 'Dernier jour de votre accès Nexartis' : 'Dernier jour de votre essai Nexartis'
      intro = `${estOffert ? 'Votre accès offert' : 'Votre essai gratuit'} se termine <strong>demain (${finFmt})</strong>. Passé cette date, votre tableau de bord sera mis en pause.`
    } else {
      titre = estOffert ? 'Votre accès offert est terminé' : 'Votre essai gratuit est terminé'
      sujet = estOffert ? 'Votre accès Nexartis est terminé' : 'Votre essai Nexartis est terminé'
      intro = `${estOffert ? 'Votre accès offert' : 'Votre essai gratuit'} s'est terminé le <strong>${finFmt}</strong>. Votre tableau de bord est en pause, mais rien n'est perdu.`
    }

    const body = `
    <h2 style="margin:0 0 12px;font-size:22px;color:#0f1a3a;font-weight:800;">${titre}</h2>
    <p style="font-size:15px;color:#475569;line-height:1.7;">Bonjour${entNom ? ` ${entNom}` : ''},</p>
    <p style="font-size:15px;color:#475569;line-height:1.7;">${intro}</p>

    <div style="background:${cardTone};border:1px solid ${cardBorder};border-radius:8px;padding:16px 20px;margin:22px 0;">
      <p style="margin:0 0 6px;font-size:12px;color:${cardAccent};font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">Vos données sont conservées</p>
      <p style="margin:0;font-size:14px;color:#334155;line-height:1.7;">
        Vos devis, factures, clients et chantiers restent en sécurité. Ils vous attendent
        exactement comme vous les avez laissés, et redeviennent accessibles dès votre abonnement.
      </p>
    </div>

    <p style="font-size:15px;color:#475569;line-height:1.7;">
      L'abonnement démarre à <strong>15 &euro; HT par mois</strong>, sans engagement : vous résiliez
      quand vous voulez, en un clic, depuis votre espace.
    </p>

    ${btn('Choisir mon offre', 'https://nexartis.fr/dashboard/abonnement')}

    <p style="font-size:14px;color:#64748b;line-height:1.7;margin-top:22px;">
      Une question, un doute, une fonction qui vous manque&nbsp;? Répondez simplement à cet email,
      c'est une vraie personne qui vous lira.
    </p>

    <div style="margin-top:28px;padding-top:18px;border-top:1px solid #e5e7eb;">
      <p style="margin:0;font-size:11px;color:#94a3b8;line-height:1.6;">
        Cet email a été envoyé automatiquement par Nexartis à propos de votre compte.
      </p>
    </div>`

    await sendEmail({
      to: { email: params.to.email, name: params.to.name || entNom || params.to.email },
      subject: sujet,
      html: layout(body, { logoUrl: params.logoUrl || undefined, entrepriseNom: entNom || undefined }),
      senderName: 'Nexartis',
      replyTo: NEXARTIS_REPLY_TO,
    })
    return true
  } catch (err) {
    console.error('[sendRappelEcheance] error', err)
    return false
  }
}

// ---------------------------------------------------------------------------
// SEQUENCE D'ACTIVATION DES NOUVEAUX COMPTES
// Ajoutee le 27/08/2026, revue le 10/12/2026.
//
// Sequence : bienvenue a l'inscription (sendWelcomeEmail), puis J+3 et J+10
// (cron activation-nouveaux). But : savoir ou en est le nouvel inscrit et
// l'inviter a repondre. Le texte s'adapte selon qu'il a deja fait un devis.
// ---------------------------------------------------------------------------

/** Nom a afficher dans « Bonjour X » : rien si vide ou laisse par defaut. */
function nomAffichable(nom: string | null | undefined): string {
  const n = (nom || '').trim()
  if (!n || n.toLowerCase() === 'mon entreprise') return ''
  return n
}

interface ActivationParams {
  to: { email: string; name?: string }
  entrepriseNom?: string | null
  logoUrl?: string | null
  /** 3 = J+3 (prise en main), 10 = J+10 (ou en etes-vous ?). */
  etape: 3 | 10
  /** Nombre de devis deja crees par le compte. */
  nbDevis: number
  /** Jours restants d'essai, pour situer l'urgence sans la surjouer. */
  joursEssaiRestants: number | null
}

/** Email de suivi d'un nouveau compte (J+3 ou J+10). Renvoie true si parti. */
export async function sendActivationEmail(params: ActivationParams): Promise<boolean> {
  try {
    const entNom = nomAffichable(params.entrepriseNom)
    const j = params.joursEssaiRestants
    const aDesDevis = params.nbDevis > 0
    const p = 'font-size:15px;color:#475569;line-height:1.7;'

    let sujet: string
    let titre: string
    let corps: string
    let cta: { texte: string; url: string }

    if (params.etape === 3 && !aDesDevis) {
      sujet = 'Un coup de main pour démarrer sur Nexartis ?'
      titre = 'Comment se passe la prise en main&nbsp;?'
      corps = `
        <p style="${p}">
          Vous avez créé votre compte il y a quelques jours et vous n'avez pas encore fait de devis.
          Le plus simple pour savoir si Nexartis vous convient, c'est d'en faire <strong>un vrai</strong>,
          pour un vrai client. Comptez deux minutes.
        </p>
        <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;padding:16px 20px;margin:22px 0;">
          <p style="margin:0 0 10px;font-size:12px;color:#1d4ed8;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">Comment ça se passe</p>
          <p style="margin:0;font-size:14px;color:#334155;line-height:1.8;">
            1. Vous choisissez un client (ou vous le créez au passage).<br/>
            2. Vous ajoutez vos lignes&nbsp;: le catalogue de plus de 700 prestations vous les propose.<br/>
            3. La TVA, les mentions BTP et vos coordonnées sont ajoutées automatiquement.<br/>
            4. Vous envoyez&nbsp;: votre client signe depuis son téléphone, sans créer de compte.
          </p>
        </div>
        <p style="${p}">
          Si quelque chose vous bloque (une fonction qui manque, un écran pas clair, un doute sur la
          conformité), <strong>répondez à cet email</strong>. C'est moi qui vous lirai.
        </p>`
      cta = { texte: 'Créer mon premier devis', url: 'https://nexartis.fr/dashboard/devis/nouveau' }
    } else if (params.etape === 3) {
      sujet = 'Comment se passent vos débuts sur Nexartis ?'
      titre = 'Comment se passe la prise en main&nbsp;?'
      corps = `
        <p style="${p}">
          Vous avez créé votre compte il y a quelques jours et vous avez déjà fait votre premier devis&nbsp;: merci&nbsp;!
        </p>
        <p style="${p}">
          J'aimerais savoir comment ça se passe. Une fonction qui manque, un écran pas clair, un doute
          sur la conformité&nbsp;? <strong>Répondez à cet email</strong>, même en deux lignes. C'est moi qui vous lirai,
          et vos retours font évoluer le logiciel.
        </p>
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:16px 20px;margin:22px 0;">
          <p style="margin:0 0 10px;font-size:12px;color:#475569;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">Les raccourcis utiles</p>
          <p style="margin:0;font-size:14px;color:#334155;line-height:1.8;">
            &bull; Vous avez déjà vos clients ailleurs&nbsp;? Importez-les depuis un fichier Excel ou CSV.<br/>
            &bull; Vous chiffrez sur le chantier&nbsp;? Dictez votre devis à la voix.
          </p>
        </div>`
      cta = { texte: 'Ouvrir mon tableau de bord', url: 'https://nexartis.fr/dashboard' }
    } else {
      sujet = 'Où en êtes-vous avec Nexartis ?'
      titre = 'Où en êtes-vous&nbsp;?'
      const constat = aDesDevis
        ? `Cela fait dix jours que vous avez créé votre compte, et vous avez déjà fait ${params.nbDevis} devis.`
        : `Cela fait dix jours que vous avez créé votre compte, et vous n'avez pas encore fait de devis. C'est peut-être le manque de temps&nbsp;: c'est le quotidien du bâtiment.`
      corps = `
        <p style="${p}">${constat}</p>
        <p style="${p}">
          J'aimerais savoir où vous en êtes. Trois questions, répondez simplement à cet email&nbsp;:
        </p>
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:16px 20px;margin:22px 0;">
          <p style="margin:0;font-size:14px;color:#334155;line-height:1.8;">
            1. Qu'est-ce qui vous plaît ou vous fait gagner du temps&nbsp;?<br/>
            2. Qu'est-ce qui vous freine ou vous agace&nbsp;?<br/>
            3. Quelle fonction vous manque le plus&nbsp;?
          </p>
        </div>
        <p style="${p}">Je lis chaque réponse moi-même, et je vous réponds.</p>`
      cta = aDesDevis
        ? { texte: 'Ouvrir mon tableau de bord', url: 'https://nexartis.fr/dashboard' }
        : { texte: 'Créer mon premier devis', url: 'https://nexartis.fr/dashboard/devis/nouveau' }
    }

    const rappelEssai = (j !== null && j >= 0)
      ? `<p style="font-size:14px;color:#64748b;line-height:1.7;">Il vous reste ${j} jour${j > 1 ? 's' : ''} d'essai gratuit, sans carte bancaire.</p>`
      : ''

    const unsubUrl = buildUnsubscribeUrl(params.to.email)

    const body = `
    <h2 style="margin:0 0 12px;font-size:22px;color:#0f1a3a;font-weight:800;">${titre}</h2>
    <p style="${p}">Bonjour${entNom ? ` ${entNom}` : ''},</p>
    ${corps}
    ${btn(cta.texte, cta.url)}
    ${rappelEssai}
    <p style="font-size:14px;color:#0f1a3a;line-height:1.6;margin-top:24px;border-top:1px solid #e5e7eb;padding-top:20px;">
      <strong style="font-size:15px;">Jérémy Schmitt</strong><br/>
      <span style="color:#64748b;font-size:13px;">Fondateur — Nexartis</span>
    </p>`

    await sendEmail({
      to: { email: params.to.email, name: params.to.name || entNom || params.to.email },
      subject: sujet,
      html: layout(body, {
        entrepriseNom: 'Nexartis',
        logoUrl: 'https://nexartis.fr/images/logo-nexartis.png',
        unsubscribeUrl: unsubUrl,
      }),
      senderName: 'Nexartis',
      listUnsubscribeUrl: unsubUrl,
      replyTo: NEXARTIS_REPLY_TO,
    })
    return true
  } catch (err) {
    console.error('[sendActivationEmail] error', err)
    return false
  }
}
