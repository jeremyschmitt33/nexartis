import { socialMeta } from '@/lib/seo'
import type { Metadata } from "next";

const PAGE_TITLE = "Devis et factures artisan : logiciel simple dès 15 € HT"
const PAGE_DESCRIPTION =
  "Devis et factures artisan en ligne : TVA automatique, acomptes et factures de situation, envoi par email. Essai gratuit 14 jours sans carte bancaire."

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: {
    canonical: '/logiciel-devis-factures',
  },
  ...socialMeta({ title: PAGE_TITLE, description: PAGE_DESCRIPTION, path: '/logiciel-devis-factures' }),
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
