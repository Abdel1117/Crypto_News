import * as Sentry from "@sentry/nextjs";

export async function register() {
  // proxy.ts runs on Node.js with Next 16: there is no edge runtime to set up.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
  }
}

// Errors of server components, route handlers and proxy.ts.
export const onRequestError = Sentry.captureRequestError;
