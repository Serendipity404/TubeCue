// @vitest-environment jsdom
import { it, expect, vi, afterEach } from "vitest";
vi.mock("$", () => ({
  unsafeWindow: window,
  GM_getValue: () => ({}),
  GM_setValue: vi.fn(),
  GM_addValueChangeListener: () => 1,
  GM_removeValueChangeListener: vi.fn(),
}));
import { applyQuality, cancelQuality } from "../src/player";
import { settings, ui } from "../src/store";
import { defaults } from "../src/config";
afterEach(() => {
  cancelQuality();
  vi.unstubAllGlobals();
  Object.assign(settings, defaults);
  vi.useRealTimers();
});

function qualityFixture() {
  vi.useFakeTimers();
  document.body.innerHTML =
    '<div id="movie_player" class="html5-video-player"><video></video></div>';
  const p = document.querySelector("#movie_player") as any;
  const v = document.querySelector("video")!;
  p.setPlaybackQualityRange = vi.fn();
  p.setPlaybackQuality = vi.fn();
  return { p, v };
}

it("实际媒体确认后才报告画质成功，后一次请求覆盖前一次", async () => {
  const { p, v } = qualityFixture();
  p.getAvailableQualityLevels = () => ["hd720", "medium"];
  let actual = "hd1080";
  p.getPlaybackQuality = () => actual;
  Object.defineProperty(v, "videoHeight", {
    configurable: true,
    get: () => (actual === "hd720" ? 720 : 1080),
  });
  let ready: number = 1;
  Object.defineProperty(v, "readyState", { get: () => ready });
  const first = applyQuality("medium");
  expect(ui.qualityStatus).toContain("正在");
  const second = applyQuality("hd720");
  actual = "hd720";
  await vi.advanceTimersByTimeAsync(500);
  expect(ui.qualityStatus).toBe("正在切换至 hd720");
  ready = 2;
  await vi.advanceTimersByTimeAsync(500);
  await Promise.all([first, second]);
  expect(ui.qualityStatus).toBe("当前画质：hd720");
  const changes = p.setPlaybackQualityRange.mock.calls.length;
  settings.uiLanguage = "ja";
  expect(ui.qualityStatus).toBe("現在の画質：hd720");
  expect(p.setPlaybackQualityRange).toHaveBeenCalledTimes(changes);
});

it("移动自动画质在列表之前应用，手动选择保留到下一个视频", async () => {
  const { p, v } = qualityFixture();
  const url = new URL("https://m.youtube.com/watch?v=first");
  vi.stubGlobal("location", url);
  settings.qualityEnabled = true;
  settings.quality = "hd1080";
  let formats: string[] = [];
  let videoId = "first";
  p.getVideoData = () => ({ video_id: videoId });
  p.getAvailableQualityLevels = () => formats;
  let actual = "hd1080";
  p.getPlaybackQuality = () => actual;
  Object.defineProperty(v, "readyState", { value: 4 });
  Object.defineProperty(v, "videoHeight", { get: () => actual === "hd1080" ? 1080 : 720 });

  const initial = applyQuality();
  await applyQuality();
  expect(p.setPlaybackQualityRange.mock.calls).toEqual([["hd1080", "hd1080"]]);
  formats = ["hd1080", "hd720"];
  v.dispatchEvent(new Event("loadedmetadata"));
  await vi.advanceTimersByTimeAsync(500);
  await initial;
  await applyQuality();
  expect(p.setPlaybackQualityRange.mock.calls).toEqual([["hd1080", "hd1080"]]);
  expect(p.setPlaybackQuality).not.toHaveBeenCalled();

  actual = "hd720";
  const manual = applyQuality("hd720");
  await applyQuality();
  await vi.advanceTimersByTimeAsync(500);
  await manual;
  url.search = "?v=second";
  const next = applyQuality();
  expect(p.setPlaybackQualityRange.mock.calls).toEqual([["hd1080", "hd1080"], ["hd720", "hd720"]]);
  videoId = "second";
  actual = "hd1080";
  await vi.advanceTimersByTimeAsync(1000);
  await next;
  expect(p.setPlaybackQualityRange.mock.calls).toEqual([["hd1080", "hd1080"], ["hd720", "hd720"], ["hd1080", "hd1080"]]);
  expect(ui.qualityStatus).toBe("当前画质：hd1080");
});

