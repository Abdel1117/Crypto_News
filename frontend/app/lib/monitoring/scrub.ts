/**
 * What the site sends to Sentry, and what it never sends.
 *
 * The SDK is told to collect no user, cookie, header, query or body (see
 * options.ts). What can still slip through is filtered here: the token that
 * email links carry in their URL (valid for a year), and email addresses in
 * error messages.
 */

// Each part is bounded (to the lengths an address allows), or the pattern
// would backtrack over a long message without an address, for seconds.
const EMAIL = /[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,8}/g;
const EMAIL_MASK = "[email]";

/** Only the fields filtered here: the module doesn't depend on the SDK. */
export interface ScrubbableBreadcrumb {
  category?: string;
  message?: string;
  data?: Record<string, unknown>;
}

export interface ScrubbableEvent {
  message?: string;
  request?: { url?: string };
  exception?: {
    values?: {
      value?: string;
      stacktrace?: { frames?: { filename?: string; abs_path?: string }[] };
    }[];
  };
  breadcrumbs?: ScrubbableBreadcrumb[];
}

const BREADCRUMB_URLS = ["url", "from", "to"];
// A click is described by the element's CSS path, with these attributes: on
// this site they hold people's names (account menu, team list, comments).
const LABEL_ATTRIBUTES = /\[(aria-label|title|alt)="[^"]*"\]/g;

function maskEmails<T>(value: T): T {
  return (typeof value === "string" ? value.replace(EMAIL, EMAIL_MASK) : value) as T;
}

/** maskEmails through arrays and plain objects, such as an Error logged to the
 * console, which the breadcrumb holds as { message, stack }. */
function maskEmailsDeep(value: unknown, depth = 0): unknown {
  if (depth > 5) return value;
  if (Array.isArray(value)) return value.map((item) => maskEmailsDeep(item, depth + 1));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, maskEmailsDeep(item, depth + 1)]),
    );
  }
  return maskEmails(value);
}

/** The URL without what follows "?" or "#". */
export function stripQuery(url: string): string {
  return url.split("#", 1)[0].split("?", 1)[0];
}

export function scrubBreadcrumb<T extends ScrubbableBreadcrumb>(crumb: T): T | null {
  if (crumb.message !== undefined) crumb.message = maskEmails(crumb.message);
  if (crumb.category?.startsWith("ui.") && crumb.message) {
    crumb.message = crumb.message.replace(LABEL_ATTRIBUTES, "[$1]");
  }
  const data = crumb.data;
  if (data) {
    for (const key of BREADCRUMB_URLS) {
      if (typeof data[key] === "string") data[key] = stripQuery(data[key]);
    }
    // What the page logged to the console.
    if (Array.isArray(data.arguments)) data.arguments = maskEmailsDeep(data.arguments);
  }
  return crumb;
}

export function scrubEvent<T extends ScrubbableEvent>(event: T): T {
  if (event.message !== undefined) event.message = maskEmails(event.message);
  if (event.request?.url) event.request.url = stripQuery(event.request.url);
  for (const value of event.exception?.values ?? []) {
    if (value.value !== undefined) value.value = maskEmails(value.value);
    // An error without a stack gets the page's URL as its file name.
    for (const frame of value.stacktrace?.frames ?? []) {
      if (frame.filename) frame.filename = stripQuery(frame.filename);
      if (frame.abs_path) frame.abs_path = stripQuery(frame.abs_path);
    }
  }
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs
      .map((crumb) => scrubBreadcrumb(crumb))
      .filter((crumb): crumb is NonNullable<typeof crumb> => crumb !== null);
  }
  return event;
}
