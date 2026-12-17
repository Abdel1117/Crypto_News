"use client";

import { useEffect } from "react";
import * as Sentry from "@sentry/nextjs";
import "./globals.css";
import "./styles/nocturne.css";
import { StatusScreen } from "./ui/StatusScreen/StatusScreen";
import { ArrowsClockwiseIcon } from "./ui/NocturneIcons/NocturneIcons";

/**
 * Shown when the root layout itself fails: it replaces the whole document, so
 * it has its own <html>. error.tsx handles every other error.
 */
export default function GlobalError({
  error,
}: Readonly<{ error: Error & { digest?: string } }>) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="fr">
      <body className="nocturne antialiased">
        <StatusScreen
          code="Oups"
          title="Une erreur est survenue"
          actions={
            <button
              type="button"
              onClick={() => globalThis.location.reload()}
              className="n-btn n-btn-primary n-btn-lg min-h-12 sm:min-h-0"
            >
              <ArrowsClockwiseIcon />
              Recharger la page
            </button>
          }
        >
          Quelque chose s’est mal passé de notre côté. Rechargez la page pour
          réessayer.
        </StatusScreen>
      </body>
    </html>
  );
}