it("取消等待时立即清除画质确认定时器", async () => {
  const { p } = qualityFixture();
  p.getAvailableQualityLevels = () => [];
  const waiting = applyQuality("hd1080");
  expect(vi.getTimerCount()).toBe(1);
  expect(p.setPlaybackQualityRange).toHaveBeenCalledExactlyOnceWith("hd1080");
  cancelQuality();
  await waiting;
  expect(vi.getTimerCount()).toBe(0);
  expect(p.setPlaybackQualityRange).toHaveBeenCalledTimes(1);
});

it.each([
  { available: ["hd1080", "hd720"], chosen: "hd1080" },
  { available: ["hd720", "medium"], chosen: "hd720" },
])("新媒体事件唤醒画质请求，列表就绪后纠正至 $chosen", async ({ available, chosen }) => {
  const { p, v } = qualityFixture();
  vi.stubGlobal("location", new URL("https://www.youtube.com/watch?v=next"));
  settings.qualityEnabled = true;
  settings.quality = "hd1080";
  let loadedId = "previous";
  let ready = 0;
  let formats = ["medium"];
  Object.defineProperty(v, "readyState", { get: () => ready });
  p.getVideoData = () => ({ video_id: loadedId });
  p.getAvailableQualityLevels = () => formats;
  p.getPlaybackQuality = () => "medium";

  const request = applyQuality();
  expect(p.setPlaybackQualityRange).not.toHaveBeenCalled();
  loadedId = "next";
  formats = [];
  v.dispatchEvent(new Event("loadstart"));
  await vi.advanceTimersByTimeAsync(0);
  expect(p.setPlaybackQualityRange).toHaveBeenCalledExactlyOnceWith("hd1080");
  formats = available;
  ready = 1;
  v.dispatchEvent(new Event("loadedmetadata"));
  await vi.advanceTimersByTimeAsync(0);
  expect(p.setPlaybackQualityRange.mock.calls).toEqual([["hd1080"], [chosen]]);
  cancelQuality();
  await request;
});

it("画质列表先就绪时保留一次新媒体就绪后的纠正", async () => {
  const { p, v } = qualityFixture();
  p.getAvailableQualityLevels = () => ["hd1080", "medium"];
  p.getPlaybackQuality = () => "medium";
  let ready = 0;
  Object.defineProperty(v, "readyState", { get: () => ready });
  const request = applyQuality("hd1080");
  expect(p.setPlaybackQualityRange).toHaveBeenCalledExactlyOnceWith("hd1080");
  v.dispatchEvent(new Event("loadstart"));
  await vi.advanceTimersByTimeAsync(0);
  expect(p.setPlaybackQualityRange).toHaveBeenCalledTimes(1);
  ready = 1;
  v.dispatchEvent(new Event("loadedmetadata"));
  await vi.advanceTimersByTimeAsync(1000);
  expect(p.setPlaybackQualityRange.mock.calls).toEqual([["hd1080"], ["hd1080"]]);
  cancelQuality();
  await request;
});

it("桌面端首选仍为自动时，即使视频已是 1080p 也要在媒体就绪后纠正一次", async () => {
  const { p, v } = qualityFixture();
  settings.qualityEnabled = true;
  settings.quality = "hd1080";
  p.getAvailableQualityLevels = () => ["hd1080", "hd720", "auto"];
  p.getPlaybackQuality = () => "hd1080";
  let preferred = "auto";
  p.getPreferredQuality = () => preferred;
  let ready = 0;
  Object.defineProperty(v, "readyState", { get: () => ready });
  Object.defineProperty(v, "videoHeight", { value: 1080 });
  const initial = applyQuality();
  ready = 4;
  v.dispatchEvent(new Event("loadedmetadata"));
  await vi.advanceTimersByTimeAsync(1000);
  expect(p.setPlaybackQualityRange.mock.calls).toEqual([["hd1080"], ["hd1080"]]);
  expect(ui.qualityStatus).toContain("正在切换");
  preferred = "hd1080";
  await vi.advanceTimersByTimeAsync(500);
  await initial;
  expect(ui.qualityStatus).toBe("当前画质：hd1080");
  preferred = "auto";
  await applyQuality();
  expect(p.setPlaybackQualityRange).toHaveBeenCalledTimes(2);
});

function nativeMenuFixture(expanded = false) {
  const { p, v } = qualityFixture();
  p.getAvailableQualityLevels = () => ["hd1080", "medium"];
  p.getPlaybackQuality = () => "medium";
  const button = document.createElement("button");
  button.className = "ytp-settings-button";
  button.setAttribute("aria-expanded", String(expanded));
  const click = vi.fn(() => {
    button.setAttribute("aria-expanded", String(button.getAttribute("aria-expanded") === "false"));
  });
  button.addEventListener("click", click);
  p.append(button);
  return { p, v, button, click };
}

