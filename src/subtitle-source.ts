import {
  fromTrack,
  maxBytes,
  parseJson,
  parseFile,
  type Cue,
} from "./subtitle-data";
import type { CaptionTrack, Player } from "./player";
import { nativeTimeline } from "./subtitle-native";
import type { Settings } from "./config";
function language(code: string) {
  const lower = code.toLowerCase();
  if (/^zh-(tw|hk|mo|hant)/.test(lower)) return "zh-hant";
  if (/^zh-(cn|sg|hans)/.test(lower)) return "zh-hans";
  return lower.split("-")[0];
}
export function preferred(tracks: CaptionTrack[], code: string) {
  const matches = tracks.filter(
    (t) => language(t.languageCode) === language(code),
  );
  const score = (t: CaptionTrack) =>
    Number(t.languageCode === code) * 2 + Number(t.kind !== "asr");
  return matches.sort((a, b) => score(b) - score(a))[0];
}
export function currentTrack(p: Player) {
  try {
    return p.getOption?.("captions", "track") as CaptionTrack | undefined;
  } catch {
    return undefined;
  }
}
export function catalog(p: Player, v: HTMLVideoElement, id: string) {
  let response;
  try {
    response = p.getPlayerResponse?.();
  } catch {
    /* player still initializing */
  }
  const initial = (
    p.ownerDocument.defaultView as
      (Window & { ytInitialPlayerResponse?: typeof response }) | null
  )?.ytInitialPlayerResponse;
  if (!response?.captions && initial?.videoDetails?.videoId === id)
    response = initial;
  if (response?.videoDetails?.videoId && response.videoDetails.videoId !== id)
    return { tracks: [], targets: [], live: false, pending: true };
  const list = response?.captions?.playerCaptionsTracklistRenderer;
  let tracks = Array.isArray(list?.captionTracks)
    ? list.captionTracks.filter((t) => typeof t?.languageCode === "string")
    : [];
  if (!tracks.length) {
    try {
      const other = p.getOption?.("captions", "tracklist");
      if (Array.isArray(other))
        tracks = other.filter((t) => typeof t?.languageCode === "string");
    } catch {
      /* optional module */
    }
  }
  for (const textTrack of Array.from(v.textTracks || []))
    if (["captions", "subtitles"].includes(textTrack.kind))
      tracks = [
        ...tracks,
        { languageCode: textTrack.language || "und", textTrack },
      ];
  return {
    tracks,
    targets: Array.isArray(list?.translationLanguages)
      ? list.translationLanguages.map((t) => t.languageCode)
      : undefined,
    live: !!response?.videoDetails?.isLive,
    // Video metadata can arrive before the caption catalog.
    pending: !tracks.length && !Array.isArray(list?.captionTracks),
  };
}
export type Catalog = ReturnType<typeof catalog>;
export function choose(data: Catalog, p: Player, s: Settings) {
  const active = currentTrack(p),
    { tracks, targets } = data;
  const current =
    tracks.find((t) => active?.vssId && t.vssId === active.vssId) ||
    tracks.find(
      (t) => t.languageCode === active?.languageCode && t.kind === active?.kind,
    ) ||
    tracks.find((t) => t.textTrack?.mode === "showing");
  const primary =
    preferred(tracks, String(s.subLanguage)) ||
    current ||
    tracks.find((t) => t.kind !== "asr") ||
    tracks[0];
  const target = String(s.subTarget);
  const second = preferred(tracks, target);
  const sameLanguage =
    primary && language(primary.languageCode) === language(target);
  const translation = sameLanguage
    ? undefined
    : second ||
      (primary?.isTranslatable && (!targets || targets.includes(target))
        ? { ...primary, translationLanguage: { languageCode: target } }
        : undefined);
  return { primary, translation, current };
}
export function captionsReady(p: Player) {
  // The player can expose its track catalog before it accepts CC commands.
  try {
    const modules = p.getOptions?.();
    return !Array.isArray(modules) || modules.includes("captions");
  } catch {
    return false;
  }
}
export function ccButton(p: Player) {
  return p.querySelector<HTMLElement>(".ytp-subtitles-button[aria-pressed]");
}
export function ccVisible(p: Player) {
  try {
    if (p.isSubtitlesOn) return p.isSubtitlesOn();
  } catch {
    /* fallback for older players */
  }
  const button = ccButton(p);
  if (button) return button.getAttribute("aria-pressed") === "true";
  const active = currentTrack(p);
  return active ? !!active.languageCode : undefined;
}
// Requests and credentials stay on YouTube. A source instance belongs to one video.
export class SubtitleSource {
  private cache = new Map<
    string,
    { request: Promise<Cue[]>; canSelect: () => boolean }
  >();
  private queue = Promise.resolve();
  selecting = false;
  constructor(
    private signal: AbortSignal,
    private player: Player,
    private id: string,
  ) {}
  read(
    track: CaptionTrack,
    playerReady?: Promise<boolean>,
    canSelect = () => true,
  ): Promise<Cue[]> {
    if (track.textTrack) return this.readBrowser(track.textTrack);
    const target = track.translationLanguage?.languageCode;
    const key = JSON.stringify([
      track.vssId,
      track.languageCode,
      track.kind,
      target,
      track.baseUrl,
    ]);
    let entry = this.cache.get(key);
    if (!entry) {
      const request = this.fetchTrack(track.baseUrl, target)
        .catch(async (err) => {
          const operation = this.queue.then(async () => {
            // Direct requests can start early. Only the fallback switches player tracks.
            if (playerReady && !(await playerReady)) throw err;
            this.signal.throwIfAborted();
            if (!entry?.canSelect() || !captionsReady(this.player)) throw err;
            this.selecting = true;
            try {
              return await nativeTimeline(
                this.player,
                this.id,
                track,
                this.signal,
              );
            } finally {
              this.selecting = false;
            }
          });
          this.queue = operation.then(
            () => {},
            () => {},
          );
          return operation;
        })
        .catch((err) => {
          this.cache.delete(key);
          throw err;
        });
      entry = { request, canSelect };
      this.cache.set(key, entry);
    } else {
      // A newer load may still need this in-flight request.
      entry.canSelect = canSelect;
    }
    return entry.request;
  }
  private async readBrowser(t: TextTrack) {
    const disabled = t.mode === "disabled";
    if (disabled) t.mode = "hidden";
    try {
      for (let i = 0; !t.cues?.length && i < 15; i++) {
        this.signal.throwIfAborted();
        await new Promise((r) => setTimeout(r, 100));
      }
      return fromTrack(t);
    } finally {
      if (disabled && t.mode === "hidden") t.mode = "disabled";
    }
  }
  private async fetchTrack(base: string | undefined, target?: string) {
    if (!base) throw Error("播放器未提供可读取的字幕地址");
    const url = new URL(base, location.href);
    if (
      url.protocol !== "https:" ||
      !/(^|\.)youtube(?:-nocookie)?\.com$/.test(url.hostname) ||
      url.pathname !== "/api/timedtext"
    )
      throw Error("字幕地址不可用");
    url.searchParams.set("fmt", "json3");
    if (target) url.searchParams.set("tlang", target);
    const response = await fetch(url, {
      signal: AbortSignal.any([this.signal, AbortSignal.timeout(15000)]),
      credentials: "same-origin",
      redirect: "error",
    });
    if (!response.ok) throw Error(`字幕请求失败 (${response.status})`);
    const body = await response.text();
    if (!body.trim() || body.length > maxBytes) throw Error("字幕为空或过大");
    return body.startsWith("WEBVTT")
      ? parseFile(body)
      : parseJson(JSON.parse(body));
  }
}
// Called only on initialization or a deliberate preference change.
export function applyNative(
  p: Player,
  data: Catalog,
  s: Settings,
  { primary, translation }: ReturnType<typeof choose>,
  retryEnable = false,
) {
  // Only live captions need YouTube to display the translation itself. On VOD
  // keep the source track active across retries and changes of target language.
  const nativeTranslation = data.live && s.subTranslate && !s.subDual;
  if (
    s.subPolicy === "跟随 YouTube" &&
    s.subLanguage === "跟随 YouTube" &&
    !s.subTranslate
  )
    return true;
  const on = ccVisible(p),
    enable = s.subPolicy === "自动开启",
    disable = s.subPolicy === "自动关闭";
  if (!disable && !data.tracks.length) return false;
  const track = nativeTranslation ? translation || primary : primary;
  if (disable) {
    for (const t of data.tracks)
      if (t.textTrack?.mode === "showing") t.textTrack.mode = "disabled";
    if (on === undefined) p.setOption?.("captions", "track", {});
    if (on === true) {
      if (p.toggleSubtitles) p.toggleSubtitles();
      else ccButton(p)?.click();
    }
    return on !== undefined || !!p.setOption || data.tracks.length > 0;
  }
  if (enable && on === false) {
    // If the API ignored the command, try the same control the viewer uses.
    const button = ccButton(p);
    if (retryEnable && button) {
      if (button.getAttribute("aria-pressed") === "false" &&
          !button.matches(':disabled,[aria-disabled="true"]')) button.click();
    } else if (p.toggleSubtitles) p.toggleSubtitles();
    else button?.click();
  }
  if (
    (enable ||
      on ||
      data.tracks.some((t) => t.textTrack?.mode === "showing")) &&
    track &&
    (s.subLanguage !== "跟随 YouTube" ||
      nativeTranslation ||
      on === undefined ||
      track.textTrack)
  ) {
    if (track.textTrack) {
      for (const t of data.tracks)
        if (t.textTrack)
          t.textTrack.mode = t === track ? "showing" : "disabled";
    } else p.setOption?.("captions", "track", track);
  }
  return true;
}
