// @vitest-environment jsdom
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { nextTick } from "vue";
import { GM_openInTab } from "$";
vi.mock("$", () => ({
  unsafeWindow: window,
  GM_openInTab: vi.fn(),
  GM_getValue: () => ({}),
  GM_setValue: vi.fn(),
  GM_addValueChangeListener: () => 1,
  GM_removeValueChangeListener: vi.fn(),
}));
import { settings, ui, VERSION } from "../src/store";
import { defaults } from "../src/config";
import { subtitles } from "../src/subtitles";
import { manual, noCaptions, playerMarkup, rolling, translated } from "./subtitle-fixtures";
import { startRuntime } from "../src/runtime";
async function refreshFrame() {
  await nextTick();
  await vi.advanceTimersByTimeAsync(20);
}
let runtime: ReturnType<typeof startRuntime>;
let v: HTMLVideoElement, p: any;
const initialUrl = location.href;
beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(GM_openInTab).mockClear();
  document.documentElement.removeAttribute("dark");
  Object.assign(settings, defaults, { backgroundPause: false, mini: false });
  Object.assign(ui, {
    cinema: false,
    filters: false,
    large: false,
    loop: false,
    abLoop: false,
  });
  document.documentElement.innerHTML =
    '<head></head><body><div id="player-container-outer"><div id="movie_player" class="html5-video-player"><video></video></div></div></body>';
  p = document.querySelector("#movie_player");
  v = document.querySelector("video")!;
  p.getVideoData = () => ({ video_id: "first" });
  p.setVolume = vi.fn((n: number) => {
    v.volume = n / 100;
  });
  p.getAvailableQualityLevels = () => ["hd720", "medium"];
  p.setPlaybackQualityRange = vi.fn();
  p.setPlaybackQuality = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  runtime = startRuntime(host);
});
afterEach(() => {
  runtime.dispose();
  history.replaceState(null, "", initialUrl);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("字幕运行时", () => {
  function tracks(separate = false) {
    p.getPlayerResponse = () => ({
      videoDetails: { videoId: "first" },
      captions: {
        playerCaptionsTracklistRenderer: {
          captionTracks: [
            {
              languageCode: "en",
              baseUrl: "https://www.youtube.com/api/timedtext?lang=en",
              isTranslatable: true,
            },
            ...(separate ? [{
              languageCode: "zh-Hans",
              baseUrl: "https://www.youtube.com/api/timedtext?lang=zh-Hans",
            }] : []),
          ],
          translationLanguages: [{ languageCode: "zh-Hans" }],
        },
      },
    });
  }
  const display = () => p.querySelector("[data-ye-subtitles]")?.shadowRoot.textContent;
  const hidden = () => p.hasAttribute("data-ye-cc-overlay");
  function pendingTracks() {
    const replies: Record<string, (response: Response) => void> = {};
    const fetcher = vi.fn((url: URL) => new Promise<Response>((resolve) => {
      const params = url.searchParams;
      replies[params.get("tlang") || params.get("lang")!] = resolve;
    }));
    vi.stubGlobal("fetch", fetcher);
    v.currentTime = 0.7;
    return {
      fetcher,
      original: () => replies.en(Response.json(rolling)),
      rejectOriginal: () => replies.en(new Response(null, { status: 403 })),
      rejectTranslation: () => replies["zh-Hans"](new Response(null, { status: 403 })),
      translation: () => replies["zh-Hans"](Response.json(translated)),
    };
  }
  it.each([true, false])("整段首屏原文无需等待慢译文，双语 %s", async (dual) => {
    tracks();
    const request = pendingTracks();
    Object.assign(settings, { subEnabled: true, subDual: dual, subTranslate: !dual });
    await refreshFrame();
    expect(hidden()).toBe(true);
    expect(display()).toBeUndefined();
    request.original();
    await refreshFrame();
    expect(display()).toBe("One two");
    expect(subtitles.busy).toBe(true);
    expect(subtitles.status).toBe("正在读取译文…");
    expect(subtitles.loadedCount).toBeNull();
    await vi.advanceTimersByTimeAsync(3000);
    expect(display()).toBe("One two");
    request.translation();
    await refreshFrame();
    expect(display()).toBe(dual ? "One two你好" : "你好");
    expect(subtitles.busy).toBe(false);
    expect(subtitles.a[0].text).toBe("One two");
    expect(hidden()).toBe(true);
    expect(request.fetcher).toHaveBeenCalledTimes(2);
  });
  it.each([true, false])("译文先到即可显示，迟到的原文不会覆盖译文，双语 %s", async (dual) => {
    tracks();
    const request = pendingTracks();
    Object.assign(settings, { subEnabled: true, subDual: dual, subTranslate: !dual });
    await refreshFrame();
    request.translation();
    await refreshFrame();
    expect(display()).toBe("你好");
    request.original();
    await refreshFrame();
    expect(display()).toBe(dual ? "One two你好" : "你好");
    expect(subtitles.a).toHaveLength(2);
    expect(subtitles.b).toHaveLength(1);
  });
  it("字幕就绪时按最新播放位置重绘，保留时间轴空档", async () => {
    tracks();
    const request = pendingTracks();
    Object.assign(settings, { subEnabled: true, subDual: true });
    await refreshFrame();
    v.currentTime = 1.1;
    request.original();
    await refreshFrame();
    expect(display()).toBe("Three");
    v.currentTime = 4;
    request.translation();
    await refreshFrame();
    expect(display()).toBe("");
    expect(subtitles.index).toBe(-1);
  });
  it("原文请求失败时等译文就绪再结算，并保留译文", async () => {
    tracks();
    const request = pendingTracks();
    Object.assign(settings, { subEnabled: true, subDual: true });
    await refreshFrame();
    request.rejectOriginal();
    await refreshFrame();
    expect(subtitles.busy).toBe(true);
    expect(subtitles.status).not.toContain("失败");
    expect(hidden()).toBe(true);
    request.translation();
    await refreshFrame();
    expect(display()).toBe("你好");
    expect(subtitles.busy).toBe(false);
    expect(subtitles.status).toContain("失败");
  });
  it("自动翻译时保留用户指定的本地原文", async () => {
    tracks();
    const request = pendingTracks();
    Object.assign(settings, { subEnabled: true, subTranslate: true });
    subtitles.primary = { name: "local.srt", cues: [{ start: 0, end: 2000, text: "Local" }] };
    await refreshFrame();
    expect(display()).toBe("Local");
    request.translation();
    await refreshFrame();
    expect(display()).toBe("Local");
    expect(subtitles.b[0].text).toBe("你好");
    expect(request.fetcher).toHaveBeenCalledTimes(1);
  });
  it("自动开启 CC 选中独立中文轨前就隐藏原生字幕并记住原文", async () => {
    tracks(true);
    const request = pendingTracks();
    let enabled = false;
    p.isSubtitlesOn = () => enabled;
    p.getOption = () => ({ languageCode: enabled ? "zh-Hans" : "en" });
    p.toggleSubtitles = () => {
      expect(hidden()).toBe(true);
      enabled = true;
    };
    Object.assign(settings, { subEnabled: true, subPolicy: "自动开启", subTranslate: true });
    await refreshFrame();
    expect(enabled).toBe(true);
    expect(request.fetcher.mock.calls.map(([url]) => url.search)).toEqual([
      "?lang=en&fmt=json3", "?lang=zh-Hans&fmt=json3",
    ]);
    request.original();
    await refreshFrame();
    expect(display()).toBe("One two");
    request.translation();
    await refreshFrame();
    expect(display()).toBe("你好");
  });
  it("自动开启 CC 后才知道 YouTube 记住的原文语言", async () => {
    tracks(true);
    const data = p.getPlayerResponse();
    data.captions.playerCaptionsTracklistRenderer.captionTracks.push({
      languageCode: "es",
      baseUrl: "https://www.youtube.com/api/timedtext?lang=es",
    });
    p.getPlayerResponse = () => data;
    const request = pendingTracks();
    let on = false;
    p.isSubtitlesOn = () => on;
    p.toggleSubtitles = () => { on = true; };
    p.getOption = () => on ? { languageCode: "es" } : undefined;
    Object.assign(settings, { subEnabled: true, subPolicy: "自动开启", subDual: true });
    await refreshFrame();
    expect(request.fetcher.mock.calls.map(([url]) => url.searchParams.get("lang")))
      .toEqual(["es", "zh-Hans"]);
  });
  it.each(["loadedmetadata", "playing"])("%s 在轮询前补查延迟的目录，且请求去重", async (event) => {
    p.getPlayerResponse = () => ({ videoDetails: { videoId: "first" } });
    const request = pendingTracks();
    Object.assign(settings, { subEnabled: true, subDual: true });
    await refreshFrame();
    expect(hidden()).toBe(true);
    expect(request.fetcher).not.toHaveBeenCalled();
    tracks();
    v.dispatchEvent(new Event(event));
    expect(request.fetcher).toHaveBeenCalledTimes(2);
    v.dispatchEvent(new Event("playing"));
    v.dispatchEvent(new Event("timeupdate"));
    await vi.advanceTimersByTimeAsync(550);
    expect(request.fetcher).toHaveBeenCalledTimes(2);
  });
  it("播放器先给出目录时并发取轨，等字幕模块可用再应用一次 CC 策略", async () => {
    tracks();
    const request = pendingTracks();
    let ready = false, on = false;
    p.getOptions = () => ready ? ["captions"] : [];
    p.isSubtitlesOn = () => on;
    p.toggleSubtitles = vi.fn(() => {
      expect(hidden()).toBe(true);
      if (ready) on = !on;
    });
    Object.assign(settings, { subEnabled: true, subPolicy: "自动开启", subDual: true });
    await refreshFrame();
    expect(request.fetcher).toHaveBeenCalledTimes(2);
    expect(p.toggleSubtitles).not.toHaveBeenCalled();
    request.original();
    await refreshFrame();
    expect(display()).toBe("One two");
    expect(hidden()).toBe(true);
    expect(p.toggleSubtitles).not.toHaveBeenCalled();
    ready = true;
    v.dispatchEvent(new Event("playing"));
    expect(display()).toBe("One two");
    expect(p.toggleSubtitles).toHaveBeenCalledTimes(1);
    on = false;
    request.translation();
    await vi.advanceTimersByTimeAsync(550);
    expect(p.toggleSubtitles).toHaveBeenCalledTimes(1);
    expect(hidden()).toBe(false);
    expect(display()).toBeUndefined();
    expect(request.fetcher).toHaveBeenCalledTimes(2);
  });
  it.each([true, false])("自动开启指令未生效时补开 CC，保留已加载的字幕，双语 %s", async (dual) => {
    tracks();
    const request = pendingTracks();
    let on = false;
    p.isSubtitlesOn = () => on;
    p.toggleSubtitles = vi.fn(() => { on = !on; }).mockImplementationOnce(() => {});
    Object.assign(settings, {
      subEnabled: true, subPolicy: "自动开启", subDual: dual, subTranslate: !dual,
    });
    await refreshFrame();
    request.original();
    request.translation();
    await refreshFrame();
    expect(display()).toBe(dual ? "One two你好" : "你好");
    expect(p.toggleSubtitles).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(550);
    expect(on).toBe(true);
    expect(p.toggleSubtitles).toHaveBeenCalledTimes(2);
    expect(request.fetcher).toHaveBeenCalledTimes(2);
    on = false;
    await vi.advanceTimersByTimeAsync(1100);
    expect(display()).toBeUndefined();
    expect(p.toggleSubtitles).toHaveBeenCalledTimes(2);
  });
  it("播放器接口未响应时通过官方 CC 按钮开启，成功后不再点击", async () => {
    tracks();
    const button = document.createElement("button");
    button.className = "ytp-subtitles-button";
    button.setAttribute("aria-pressed", "false");
    const click = vi.fn(() => button.setAttribute("aria-pressed", "true"));
    button.addEventListener("click", click);
    p.append(button);
    p.toggleSubtitles = vi.fn();
    Object.assign(settings, { subEnabled: true, subPolicy: "自动开启" });
    await refreshFrame();
    expect(click).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(p.toggleSubtitles).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    expect(button.getAttribute("aria-pressed")).toBe("true");
  });
  it("官方按钮已开启但接口状态滞后时不反向切换", async () => {
    tracks();
    const button = document.createElement("button");
    button.className = "ytp-subtitles-button";
    button.setAttribute("aria-pressed", "false");
    p.append(button);
    const click = vi.spyOn(button, "click");
    p.isSubtitlesOn = () => false;
    p.toggleSubtitles = vi.fn(() => button.setAttribute("aria-pressed", "true"));
    Object.assign(settings, { subEnabled: true, subPolicy: "自动开启" });
    await refreshFrame();
    await vi.advanceTimersByTimeAsync(550);
    p.isSubtitlesOn = () => true;
    await vi.advanceTimersByTimeAsync(1100);
    expect(p.toggleSubtitles).toHaveBeenCalledTimes(1);
    expect(click).not.toHaveBeenCalled();
  });
  it("切换视频时沿用的 CC 状态被播放器重置，只在首次播放时补开", async () => {
    tracks();
    let on = true;
    p.isSubtitlesOn = () => on;
    p.toggleSubtitles = vi.fn(() => { on = !on; });
    Object.assign(settings, { subEnabled: true, subPolicy: "自动开启" });
    await refreshFrame();
    on = false;
    v.dispatchEvent(new Event("playing"));
    expect(on).toBe(true);
    on = false;
    v.dispatchEvent(new Event("playing"));
    await vi.advanceTimersByTimeAsync(1100);
    expect(p.toggleSubtitles).toHaveBeenCalledTimes(1);
    expect(on).toBe(false);
  });
  it.each(["官方按钮", "快捷键"])("首次播放前通过%s关闭 CC，开始播放时不再补开", async (action) => {
    tracks();
    const cc = document.createElement("button");
    cc.className = "ytp-subtitles-button";
    p.append(cc);
    let on = true;
    p.isSubtitlesOn = () => on;
    p.toggleSubtitles = vi.fn(() => { on = !on; });
    Object.assign(settings, { subEnabled: true, subPolicy: "自动开启" });
    await refreshFrame();
    if (action === "官方按钮") cc.click();
    else document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyC" }));
    on = false;
    v.dispatchEvent(new Event("playing"));
    await vi.advanceTimersByTimeAsync(2000);
    expect(p.toggleSubtitles).not.toHaveBeenCalled();
  });
  it("播放器始终未接受开启指令时停止重试，下一视频仍可开启", async () => {
    tracks();
    p.isSubtitlesOn = () => false;
    p.toggleSubtitles = vi.fn();
    Object.assign(settings, { subEnabled: true, subPolicy: "自动开启" });
    await refreshFrame();
    v.dispatchEvent(new Event("playing"));
    await vi.advanceTimersByTimeAsync(12000);
    expect(p.toggleSubtitles).toHaveBeenCalledTimes(4);
    const data = p.getPlayerResponse();
    data.videoDetails.videoId = "second";
    p.getPlayerResponse = () => data;
    p.getVideoData = () => ({ video_id: "second" });
    p.toggleSubtitles.mockImplementation(() => { p.isSubtitlesOn = () => true; });
    v.dispatchEvent(new Event("loadedmetadata"));
    await vi.advanceTimersByTimeAsync(1100);
    expect(p.isSubtitlesOn()).toBe(true);
    expect(p.toggleSubtitles).toHaveBeenCalledTimes(5);
  });
  it.each(["跟随 YouTube", "自动关闭"])("改成%s后取消待重试的自动开启", async (policy) => {
    tracks();
    p.isSubtitlesOn = () => false;
    p.toggleSubtitles = vi.fn();
    Object.assign(settings, { subEnabled: true, subPolicy: "自动开启" });
    await refreshFrame();
    settings.subPolicy = policy;
    await refreshFrame();
    v.dispatchEvent(new Event("playing"));
    await vi.advanceTimersByTimeAsync(2000);
    expect(p.toggleSubtitles).toHaveBeenCalledTimes(1);
  });
  it("自动开启后异步确认时不反复切换 CC", async () => {
    tracks();
    let on = false;
    p.isSubtitlesOn = () => on;
    p.toggleSubtitles = vi.fn();
    Object.assign(settings, { subEnabled: true, subPolicy: "自动开启" });
    await refreshFrame();
    settings.subASize = 40;
    await refreshFrame();
    on = true;
    await vi.advanceTimersByTimeAsync(550);
    on = false;
    await vi.advanceTimersByTimeAsync(1100);
    expect(p.toggleSubtitles).toHaveBeenCalledTimes(1);
  });
  it("字幕模块尚未就绪时，跟随 YouTube 会尊重已关闭的 CC", async () => {
    tracks();
    const request = pendingTracks();
    p.getOptions = () => [];
    p.isSubtitlesOn = () => false;
    Object.assign(settings, { subEnabled: true, subTranslate: true });
    await refreshFrame();
    request.original();
    request.translation();
    await refreshFrame();
    expect(display()).toBeUndefined();
    expect(hidden()).toBe(false);
  });
  it.each([true, false])("直读失败只在字幕模块就绪后借用播放器，模块就绪 %s", async (ready) => {
    tracks();
    const request = pendingTracks();
    p.getOptions = () => [];
    p.getOption = () => ({ languageCode: "en" });
    p.isSubtitlesOn = () => true;
    p.setOption = vi.fn();
    Object.assign(settings, { subEnabled: true, subDual: true });
    await refreshFrame();
    request.rejectOriginal();
    request.translation();
    await refreshFrame();
    expect(display()).toBe("你好");
    expect(p.setOption).not.toHaveBeenCalled();
    if (ready) {
      p.getOptions = () => ["captions"];
      v.dispatchEvent(new Event("playing"));
      await refreshFrame();
      expect(p.setOption).toHaveBeenCalledWith("captions", "reload", true);
      expect(p.setOption).toHaveBeenCalledTimes(1);
    } else {
      await vi.advanceTimersByTimeAsync(10000);
      expect(p.setOption).not.toHaveBeenCalled();
      expect(subtitles.busy).toBe(false);
      expect(subtitles.status).toContain("失败");
    }
    expect(display()).toBe("你好");
    expect(request.fetcher).toHaveBeenCalledTimes(2);
  });
  it("模块就绪时才提供选轨方法和当前轨，复用尚在等待的请求", async () => {
    tracks();
    const request = pendingTracks();
    p.getOptions = () => [];
    Object.assign(settings, { subEnabled: true, subDual: true });
    await refreshFrame();
    request.rejectOriginal();
    request.translation();
    await refreshFrame();
    p.getOption = () => ({ languageCode: "en" });
    p.isSubtitlesOn = () => true;
    p.setOption = vi.fn();
    p.getOptions = () => ["captions"];
    v.dispatchEvent(new Event("playing"));
    await refreshFrame();
    expect(p.setOption).toHaveBeenCalledWith("captions", "reload", true);
    expect(request.fetcher).toHaveBeenCalledTimes(2);
    expect(display()).toBe("你好");
  });
  it("等待模块期间切回原生后，排队的旧译文请求不能再切轨", async () => {
    tracks();
    const request = pendingTracks();
    p.getOptions = () => [];
    p.getOption = () => ({ languageCode: "en" });
    p.isSubtitlesOn = () => true;
    p.setOption = vi.fn();
    Object.assign(settings, { subEnabled: true, subDual: true });
    await refreshFrame();
    request.original();
    request.rejectTranslation();
    await refreshFrame();
    settings.subDual = false;
    await refreshFrame();
    p.getOptions = () => ["captions"];
    v.dispatchEvent(new Event("playing"));
    await refreshFrame();
    expect(p.setOption).not.toHaveBeenCalled();
    expect(hidden()).toBe(false);
    expect(subtitles.busy).toBe(false);
  });
  it("播放器回退期间手动关闭 CC，无需等待超时就清除首段", async () => {
    tracks();
    const request = pendingTracks();
    let on = true;
    p.getOption = () => ({ languageCode: "en" });
    p.isSubtitlesOn = () => on;
    p.setOption = vi.fn();
    Object.assign(settings, { subEnabled: true, subDual: true });
    await refreshFrame();
    request.translation();
    request.rejectOriginal();
    await refreshFrame();
    expect(display()).toBe("你好");
    expect(p.setOption).toHaveBeenCalledWith("captions", "reload", true);
    on = false;
    await vi.advanceTimersByTimeAsync(550);
    expect(display()).toBeUndefined();
    expect(hidden()).toBe(false);
  });
  it("手动关闭 CC 后迟到的失败请求不会再借用播放器开启字幕", async () => {
    tracks();
    const request = pendingTracks();
    let on = true;
    p.getOption = () => ({ languageCode: "en" });
    p.isSubtitlesOn = () => on;
    p.setOption = vi.fn();
    Object.assign(settings, { subEnabled: true, subDual: true });
    await refreshFrame();
    request.original();
    await refreshFrame();
    on = false;
    request.rejectTranslation();
    await refreshFrame();
    expect(p.setOption).not.toHaveBeenCalled();
    expect(hidden()).toBe(false);
    expect(display()).toBeUndefined();
  });
  it("探测到期后才得到目录时不调用尚未就绪的播放器", async () => {
    const request = pendingTracks();
    p.getOptions = () => [];
    p.getOption = () => ({ languageCode: "en" });
    p.isSubtitlesOn = () => true;
    p.setOption = vi.fn();
    Object.assign(settings, { subEnabled: true, subDual: true });
    await refreshFrame();
    await vi.advanceTimersByTimeAsync(10000);
    tracks();
    v.dispatchEvent(new Event("playing"));
    request.rejectOriginal();
    request.translation();
    await refreshFrame();
    expect(p.setOption).not.toHaveBeenCalled();
    expect(subtitles.busy).toBe(false);
    expect(display()).toBe("你好");
  });
  it("目录始终未就绪时在初次探测结束后恢复 CC", async () => {
    Object.assign(settings, { subEnabled: true, subTranslate: true });
    await refreshFrame();
    expect(hidden()).toBe(true);
    await vi.advanceTimersByTimeAsync(10000);
    expect(hidden()).toBe(false);
    expect(subtitles.busy).toBe(false);
  });
  it.each(["直播", "无轨"])("%s 保留原生 CC", async (kind) => {
    tracks();
    const data = p.getPlayerResponse();
    if (kind === "直播") data.videoDetails.isLive = true;
    else data.captions.playerCaptionsTracklistRenderer = noCaptions;
    p.getPlayerResponse = () => data;
    const request = pendingTracks();
    Object.assign(settings, { subEnabled: true, subTranslate: true });
    await refreshFrame();
    expect(hidden()).toBe(false);
    expect(request.fetcher).not.toHaveBeenCalled();
  });
  it("等待首段时广告、系统全屏和关闭增强恢复原生字幕及浏览器轨道", async () => {
    tracks();
    const browser = { language: "en", kind: "captions", mode: "showing" };
    Object.defineProperty(v, "textTracks", { value: [browser] });
    const request = pendingTracks();
    Object.assign(settings, { subEnabled: true, subDual: true, subLanguage: "en" });
    await refreshFrame();
    expect(browser.mode).toBe("hidden");
    p.classList.add("ad-interrupting");
    await vi.advanceTimersByTimeAsync(60);
    expect(hidden()).toBe(false);
    expect(browser.mode).toBe("showing");
    p.classList.remove("ad-interrupting");
    await vi.advanceTimersByTimeAsync(60);
    expect(hidden()).toBe(true);
    Object.defineProperty(document, "fullscreenElement", { configurable: true, value: v });
    try {
      await vi.advanceTimersByTimeAsync(60);
      expect(hidden()).toBe(false);
      expect(browser.mode).toBe("showing");
    } finally {
      Reflect.deleteProperty(document, "fullscreenElement");
    }
    await vi.advanceTimersByTimeAsync(60);
    expect(browser.mode).toBe("hidden");
    settings.subEnabled = false;
    await refreshFrame();
    request.original();
    request.translation();
    await refreshFrame();
    expect(hidden()).toBe(false);
    expect(browser.mode).toBe("showing");
    expect(subtitles.rows).toHaveLength(0);
  });
  it("等待译文时手动关闭 CC，迟到的译文不会重开字幕", async () => {
    tracks();
    let on = true;
    p.isSubtitlesOn = () => on;
    const request = pendingTracks();
    Object.assign(settings, { subEnabled: true, subTranslate: true });
    await refreshFrame();
    request.original();
    await refreshFrame();
    expect(display()).toBe("One two");
    on = false;
    request.translation();
    await refreshFrame();
    expect(display()).toBeUndefined();
    expect(hidden()).toBe(false);
    on = true;
    await vi.advanceTimersByTimeAsync(550);
    expect(display()).toBe("你好");
  });
  it("切换视频后忽略两路迟到的字幕", async () => {
    tracks();
    const request = pendingTracks();
    Object.assign(settings, { subEnabled: true, subDual: true });
    await refreshFrame();
    expect(hidden()).toBe(true);
    p.getVideoData = () => ({ video_id: "second" });
    p.getPlayerResponse = () => ({
      videoDetails: { videoId: "second" },
      captions: { playerCaptionsTracklistRenderer: noCaptions },
    });
    document.dispatchEvent(new Event("yt-navigate-finish"));
    await refreshFrame();
    request.translation();
    request.original();
    await refreshFrame();
    expect(subtitles.id).toBe("second");
    expect(subtitles.rows).toHaveLength(0);
    expect(hidden()).toBe(false);
  });
  it("keeps custom cues synchronized, removes them on ads and system fullscreen and clears on navigation", async () => {
    tracks();
    const fetcher = vi.fn(
      async (url: URL) =>
        new Response(
          JSON.stringify(url.searchParams.has("tlang") ? translated : manual),
        ),
    );
    vi.stubGlobal("fetch", fetcher);
    v.currentTime = 1;
    Object.assign(settings, { subEnabled: true, subDual: true });
    await refreshFrame();
    expect(display()).toBe("Hello你好");
    expect(fetcher).toHaveBeenCalledTimes(2);
    subtitles.offset = 600;
    await refreshFrame();
    expect(display()).toBe("");
    expect(fetcher).toHaveBeenCalledTimes(2);
    v.currentTime = 1.6;
    v.dispatchEvent(new Event("seeked"));
    expect(display()).toBe("Hello你好");
    p.classList.add("ad-showing");
    await vi.advanceTimersByTimeAsync(60);
    expect(display()).toBeUndefined();
    expect(p.hasAttribute("data-ye-cc-overlay")).toBe(false);
    p.classList.remove("ad-showing");
    await vi.advanceTimersByTimeAsync(60);
    expect(display()).toBe("Hello你好");
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      value: v,
    });
    await vi.advanceTimersByTimeAsync(60);
    expect(display()).toBeUndefined();
    Reflect.deleteProperty(document, "fullscreenElement");
    subtitles.primary = {
      name: "x.srt",
      cues: [{ start: 0, end: 5000, text: "local" }],
    };
    await refreshFrame();
    expect(display()).toBe("local你好");
    p.getVideoData = () => ({ video_id: "second" });
    document.dispatchEvent(new Event("yt-navigate-finish"));
    await refreshFrame();
    expect(subtitles.primary).toBeNull();
    expect(subtitles.offset).toBe(0);
    expect(display()).toBeUndefined();
  });
  it("译文失败保留原文，全部失败恢复原生显示，重试可以恢复", async () => {
    tracks();
    v.currentTime = 1;
    const fetcher = vi.fn(async (url: URL) =>
      url.searchParams.has("tlang")
        ? new Response("", { status: 403 })
        : new Response(JSON.stringify(manual)),
    );
    vi.stubGlobal("fetch", fetcher);
    Object.assign(settings, { subEnabled: true, subDual: true });
    await refreshFrame();
    expect(p.querySelector("[data-ye-subtitles]")?.shadowRoot.textContent).toBe(
      "Hello",
    );
    expect(subtitles.status).toContain("失败");
    fetcher.mockRejectedValue(new Error("offline"));
    subtitles.retry++;
    await refreshFrame();
    expect(p.hasAttribute("data-ye-cc-overlay")).toBe(false);
    expect(subtitles.rows).toHaveLength(0);
    fetcher.mockImplementation(
      async (url: URL) =>
        new Response(
          JSON.stringify(url.searchParams.has("tlang") ? translated : manual),
        ),
    );
    subtitles.retry++;
    await refreshFrame();
    expect(p.querySelector("[data-ye-subtitles]")?.shadowRoot.textContent).toBe(
      "Hello你好",
    );
    settings.subEnabled = false;
    await refreshFrame();
    expect(p.hasAttribute("data-ye-cc")).toBe(false);
    expect(p.querySelector("[data-ye-subtitles]")).toBeNull();
  });
  it("never hides CC for a superseded request", async () => {
    tracks();
    let resolve!: (response: Response) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>((r) => (resolve = r))),
    );
    Object.assign(settings, { subEnabled: true, subMode: "自定义" });
    await refreshFrame();
    expect(p.hasAttribute("data-ye-cc-overlay")).toBe(false);
    p.getVideoData = () => ({ video_id: "second" });
    document.dispatchEvent(new Event("yt-navigate-finish"));
    await refreshFrame();
    resolve(new Response(JSON.stringify(manual)));
    await refreshFrame();
    expect(subtitles.rows).toHaveLength(0);
    expect(p.hasAttribute("data-ye-cc-overlay")).toBe(false);
  });
  it("applies CC policy once and respects later user changes", async () => {
    tracks();
    const fragment = document.createElement("div");
    fragment.innerHTML = playerMarkup;
    const cc = fragment.querySelector("button")!;
    cc.setAttribute("aria-pressed", "false");
    p.append(cc);
    p.toggleSubtitles = vi.fn(() => cc.setAttribute("aria-pressed", "true"));
    Object.assign(settings, { subEnabled: true, subPolicy: "自动开启" });
    await refreshFrame();
    expect(p.toggleSubtitles).toHaveBeenCalledTimes(1);
    cc.setAttribute("aria-pressed", "false");
    settings.subASize = 40;
    await refreshFrame();
    await vi.advanceTimersByTimeAsync(550);
    expect(p.toggleSubtitles).toHaveBeenCalledTimes(1);
  });
});

