import { unsafeWindow } from "$";
const document = unsafeWindow.document;
import { chooseQuality, clamp } from "./media-policy";
import { settings, ui, notify, statusText } from "./store";
import { t } from "./i18n";
export interface CaptionTrack {
  languageCode: string;
  kind?: string;
  vssId?: string;
  baseUrl?: string;
  isTranslatable?: boolean;
  translationLanguage?: { languageCode: string };
  textTrack?: TextTrack;
}
interface QualityData {
  quality: string;
  qualityLabel: string;
  formatId?: string | number;
  isPlayable: boolean;
  paygatedQualityDetails?: { endpoint?: unknown };
}
export interface Player extends HTMLElement {
  getPlayerResponse?: () => {
    videoDetails?: { videoId?: string; isLive?: boolean };
    captions?: {
      playerCaptionsTracklistRenderer?: {
        captionTracks?: CaptionTrack[];
        translationLanguages?: { languageCode: string }[];
      };
    };
  };
  getOptions?: () => string[];
  getOption?: (module: string, key: string) => unknown;
  setOption?: (module: string, key: string, value: unknown) => void;
  isSubtitlesOn?: () => boolean;
  toggleSubtitles?: () => void;
  setVolume?: (n: number) => void;
  getVolume?: () => number;
  setPlaybackRate?: (n: number) => void;
  getAvailablePlaybackRates?: () => number[];
  getAvailableQualityLevels?: () => string[];
  getAvailableQualityData?: () => QualityData[];
  getAvailableQualityDataAndMessaging?: () => { qualityData?: QualityData[] };
  getPlaybackQuality?: () => string;
  getPlaybackQualityLabel?: () => string;
  getPreferredQuality?: () => string;
  setPlaybackQualityRange?: (min: string, max?: string, formatId?: string | number) => void;
  setPlaybackQuality?: (q: string, formatId?: string | number) => void;
  getVideoData?: () => { video_id?: string };
  pauseVideo?: () => void;
  stopVideo?: () => void;
  playVideo?: () => void;
  mute?: () => void;
  unMute?: () => void;
  isMuted?: () => boolean;
  getPlaylist?: () => string[];
  loadPlaylist?: (data: unknown) => void;
  cuePlaylist?: (data: unknown) => void;
  getPlaylistIndex?: () => number;
  getCurrentTime?: () => number;
  getPlayerState?: () => number;
  getVideoUrl?: () => string;
}
export function isMobileSite() {
  return location.hostname === "m.youtube.com";
}

export function player(v?: HTMLVideoElement | null): Player | null {
  return (v?.closest(".html5-video-player") ??
    document.querySelector("#movie_player") ??
    document.querySelector(".html5-video-player")) as Player | null;
}
export function video(): HTMLVideoElement | null {
  const mobile = isMobileSite();
  const active = document.querySelector<HTMLVideoElement>(
    "ytd-reel-video-renderer[is-active] video",
  );
  if (active) return active;
  const main = document.querySelector<HTMLVideoElement>("#movie_player video");
  if (mobile) {
    if (/^\/(watch$|embed\/)/.test(location.pathname)) return main;
    const visible = [...document.querySelectorAll<HTMLVideoElement>("video")]
      .filter((candidate) => candidate.checkVisibility?.() !== false);
    return visible.find((candidate) => !candidate.paused) ??
      (location.pathname.startsWith("/shorts/") ? (visible[0] ?? null) : null);
  }
  if (main && location.pathname !== "/") return main;
  return (
    [...document.querySelectorAll<HTMLVideoElement>("video")].find(
      (v) => !v.paused && v.isConnected,
    ) ??
    main ??
    document.querySelector("video")
  );
}
export function identity(v: HTMLVideoElement) {
  return (
    player(v)?.getVideoData?.().video_id ||
    v.currentSrc ||
    v.src ||
    new URL(location.href).searchParams.get("v") ||
    ""
  );
}
export function setVolume(v: HTMLVideoElement, n: number) {
  n = clamp(n, 0, 100);
  const muted = v.muted;
  const p = player(v);
  try {
    p?.setVolume?.(n);
  } catch {}
  if (Math.abs(v.volume - n / 100) > 0.001) v.volume = n / 100;
  if (muted && !v.muted) {
    p?.mute?.();
    v.muted = true;
  }
}
export function setSpeed(v: HTMLVideoElement, n: number, manual = false) {
  if (manual) v.dispatchEvent(new Event("ye-manual-speed"));
  n = clamp(Math.round(n * 100) / 100, 0.07, 16);
  try {
    player(v)?.setPlaybackRate?.(n);
  } catch {}
  v.playbackRate = n;
  ui.speed = n;
}
const qualityHeights: Record<string, number> = {
  tiny: 144, small: 240, medium: 360, large: 480,
  hd720: 720, hd1080: 1080, hd1440: 1440, hd2160: 2160,
};
function qualityLabel(quality: string) {
  return quality === "auto"
    ? /auto|自动|自動/i
    : new RegExp(`(^|\\s)${qualityHeights[quality]}p`, "i");
}

