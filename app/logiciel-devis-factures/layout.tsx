import { socialMeta } from '@/lib/seo'
import type { Metadata } from "next";

const PAGE_TITLE = "Devis et factures artisan : signature, TVA auto, Factur-X"
const PAGE_DESCRIPTION =
  "Devis et factures artisan en ligne : signature électronique, TVA automatique, acomptes et situations, format Factur-X. Essai 14 jours sans CB."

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
