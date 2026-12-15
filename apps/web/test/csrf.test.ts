import { describe, expect, it } from "vitest";
import { crossOrigin, csrfOk } from "@/lib/csrf";

const O = "https://obelisk.test";
describe("csrf", () => {
  it("lets safe methods through", () => {
    expect(csrfOk("GET", new Headers({ origin: "https://evil.example" }), O)).toBe(true);
    expect(crossOrigin("GET", new Headers({ origin: "https://evil.example" }), O)).toBe(false);
  });
  it("requires the exact public origin on writes", () => {
    expect(csrfOk("POST", new Headers({ origin: O }), O)).toBe(true);
    expect(csrfOk("POST", new Headers({ origin: "https://evil.example" }), O)).toBe(false);
    expect(csrfOk("DELETE", new Headers({ origin: "http://obelisk.test" }), O)).toBe(false);
    expect(csrfOk("PUT", new Headers({ origin: "null" }), O)).toBe(false);
    expect(crossOrigin("POST", new Headers({ origin: "https://evil.example" }), O)).toBe(true);
  });
  it("without Origin accepts only Sec-Fetch-Site: same-origin", () => {
    expect(csrfOk("POST", new Headers({ "sec-fetch-site": "same-origin" }), O)).toBe(true);
    expect(csrfOk("POST", new Headers({ "sec-fetch-site": "cross-site" }), O)).toBe(false);
    expect(csrfOk("POST", new Headers(), O)).toBe(false);
  });
});
