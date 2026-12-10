import { socialMeta } from '@/lib/seo'
import type { Metadata } from "next";

const PAGE_TITLE = "Tarifs Nexartis : 15 € ou 25 € HT par mois, sans engagement"
const PAGE_DESCRIPTION =
  "Tarifs Nexartis : 15 € HT ou 25 € HT par mois, sans engagement ni surprise. Essai gratuit de 14 jours sans carte bancaire. Comparez les offres."

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: {
    canonical: "/tarifs",
  },
  ...socialMeta({ title: PAGE_TITLE, description: PAGE_DESCRIPTION, path: '/tarifs' }),
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