describe("观看页工具栏挂载", () => {
  function loadWatchPage() {
    runtime.dispose();
    history.replaceState(null, "", "/watch?v=first");
    const host = document.body.appendChild(document.createElement("div"));
    runtime = startRuntime(host);
  }

  function addWatchLayout() {
    const watch = document.createElement("ytd-watch-flexy");
    watch.innerHTML = `
      <div id="full-bleed-container"><div id="player-full-bleed-container"></div></div>
      <div id="primary-inner"><div id="player"></div><div id="below"></div></div>`;
    document.body.append(watch);
    return watch;
  }

  it("临时播放器继续存在，工具栏只在自己的正式容器可见后挂载一次", async () => {
    loadWatchPage();
    const watch = addWatchLayout();
    const anchor = watch.querySelector("#player")!;
    await refreshFrame();
    expect(document.querySelector("#ye-toolbar-host")).toBeNull();
    expect(p.querySelector("video")).toBe(v);

    watch.hidden = true;
    anchor.append(p);
    await refreshFrame();
    expect(document.querySelector("#ye-toolbar-host")).toBeNull();

    watch.hidden = false;
    await refreshFrame();
    const toolbar = document.querySelector<HTMLElement>("#ye-toolbar-host")!;
    expect(toolbar.hidden).toBe(false);
    expect(anchor.nextElementSibling).toBe(toolbar);
    expect(p.contains(toolbar)).toBe(false);
    document.dispatchEvent(new Event("yt-navigate-finish"));
    document.dispatchEvent(new Event("yt-navigate-finish"));
    await refreshFrame();
    expect(anchor.nextElementSibling).toBe(toolbar);
    expect(document.querySelectorAll("#ye-toolbar-host")).toHaveLength(1);
  });

  it("站内换视频期间隐藏附在旧布局上的工具栏，复用播放器就绪后恢复", async () => {
    loadWatchPage();
    const watch = addWatchLayout();
    const anchor = watch.querySelector("#player")!;
    anchor.append(p);
    await refreshFrame();
    const toolbar = document.querySelector<HTMLElement>("#ye-toolbar-host")!;
    expect(toolbar.hidden).toBe(false);

    document.dispatchEvent(new Event("yt-navigate-start"));
    expect(toolbar.hidden).toBe(true);
    expect(getComputedStyle(toolbar).display).toBe("none");
    history.replaceState(null, "", "/watch?v=second");
    await refreshFrame();
    expect(toolbar.hidden).toBe(true);

    document.querySelector("#player-container-outer")!.append(p);
    document.dispatchEvent(new Event("yt-navigate-finish"));
    await refreshFrame();
    expect(toolbar.hidden).toBe(true);
    anchor.append(p);
    await refreshFrame();
    expect(toolbar.hidden).toBe(false);
    expect(anchor.nextElementSibling).toBe(toolbar);
  });

  function loadMobileWatchPage(mini = false) {
    runtime.dispose();
    const route = new URL("https://m.youtube.com/watch?v=first");
    vi.stubGlobal("location", route);
    const container = document.querySelector("#player-container-outer")!;
    container.id = "player-container-id";
    const watch = document.createElement("ytm-watch");
    watch.innerHTML = '<div class="player-placeholder"></div>';
    document.body.append(watch);
    const anchor = watch.firstElementChild as HTMLElement;
    const rect = {
      top: -210,
      bottom: -10,
      height: 200,
      left: 0,
      right: 396,
      width: 396,
    };
    Object.defineProperty(anchor, "getBoundingClientRect", {
      configurable: true,
      value: () => rect as unknown as DOMRect,
    });
    settings.mini = mini;
    runtime = startRuntime(document.body.appendChild(document.createElement("div")));
    return { watch, anchor, rect };
  }

  it("移动端小窗把工具栏停在视频下方并计入小窗高度", async () => {
    const { anchor, rect } = loadMobileWatchPage(true);
    try {
      const toolbar = document.querySelector<HTMLElement>("#ye-toolbar-host")!;
      const mini = document.querySelector<HTMLElement>("#ye-mini")!;
      Object.defineProperty(toolbar, "getBoundingClientRect", {
        configurable: true,
        value: () =>
          ({
            top: 0,
            bottom: toolbar.dataset.place === "mini" ? 54 : 110,
            height: toolbar.dataset.place === "mini" ? 54 : 110,
          }) as DOMRect,
      });
      await refreshFrame();
      await refreshFrame();

      const miniRoot = document.querySelector<HTMLElement>("#player-container-id")!;
      const spacer = document.querySelector<HTMLElement>("#ye-toolbar-spacer")!;
      expect(toolbar.dataset.place).toBe("mini");
      expect(toolbar.parentElement).toBe(mini);
      expect(spacer.isConnected).toBe(true);
      expect(spacer.style.height).toBe("110px");
      expect(anchor.nextElementSibling).toBe(spacer);
      expect(mini.style.display).toBe("block");
      expect(mini.style.height).toBe("368px");
      expect(miniRoot.style.getPropertyValue("height")).toBe(
        "calc(100% - 98px)",
      );
      expect(miniRoot.style.getPropertyPriority("height")).toBe("important");

      rect.bottom = 10;
      window.dispatchEvent(new Event("scroll"));
      await refreshFrame();
      await refreshFrame();
      expect(mini.style.display).toBe("block");
      expect(toolbar.dataset.place).toBe("mini");
      expect(spacer.isConnected).toBe(true);

      rect.bottom = 30;
      window.dispatchEvent(new Event("scroll"));
      await refreshFrame();
      await refreshFrame();
      expect(mini.style.display).toBe("none");
      expect(anchor.nextElementSibling).toBe(toolbar);
      expect(toolbar.dataset.place).toBe("below");
      expect(spacer.isConnected).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("移动端工具栏在滚动后钳制到播放器底边", async () => {
    loadMobileWatchPage();
    try {
      await refreshFrame();
      const toolbar = document.querySelector<HTMLElement>("#ye-toolbar-host")!;
      Object.defineProperty(p, "getBoundingClientRect", {
        configurable: true,
        value: () => ({ top: 48, bottom: 240, height: 192 } as DOMRect),
      });
      let flowTop = 150;
      Object.defineProperty(toolbar, "getBoundingClientRect", {
        configurable: true,
        value: () =>
          ({
            top: flowTop + (parseFloat(toolbar.style.top) || 0),
            bottom: flowTop + 110,
            height: 110,
          }) as DOMRect,
      });
      window.dispatchEvent(new Event("resize"));
      await refreshFrame();
      await refreshFrame();
      expect(toolbar.dataset.place).toBe("below");
      expect(toolbar.style.top).toBe("90px");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("移动观看页复用媒体元素切换视频时重置手动音量并保留工具栏", async () => {
    runtime.dispose();
    const route = new URL("https://m.youtube.com/watch?v=first");
    vi.stubGlobal("location", route);
    try {
      const container = document.querySelector("#player-container-outer")!;
      container.id = "player-container-id";
      const watch = document.createElement("ytm-watch");
      watch.innerHTML = '<div class="player-placeholder"></div>';
      document.body.append(watch);
      const anchor = watch.firstElementChild!;
      p.getVideoData = () => ({ video_id: route.searchParams.get("v") });
      runtime = startRuntime(document.body.appendChild(document.createElement("div")));
      await refreshFrame();
      const toolbar = anchor.nextElementSibling;
      expect(toolbar?.id).toBe("ye-toolbar-host");

      v.dispatchEvent(new Event("ye-manual-volume"));
      v.volume = 0.2;
      route.search = "?v=second";
      window.dispatchEvent(new Event("popstate"));
      await refreshFrame();
      expect(p.querySelector("video")).toBe(v);
      expect(anchor.nextElementSibling).toBe(toolbar);
      expect(runtime.snapshot().videos[0]).toMatchObject({
        id: "second",
        manualVolume: false,
        volume: Number(settings.volume) / 100,
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each(["theater", "full-bleed-player"])(
    "%s 布局把工具栏放在实际的宽屏容器之后",
    async (layout) => {
      loadWatchPage();
      const watch = addWatchLayout();
      const wide = watch.querySelector("#full-bleed-container")!;
      const standard = watch.querySelector("#player")!;
      standard.append(p);
      await refreshFrame();
      const toolbar = document.querySelector<HTMLElement>("#ye-toolbar-host")!;
      watch.setAttribute(layout, "");
      await refreshFrame();
      expect(toolbar.hidden).toBe(true);
      wide.firstElementChild!.append(p);
      await refreshFrame();
      expect(toolbar.hidden).toBe(false);
      expect(wide.nextElementSibling).toBe(toolbar);
    },
  );
});

describe("播放器生命周期与用户控制", () => {
  it("画质设置、媒体加载和全屏事件各场景仅提交一次", async () => {
    vi.stubGlobal("location", new URL("https://m.youtube.com/watch?v=first"));
    try {
      p.getAvailableQualityLevels = () => ["hd1080", "hd720", "medium"];
      p.getPlaybackQuality = () => "hd720";
      settings.qualityEnabled = true;
      settings.quality = "hd720";
      settings.fullscreenQuality = true;
      settings.qualityFullscreen = "hd1080";
      settings.restoreQuality = true;
      v.dispatchEvent(new Event("loadedmetadata"));
      for (const event of ["loadstart", "loadedmetadata", "loadstart", "loadedmetadata"])
        v.dispatchEvent(new Event(event));
      await refreshFrame();
      expect(p.setPlaybackQualityRange.mock.calls).toEqual([["hd720", "hd720"]]);

      Object.defineProperty(document, "fullscreenElement", { configurable: true, value: p });
      document.dispatchEvent(new Event("fullscreenchange"));
      v.dispatchEvent(new Event("loadedmetadata"));
      await refreshFrame();
      expect(p.setPlaybackQualityRange.mock.calls).toEqual([["hd720", "hd720"], ["hd1080", "hd1080"]]);

      Reflect.deleteProperty(document, "fullscreenElement");
      document.dispatchEvent(new Event("fullscreenchange"));
      v.dispatchEvent(new Event("loadedmetadata"));
      await refreshFrame();
      expect(p.setPlaybackQualityRange.mock.calls).toEqual([["hd720", "hd720"], ["hd1080", "hd1080"], ["hd720", "hd720"]]);
      expect(p.setPlaybackQuality).not.toHaveBeenCalled();

      settings.quality = "medium";
      v.dispatchEvent(new Event("loadedmetadata"));
      await vi.advanceTimersByTimeAsync(6100);
      expect(p.setPlaybackQualityRange.mock.calls).toEqual([
        ["hd720", "hd720"], ["hd1080", "hd1080"],
        ["hd720", "hd720"], ["medium", "medium"],
      ]);
    } finally {
      Reflect.deleteProperty(document, "fullscreenElement");
      vi.unstubAllGlobals();
    }
  });

  it("释放运行时同时清理视频链接监听器", () => {
    settings.openVideosInNewTab = true;
    const anchor = document.createElement("a");
    anchor.href = "https://www.youtube.com/watch?v=aqz-KE-bpKQ";
    document.body.append(anchor);
    anchor.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(GM_openInTab).toHaveBeenCalledTimes(1);
    expect(runtime.snapshot()).toMatchObject({
      version: VERSION,
      navigation: {
        installed: true,
        enabled: true,
        opened: 1,
        lastAttempt: { reason: "opened" },
      },
    });
    runtime.dispose();
    expect(runtime.snapshot().navigation.installed).toBe(false);
    anchor.addEventListener("click", (e) => e.preventDefault());
    anchor.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(GM_openInTab).toHaveBeenCalledTimes(1);
    vi.mocked(GM_openInTab).mockClear();
  });
  it("前台标签页开关不干扰 Ctrl 点击视频或原生进度条聚焦", () => {
    settings.openVideosInNewTab = true;
    settings.speed = 1.25;
    v.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
      }),
    );
    expect(v.playbackRate).toBe(1.25);
    v.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
        shiftKey: true,
      }),
    );
    expect(v.playbackRate).toBe(1);
    p.focus = vi.fn();
    const progress = document.createElement("div");
    progress.className = "ytp-progress-bar";
    p.append(progress);
    progress.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(p.focus).toHaveBeenCalledOnce();
    expect(GM_openInTab).not.toHaveBeenCalled();
  });
  it("初始化同时同步播放器并保持静音", () => {
    v.muted = true;
    settings.volume = 20;
    return nextTick().then(() => {
      expect(p.setVolume).toHaveBeenCalledWith(20);
      expect(v.volume).toBe(0.2);
      expect(v.muted).toBe(true);
    });
  });
  it("站点初始化覆盖时恢复，明确手动调整后不争抢", () => {
    v.volume = 1;
    v.dispatchEvent(new Event("volumechange"));
    expect(v.volume).toBe(0.5);
    v.dispatchEvent(new Event("ye-manual-volume"));
    v.volume = 0.3;
    v.dispatchEvent(new Event("volumechange"));
    vi.advanceTimersByTime(6500);
    expect(v.volume).toBe(0.3);
  });
  it("复用视频节点加载新视频时重新应用默认值", () => {
    v.dispatchEvent(new Event("ye-manual-volume"));
    v.volume = 0.3;
    p.getVideoData = () => ({ video_id: "second" });
    v.dispatchEvent(new Event("loadstart"));
    expect(v.volume).toBe(0.5);
  });
  it("同一个视频重新加载媒体源时保留手动音量", () => {
    v.dispatchEvent(new Event("ye-manual-volume"));
    v.volume = 0.3;
    v.dispatchEvent(new Event("loadstart"));
    expect(v.volume).toBe(0.3);
  });
  it("外观设置变化不重置手动音量", async () => {
    v.dispatchEvent(new Event("ye-manual-volume"));
    v.volume = 0.3;
    settings.hideComments = true;
    await nextTick();
    vi.advanceTimersByTime(6500);
    expect(v.volume).toBe(0.3);
  });
  it("关闭音量功能后不再干预", async () => {
    settings.volumeEnabled = false;
    await nextTick();
    v.volume = 0.8;
    v.dispatchEvent(new Event("volumechange"));
    vi.advanceTimersByTime(6500);
    expect(v.volume).toBe(0.8);
  });
  it("自动播放被站点重试时仍阻止，直到用户明确播放", () => {
    settings.foregroundPause = true;
    const pause = vi.spyOn(v, "pause").mockImplementation(() => {});
    v.dispatchEvent(new Event("play"));
    v.dispatchEvent(new Event("play"));
    expect(pause).toHaveBeenCalledTimes(2);
  });
  it("区间循环回到起点且不修改整段循环", () => {
    ui.abLoop = true;
    ui.loopStart = 10;
    ui.loopEnd = 12;
    v.currentTime = 12.1;
    v.dispatchEvent(new Event("timeupdate"));
    expect(v.currentTime).toBe(10);
    expect(v.loop).toBe(false);
  });
  it("原生模式明暗切换不会被刷新或释放覆盖", async () => {
    document.documentElement.setAttribute("dark", "");
    await refreshFrame();
    settings.hideComments = true;
    await refreshFrame();
    expect(document.documentElement.hasAttribute("dark")).toBe(true);
    document.documentElement.removeAttribute("dark");
    await refreshFrame();
    expect(document.documentElement.hasAttribute("dark")).toBe(false);
    document.documentElement.setAttribute("dark", "");
    runtime.dispose();
    expect(document.documentElement.hasAttribute("dark")).toBe(true);
  });
  it("仅恢复脚本接管前主题，不恢复启动时的过期状态", async () => {
    document.documentElement.setAttribute("dark", "");
    await refreshFrame();
    settings.themeMode = "deep";
    await refreshFrame();
    settings.themeMode = "native";
    await refreshFrame();
    expect(document.documentElement.hasAttribute("dark")).toBe(true);
    document.documentElement.removeAttribute("dark");
    await refreshFrame();
    settings.themeMode = "enhanced";
    await refreshFrame();
    expect(document.documentElement.hasAttribute("dark")).toBe(true);
    runtime.dispose();
    expect(document.documentElement.hasAttribute("dark")).toBe(false);
  });
  it("官方深色只接管 dark，自定义浅色切换与 CSS 叠加可恢复", async () => {
    settings.themeMode = "dark";
    await refreshFrame();
    expect(document.documentElement.hasAttribute("dark")).toBe(true);
    expect(document.querySelector("#ye-appearance")?.textContent).not.toContain(
      "--yt-spec-call-to-action",
    );
    Object.assign(settings, {
      themeMode: "custom",
      background: "#ffffff",
      customCssEnabled: true,
      theme: "body{--theme-test:1}",
    });
    await refreshFrame();
    expect(document.documentElement.hasAttribute("dark")).toBe(false);
    const css = [...document.querySelectorAll("style")]
      .map((e) => e.textContent)
      .join("\n");
    expect(css).toContain("color-scheme:light");
    expect(css.trim().endsWith("body{--theme-test:1}")).toBe(true);
    settings.customCssEnabled = false;
    settings.themeMode = "native";
    await refreshFrame();
    expect(document.documentElement.hasAttribute("dark")).toBe(false);
    expect(
      [...document.querySelectorAll("style")]
        .map((e) => e.textContent)
        .join(""),
    ).not.toContain("--theme-test");
  });
  it("SPA 完成事件保持配色，样式节点不重复且释放后删除", async () => {
    Object.assign(settings, { themeMode: "deep", deepPreset: "Discord" });
    await refreshFrame();
    for (let i = 0; i < 3; i++) {
      document.dispatchEvent(new Event("yt-navigate-finish"));
      await refreshFrame();
    }
    expect(document.querySelectorAll("#ye-appearance")).toHaveLength(1);
    expect(document.querySelector("#ye-appearance")?.textContent).toContain(
      "--yt-spec-base-background:#232428",
    );
    runtime.dispose();
    expect(document.querySelector("#ye-appearance")).toBeNull();
    expect(document.documentElement.hasAttribute("dark")).toBe(false);
  });
  it("播放器事件同步画中画状态，释放后不继续监听", () => {
    Object.defineProperty(document, "pictureInPictureElement", {
      configurable: true,
      value: v,
    });
    v.dispatchEvent(new Event("enterpictureinpicture"));
    expect(ui.pip).toBe(true);
    Object.defineProperty(document, "pictureInPictureElement", {
      configurable: true,
      value: null,
    });
    v.dispatchEvent(new Event("leavepictureinpicture"));
    expect(ui.pip).toBe(false);
    runtime.dispose();
    Object.defineProperty(document, "pictureInPictureElement", {
      configurable: true,
      value: v,
    });
    v.dispatchEvent(new Event("enterpictureinpicture"));
    expect(ui.pip).toBe(false);
    Object.defineProperty(document, "pictureInPictureElement", {
      configurable: true,
      value: null,
    });
  });
  it("工具栏位置同步到 Shadow Host，供播放器内独立对比度样式使用", async () => {
    settings.toolbarPlace = "inside";
    await refreshFrame();
    expect(
      document.querySelector("#ye-toolbar-host")?.getAttribute("data-place"),
    ).toBe("inside");
    settings.toolbarPlace = "fixed";
    await refreshFrame();
    expect(
      document.querySelector("#ye-toolbar-host")?.getAttribute("data-place"),
    ).toBe("fixed");
  });
  it("释放后不会留下计时器、样式或继续响应音量事件", () => {
    runtime.dispose();
    expect(document.querySelector("#ye-appearance")).toBeNull();
    expect(document.querySelector("#ye-mini")).toBeNull();
    expect(document.querySelector("#ye-toolbar-spacer")).toBeNull();
    const calls = p.setVolume.mock.calls.length;
    vi.runAllTimers();
    expect(p.setVolume).toHaveBeenCalledTimes(calls);
    expect(runtime.snapshot().videos).toHaveLength(0);
    v.volume = 0.8;
    v.dispatchEvent(new Event("volumechange"));
    expect(v.volume).toBe(0.8);
  });
});

describe("悬浮预览播放", () => {
  function mediaPlayback(media: HTMLVideoElement) {
    let paused = true;
    Object.defineProperty(media, "paused", { get: () => paused });
    const pause = vi.spyOn(media, "pause").mockImplementation(() => {
      paused = true;
    });
    return {
      pause,
      start(event?: "play" | "playing") {
        paused = false;
        if (event) media.dispatchEvent(new Event(event));
      },
    };
  }

  it("关闭时立即暂停并拦截后续播放，重新开启后允许原生预览", async () => {
    const preview = document.createElement("div");
    preview.id = "inline-preview-player";
    const media = document.createElement("video");
    const playback = mediaPlayback(media);
    preview.append(media);
    document.body.append(preview);
    await refreshFrame();

    expect(settings.hoverPreviewPlayback).toBe(true);
    playback.start("play");
    expect(media.paused).toBe(false);
    settings.hoverPreviewPlayback = false;
    await nextTick();
    expect(media.paused).toBe(true);
    playback.start("play");
    playback.start("playing");
    expect(playback.pause).toHaveBeenCalledTimes(3);
    expect(media.paused).toBe(true);

    settings.hoverPreviewPlayback = true;
    await nextTick();
    expect(media.paused).toBe(true);
    playback.start("play");
    expect(media.paused).toBe(false);
  });

  it("暂停懒加载和移入预览容器的媒体，保留普通视频播放", async () => {
    settings.hoverPreviewPlayback = false;
    const main = mediaPlayback(v);
    main.start("play");
    const preview = document.createElement("div");
    preview.id = "inline-preview-player";
    const lazy = document.createElement("video");
    const reused = document.createElement("video");
    const lazyPlayback = mediaPlayback(lazy);
    const reusedPlayback = mediaPlayback(reused);
    preview.append(lazy);
    document.body.append(reused, preview);
    lazyPlayback.start();
    reusedPlayback.start();
    await refreshFrame();
    expect(lazy.paused).toBe(true);
    expect(reused.paused).toBe(false);

    preview.append(reused);
    await refreshFrame();
    expect(reused.paused).toBe(true);

    document.body.append(reused);
    await refreshFrame();
    reusedPlayback.start("play");
    expect(reused.paused).toBe(false);
    expect(main.pause).not.toHaveBeenCalled();
    expect(v.paused).toBe(false);
  });
});

describe("悬浮预览静音", () => {
  it.each([false, true])(
    "官方按钮记忆同步和异步静音切换：%s",
    async (asyncChange) => {
      const preview = document.createElement("div");
      preview.id = "inline-preview-player";
      preview.className = "html5-video-player";
      preview.innerHTML =
        '<video></video><button class="ytp-mute-button"><span>声音</span></button>';
      document.body.append(preview);
      await refreshFrame();
      const wrapper = document.createElement("ytd-video-preview");
      preview.replaceWith(wrapper);
      wrapper.append(preview);
      if (asyncChange) {
        const toggle = document.createElement("yt-mute-toggle-button");
        toggle.append(preview.querySelector("button")!);
        wrapper.append(toggle);
      }
      const media = preview.querySelector("video")!;
      wrapper.querySelector("button")!.addEventListener("click", () => {
        const toggle = () => {
          media.muted = !media.muted;
        };
        if (asyncChange) setTimeout(toggle, 100);
        else toggle();
      });
      wrapper.querySelector("span")!.click();
      await vi.advanceTimersByTimeAsync(200);
      await nextTick();
      expect(settings.hoverPreviewMuted).toBe(false);
      expect(media.muted).toBe(false);
      wrapper.querySelector("button")!.click();
      await vi.advanceTimersByTimeAsync(200);
      expect(settings.hoverPreviewMuted).toBe(true);
      // Native initialization without a button operation must not change preference.
      media.muted = false;
      media.dispatchEvent(new Event("volumechange"));
      expect(settings.hoverPreviewMuted).toBe(true);
      runtime.dispose();
      wrapper.querySelector("button")!.click();
      await vi.advanceTimersByTimeAsync(600);
      expect(settings.hoverPreviewMuted).toBe(true);
    },
  );

  it("默认静音，设置立即应用且不影响正片", async () => {
    const preview = document.createElement("div");
    preview.id = "inline-preview-player";
    preview.className = "html5-video-player";
    const media = document.createElement("video");
    preview.append(media);
    document.body.append(preview);
    await refreshFrame();
    expect(media.muted).toBe(true);
    const mainMuted = v.muted;
    settings.hoverPreviewMuted = false;
    await refreshFrame();
    expect(media.muted).toBe(false);
    expect(v.muted).toBe(mainMuted);
    media.muted = true;
    media.dispatchEvent(new Event("play"));
    expect(media.muted).toBe(false);
    // Native initialization can reset mute after the play event.
    Object.defineProperty(media, "paused", {
      configurable: true,
      value: false,
    });
    media.muted = true;
    await vi.advanceTimersByTimeAsync(1600);
    expect(media.muted).toBe(false);
    settings.hoverPreviewMuted = true;
    await refreshFrame();
    expect(media.muted).toBe(true);
  });
});
