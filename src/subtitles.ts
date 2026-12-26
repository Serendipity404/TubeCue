import { shallowReactive, watch } from "vue";
import type { MessageKey } from "./i18n";
import { settings as s } from "./store";
import { video, player, identity, type Player } from "./player";
import {
  catalog,
  applyNative,
  choose,
  captionsReady,
  ccVisible,
  currentTrack,
  SubtitleSource,
} from "./subtitle-source";
import { align, indexAt, type Cue, type Row } from "./subtitle-data";
import { layoutStyle, lineStyle } from "./subtitle-style";

type Local = { name: string; cues: Cue[] };
const probeLimit = 20;
const maxEnableRetries = 3;
function initial() {
  return {
    id: "",
    primary: null as Local | null,
    secondary: null as Local | null,
    offset: 0,
    demand: false,
    retry: 0,
    rows: [] as Row[],
    a: [] as Cue[],
    b: [] as Cue[],
    index: -1,
    status: "选择读取字幕以使用列表和下载。" as MessageKey | "",
    loadedCount: null as number | null,
    mode: "" as MessageKey | "",
    busy: false,
  };
}
export const subtitles = shallowReactive(initial());
const state = subtitles;
function setStatus(message: MessageKey | "", loadedCount: number | null = null) {
  state.status = message;
  state.loadedCount = loadedCount;
}
export function seekSubtitle(row: Row) {
  const v = video();
  if (
    v &&
    identity(v) === state.id &&
    !player(v)?.classList.contains("ad-showing")
  )
    v.currentTime = Math.max(0, (row.start + state.offset) / 1000);
}
export function customMode() {
  return !!(
    s.subEnabled &&
    (s.subMode === "自定义" ||
      s.subDual ||
      s.subTranslate ||
      state.offset ||
      state.primary ||
      state.secondary)
  );
}
function makeSession(
  v: HTMLVideoElement,
  p: Player,
  id: string,
  onChange: () => void,
) {
  const controller = new AbortController(),
    { signal } = controller;
  let source = new SubtitleSource(signal, p, id),
    policy = "",
    appliedPolicy = "",
    enableRetries = 0,
    checkFirstPlay = v.readyState < 2 || v.paused,
    request = "",
    generation = 0,
    attempts = 0,
    awaitingPlayer = false,
    probing = false,
    hideWhileLoading = false;
  let host: HTMLElement | undefined,
    lines: HTMLElement[] = [],
    box: HTMLElement,
    shown = -2,
    styleKey = "",
    trackKey = "",
    manual = false;
  let timer: ReturnType<typeof setInterval> | undefined,
    oldRetry = state.retry,
    cc = ccVisible(p);
  state.id = id;
  let playerReady: Promise<boolean> | undefined,
    releasePlayer: ((ready: boolean) => void) | undefined;
  let browserTrack: TextTrack | undefined;
  function clear() {
    if (browserTrack?.mode === "hidden") browserTrack.mode = "showing";
    browserTrack = undefined;
    p.removeAttribute("data-ye-cc-overlay");
    host?.remove();
    host = undefined;
    shown = -2;
    styleKey = "";
  }
  function syncCC() {
    const visible = ccVisible(p);
    // A fallback may temporarily enable CC. Always honor a user turning it off.
    if (!source.selecting || visible === false) cc = visible;
  }
  function inAd() {
    return p.classList.contains("ad-showing") || p.classList.contains("ad-interrupting");
  }
  function systemFullscreen() {
    const full = p.ownerDocument.fullscreenElement;
    return (full && !full.contains(p) && !p.contains(full)) || full === v ||
      (v as HTMLVideoElement & { webkitDisplayingFullscreen?: boolean })
        .webkitDisplayingFullscreen;
  }
  function paint() {
    if (signal.aborted) return;
    const ad = inAd();
    const idx = ad
      ? -1
      : indexAt(state.rows, Math.round(v.currentTime * 1000) - state.offset);
    state.index = idx;
    const full = p.ownerDocument.fullscreenElement;
    const system = systemFullscreen();
    const parent = full && p.contains(full) ? full : p;
    const custom = customMode();
    // Before the CC module loads, its switch can still report the initial off state.
    const enabling = s.subPolicy === "自动开启" && (
      enableRetries > 0 ||
      (hideWhileLoading && (probing || playerReady) && appliedPolicy !== s.subPolicy)
    );
    const off =
      !enabling &&
      (cc === false || (s.subPolicy === "自动关闭" && cc === undefined)) &&
      !state.primary &&
      !state.secondary;
    const waiting = hideWhileLoading && (probing || state.busy);
    const unavailable =
      !custom || system || off || (!state.rows.length && !waiting);
    const mode = !s.subEnabled
      ? "跟随 YouTube"
      : !custom
        ? "原生 CC"
        : system
          ? "系统全屏无法叠加，恢复原生 CC"
          : off
            ? "CC 已关闭"
            : !state.rows.length && !waiting
              ? state.busy ? "等待时间轴，保留原生 CC" : "原生 CC"
              : "自定义";
    state.mode = mode;
    if (unavailable || ad || !p.isConnected) {
      if (host || browserTrack || p.hasAttribute("data-ye-cc-overlay")) clear();
      return;
    }
    p.toggleAttribute("data-ye-cc-overlay", true);
    if (!browserTrack && v.textTracks?.length) {
      browserTrack = Array.from(v.textTracks).find(
        (t) =>
          t.mode === "showing" && ["captions", "subtitles"].includes(t.kind),
      );
      if (browserTrack) browserTrack.mode = "hidden";
    }
    if (!state.rows.length) return;
    if (!host) {
      host = p.ownerDocument.createElement("div");
      host.setAttribute("data-ye-subtitles", "");
      host.setAttribute("aria-hidden", "true");
      host.style.cssText =
        "position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:36;contain:layout paint;";
      const root = host.attachShadow({ mode: "open" });
      box = p.ownerDocument.createElement("div");
      root.append(box);
      lines = ["subA", "subB"].map(() => {
        const line = p.ownerDocument.createElement("div"),
          span = p.ownerDocument.createElement("span");
        span.style.cssText =
          "display:inline-block;box-sizing:border-box;white-space:pre-wrap;overflow-wrap:anywhere;max-width:100%;";
        line.append(span);
        box.append(line);
        return span;
      });
    }
    if (host.parentElement !== parent) parent.append(host);
    const safe = p.classList.contains("ytp-autohide")
      ? 0
      : Math.min(p.clientHeight * 0.22, full ? 76 : 54);
    // On mobile landscape YouTube can extend the player below the viewport.
    const view = p.ownerDocument.defaultView;
    let clipped = 0;
    if (!full && view && view.innerHeight < p.clientHeight) {
      const rect = p.getBoundingClientRect();
      clipped = Math.max(
        0,
        Math.min(rect.height / 2, rect.bottom - view.innerHeight),
      );
    }
    const nextStyle = `${safe}/${clipped}/${host.clientWidth}/${host.clientHeight}`;
    const fit = styleKey !== nextStyle || idx !== shown;
    if (styleKey !== nextStyle) {
      host.style.bottom = `${clipped}px`;
      styleKey = nextStyle;
      Object.assign(box.style, layoutStyle(s, safe));
      lines.forEach((line, i) =>
        Object.assign(line.style, lineStyle(s, i ? "subB" : "subA")),
      );
    }
    if (idx !== shown) {
      shown = idx;
      const row = state.rows[idx];
      lines.forEach((line, i) => {
        const text = (i ? row?.second : row?.text) || "";
        line.textContent = text;
        line.parentElement!.hidden = !text;
      });
    }
    if (fit && idx >= 0 && host.clientHeight) {
      // Fit a wrapped bilingual cue into short players without changing preferences.
      const margin = Math.max(
        safe,
        (host.clientHeight * Number(s.subMargin)) / 100,
      );
      const space = Math.max(1, host.clientHeight - margin - 3);
      const scale = Math.min(1, space / Math.max(1, box.offsetHeight));
      box.style.transformOrigin = `${box.style.textAlign} ${s.subPosition === "顶部" ? "top" : "bottom"}`;
      box.style.transform = scale < 1 ? `scale(${scale})` : "";
    }
  }
  async function load(
    data: ReturnType<typeof catalog>,
    { primary, translation, current }: ReturnType<typeof choose>,
    token: number,
  ) {
    state.busy = true;
    setStatus("正在读取字幕…");
    if (hideWhileLoading) paint();
    const main = manual && current ? current : primary;
    const target =
      manual && current
        ? choose(data, p, { ...s, subLanguage: current.languageCode })
            .translation
        : translation;
    const dual = s.subDual || !!state.secondary;
    const translate = s.subTranslate;
    const wantSecond = dual || translate;
    const localA = state.primary,
      localB = state.secondary;
    const active = () =>
      !signal.aborted && token === generation && identity(v) === id;
    const wasOn = cc;
    const canSelect = () => active() && (!wasOn || ccVisible(p) !== false);
    let timelineFailed = false;
    try {
      const read = async (local: Local | null, t: typeof main | undefined) => {
        if (local) return local.cues;
        if (!t || data.live) return [];
        try {
          return await source.read(t, playerReady, canSelect);
        } catch (err) {
          if (!active()) throw err;
          const fallback = data.tracks.find(
            (other) =>
              other.textTrack &&
              other.languageCode ===
                (t.translationLanguage?.languageCode || t.languageCode),
          );
          if (fallback && fallback !== t) return source.read(fallback);
          throw err;
        }
      };
      const publish = (side: "a" | "b", cues: Cue[]) => {
        if (!cues.length || !active()) return;
        state[side] = cues;
        // A late original is still available for export, but mustn't replace a translation.
        const single = translate && !localA && state.b.length ? "b" : "a";
        if (!dual && side !== single) return;
        try {
          state.rows = dual ? align(state.a, state.b) : align(cues, []);
        } catch {
          // Keep a previously rendered track if the combined timeline is too large.
          timelineFailed = true;
          return;
        }
        if (side === "a" && wantSecond && target && !state.b.length)
          setStatus("正在读取译文…");
        syncCC();
        shown = -2;
        paint();
      };
      const [a, b] = await Promise.allSettled([
        read(localA, main).then((cues) => publish("a", cues)),
        wantSecond && read(localB, target).then((cues) => publish("b", cues)),
      ]);
      if (!active()) return;
      let error: MessageKey | "" = "";
      if (timelineFailed) error = "时间轴无法处理，请更换字幕或重试。";
      else if (a.status === "rejected" || b.status === "rejected")
        error = "部分字幕请求失败，请重试。";
      else if (data.live) error = "直播仅支持即时 CC 和本地轨。";
      else if (!state.a.length) error = "未找到原文字幕。";
      else if (wantSecond && !state.b.length) error = "没有可用译文，保留原文。";
      setStatus(error, state.rows.length);
    } finally {
      if (active()) {
        state.busy = false;
        cc = ccVisible(p);
        paint();
        queueMicrotask(refresh);
      }
    }
  }
  function refresh(checkEnable = false) {
    if (signal.aborted) return;
    if (inAd()) {
      paint();
      return;
    }
    p.toggleAttribute("data-ye-cc", !!s.subEnabled);
    const needed = state.demand || customMode();
    if (source.selecting && s.subEnabled && needed && state.retry === oldRetry) {
      syncCC();
      paint();
      return;
    }
    if (oldRetry !== state.retry) {
      releasePlayer?.(false);
      playerReady = releasePlayer = undefined;
      source = new SubtitleSource(signal, p, id);
      oldRetry = state.retry;
      attempts = 0;
    }
    const data = catalog(p, v, id);
    const pendingCC =
      s.subEnabled && data.tracks.some((t) => !t.textTrack) && !captionsReady(p);
    if (pendingCC && attempts < probeLimit) {
      playerReady ??= new Promise<boolean>((resolve) => {
        releasePlayer = resolve;
      });
    } else if (releasePlayer) {
      releasePlayer(!pendingCC);
      playerReady = releasePlayer = undefined;
    }
    const autoEnable = !!s.subEnabled && s.subPolicy === "自动开启";
    if (!autoEnable || (pendingCC && attempts >= probeLimit)) enableRetries = 0;
    awaitingPlayer = pendingCC ||
      ((needed || autoEnable) && !data.live && !data.tracks.length);
    probing =
      needed && !data.live && data.pending && attempts < probeLimit &&
      !state.primary && !state.secondary;
    hideWhileLoading = !!(
      s.subEnabled && (s.subDual || s.subTranslate) &&
      !data.live && (probing || data.tracks.length)
    );
    // Applying the CC policy can change YouTube's current track synchronously.
    let selection = choose(data, p, s);
    const preference = JSON.stringify([
      s.subPolicy,
      s.subLanguage,
      s.subTranslate,
      s.subDual,
      s.subTarget,
    ]);
    // YouTube can expose the caption module before accepting its first command.
    // Retry on the timer or at first playback, never on every DOM mutation.
    const retryEnable = checkEnable && enableRetries > 0 && ccVisible(p) !== true;
    if (s.subEnabled && !pendingCC && (policy !== preference || retryEnable)) {
      try {
        const preferences =
          appliedPolicy === s.subPolicy && !retryEnable
            ? { ...s, subPolicy: "跟随 YouTube" }
            : s;
        if (
          hideWhileLoading && !systemFullscreen() &&
          preferences.subPolicy !== "自动关闭"
        )
          p.toggleAttribute("data-ye-cc-overlay", true);
        if (retryEnable) enableRetries--;
        if (applyNative(p, data, preferences, selection, retryEnable)) {
          if (
            preferences.subPolicy === "自动开启" && !retryEnable &&
            !selection.primary?.textTrack
          ) enableRetries = maxEnableRetries;
          // With CC off, YouTube may only reveal the remembered source on enable.
          if (!selection.current && preferences.subPolicy === "自动开启" && !data.live) {
            const after = choose(data, p, s);
            if (after.current && after.current !== selection.translation) selection = after;
          }
          appliedPolicy = String(s.subPolicy);
          policy = preference;
          manual = false;
          trackKey = "";
        }
      } catch {
        setStatus("原生 CC 暂不可用，请重试。");
      }
    } else if (!s.subEnabled) policy = appliedPolicy = "";
    cc = ccVisible(p);
    if (cc === true) enableRetries = 0;
    const active = currentTrack(p),
      key = active?.vssId || active?.languageCode || "";
    if (key && trackKey && key !== trackKey) manual = true;
    if (key) trackKey = key;
    if (!needed)
      setStatus(
        !data.tracks.length
          ? "尚未找到字幕轨，可读取重试或加载本地文件。"
          : "选择读取字幕以使用列表和下载。",
      );
    const signature = needed
      ? JSON.stringify([
          preference,
          probing,
          data.live,
          state.retry,
          key,
          data.tracks.map((t) => [t.languageCode, t.vssId, !!t.baseUrl]),
          !!state.primary,
          !!state.secondary,
        ])
      : "";
    if (signature !== request) {
      request = signature;
      generation++;
      clear();
      Object.assign(state, { rows: [], a: [], b: [], index: -1, busy: false });
      if (probing) setStatus("正在读取字幕…");
      else if (needed) void load(data, selection, generation);
    }
    styleKey = "";
    paint();
  }
  let interval = 0;
  function update() {
    refresh();
    const delay = customMode() ? 50 : 500;
    if (interval === delay) return;
    interval = delay;
    clearInterval(timer);
    let ticks = 0;
    timer = setInterval(() => {
      if (++ticks % (500 / delay) === 0) {
        if (identity(v) !== id || !v.isConnected) {
          onChange();
          return;
        }
        const next = currentTrack(p),
          track = next?.vssId || next?.languageCode;
        if (
          ccVisible(p) !== cc ||
          (track && track !== trackKey) ||
          ((awaitingPlayer || !state.rows.length) && attempts++ < probeLimit) ||
          enableRetries > 0
        )
          refresh(true);
      }
      if (state.rows.length || (hideWhileLoading && (state.busy || probing))) paint();
    }, delay);
  }
  function probeTracks(event: Event) {
    if (identity(v) !== id) return onChange();
    if (inAd()) return;
    if (event.type === "playing" && checkFirstPlay) {
      checkFirstPlay = false;
      // On in-page navigation the previous video's CC state can survive until playback.
      if (appliedPolicy === "自动开启" && !enableRetries && ccVisible(p) === false) {
        enableRetries = 1;
        return refresh(true);
      }
    }
    if (awaitingPlayer) refresh();
  }
  function manualCC() {
    checkFirstPlay = false;
    enableRetries = 0;
    if (s.subEnabled && s.subPolicy === "自动开启") appliedPolicy = s.subPolicy;
  }
  p.addEventListener("click", (e) => {
    // Ignore our own fallback click on a switch that is still off.
    if ((e.isTrusted || ccVisible(p)) && (e.target as Element)?.closest?.(".ytp-subtitles-button"))
      manualCC();
  }, { capture: true, signal });
  p.ownerDocument.addEventListener("keydown", (e) => {
    if (e.code === "KeyC" && !e.ctrlKey && !e.metaKey && !e.altKey &&
        !(e.target as Element)?.closest?.("input,textarea,select,[contenteditable=true]"))
      manualCC();
  }, { capture: true, signal });
  for (const event of ["loadedmetadata", "playing"])
    v.addEventListener(event, probeTracks, { signal });
  for (const event of ["seeking", "seeked", "timeupdate", "pause", "playing"])
    v.addEventListener(event, paint, { signal });
  return {
    v,
    p,
    id,
    update,
    ownsNode: (n: Node) => n === host,
    stop() {
      controller.abort();
      releasePlayer?.(false);
      clearInterval(timer);
      clear();
      p.removeAttribute("data-ye-cc");
    },
  };
}
export function installSubtitles(signal: AbortSignal) {
  let session: ReturnType<typeof makeSession> | undefined;
  function stop() {
    session?.stop();
    session = undefined;
    Object.assign(state, initial());
  }
  function update() {
    if (signal.aborted) return;
    const v = video(),
      p = v && player(v),
      id = v && identity(v);
    if (session && (v !== session.v || p !== session.p || id !== session.id))
      stop();
    if (!v || !p || !id) {
      if (state.demand) setStatus("请在视频播放页读取字幕。");
      return;
    }
    if (!s.subEnabled && !state.demand) {
      if (session) stop();
      return;
    }
    session ??= makeSession(v, p, id, update);
    session.update();
  }
  const unwatch = watch(
    () => [
      state.retry,
      state.offset,
      state.demand,
      state.primary,
      state.secondary,
    ],
    update,
  );
  signal.addEventListener(
    "abort",
    () => {
      unwatch();
      stop();
    },
    { once: true },
  );
  return { update, ownsNode: (node: Node) => session?.ownsNode(node) || false };
}
