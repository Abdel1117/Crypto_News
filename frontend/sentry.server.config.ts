import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "@/app/lib/monitoring/options";

// Errors on the Next server: pages it renders, route handlers, proxy.ts.
const options = sentryOptions(process.env.NEXT_PUBLIC_SENTRY_DSN, process.env.NODE_ENV);
if (options) Sentry.init(options);
