import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "@/app/lib/monitoring/options";

// Errors in the browser. NEXT_PUBLIC_SENTRY_DSN is read at build time.
const options = sentryOptions(process.env.NEXT_PUBLIC_SENTRY_DSN, process.env.NODE_ENV);
if (options) Sentry.init(options);