const qualityLoadEvents = ["loadstart", "loadedmetadata", "durationchange"];

function waitForQuality(signal: AbortSignal, ms: number, media?: HTMLVideoElement) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      for (const event of qualityLoadEvents) media?.removeEventListener(event, finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener("abort", finish, { once: true });
    for (const event of qualityLoadEvents) media?.addEventListener(event, finish);
  });
}

const premiumLabel = /premium|enhanced bitrate|增强码率|增強碼率|高ビットレート/i;

function playablePremium(p: Player) {
  try {
    const data = p.getAvailableQualityData?.() ?? p.getAvailableQualityDataAndMessaging?.()?.qualityData;
    // The same list includes upgrade offers. Only the player's playable formats are eligible.
    return data?.find((item) => item.quality === "hd1080" && item.isPlayable === true &&
      !item.paygatedQualityDetails?.endpoint &&
      (premiumLabel.test(item.qualityLabel) || ["356", "721"].includes(String(item.formatId))));
  } catch {
    return undefined;
  }
}

function setQuality(p: Player, quality: string, mobile: boolean, premium?: QualityData) {
  // Both variants use hd1080. Keep YouTube's format ID when it exposes both.
  if (premium?.formatId) {
    try {
      if (p.setPlaybackQualityRange) p.setPlaybackQualityRange(quality, quality, premium.formatId);
      else p.setPlaybackQuality?.(quality, premium.formatId);
      return !!(p.setPlaybackQualityRange || p.setPlaybackQuality);
    } catch {
      // Older players may only accept a resolution.
    }
  }
  if (mobile && p.setPlaybackQualityRange) {
    p.setPlaybackQualityRange(quality, quality);
    return true;
  }
  if (!mobile) p.setPlaybackQualityRange?.(quality);
  p.setPlaybackQuality?.(quality);
  return !!(p.setPlaybackQualityRange || p.setPlaybackQuality);
}

function selectQualityOption(items: NodeListOf<HTMLElement>, quality: string, premium?: QualityData) {
  const target = qualityLabel(quality);
  const option = [...items].find((item) => {
    const label = item.innerText || item.textContent;
    if (!target.test(label) || item.matches(':disabled, [aria-disabled="true"]')) return false;
    if (premium) return !!premium.qualityLabel && premiumLabel.test(label) &&
      label.toLowerCase().includes(premium.qualityLabel.toLowerCase());
    return !premiumLabel.test(label) && !item.querySelector(".ytp-premium-label");
  });
  option?.click();
}

