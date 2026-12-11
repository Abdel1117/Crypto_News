import type { Metadata } from "next";
import { Suspense } from "react";
import EmailLinkAction from "@/app/components/EmailLink/EmailLinkAction";

export const metadata: Metadata = {
  title: "Désactiver mes alertes",
  robots: { index: false, follow: false },
};

export default function UnsubscribePage() {
  return (
    <Suspense>
      <EmailLinkAction
        path="/alerts/unsubscribe"
        title="Désactiver mes alertes"
        intro="Toutes vos alertes de prix seront désactivées : vous ne recevrez plus d’e-mail d’alerte."
        actionLabel="Désactiver toutes mes alertes"
        successTitle="Alertes désactivées"
        successText="Vous ne recevrez plus d’e-mail d’alerte. Vous pouvez réactiver vos alertes à tout moment depuis votre compte."
      />
    </Suspense>
  );
}
