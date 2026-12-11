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
        intro="Tous vos envois programmés seront mis en pause : vous ne recevrez plus le cours par e-mail. Vos alertes de prix ne changent pas."
        actionLabel="Arrêter tous mes envois"
        successTitle="Envois arrêtés"
        successText="Vous ne recevrez plus le cours par e-mail. Vous pouvez réactiver vos envois à tout moment depuis votre compte."
      />
    </Suspense>
  );
}