function desktopQualityMenu(expanded = false) {
  const { p, v, click } = nativeMenuFixture(expanded);
  Object.defineProperty(v, "readyState", { value: 4 });
  Object.defineProperty(v, "videoHeight", { value: 1080 });
  p.getPlaybackQuality = () => "hd1080";
  p.getPreferredQuality = () => "hd1080";
  settings.qualityEnabled = true;
  settings.quality = "hd1080";
  const menu = document.createElement("div");
  menu.className = "ytp-settings-menu";
  menu.style.display = "none";
  menu.innerHTML = `<div class="ytp-menuitem" aria-haspopup="true">
    <div class="ytp-menuitem-label">画质</div>
    <div class="ytp-menuitem-content">自动 <span class="ytp-menu-label-secondary">(1080p60 HD)</span></div>
  </div>`;
  const row = menu.firstElementChild as HTMLElement;
  const panel = document.createElement("div");
  panel.className = "ytp-panel ytp-quality-menu";
  panel.innerHTML = `<button class="ytp-panel-back-button"></button>
    <div class="ytp-menuitem" role="menuitemradio" aria-checked="false">1080p Premium</div>
    <div class="ytp-menuitem" role="menuitemradio" aria-checked="false">1080p60 HD</div>
    <div class="ytp-menuitem" role="menuitemradio" aria-checked="true">自动</div>`;
  const enter = vi.fn(() => row.replaceWith(panel));
  const select = vi.fn((event: Event) => {
    const item = event.currentTarget as HTMLElement;
    panel.querySelector('[aria-checked="true"]')?.setAttribute("aria-checked", "false");
    item.setAttribute("aria-checked", "true");
    row.querySelector(".ytp-menuitem-content")!.textContent = item.textContent;
  });
  row.addEventListener("click", enter);
  panel.querySelector("button")!.addEventListener("click", () => panel.replaceWith(row));
  for (const option of panel.querySelectorAll("[role=menuitemradio]")) option.addEventListener("click", select);
  p.append(menu);
  return { p, menu, row, panel, click, enter, select };
}

it.each(["Auto (1080p)", "自动（1080P）", "带副标签"])("同步官方画质 %s，不展开设置、不选择 Premium", async (label) => {
  const { menu, row, panel, click, enter, select } = desktopQualityMenu();
  if (label !== "带副标签") row.querySelector(".ytp-menuitem-content")!.textContent = label;
  await applyQuality();
  expect(panel.querySelector('[aria-checked="true"]')?.textContent).toBe("1080p60 HD");
  expect(row.textContent).toContain("1080p60 HD");
  expect(menu.firstElementChild).toBe(row);
  expect(menu.style.display).toBe("none");
  expect(click).not.toHaveBeenCalled();
  expect(select).toHaveBeenCalledOnce();
  await applyQuality();
  expect(enter).toHaveBeenCalledOnce();
});

const enhanced = { quality: "hd1080", qualityLabel: "1080p Premium", formatId: "356", isPlayable: true };
const ordinary = { quality: "hd1080", qualityLabel: "1080p", formatId: "137", isPlayable: true };

it.each(["自动 (1080p)", "1080p HD"])("可播放增强码率时将 %s 切换为 1080p Premium", async (summary) => {
  const { p, row, panel, click, select } = desktopQualityMenu();
  row.querySelector(".ytp-menuitem-content")!.textContent = summary;
  p.getAvailableQualityData = () => [ordinary, enhanced];
  p.getPlaybackQualityLabel = () => enhanced.qualityLabel;
  await applyQuality();
  expect(p.setPlaybackQualityRange).toHaveBeenCalledExactlyOnceWith("hd1080", "hd1080", "356");
  expect(p.setPlaybackQuality).not.toHaveBeenCalledWith("hd1080");
  expect(panel.querySelector('[aria-checked="true"]')?.textContent).toBe("1080p Premium");
  expect(ui.qualityStatus).toContain("1080p Premium");
  expect(click).not.toHaveBeenCalled();
  p.getPreferredQuality = () => "hd720";
  await applyQuality();
  expect(p.setPlaybackQualityRange).toHaveBeenCalledTimes(1);
  expect(select).toHaveBeenCalledOnce();
});

