// @vitest-environment jsdom
import { expect, it, vi, afterEach } from "vitest";
import { nativeTimeline } from "../src/subtitle-native";
import { ccVisible, SubtitleSource } from "../src/subtitle-source";
import { manual } from "./subtitle-fixtures";
import type { Player, CaptionTrack } from "../src/player";
const open = XMLHttpRequest.prototype.open;
afterEach(() => {
  vi.unstubAllGlobals();
  expect(XMLHttpRequest.prototype.open).toBe(open);
});
function player() {
  const p = document.createElement("div") as Player;
  let active: CaptionTrack = { languageCode: "en" };
  p.getVideoData = () => ({ video_id: "fixture" });
  p.getOption = () => active;
  p.isSubtitlesOn = () => true;
  p.setOption = vi.fn((_module, _key, value) => {
    active = value as CaptionTrack;
  });
  return p;
}
it("uses mobile CC state and only observes a matching response before restoring the original track", async () => {
  const p = player(),
    abort = new AbortController();
  expect(ccVisible(p)).toBe(true);
  const promise = nativeTimeline(
    p,
    "fixture",
    { languageCode: "zh-CN" },
    abort.signal,
  );
  const unrelated = new XMLHttpRequest();
  unrelated.open("GET", "/api/timedtext?v=other&lang=zh-CN&fmt=json3");
  expect(XMLHttpRequest.prototype.open).not.toBe(open);
  const request = new XMLHttpRequest();
  request.open("GET", "/api/timedtext?v=fixture&lang=zh-CN&fmt=json3");
  expect(XMLHttpRequest.prototype.open).toBe(open);
  Object.defineProperties(request, {
    status: { value: 200 },
    response: { value: JSON.stringify(manual) },
  });
  request.dispatchEvent(new Event("load"));
  expect(await promise).toHaveLength(2);
  expect(p.getOption?.("captions", "track")).toEqual({ languageCode: "en" });
});
it("restores the request handler on cancellation without overriding manual selection", async () => {
  const p = player(),
    abort = new AbortController();
  const promise = nativeTimeline(
    p,
    "fixture",
    { languageCode: "fr" },
    abort.signal,
  );
  p.setOption?.("captions", "track", { languageCode: "de" });
  abort.abort();
  await expect(promise).rejects.toThrow();
  expect(p.getOption?.("captions", "track")).toEqual({ languageCode: "de" });
});
it("does not switch tracks again if CC was manually turned off during fallback", async () => {
  const p = player(), abort = new AbortController();
  const promise = nativeTimeline(p, "fixture", { languageCode: "fr" }, abort.signal);
  p.isSubtitlesOn = () => false;
  abort.abort();
  await expect(promise).rejects.toThrow();
  expect(p.setOption).toHaveBeenCalledTimes(1);
});
it("deduplicates empty direct responses and asks the native player to reload the active track", async () => {
  const p = player(),
    abort = new AbortController();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("")),
  );
  const source = new SubtitleSource(abort.signal, p, "fixture");
  const track = {
    languageCode: "en",
    baseUrl: "https://www.youtube.com/api/timedtext?v=fixture",
  };
  const promise = source.read(track);
  expect(source.read(track)).toBe(promise);
  await vi.waitFor(() =>
    expect(p.setOption).toHaveBeenCalledWith("captions", "reload", true),
  );
  abort.abort();
  await expect(promise).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(1);
});
