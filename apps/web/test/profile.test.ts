import { describe, expect, it } from "vitest";
import { deviceProfile, playMode } from "@/lib/profile";

describe("deviceProfile", () => {
  it("always offers H.264/AAC and HLS transcoding, never MKV direct play", () => {
    const p = deviceProfile({ video: [], audio: [] });
    expect(p.DirectPlayProfiles[0].VideoCodec).toContain("h264");
    expect(p.TranscodingProfiles[0]).toMatchObject({ Protocol: "hls", Type: "Video" });
    expect(p.DirectPlayProfiles.some((d) => d.Container.includes("mkv"))).toBe(false);
  });
  it("adds what the browser reports, ignores junk, clamps the bitrate", () => {
    const p = deviceProfile({ video: ["hevc", "vp9", "evil"], audio: ["opus", "flac"], maxBitrate: 1e12 });
    expect(p.DirectPlayProfiles[0].VideoCodec).toBe("h264,hevc");
    expect(p.DirectPlayProfiles.some((d) => d.Container === "webm")).toBe(true);
    expect(p.MaxStreamingBitrate).toBe(200_000_000);
    expect(JSON.stringify(p)).not.toContain("evil");
  });
  it("prefers direct play, then remux, then transcode", () => {
    expect(playMode({ SupportsDirectPlay: true, SupportsDirectStream: true })).toBe("direct");
    expect(playMode({ SupportsDirectPlay: false, SupportsDirectStream: true })).toBe("remux");
    expect(playMode({})).toBe("transcode");
  });
});
