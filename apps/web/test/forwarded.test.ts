import { describe, expect, it } from "vitest";
import { clientIp, clientProto, ipMatches, isTrusted, normalizeIp, PEER_HEADER } from "@/lib/forwarded";

const h = (o: Record<string, string>) => new Headers(o);

describe("ipMatches", () => {
  it("matches exact v4, CIDR and v4-mapped v6", () => {
    expect(ipMatches("100.82.162.109", "100.82.162.109")).toBe(true);
    expect(ipMatches("10.1.2.3", "10.0.0.0/8")).toBe(true);
    expect(ipMatches("11.1.2.3", "10.0.0.0/8")).toBe(false);
    expect(ipMatches("::ffff:172.30.0.5", "172.30.0.0/16")).toBe(true);
    expect(ipMatches("1.2.3.4", "0.0.0.0/0")).toBe(true);
  });
  it("matches v6 and rejects junk", () => {
    expect(ipMatches("fd7a:115c:a1e0::1", "fd7a:115c:a1e0::/48")).toBe(true);
    expect(ipMatches("fd7a:115d::1", "fd7a:115c:a1e0::/48")).toBe(false);
    expect(ipMatches("::1", "::1")).toBe(true);
    expect(ipMatches("not-an-ip", "10.0.0.0/8")).toBe(false);
    expect(ipMatches("10.0.0.1", "10.0.0.0/33")).toBe(false);
    expect(ipMatches("999.0.0.1", "0.0.0.0/0")).toBe(false);
  });
  it("normalizes brackets and zones", () => {
    expect(normalizeIp("[fe80::1%eth0]")).toBe("fe80::1");
    expect(normalizeIp("::FFFF:10.0.0.1")).toBe("10.0.0.1");
  });
});

describe("clientIp", () => {
  const trusted = ["100.82.162.109", "172.30.0.0/16"];
  it("ignores X-Forwarded-For from an untrusted peer", () => {
    expect(clientIp(h({ [PEER_HEADER]: "203.0.113.9", "x-forwarded-for": "1.1.1.1" }), trusted)).toBe("203.0.113.9");
  });
  it("walks X-Forwarded-For from the right past trusted hops", () => {
    expect(clientIp(h({ [PEER_HEADER]: "100.82.162.109", "x-forwarded-for": "6.6.6.6, 198.51.100.7" }), trusted)).toBe("198.51.100.7");
    expect(clientIp(h({ [PEER_HEADER]: "::ffff:172.30.0.2", "x-forwarded-for": "198.51.100.7, 100.82.162.109" }), trusted)).toBe("198.51.100.7");
  });
  it("falls back to the peer with no header, and 'unknown' with no peer", () => {
    expect(clientIp(h({ [PEER_HEADER]: "100.82.162.109" }), trusted)).toBe("100.82.162.109");
    expect(clientIp(h({ "x-forwarded-for": "1.1.1.1" }), trusted)).toBe("unknown");
  });
  it("trusts X-Forwarded-Proto only from a trusted peer", () => {
    expect(clientProto(h({ [PEER_HEADER]: "100.82.162.109", "x-forwarded-proto": "https" }), trusted)).toBe("https");
    expect(clientProto(h({ [PEER_HEADER]: "203.0.113.9", "x-forwarded-proto": "https" }), trusted)).toBe("http");
    expect(isTrusted("203.0.113.9", [])).toBe(false);
  });
});
