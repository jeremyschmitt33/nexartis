import type { Metadata } from 'next'

const SITE_URL = 'https://nexartis.fr'

const DEFAULT_OG_IMAGE = {
  url: '/og-image.jpg',
  width: 1200,
  height: 630,
  alt: 'Nexartis - Logiciel de gestion pour artisans',
}

/**
 * Balises Open Graph + Twitter alignées sur le title et la meta description
 * de la page. Sans ça, une page qui ne déclare pas `openGraph` / `twitter`
 * hérite de ceux de l'accueil (app/layout.tsx) : partages et cartes X
 * affichent alors le titre de la home sur toutes les pages.
 */
export function socialMeta({
  title,
  description,
  path,
  type = 'website',
  image,
}: {
  title: string
  description: string
  path: string
  type?: 'website' | 'article'
  image?: string
}): Pick<Metadata, 'openGraph' | 'twitter'> {
  const images = image ? [{ url: image }] : [DEFAULT_OG_IMAGE]
  return {
    openGraph: {
      title,
      description,
      url: `${SITE_URL}${path}`,
      type,
      locale: 'fr_FR',
      siteName: 'Nexartis',
      images,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: images.map((i) => i.url),
    },
  }
}
