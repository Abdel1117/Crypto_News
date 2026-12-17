import type { BrowserOptions } from "@sentry/nextjs";
import { scrubBreadcrumb, scrubEvent } from "./scrub";

/** What both inits share: the browser's and the Next server's. */
export type SentryOptions = Pick<
  BrowserOptions,
  "dsn" | "environment" | "dataCollection" | "beforeSend" | "beforeBreadcrumb"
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
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  };
}