async function nativeMobileQuality(p: Player, quality: string, current: () => boolean, signal: AbortSignal, premium?: QualityData) {
  const root = p.closest("#player-container-id");
  const button = root?.querySelector<HTMLButtonElement>(".player-settings-icon");
  const settingsSheet = () => document.querySelector("player-settings-menu")?.closest("bottom-sheet-container");
  if (!button || document.querySelector("player-settings-menu")) return;
  button.click();
  let sheet = settingsSheet();
  try {
    await waitForQuality(signal, 150);
    sheet ??= settingsSheet();
    if (!current()) return;
    const row = [...(sheet?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
      .find((item) => /quality|画质|畫質|画質/i.test(item.innerText));
    if (!row) return;
    row.click();
    await waitForQuality(signal, 150);
    if (!current()) return;
    if (sheet) selectQualityOption(sheet.querySelectorAll('button[role="menuitem"]'), quality, premium);
  } finally {
    if (sheet?.isConnected && settingsSheet() === sheet)
      sheet.querySelector<HTMLButtonElement>(".close-button,.ytWebScrimHiddenButton")?.click();
  }
}

// When Auto is already streaming the requested resolution, YouTube can skip
// the quality-change event and leave Auto checked in its cached settings menu.
function syncFixedQualityMenu(p: Player, quality: string, premium?: QualityData) {
  const menu = p.querySelector<HTMLElement>(".ytp-settings-menu");
  if (menu?.style.display !== "none" || !p.querySelector('.ytp-settings-button[aria-expanded="false"]')) return;
  const auto = qualityLabel("auto");
  const content = [...menu.querySelectorAll(".ytp-menuitem-content")].find((item) => {
    const resolution = item.querySelector(".ytp-menu-label-secondary");
    return /\d+p/i.test(resolution?.textContent ?? "") ||
      (auto.test(item.textContent) && /\d+p/i.test(item.textContent)) ||
      (premium && /^1080p/i.test(item.textContent.trim()) && !premiumLabel.test(item.textContent));
  });
  const row = content?.closest<HTMLElement>(".ytp-menuitem[aria-haspopup=true]");
  if (!row) return;

  row.click();
  const panel = menu.querySelector(".ytp-quality-menu");
  if (!panel) return;
  try {
    selectQualityOption(panel.querySelectorAll(".ytp-menuitem"), quality, premium);
  } finally {
    if (panel.isConnected) panel.querySelector<HTMLButtonElement>(".ytp-panel-back-button")?.click();
  }
}

async function nativeQuality(p: Player, quality: string, current: () => boolean, signal: AbortSignal, premium?: QualityData) {
  const button = p.querySelector<HTMLButtonElement>(".ytp-settings-button");
  if (!button || button.getAttribute("aria-expanded") === "true") return;
  button.click();
  try {
    await waitForQuality(signal, 80);
    if (!current()) return;
    const row = [
      ...p.querySelectorAll<HTMLElement>(".ytp-menuitem[aria-haspopup=true]"),
    ].find((el) => /quality|画质|畫質|画質/i.test(el.innerText));
    if (!row) return;
    row.click();
    await waitForQuality(signal, 80);
    if (!current()) return;
    selectQualityOption(p.querySelectorAll(".ytp-menuitem"), quality, premium);
  } finally {
    if (button.isConnected && button.getAttribute("aria-expanded") === "true") button.click();
  }
}
function qualityContext(v: HTMLVideoElement, p: Player) {
  const url = new URL(location.href);
  const routeId = url.pathname === "/watch"
    ? url.searchParams.get("v")
    : /^\/(?:shorts|embed)\/([^/]+)/.exec(url.pathname)?.[1];
  const policy = isEmbed() ? "qualityEmbed" : url.searchParams.has("list") ? "qualityPlaylist" : "quality";
  const key = document.fullscreenElement && settings.fullscreenQuality ? `${policy}Fullscreen` : policy;
  return {
    videoId: routeId || p.getVideoData?.()?.video_id || identity(v),
    routeId,
    key,
    preference: String(settings[key]),
  };
}

let qualityRequest: {
  player: Player;
  videoId: string;
  key: string;
  preference: string;
  abort: AbortController;
  unavailable: boolean;
} | null = null;

export function cancelQuality() {
  qualityRequest?.abort.abort();
  qualityRequest = null;
}

export async function applyQuality(force?: string, source: "automatic" | "manual" = "automatic") {
  const v = video();
  const p = player(v);
  if (!p || !v) {
    cancelQuality();
    if (force)
      notify(t("当前页面没有播放器"), "error", ui.open ? "settings" : "toast");
    return;
  }
  if (!force && !settings.qualityEnabled) return;

  const context = qualityContext(v, p);
  const { videoId, routeId, key, preference } = context;
  if (!force && qualityRequest?.player === p && qualityRequest.videoId === videoId &&
      qualityRequest.key === key && qualityRequest.preference === preference &&
      (!qualityRequest.unavailable || !p.getAvailableQualityLevels?.()?.length)) return;
  cancelQuality();
  const abort = new AbortController();
  const request = { player: p, videoId, key, preference, abort, unavailable: false };
  qualityRequest = request;
  const { signal } = abort;
  const currentMedia = () => {
    if (signal.aborted || qualityRequest !== request) return null;
    const media = video();
    return media?.isConnected && player(media) === p &&
      qualityContext(media, p).videoId === videoId ? media : null;
  };
  const current = () => !!currentMedia();
  const targetCanAcceptQuality = () => {
    const loadedId = p.getVideoData?.()?.video_id;
    return (!routeId || !loadedId || loadedId === routeId) && !p.classList.contains("ad-showing");
  };

  try {
    const preferred = force ?? preference;
    const mobile = isMobileSite();
    const deadline = Date.now() + 6000;
    let triedEarly = false;
    let appliedEarly = false;
    let available: string[] = [];
    for (;;) {
      const media = currentMedia();
      if (!media) return;
      if (targetCanAcceptQuality()) {
        available = p.getAvailableQualityLevels?.() ?? [];
        if (available.length) break;
        if (!triedEarly && preferred !== "auto" && (p.setPlaybackQualityRange || p.setPlaybackQuality)) {
          triedEarly = true;
          try {
            appliedEarly = setQuality(p, preferred, mobile);
            statusText.quality = () => t("正在切换至 {quality}", { quality: preferred });
          } catch {
            // The API can be exposed before the player is ready to accept it.
          }
        }
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      await waitForQuality(signal, Math.min(500, remaining), media);
    }
    if (!available.length) {
      request.unavailable = true;
      statusText.quality = () => t("播放器尚未提供可选画质");
      if (force) notify(ui.qualityStatus, "info", ui.open ? "settings" : "toast");
      return;
    }

    const chosen = chooseQuality(preferred, available);
    const expectedHeight = qualityHeights[chosen];
    const fixedDesktop = !mobile && chosen !== "auto";
    const preferredChanged = appliedEarly && chosen !== preferred;
    const preferPremium = preferred === "hd1080" && chosen === preferred;
    let premium = preferPremium ? playablePremium(p) : undefined;
    if (!appliedEarly || preferredChanged || premium) setQuality(p, chosen, mobile, premium);
    statusText.quality = () => t("正在切换至 {quality}", { quality: chosen });

    // YouTube can publish the quality list before replacing its initial media
    // source. Keep one retry for the point where the new source has metadata.
    const initialMedia = currentMedia();
    let canCorrect = chosen !== "auto" && !preferredChanged &&
      (appliedEarly || initialMedia?.readyState === 0);
    let canOpenMenu = source === "manual";
    const fallbackAt = Date.now() + 5000;
    const confirmUntil = Date.now() + 15000;
    for (;;) {
      const media = currentMedia();
      if (!media) return;
      if (targetCanAcceptQuality()) {
        const actual = p.getPlaybackQuality?.();
        const selection = fixedDesktop ? p.getPreferredQuality?.() : undefined;
        const hasExpectedHeight = !expectedHeight || media.videoHeight === expectedHeight;
        if (chosen === "auto" || (media.readyState >= 2 && actual === chosen &&
          expectedHeight && hasExpectedHeight && selection !== "auto")) {
          if (!selection || selection === chosen) {
            // The initial source may have missing format details or lose its selection.
            if (preferPremium && (!premium || canCorrect)) {
              premium = playablePremium(p);
              if (premium && p.getPlaybackQualityLabel?.() !== premium.qualityLabel)
                setQuality(p, chosen, mobile, premium);
            }
            if (fixedDesktop) syncFixedQualityMenu(p, chosen, premium);
          }
          // A format switch can leave both the resolution and videoHeight unchanged.
          let label = premium && p.getPlaybackQualityLabel?.();
          while (label && !premiumLabel.test(label) && Date.now() < fallbackAt) {
            await waitForQuality(signal, 500);
            if (!current() || !targetCanAcceptQuality() || p.getPlaybackQuality?.() !== chosen) return;
            label = p.getPlaybackQualityLabel?.();
          }
          const confirmed = label && premiumLabel.test(label) ? label : chosen;
          statusText.quality = () => t("当前画质：{quality}", { quality: confirmed });
          if (force)
            notify(ui.qualityStatus, "success", ui.open ? "settings" : "toolbar");
          return;
        }
        if (canCorrect && media.readyState >= 1 && (actual !== chosen || !hasExpectedHeight || selection === "auto")) {
          canCorrect = false;
          setQuality(p, chosen, mobile, premium);
        }
        if (canOpenMenu && Date.now() >= fallbackAt && actual !== chosen) {
          canOpenMenu = false;
          const fallback = mobile ? nativeMobileQuality : nativeQuality;
          await fallback(p, chosen, current, signal, premium);
        }
      }
      const remaining = confirmUntil - Date.now();
      if (remaining <= 0) break;
      await waitForQuality(signal, Math.min(500, remaining), canCorrect ? media : undefined);
    }
    const finalMedia = currentMedia();
    if (!finalMedia) return;
    const height = finalMedia.videoHeight;
    statusText.quality = () => t("首选 {quality}，实际 {actual}；媒体切换尚未确认", {
      quality: chosen, actual: height ? `${height}p` : t("未知"),
    });
    if (force) notify(ui.qualityStatus, "info", ui.open ? "settings" : "toast");
  } catch {
    if (current())
      notify(t("当前播放器未开放画质控制"), "error", ui.open ? "settings" : "toast");
  }
}
export function isPopup() {
  return (
    window.name === "youtube-enhancer-popup" ||
    location.search.includes("ye-popup=1")
  );
}
export function isEmbed() {
  return location.pathname.startsWith("/embed/") || isPopup();
}
