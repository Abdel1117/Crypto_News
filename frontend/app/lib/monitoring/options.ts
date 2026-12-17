import type { BrowserOptions } from "@sentry/nextjs";
import { scrubBreadcrumb, scrubEvent } from "./scrub";

/** What both inits share: the browser's and the Next server's. */
export type SentryOptions = Pick<
  BrowserOptions,
  "dsn" | "environment" | "dataCollection" | "integrations" | "beforeSend" | "beforeBreadcrumb"
>;

/**
 * Errors only: no tracing (left out of the bundle by next.config.ts), no
 * Session Replay, no logs. Nothing about the visitor is collected, so the SDK
 * needs no consent: it stores nothing in the browser either. Null without a
 * DSN, and then nothing starts.
 */
export function sentryOptions(
  dsn: string | undefined,
  environment: string | undefined,
): SentryOptions | null {
  if (!dsn) return null;
  return {
    dsn,
    environment,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      urlQueryParams: false,
      httpBodies: [],
    },
    // Release health would send a session, with the visitor's IP, on every
    // page view as soon as the build knows its release.
    integrations: (defaults) => defaults.filter((integration) => integration.name !== "BrowserSession"),
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  };
}
