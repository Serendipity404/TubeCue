import type { CaptionTrack, Player } from "./player";
import { maxBytes, parseJson } from "./subtitle-data";

// Some players return an empty body for the advertised URL. Ask the native
// caption module to load the track, observing only its matching JSON3 response.
export async function nativeTimeline(
  p: Player,
  id: string,
  track: CaptionTrack,
  signal: AbortSignal,
) {
  const win = p.ownerDocument.defaultView;
  if (
    !win ||
    !p.setOption ||
    !p.isSubtitlesOn ||
    !p.getOption ||
    p.getVideoData?.().video_id !== id
  )
    throw Error("字幕模块尚未就绪");
  signal.throwIfAborted();
  const previous = p.getOption("captions", "track") as CaptionTrack | undefined;
  const enabled = p.isSubtitlesOn();
  const language = track.languageCode,
    target = track.translationLanguage?.languageCode;
  const origin = win.location.origin;
  const original = win.XMLHttpRequest.prototype.open;
  const same =
    previous?.languageCode === language &&
    previous.translationLanguage?.languageCode === target &&
    (previous.kind || "") === (track.kind || "");
  let cleanup = () => {};
  try {
    return await new Promise<ReturnType<typeof parseJson>>(
      (resolve, reject) => {
        const listeners = new AbortController();
        function failed() {
          cleanup();
          reject(Error("播放器未返回可用字幕"));
        }
        const timer = win.setTimeout(failed, 12000);
        cleanup = () => {
          win.clearTimeout(timer);
          listeners.abort();
          signal.removeEventListener("abort", failed);
          if (win.XMLHttpRequest.prototype.open === observe)
            win.XMLHttpRequest.prototype.open = original;
        };
        signal.addEventListener("abort", failed, { once: true });
        function observe(
          this: XMLHttpRequest,
          ...args: Parameters<XMLHttpRequest["open"]>
        ) {
          Reflect.apply(original, this, args);
          if (!String(args[1]).includes("/api/timedtext")) return;
          let url: URL;
          try {
            url = new URL(args[1], p.ownerDocument.baseURI);
          } catch {
            return;
          }
          const q = url.searchParams;
          if (
            url.origin !== origin ||
            url.pathname !== "/api/timedtext" ||
            q.get("v") !== id ||
            q.get("lang") !== language ||
            (q.get("tlang") || undefined) !== target ||
            q.get("fmt") !== "json3"
          )
            return;
          // Limit observation to the single matching request, even on a slow connection.
          if (win!.XMLHttpRequest.prototype.open === observe)
            win!.XMLHttpRequest.prototype.open = original;
          for (const event of ["abort", "error", "timeout"])
            this.addEventListener(event, failed, {
              once: true,
              signal: listeners.signal,
            });
          this.addEventListener(
            "load",
            () => {
              try {
                const body = this.response;
                if (this.status !== 200 || !body || body.length > maxBytes)
                  return failed();
                resolve(
                  parseJson(typeof body === "string" ? JSON.parse(body) : body),
                );
              } catch {
                failed();
              }
            },
            { once: true, signal: listeners.signal },
          );
        }
        win.XMLHttpRequest.prototype.open = observe as typeof original;
        if (same && enabled) p.setOption!("captions", "reload", true);
        else
          p.setOption!("captions", "track", {
            languageCode: language,
            kind: track.kind || "",
            ...(target
              ? { translationLanguage: { languageCode: target } }
              : {}),
          });
      },
    );
  } finally {
    cleanup();
    const now = p.getOption("captions", "track") as CaptionTrack | undefined;
    if (
      p.getVideoData?.().video_id === id &&
      now?.languageCode === language &&
      (now.translationLanguage?.languageCode === target ||
        !now.translationLanguage) &&
      (!same || !enabled)
    ) {
      if (enabled && previous?.languageCode && p.isSubtitlesOn())
        p.setOption("captions", "track", previous);
      else if (!enabled && p.isSubtitlesOn()) p.toggleSubtitles?.();
    }
  }
}
