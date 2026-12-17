import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

const nextConfig: NextConfig = {
  images: {
  remotePatterns: [
    {
      protocol: "https",
      hostname: "coin-images.coingecko.com",
      pathname: "/**",
    },
    {
      protocol: "https",
      hostname: "assets.coingecko.com",
      pathname: "/**",
    },
  ],
},

  webpack: (config) => {
    config.watchOptions = {
      poll: 1000,
      aggregateTimeout: 300,
    };
    return config;
  },
};

// Sends the browser's source maps to Sentry at build time, so that errors show
// the real code, then removes them from the site. Without SENTRY_AUTH_TOKEN
// (CI, development), nothing is uploaded and the build works the same.
export default withSentryConfig(nextConfig, {
  org: "none-zcz",
  project: "crypto-explorer-web",
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  // Don't report this build's own problems to Sentry's project.
  telemetry: false,
  bundleSizeOptimizations: {
    // Errors only: tracing would add headers to every call to the API.
    excludeTracing: true,
    excludeDebugStatements: true,
    excludeReplayIframe: true,
    excludeReplayShadowDom: true,
    excludeReplayWorker: true,
  },
});