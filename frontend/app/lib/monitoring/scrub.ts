/**
 * What the site sends to Sentry, and what it never sends.
 *
 * The SDK is told to collect no user, cookie, header, query or body (see
 * options.ts). What can still slip through is filtered here: the token that
 * email links carry in their URL (valid for a year), and email addresses in
 * error messages.
 */

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const EMAIL_MASK = "[email]";

/** Only the fields filtered here: the module doesn't depend on the SDK. */
export interface ScrubbableBreadcrumb {
  message?: string;
  data?: Record<string, unknown>;
}

export interface ScrubbableEvent {
  message?: string;
  request?: { url?: string };
  exception?: { values?: { value?: string }[] };
  breadcrumbs?: ScrubbableBreadcrumb[];
}

const BREADCRUMB_URLS = ["url", "from", "to"];

function maskEmails<T>(value: T): T {
  return (typeof value === "string" ? value.replace(EMAIL, EMAIL_MASK) : value) as T;
}

/** The URL without what follows "?" or "#". */
export function stripQuery(url: string): string {
  return url.split("#", 1)[0].split("?", 1)[0];
}

export function scrubBreadcrumb<T extends ScrubbableBreadcrumb>(crumb: T): T | null {
  if (crumb.message !== undefined) crumb.message = maskEmails(crumb.message);
  const data = crumb.data;
  if (data) {
    for (const key of BREADCRUMB_URLS) {
      if (typeof data[key] === "string") data[key] = stripQuery(data[key]);
    }
    // What the page logged to the console.
    if (Array.isArray(data.arguments)) data.arguments = data.arguments.map(maskEmails);
  }
  return crumb;
}

export function scrubEvent<T extends ScrubbableEvent>(event: T): T {
  if (event.message !== undefined) event.message = maskEmails(event.message);
  if (event.request?.url) event.request.url = stripQuery(event.request.url);
  for (const value of event.exception?.values ?? []) {
    if (value.value !== undefined) value.value = maskEmails(value.value);
  }
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs
      .map((crumb) => scrubBreadcrumb(crumb))
      .filter((crumb): crumb is NonNullable<typeof crumb> => crumb !== null);
  }
  return event;
}
