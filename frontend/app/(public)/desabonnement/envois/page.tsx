import type { Metadata } from "next";
import { Suspense } from "react";
import EmailLinkAction from "@/app/components/EmailLink/EmailLinkAction";

export const metadata: Metadata = {
  title: "Arrêter mes envois programmés",
  robots: { index: false, follow: false },
};

export default function StopSchedulesPage() {
  return (
    <Suspense>
      <EmailLinkAction
        path="/price-schedules/unsubscribe"
        title="Arrêter mes envois programmés"
        intro="Tous tes envois programmés seront mis en pause : tu ne recevras plus le cours par e-mail. Tes alertes de prix ne changent pas."
        actionLabel="Arrêter tous mes envois"
        successTitle="Envois arrêtés"
        successText="Tu ne recevras plus le cours par e-mail. Tu peux réactiver tes envois à tout moment depuis ton compte."
      />
    </Suspense>
  );
}
