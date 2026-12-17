import { afterEach } from "vitest";
import { cleanup, configure } from "@testing-library/react";
import { TextDecoder, TextEncoder } from "node:util";
globalThis.TextEncoder ??= TextEncoder as unknown as typeof globalThis.TextEncoder;
globalThis.TextDecoder ??= TextDecoder as unknown as typeof globalThis.TextDecoder;

// How long findBy… and waitFor wait. The default, 1 s, is too short when many test
// files share a few CPUs, as in CI: finding a button by its role can take 1 s by
// itself there, and the coin search waits 300 ms before it starts. A test that
// passes is no slower.
configure({ asyncUtilTimeout: 5000 });

afterEach(() => {
  cleanup();
});