import { socialMeta } from '@/lib/seo'
import type { Metadata } from "next";

const PAGE_TITLE = "Planning chantier artisan : alertes de conflits | Nexartis"
const PAGE_DESCRIPTION =
  "Planning chantier artisan avec glisser-déposer, alertes de conflits automatiques et vue équipe en temps réel. Inclus dans l'offre à 25 € HT/mois."

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: {
    canonical: '/planning-chantier-intelligent',
  },
  ...socialMeta({ title: PAGE_TITLE, description: PAGE_DESCRIPTION, path: '/planning-chantier-intelligent' }),
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
