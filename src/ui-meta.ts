import { computed } from "vue";
import { label, locale } from "./i18n";
import { commands, subtitleCards, type Field } from "./config";

export const commandIcons: Record<string, string> = {
  loop: "loop",
  stop: "stop",
  reverse: "reverse",
  boost: "boost",
  cards: "cards",
  cinema: "cinema",
  size: "expand",
  center: "target",
  popup: "external",
  slower: "minus",
  speed: "speed",
  faster: "plus",
  normal: "refresh",
  filters: "sliders",
  flip: "flip",
  flipY: "flipY",
  shot: "camera",
  pip: "pip",
  comments: "comments",
  related: "related",
  script: "code",
  shortcuts: "keyboard",
  settings: "settings",
  theme: "moon",
  deep: "moon",
  customTheme: "palette",
  focus: "target",
  experiments: "flask",
};
export function commandGroup(key: string) {
  if (
    [
      "loop",
      "stop",
      "reverse",
      "boost",
      "slower",
      "speed",
      "faster",
      "normal",
    ].includes(key)
  )
    return "play";
  if (["shot", "script", "shortcuts", "settings", "experiments"].includes(key))
    return "tools";
  return "view";
}
export function commandHint(key: string) {
  const extras: Record<string, string> = {
    speed: "点击应用默认倍速；滚轮微调，右键恢复 1 倍",
    size: "点击扩大播放器，右键居中",
    filters: "点击切换滤镜，右键打开滤镜设置",
    reverse: "点击反转播放列表，右键反转并弹出",
  };
  return label(commands[key]) + (extras[key] ? " · " + label(extras[key]) : "");
}
export const navigationGroups = [
  {
    title: "播放体验",
    tabs: ["音量与倍速", "画质与格式", "自动播放", "播放器与影院"],
  },
  { title: "个性化", tabs: ["外观与布局", "字幕", "评论弹幕", "滤镜", "主题"] },
  {
    title: "进阶工具",
    tabs: ["工具栏", "实验设置", "脚本与快捷键", "备份与诊断"],
  },
];
export const tabMeta: Record<string, { icon: string; description: string }> = {
  音量与倍速: {
    icon: "volume",
    description: "从声音到节奏，让播放器更符合你的习惯。",
  },
  画质与格式: {
    icon: "monitor",
    description: "为不同播放场景选择画质与媒体格式。",
  },
  自动播放: {
    icon: "auto",
    description: "决定视频何时播放，以及标签页之间如何协作。",
  },
  播放器与影院: {
    icon: "cinema",
    description: "调整窗口、滚动小窗与沉浸式观看体验。",
  },
  外观与布局: {
    icon: "grid",
    description: "整理页面内容，定制视频打开方式与内容排版。",
  },
  字幕: {
    icon: "comments",
    description: "设置 CC 与双语样式，加载、搜索或下载字幕。",
  },
  评论弹幕: {
    icon: "comments",
    description: "普通主评论循环滚动，直播新聊天实时进入画面。",
  },
  滤镜: { icon: "sliders", description: "调整画面的明暗、色彩与几何效果。" },
  主题: {
    icon: "palette",
    description: "单独设置 YouTube 网站主题；不改变设置面板的强调配色。",
  },
  工具栏: {
    icon: "tools",
    description: "选择需要的图标，保留你习惯的顺序与位置。",
  },
  实验设置: {
    icon: "flask",
    description: "控制部分站点实验；这些选项需要刷新页面。",
  },
  脚本与快捷键: {
    icon: "code",
    description: "为常用操作录入快捷键，或执行自己的页面脚本。",
  },
  备份与诊断: {
    icon: "archive",
    description: "备份你的偏好，或查看当前页面的运行状态。",
  },
};
export interface CardSpec {
  title: string;
  icon: string;
  keys: string[];
  wide?: boolean;
  advanced?: boolean;
}
const card = (
  title: string,
  icon: string,
  keys: string[],
  wide = true,
  advanced = false,
): CardSpec => ({ title, icon, keys, wide, advanced });
export const cardSpecs: Record<string, CardSpec[]> = {
  字幕: subtitleCards.map(({ title, fields }, i) =>
    card(
      title,
      i === 1 ? "tools" : i < 2 ? "play" : "palette",
      fields.map((f) => f.key),
      true,
      i > 2,
    ),
  ),
  评论弹幕: [
    card("启用与状态", "comments", ["danmakuEnabled"]),
    card("弹幕样式", "sliders", ["danmakuFontSize", "danmakuOpacity"], false),
    card(
      "滚动与区域",
      "play",
      ["danmakuSpeed", "danmakuDensity", "danmakuArea"],
      false,
    ),
  ],
  音量与倍速: [
    card(
      "悬浮预览",
      "volume",
      ["hoverPreviewPlayback", "hoverPreviewMuted"],
      false,
    ),
    card("默认音量", "volume", ["volumeEnabled", "volume"], false),
    card("声音增强", "boost", ["autoBoost", "boost", "bass"], false),
    card("播放倍速", "speed", ["speedEnabled", "speed", "speedStep", "speeds"]),
    card("鼠标操作", "mouse", [
      "wheel",
      "volumeRight",
      "volumeStep",
      "wheelSpeed",
      "speedRight",
      "reverseWheel",
    ]),
  ],
  画质与格式: [
    card("普通播放画质", "monitor", [
      "qualityEnabled",
      "quality",
      "qualityPlaylist",
      "qualityEmbed",
    ]),
    card("全屏画质", "expand", [
      "fullscreenQuality",
      "qualityFullscreen",
      "qualityPlaylistFullscreen",
      "qualityEmbedFullscreen",
      "restoreQuality",
    ]),
    card("编码与帧率", "sliders", ["blockHfr", "blockWebm"]),
  ],
  自动播放: [
    card("播放限制", "auto", [
      "disableAutoplay",
      "backgroundPause",
      "foregroundPause",
      "ignorePlaylists",
      "stopVideos",
    ]),
    card("跨标签策略", "external", ["pauseOtherTabs", "ignorePopup"]),
  ],
  播放器与影院: [
    card("滚动小窗", "pip", ["mini", "miniSize", "miniPosition"]),
    card("窗口与尺寸", "expand", [
      "popupSize",
      "theater",
      "large",
      "expandMode",
      "blackBars",
    ]),
    card("影院氛围", "cinema", [
      "autoCinema",
      "cinemaResize",
      "backdropColor",
      "backdropOpacity",
    ]),
  ],
  外观与布局: [
    card("视频打开与 Shorts", "external", [
      "openVideosInNewTab",
      "hideShorts",
      "convertShorts",
    ]),
    card("页面元素", "grid", [
      "hideComments",
      "hideChat",
      "hideRelated",
      "hideCards",
      "newestComments",
      "expandDescription",
    ]),
    card("内容排版", "grid", [
      "videoColumns",
      "channelColumns",
      "shortColumns",
      "channelShortColumns",
      "postColumns",
    ]),
  ],
  滤镜: [
    card("明暗与色彩", "sliders", [
      "autoFilters",
      "brightness",
      "contrast",
      "saturation",
    ]),
    card("特殊效果", "palette", ["grayscale", "sepia", "inversion", "blur"]),
    card("翻转与旋转", "flip", ["rotation", "flip", "flipY"]),
  ],
  主题: [
    card("基础主题", "moon", [
      "themeMode",
      "enhancedPreset",
      "deepPreset",
      "themeVariant",
      "themeHue",
    ]),
    card("自定义配色", "palette", [
      "accent",
      "background",
      "surface",
      "hoverColor",
      "textColor",
      "mutedColor",
      "shadowColor",
    ]),
    card("自定义 CSS", "code", ["customCssEnabled", "theme"]),
  ],
  工具栏: [
    card("显示与位置", "tools", [
      "toolbar",
      "toolbarPlace",
      "toolbarCentered",
      "toolbarAutohide",
      "controlsVisible",
    ]),
    card("图标选择与顺序", "grid", ["controls"]),
  ],
  实验设置: [
    card("刷新后生效的实验开关", "flask", ["blockModern", "blockUltraWide"]),
  ],
  脚本与快捷键: [
    card("自定义脚本", "code", ["customScript", "autoScript"]),
    card("高级快捷键 JSON", "keyboard", ["shortcuts"], true, true),
  ],
};
export function cardsFor(tab: string, fields: Field[]) {
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const seen = new Set<string>();
  const cards = (cardSpecs[tab] || []).map((section) => ({
    ...section,
    fields: section.keys.flatMap((key) => {
      const f = byKey.get(key);
      if (!f || seen.has(key)) return [];
      seen.add(key);
      return [f];
    }),
  }));
  const remaining = fields.filter((f) => !seen.has(f.key));
  if (remaining.length)
    cards.push({
      ...card(
        "其他设置",
        "settings",
        remaining.map((f) => f.key),
      ),
      fields: remaining,
    });
  return cards;
}
export const fieldHints: Record<string, string> = {
  subEnabled:'关闭时保留 YouTube 原有显示。列表和下载仍可使用。',
  subMode:'双语、自动翻译、外挂字幕或非零偏移会自动启用自定义显示。位置和宽度需要自定义显示。',
  subPolicy:'想让每个有字幕的视频都自动显示字幕，请选「自动开启」。手动关闭 CC 只影响当前视频。',
  subTranslate:'优先使用已有目标语言字幕，否则尝试 YouTube 翻译。',
  danmakuEnabled:
    "普通视频读取最多 100 条主评论循环展示，不与画面时间绑定；直播只显示开启后的新聊天。",
  danmakuDensity:
    "高流量直播会限流并丢弃过期消息，优先显示新聊天，不保证全部上屏。",
  danmakuArea: "保留底部字幕与控件区域；不拦截点击，不随视频倍速改变滚动速度。",
  hoverPreviewPlayback: "控制首页、搜索结果等页面的视频卡片悬浮预览。",
  hoverPreviewMuted:
    "关闭后悬浮预览尝试有声播放；点击预览静音按钮也会自动记住并同步此设置。浏览器可能要求先与页面交互。",
  volumeEnabled: "在新视频中应用，保留静音状态。",
  volume: "手动调整后，当前视频保留你的音量。",
  speedEnabled: "在新视频中应用；手动调整后，本次视频保留调整值。",
  openVideosInNewTab: "包括首页预览和 Shorts；新标签页打开后立即切换过去。",
  convertShorts: "进入 Shorts 页面后，使用普通观看页播放。",
  controls: "按下方列表选择图标；用此处的逗号分隔列表调整顺序。",
  blockHfr: "刷新后生效，可能减少视频可用的分辨率。",
  blockWebm: "刷新后生效，受视频实际提供的格式影响。",
  shortcuts: "高级编辑会与下方按键录入保持同步；在输入框中不拦截播放器快捷键。",
  customScript: "脚本在 YouTube 页面中执行，请仅运行你信任的代码。",
  theme:
    "直接作用于 YouTube 网站，最后覆盖所选主题；修改后自动保存，仅使用可信 CSS。",
  videoColumns: "0 表示沿用 YouTube 的原始布局。",
  pauseOtherTabs: "当前标签开始播放时，暂停启用此脚本的其他标签页。",
};
const subtitleNumbers = subtitleCards
  .flatMap((c) => c.fields)
  .filter((f) => f.type === "number");