it.each([
  { name: "未订阅", data: [{ ...enhanced, isPlayable: false }, ordinary] },
  { name: "购买入口", data: [{ ...enhanced, paygatedQualityDetails: { endpoint: {} } }, ordinary] },
  { name: "权限未知", data: [{ ...enhanced, isPlayable: undefined }, ordinary] },
  { name: "仅有普通画质", data: [ordinary] },
  { name: "接口暂不可用", data: null },
])("$name 时只应用普通 1080p，跳过升级入口", async ({ data }) => {
  const { p, panel } = desktopQualityMenu();
  p.getAvailableQualityData = () => {
    if (!data) throw new Error("not ready");
    return data;
  };
  await applyQuality();
  expect(p.setPlaybackQualityRange).toHaveBeenCalledExactlyOnceWith("hd1080");
  expect(panel.querySelector('[aria-checked="true"]')?.textContent).toBe("1080p60 HD");
  expect(ui.qualityStatus).toBe("当前画质：hd1080");
});

it("画质列表晚于初始请求时，在媒体就绪后使用播放器给出的增强码率格式", async () => {
  const { p, v } = qualityFixture();
  let ready = 0;
  let available: string[] = [];
  p.getAvailableQualityLevels = () => available;
  p.getAvailableQualityData = () => ready ? [ordinary, { ...enhanced, formatId: 721 }] : [];
  p.getPlaybackQuality = () => "hd1080";
  p.getPlaybackQualityLabel = () => "1080p";
  Object.defineProperty(v, "readyState", { get: () => ready });
  Object.defineProperty(v, "videoHeight", { value: 1080 });
  const request = applyQuality("hd1080");
  available = ["hd1080", "hd720"];
  v.dispatchEvent(new Event("loadstart"));
  await vi.advanceTimersByTimeAsync(0);
  ready = 4;
  v.dispatchEvent(new Event("loadedmetadata"));
  await vi.advanceTimersByTimeAsync(5000);
  await request;
  expect(p.setPlaybackQualityRange.mock.calls).toEqual([["hd1080"], ["hd1080", "hd1080", 721]]);
  expect(ui.qualityStatus).toBe("当前画质：hd1080");
});

it("同为 1080p 时等到播放器确认增强码率，等待期间只选一次", async () => {
  const { p, select } = desktopQualityMenu();
  let label = "1080p";
  p.getAvailableQualityData = () => [ordinary, enhanced];
  p.getPlaybackQualityLabel = () => label;
  const request = applyQuality();
  await vi.advanceTimersByTimeAsync(1000);
  expect(ui.qualityStatus).not.toContain("Premium");
  label = enhanced.qualityLabel;
  await vi.advanceTimersByTimeAsync(500);
  await request;
  expect(ui.qualityStatus).toBe("当前画质：1080p Premium");
  expect(p.setPlaybackQualityRange).toHaveBeenCalledOnce();
  expect(select).toHaveBeenCalledOnce();
});

it("首个媒体源被替换后仍为普通 1080p 时，重试一次增强码率", async () => {
  const { p, v } = qualityFixture();
  let ready = 0;
  p.getAvailableQualityLevels = () => ["hd1080", "hd720"];
  p.getAvailableQualityData = () => [ordinary, enhanced];
  p.getPlaybackQuality = () => "hd1080";
  p.getPlaybackQualityLabel = () => p.setPlaybackQualityRange.mock.calls.length === 2 ? "1080p Premium" : "1080p";
  Object.defineProperty(v, "readyState", { get: () => ready });
  Object.defineProperty(v, "videoHeight", { value: 1080 });
  const request = applyQuality("hd1080");
  ready = 4;
  v.dispatchEvent(new Event("loadedmetadata"));
  await request;
  expect(p.setPlaybackQualityRange.mock.calls).toEqual(Array(2).fill(["hd1080", "hd1080", "356"]));
  expect(ui.qualityStatus).toBe("当前画质：1080p Premium");
});

it("取消增强码率确认后不再覆盖新请求的状态", async () => {
  const { p } = desktopQualityMenu();
  p.getAvailableQualityData = () => [ordinary, enhanced];
  p.getPlaybackQualityLabel = () => "1080p";
  const pending = applyQuality();
  expect(vi.getTimerCount()).toBe(1);
  settings.quality = "auto";
  await applyQuality();
  await pending;
  expect(ui.qualityStatus).toBe("当前画质：auto");
  expect(vi.getTimerCount()).toBe(0);
});

it("播放器拒绝带格式编号的请求时，保留普通 1080p", async () => {
  const { p, panel } = desktopQualityMenu();
  panel.querySelector("[role=menuitemradio]")!.remove();
  p.getAvailableQualityData = () => [ordinary, enhanced];
  p.setPlaybackQualityRange.mockImplementationOnce(() => { throw new Error("unsupported"); });
  await applyQuality();
  expect(p.setPlaybackQualityRange.mock.calls).toEqual([["hd1080", "hd1080", "356"], ["hd1080"]]);
  expect(ui.qualityStatus).toBe("当前画质：hd1080");
});

