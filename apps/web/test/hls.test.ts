import { describe, expect, it } from "vitest";
import { allowedStreamPath, mapUri, rewritePlaylist, stripSecrets } from "@/lib/hls";

const base = new URL("http://jellyfin:8096/");
const id = "0123456789abcdef0123456789abcdef";

describe("rewritePlaylist", () => {
  it("rewrites relative variant and segment URIs onto /api/v1/stream and drops api keys", () => {
    const master = ["#EXTM3U", '#EXT-X-STREAM-INF:BANDWIDTH=4000000,CODECS="avc1.640028,mp4a.40.2"', `main.m3u8?DeviceId=x&MediaSourceId=${id}&api_key=SECRET&PlaySessionId=p1`].join("\n");
    const out = rewritePlaylist(master, new URL(`http://jellyfin:8096/videos/${id}/master.m3u8?api_key=SECRET`), base);
    expect(out).toContain(`/api/v1/stream/videos/${id}/main.m3u8?DeviceId=x&MediaSourceId=${id}&PlaySessionId=p1`);
    expect(out).not.toMatch(/SECRET/);
    expect(out.split("\n")[1]).toContain("BANDWIDTH=4000000");
  });
  it("rewrites segments, absolute URLs and URI attributes; removes foreign hosts", () => {
    const media = [
      "#EXTM3U",
      '#EXT-X-MAP:URI="hls1/main/-1.mp4?ApiKey=SECRET"',
      '#EXT-X-MEDIA:TYPE=SUBTITLES,URI="https://evil.example/x.m3u8"',
      "#EXTINF:3.0,",
      "hls1/main/0.ts?runtimeTicks=0&ApiKey=SECRET",
      "#EXTINF:3.0,",
      `http://jellyfin:8096/videos/${id}/hls1/main/1.ts?x=1`,
      "https://cdn.example/seg.ts",
      "#EXT-X-ENDLIST",
    ].join("\n");
    const out = rewritePlaylist(media, new URL(`http://jellyfin:8096/videos/${id}/main.m3u8`), base).split("\n");
    expect(out[1]).toBe(`#EXT-X-MAP:URI="/api/v1/stream/videos/${id}/hls1/main/-1.mp4"`);
    expect(out[2]).toContain('URI=""');
    expect(out[4]).toBe(`/api/v1/stream/videos/${id}/hls1/main/0.ts?runtimeTicks=0`);
    expect(out[6]).toBe(`/api/v1/stream/videos/${id}/hls1/main/1.ts?x=1`);
    expect(out[7]).toMatch(/^#/);
    expect(out.join("\n")).not.toMatch(/SECRET|cdn\.example|evil/);
  });
  it("honours a Jellyfin base path", () => {
    const b = new URL("http://host:8096/jf/");
    expect(mapUri("main.m3u8?a=1", new URL(`http://host:8096/jf/Videos/${id}/master.m3u8`), b)).toBe(`/api/v1/stream/Videos/${id}/main.m3u8?a=1`);
    expect(mapUri("/other/x.ts", new URL(`http://host:8096/jf/Videos/${id}/master.m3u8`), b)).toBeNull();
  });
  it("strips every key-like parameter", () => {
    expect(stripSecrets(new URLSearchParams("api_key=1&ApiKey=2&X-Emby-Token=3&token=4&keep=5")).toString()).toBe("keep=5");
  });
});

describe("allowedStreamPath", () => {
  it("allows only media paths", () => {
    expect(allowedStreamPath(`Videos/${id}/stream.mp4`)).toBe(true);
    expect(allowedStreamPath(`videos/${id}/master.m3u8`)).toBe(true);
    expect(allowedStreamPath(`videos/${id}/hls1/main/12.ts`)).toBe(true);
    expect(allowedStreamPath(`Audio/${id}/universal`)).toBe(true);
    expect(allowedStreamPath(`Users/${id}/Items`)).toBe(false);
    expect(allowedStreamPath("System/Info")).toBe(false);
    expect(allowedStreamPath(`Videos/${id}/../../System/Info`)).toBe(false);
    expect(allowedStreamPath(`Videos/${id}/stream.mp4/extra`)).toBe(false);
  });
});