export const sliders = new Set([
  ...subtitleNumbers.map((f) => f.key),
  "danmakuFontSize",
  "danmakuOpacity",
  "volume",
  "brightness",
  "contrast",
  "saturation",
  "grayscale",
  "sepia",
  "inversion",
  "blur",
  "rotation",
  "backdropOpacity",
]);
export const units: Record<string, string> = {
  ...Object.fromEntries(
    subtitleNumbers.map((f) => [
      f.key,
      /Opacity|Alpha|Height|Width|Margin/.test(f.key) ? "%" : "px",
    ]),
  ),
  danmakuFontSize: "px",
  danmakuOpacity: "%",
  volume: "%",
  volumeStep: "%",
  boost: "×",
  bass: "dB",
  speed: "×",
  speedStep: "×",
  brightness: "%",
  contrast: "%",
  saturation: "%",
  grayscale: "%",
  sepia: "%",
  inversion: "%",
  blur: "px",
  rotation: "°",
  backdropOpacity: "%",
  themeHue: "°",
};
const optionNames: Record<string, Record<string, string>> = {
  danmakuSpeed: { slow: "慢", normal: "标准", fast: "快" },
  danmakuDensity: { sparse: "稀疏", normal: "标准", dense: "密集" },
  danmakuArea: { quarter: "上方四分之一", half: "上半屏", safe: "字幕安全区" },
  themeMode: {
    native: "跟随 YouTube",
    dark: "YouTube 官方深色",
    enhanced: "增强主题 · 56 色与自由配色",
    deep: "DeepDark 风格 · 独立实现",
    custom: "自定义配色",
  },
  enhancedPreset: { free: "自由配色（色相 + 明暗层次）" },
  deepPreset: { "legacy-oled": "兼容旧版 OLED（自由色相）" },
  themeVariant: {
    dark: "标准深色",
    dim: "柔和深色",
    midnight: "午夜蓝",
    oled: "纯黑",
  },
  toolbarPlace: { inside: "播放器内", below: "视频下方", fixed: "窗口底部" },
  miniPosition: {
    "top-left": "左上角",
    "top-center": "顶部居中",
    "top-right": "右上角",
    "bottom-left": "左下角",
    "bottom-center": "底部居中",
    "bottom-right": "右下角",
  },
  expandMode: { fit: "适应视口", wide: "宽屏" },
};
const qualityNames: Record<string, string> = {
  auto: "自动",
  highres: "最高可用",
  hd2880: "2880p",
  hd2160: "2160p · 4K",
  hd1440: "1440p",
  hd1080: "1080p",
  hd720: "720p",
  large: "480p",
  medium: "360p",
  small: "240p",
  tiny: "144p",
};
const displayNames = computed(() => new Intl.DisplayNames(locale.value, { type: "language" }));
export function optionLabel(key: string, value: string) {
  if ((key === "subLanguage" || key === "subTarget") && value !== "跟随 YouTube")
    return displayNames.value.of(value) || value;
  return label(
    optionNames[key]?.[value] ||
    (key.startsWith("quality") ? qualityNames[value] : undefined) ||
    value,
  );
}