it("移动端优先选择能播放的增强码率，不打开设置", async () => {
  vi.stubGlobal("location", new URL("https://m.youtube.com/watch?v=first"));
  const { p, enter } = desktopQualityMenu();
  p.getAvailableQualityDataAndMessaging = () => ({ qualityData: [ordinary, enhanced] });
  await applyQuality("hd1080", "manual");
  expect(p.setPlaybackQualityRange).toHaveBeenCalledExactlyOnceWith("hd1080", "hd1080", "356");
  expect(enter).not.toHaveBeenCalled();
});

it.each(["hd1080", "hd720", "auto"])("首选 %s 且视频最高为 720p，不请求会员画质", async (preference) => {
  const { p, v } = qualityFixture();
  p.getAvailableQualityLevels = () => ["hd720", "medium"];
  p.getAvailableQualityData = vi.fn(() => [enhanced]);
  p.getPlaybackQuality = () => "hd720";
  Object.defineProperty(v, "readyState", { value: 4 });
  Object.defineProperty(v, "videoHeight", { value: 720 });
  await applyQuality(preference);
  expect(p.setPlaybackQualityRange).toHaveBeenCalledExactlyOnceWith(preference === "auto" ? "auto" : "hd720");
  expect(p.getAvailableQualityData).not.toHaveBeenCalled();
});

it.each(["已固定", "已展开", "正在展开", "偏好自动", "手动改档", "移动端"])("%s 时不操作隐藏画质菜单", async (state) => {
  const { p, menu, row, enter } = desktopQualityMenu(state === "已展开");
  if (state === "手动改档") p.getPreferredQuality = () => "hd720";
  if (state === "已固定") row.querySelector(".ytp-menuitem-content")!.textContent = "1080p60 HD";
  if (state === "正在展开") menu.style.display = "";
  if (state === "偏好自动") settings.quality = "auto";
  if (state === "移动端") vi.stubGlobal("location", new URL("https://m.youtube.com/watch?v=first"));
  await applyQuality();
  expect(enter).not.toHaveBeenCalled();
});

it("找不到普通画质选项时返回原菜单", async () => {
  const { menu, row, panel, enter } = desktopQualityMenu();
  panel.querySelectorAll("[role=menuitemradio]")[1].remove();
  await applyQuality();
  expect(enter).toHaveBeenCalledOnce();
  expect(menu.firstElementChild).toBe(row);
  expect(row.textContent).toContain("自动");
});

it.each([undefined, "hd1080"])("自动画质超时不会打开原生设置（%s）", async (forcedQuality) => {
  const { click } = nativeMenuFixture();
  settings.qualityEnabled = true;
  settings.quality = "hd1080";
  const request = applyQuality(forcedQuality);
  await vi.advanceTimersByTimeAsync(15000);
  await request;
  expect(click).not.toHaveBeenCalled();
  expect(ui.qualityStatus).toContain("尚未确认");
});

it("手动选档在 API 超时后使用原生菜单", async () => {
  const { p, button, click } = nativeMenuFixture();
  const row = document.createElement("button");
  row.className = "ytp-menuitem";
  row.setAttribute("aria-haspopup", "true");
  row.innerText = "Quality";
  const option = document.createElement("button");
  option.className = "ytp-menuitem";
  option.innerText = "1080p";
  const select = vi.fn();
  option.addEventListener("click", select);
  row.addEventListener("click", () => row.replaceWith(option));
  p.append(row);

  const request = applyQuality("hd1080", "manual");
  await vi.advanceTimersByTimeAsync(5160);
  expect(select).toHaveBeenCalledOnce();
  expect(click).toHaveBeenCalledTimes(2);
  expect(button.getAttribute("aria-expanded")).toBe("false");
  cancelQuality();
  await request;
});

it.each([false, true])("取消手动选档只关闭脚本打开的菜单（原先开放：%s）", async (alreadyOpen) => {
  const { button, click } = nativeMenuFixture(alreadyOpen);
  const request = applyQuality("hd1080", "manual");
  await vi.advanceTimersByTimeAsync(5000);
  expect(button.getAttribute("aria-expanded")).toBe("true");
  cancelQuality();
  await request;
  expect(button.getAttribute("aria-expanded")).toBe(String(alreadyOpen));
  expect(click).toHaveBeenCalledTimes(alreadyOpen ? 0 : 2);
});
