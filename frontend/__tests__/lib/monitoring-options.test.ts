import { describe, expect, it } from "vitest";
import { sentryOptions } from "@/app/lib/monitoring/options";
import { scrubBreadcrumb, scrubEvent } from "@/app/lib/monitoring/scrub";

const DSN = "https://public@o1.ingest.de.sentry.io/2";

describe("sentryOptions", () => {
  it("is null without a DSN", () => {
    expect(sentryOptions(undefined, "production")).toBeNull();
    expect(sentryOptions("", "production")).toBeNull();
  });

  it("collects errors only", () => {
    const options = sentryOptions(DSN, "production");
    expect(Object.keys(options ?? {}).sort()).toEqual(
      ["beforeBreadcrumb", "beforeSend", "dataCollection", "dsn", "environment", "integrations"],
    );
    expect(options).toMatchObject({ dsn: DSN, environment: "production" });
  });

  it("sends no user, cookie, header, query or body", () => {
    expect(sentryOptions(DSN, "production")?.dataCollection).toEqual({
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      urlQueryParams: false,
      httpBodies: [],
    });
  });

  // Release health would send a session, with the visitor's IP, on every page
  // view: dormant without a release today, but errors only means errors only.
  it("sends no session on page views", () => {
    const integrations = sentryOptions(DSN, "production")?.integrations;
    expect(typeof integrations).toBe("function");
    const defaults = [{ name: "InboundFilters" }, { name: "BrowserSession" }, { name: "Dedupe" }];
    const kept = (integrations as (d: typeof defaults) => typeof defaults)(defaults);
    expect(kept.map((i) => i.name)).toEqual(["InboundFilters", "Dedupe"]);
  });

  it("uses the filters", () => {
    const options = sentryOptions(DSN, "production");
    expect(options?.beforeSend).toBe(scrubEvent);
    expect(options?.beforeBreadcrumb).toBe(scrubBreadcrumb);
  });
});
