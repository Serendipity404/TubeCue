<script setup lang="ts">
import { active } from "./feedback";
import {
  computed,
  ref,
  watch,
  nextTick,
  onMounted,
  onBeforeUnmount,
} from "vue";
import { unsafeWindow } from "$";
import {
  settings as s,
  ui,
  VERSION,
  notify,
  clearNotice,
  exportSettings,
  importSettings,
  resetSettings,
} from "./store";
import { groups, commands, languageField, normalize, qualities, type Field } from "./config";
import { errorText, label as translate, languageNames, locale, t } from "./i18n";
import { action, download, manualVolume } from "./actions";
import { video } from "./player";
import { toolbarTarget } from "./runtime";
import {
  commandIcons,
  commandGroup,
  commandHint,
  navigationGroups,
  tabMeta,
  cardsFor,
  optionLabel,
} from "./ui-meta";
import UiIcon from "./components/UiIcon.vue";
import SubtitlePanel from './components/SubtitlePanel.vue';
import UiField from "./components/UiField.vue";
import css from "./ui.css?inline";
import { resolvePalette, customColorDefaults } from "./themes";
const themePreview = computed(() => resolvePalette(s));
const touchControlsOpen = ref(false);
const touchTrigger = ref<HTMLButtonElement>();
const touchClose = ref<HTMLButtonElement>();
const touchVolume = ref(0);
const touchActions = [
  ["slower", "减速"], ["faster", "加速"], ["normal", "恢复 1 倍"],
  ["center", "居中播放器"], ["filtersPanel", "滤镜设置"],
  ["reversePopup", "反转列表并弹出播放"],
] as const;
async function openTouchControls() {
  touchVolume.value = Math.round((video()?.volume ?? 0) * 100);
  touchControlsOpen.value = true;
  await nextTick();
  touchClose.value?.focus({ preventScroll: true });
}
function closeTouchControls(restoreFocus = true) {
  touchControlsOpen.value = false;
  if (restoreFocus) touchTrigger.value?.focus({ preventScroll: true });
}
function changeTouchVolume(delta: number) {
  manualVolume(delta);
  touchVolume.value = Math.round((video()?.volume ?? 0) * 100);
}
function setTouchVolume(event: Event) {
  const value = Number((event.target as HTMLInputElement).value);
  const current = video();
  if (current) changeTouchVolume(value - current.volume * 100);
}
function resetThemeColors() {
  Object.assign(s, customColorDefaults);
}
function themeFieldVisible(key: string) {
  if (key === "enhancedPreset") return s.themeMode === "enhanced";
  if (key === "deepPreset") return s.themeMode === "deep";
  if (key === "themeVariant")
    return s.themeMode === "enhanced" && s.enhancedPreset === "free";
  if (key === "themeHue")
    return (
      (s.themeMode === "enhanced" && s.enhancedPreset === "free") ||
      (s.themeMode === "deep" && s.deepPreset === "legacy-oled")
    );
  if (key === "theme") return !!s.customCssEnabled;
  return true;
}

function speedWheel(key: string, e: WheelEvent) {
  if (key !== "speed") return;
  e.preventDefault();
  void action(
    (e.deltaY < 0 ? !s.reverseWheel : s.reverseWheel) ? "faster" : "slower",
  );
}
function contextAction(key: string) {
  return action(
    key === "speed"
      ? "normal"
      : key === "size"
        ? "center"
        : key === "filters"
          ? "filtersPanel"
          : key === "reverse"
            ? "reversePopup"
            : key,
  );
}
async function copyBackup() {
  try {
    await navigator.clipboard.writeText(exportSettings());
    notify(t("备份已复制"), "success", "settings");
  } catch {
    notify(t("无法访问剪贴板，请显示备份后手动复制"), "error", "settings");
  }
}
const backup = ref(""),
  error = ref(""),
  panel = ref<HTMLElement>(),
  content = ref<HTMLElement>();
let previousFocus: HTMLElement | null = null;
watch(
  () => ui.open,
  async (open) => {
    hideTooltip();
    if (open) {
      let focused = document.activeElement;
      while (focused?.shadowRoot?.activeElement)
        focused = focused.shadowRoot.activeElement;
      previousFocus = focused as HTMLElement | null;
      await nextTick();
      if (ui.open)
        panel.value
          ?.querySelector<HTMLButtonElement>('[data-testid="close-settings"]')
          ?.focus();
    } else {
      if (ui.messagePlace === "settings") clearNotice();
      if (previousFocus?.isConnected) previousFocus.focus();
    }
  },
);
watch(
  () => ui.tab,
  () => {
    hideTooltip();
    error.value = "";
    if (content.value) content.value.scrollTop = 0;
  },
);
watch(
  () => ui.loopOpen,
  (open) => {
    hideTooltip();
    if (!open && ui.messagePlace === "loop") clearNotice();
  },
);
watch(toolbarTarget, hideTooltip);
watch(locale, () => {
  hideTooltip();
  error.value = "";
  if (diag.value) diagnostics();
}, { flush: "post" });
watch([locale, () => ui.tab, () => ui.open], () => {
  panel.value?.querySelector<HTMLElement>('.tabs [aria-current="page"]')
    ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
}, { flush: "post" });
const messagePlace = computed(() => {
  if (
    (ui.messagePlace === "settings" && !ui.open) ||
    (ui.messagePlace === "loop" && !ui.loopOpen)
  )
    return ui.messageLevel === "success" ? null : "toast";
  return ui.messagePlace;
});
function trapFocus(e: KeyboardEvent) {
  const dialog = e.currentTarget as HTMLElement;
  const nodes = [
    ...dialog.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), a[href], summary, [tabindex="0"]',
    ),
  ].filter((node) => {
    const closed = node.closest("details:not([open])");
    return !closed || closed.querySelector("summary")?.contains(node);
  });
  const first = nodes[0],
    last = nodes.at(-1),
    focused = (dialog.getRootNode() as ShadowRoot).activeElement;
  if ((e.shiftKey && focused === first) || (!e.shiftKey && focused === last)) {
    e.preventDefault();
    (e.shiftKey ? last : first)?.focus();
  }
}
const subtitleDraft = ref<Record<string,number|string>>({});
const group = computed(() => groups.find((g) => g.title === ui.tab));
type PresentationCard = ReturnType<typeof cardsFor>[number] & {
  special?: string;
};
const cards = computed<PresentationCard[]>(() => {
  const result: PresentationCard[] = cardsFor(
    ui.tab,
    group.value?.fields || [],
  );
  if (ui.tab === "脚本与快捷键")
    result.splice(1, 0, {
      title: "按键录入",
      icon: "keyboard",
      keys: [],
      fields: [],
      wide: true,
      special: "shortcuts",
    });
  if (ui.tab === "主题")
    return result
      .filter(
        (section) => section.title !== "自定义配色" || s.themeMode === "custom",
      )
      .map((section) => ({
        ...section,
        fields: section.fields.filter((f) => themeFieldVisible(f.key)),
      }));
  return result;
});
const controls = computed(() =>
  String(s.controls)
    .split(",")
    .filter((k) => commands[k]),
);
const speedOptions = computed(() => String(s.speeds).split(",").map(Number));
const showSpeed = computed(
  () =>
    !!s.speedEnabled ||
    controls.value.some((k) =>
      ["slower", "speed", "faster", "normal"].includes(k),
    ),
);
const speedControl = ref<HTMLElement>();
const speedTrigger = ref<HTMLButtonElement>();
const speedMenu = ref<HTMLElement>();
const speedMenuPosition = ref<Record<string, string> | null>(null);
const speedOpen = ref(false);
const supportsSpeedPopover =
  typeof HTMLElement.prototype.showPopover === "function";
const activeSpeedIndex = ref(0);
const selectedSpeedIndex = computed(() =>
  speedOptions.value.indexOf(ui.speed),
);

function positionSpeedMenu() {
  if (!speedOpen.value || !speedTrigger.value || !speedMenu.value) return;
  const anchor = speedTrigger.value.getBoundingClientRect();
  const menu = speedMenu.value;
  const origin = supportsSpeedPopover ? { left: 0, top: 0 } : anchor;
  const margin = 8;
  const gap = 6;
  const above = anchor.top - gap - margin;
  const below = window.innerHeight - anchor.bottom - gap - margin;
  const desiredHeight = Math.min(menu.scrollHeight + 2, 360);
  const opensUp = above >= desiredHeight || above >= below;
  const maxHeight = Math.max(1, Math.min(360, opensUp ? above : below));
  const left = Math.max(
    margin,
    Math.min(
      anchor.right - menu.offsetWidth,
      window.innerWidth - menu.offsetWidth - margin,
    ),
  );
  const top = opensUp
    ? anchor.top - gap - Math.min(desiredHeight, maxHeight)
    : anchor.bottom + gap;
  speedMenuPosition.value = {
    left: `${left - origin.left}px`,
    top: `${top - origin.top}px`,
    maxHeight: `${maxHeight}px`,
  };
}

function focusSpeedOption(index: number) {
  const menu = speedMenu.value;
  const option = menu?.querySelectorAll<HTMLButtonElement>("button")[index];
  if (!menu || !option) return;
  activeSpeedIndex.value = index;
  option.focus({ preventScroll: true });
  const top = option.offsetTop;
  const bottom = top + option.offsetHeight;
  if (top < menu.scrollTop) menu.scrollTop = top;
  if (bottom > menu.scrollTop + menu.clientHeight)
    menu.scrollTop = bottom - menu.clientHeight;
}

async function openSpeedMenu(fallback = 0) {
  hideTooltip();
  speedOpen.value = true;
  await nextTick();
  if (!speedOpen.value) return;
  speedMenu.value?.showPopover?.();
  positionSpeedMenu();
  await nextTick();
  if (speedOpen.value)
    focusSpeedOption(
      selectedSpeedIndex.value < 0 ? fallback : selectedSpeedIndex.value,
    );
}

function closeSpeedMenu(restoreFocus = false) {
  if (!speedOpen.value) return;
  speedOpen.value = false;
  speedMenuPosition.value = null;
  if (restoreFocus) speedTrigger.value?.focus({ preventScroll: true });
}

function toggleSpeedMenu() {
  if (speedOpen.value) closeSpeedMenu(true);
  else void openSpeedMenu();
}

function speedMenuKeydown(e: KeyboardEvent) {
  if (e.key === "Enter" || e.key === " ") e.stopPropagation();
  if (
    speedOpen.value &&
    (e.key === "Escape" || (e.key === "Tab" && e.shiftKey))
  ) {
    e.preventDefault();
    e.stopPropagation();
    closeSpeedMenu(true);
    return;
  }
  const last = speedOptions.value.length - 1;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    e.stopPropagation();
    if (!speedOpen.value) {
      void openSpeedMenu(e.key === "ArrowUp" ? last : 0);
      return;
    }
    const direction = e.key === "ArrowDown" ? 1 : -1;
    focusSpeedOption(
      (activeSpeedIndex.value + direction + last + 1) % (last + 1),
    );
  } else if (speedOpen.value && (e.key === "Home" || e.key === "End")) {
    e.preventDefault();
    e.stopPropagation();
    focusSpeedOption(e.key === "Home" ? 0 : last);
  }
}

function speedFocusOut(e: FocusEvent) {
  if (!speedControl.value?.contains(e.relatedTarget as Node | null))
    closeSpeedMenu();
}

function speedOutsidePointer(e: PointerEvent) {
  if (speedControl.value && !e.composedPath().includes(speedControl.value))
    closeSpeedMenu();
}

function chooseSpeed(n: number) {
  closeSpeedMenu(true);
  if (Number.isFinite(n) && n >= 0.07 && n <= 16) {
    s.speed = n;
    void action("speed");
  }
}

watch([() => s.speedEnabled, () => ui.open, toolbarTarget, speedOptions], () =>
  closeSpeedMenu(),
);
function change(f: Field, e: Event) {
  const el = e.target as HTMLInputElement;
  const value =
    f.type === "check"
      ? el.checked
      : f.type === "number" || f.type === "range"
        ? Number(el.value)
        : el.value;
  try {
    const valid = normalize({ ...s, [f.key]: value }, true);
    s[f.key] = valid[f.key];
    error.value = "";
  } catch (e) {
    error.value = errorText(e);
    el.value = String(s[f.key]);
  }
}
function toggleControl(key: string) {
  s.controls = (
    controls.value.includes(key)
      ? controls.value.filter((k) => k !== key)
      : [...controls.value, key]
  ).join(",");
}
function loadBackup() {
  try {
    importSettings(backup.value);
    error.value = "";
  } catch (e) {
    error.value = errorText(e);
  }
}
async function file(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (f) {
    try {
      backup.value = await f.text();
      loadBackup();
    } catch (e) {
      notify(t("读取备份失败：{error}", { error: errorText(e) }), "error", "settings");
    }
  }
}
function loopNow(key: "loopStart" | "loopEnd") {
  ui[key] = Math.round((video()?.currentTime ?? 0) * 100) / 100;
}
function setLoop() {
  clearNotice();
  if (ui.abLoop) {
    ui.abLoop = false;
    return;
  }
  if (
    !Number.isFinite(ui.loopStart) ||
    !Number.isFinite(ui.loopEnd) ||
    ui.loopStart < 0
  ) {
    notify(t("请输入有效的循环时间，起点不能小于 0"), "error", "loop");
    return;
  }
  if (ui.loopEnd <= ui.loopStart) {
    notify(t("循环终点必须大于起点"), "error", "loop");
    return;
  }
  const v = video();
  if (!v) {
    notify(t("当前页面没有视频"), "error", "loop");
    return;
  }
  if (Number.isFinite(v.duration) && ui.loopEnd > v.duration) {
    notify(t("循环终点超过视频长度"), "error", "loop");
    return;
  }
  ui.abLoop = true;
  ui.loop = false;
  v.currentTime = ui.loopStart;
}
const shortcutMap = computed(() => {
  try {
    return JSON.parse(String(s.shortcuts)) as Record<string, string>;
  } catch {
    return {};
  }
});
function capture(key: string, e: KeyboardEvent) {
  e.preventDefault();
  e.stopPropagation();
  if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;
  const combo =
    e.key === "Backspace" || e.key === "Delete"
      ? ""
      : [
          e.ctrlKey ? "Ctrl" : "",
          e.altKey ? "Alt" : "",
          e.shiftKey ? "Shift" : "",
          e.metaKey ? "Meta" : "",
          e.code,
        ]
          .filter(Boolean)
          .join("+");
  try {
    s.shortcuts = normalize(
      {
        ...s,
        shortcuts: JSON.stringify(
          { ...shortcutMap.value, [key]: combo },
          null,
          2,
        ),
      },
      true,
    ).shortcuts;
    error.value = "";
  } catch (e) {
    error.value = errorText(e);
  }
}
const hues = Array.from({ length: 14 }, (_, i) => Math.round((i * 360) / 14)),
  diag = ref("");
function diagnostics() {
  diag.value = JSON.stringify((unsafeWindow as any).__YE?.snapshot(), null, 2);
}
function resetFilters() {
  ["brightness", "contrast", "saturation"].forEach((k) => (s[k] = 100));
  ["blur", "rotation", "sepia", "grayscale", "inversion"].forEach(
    (k) => (s[k] = 0),
  );
  s.flip = false;
  s.flipY = false;
}

const tooltip = ref<{ text: string; left: number; top: number } | null>(null),
  tipElement = ref<HTMLElement>();
let tipTimer: ReturnType<typeof setTimeout> | undefined,
  tipGeneration = 0;
const tipEvents = new AbortController();
function hideTooltip() {
  clearTimeout(tipTimer);
  tipGeneration++;
  tooltip.value = null;
}
function showTooltip(event: Event, text: string) {
  const anchor = event.currentTarget as HTMLElement;
  hideTooltip();
  const generation = tipGeneration;
  tipTimer = setTimeout(async () => {
    if (!anchor.isConnected) return;
    tooltip.value = { text, left: 0, top: 0 };
    await nextTick();
    if (generation !== tipGeneration || !tooltip.value) return;
    const r = anchor.getBoundingClientRect(),
      t = tipElement.value?.getBoundingClientRect();
    const width = t?.width || 240,
      height = t?.height || 38;
    tooltip.value = {
      text,
      left: Math.max(
        12,
        Math.min(innerWidth - width - 12, r.left + r.width / 2 - width / 2),
      ),
      top:
        r.top - height - 9 >= 8
          ? r.top - height - 9
          : Math.max(8, Math.min(innerHeight - height - 8, r.bottom + 9)),
    };
  }, 140);
}
onMounted(() => {
  window.addEventListener("resize", hideTooltip, { signal: tipEvents.signal });
  window.addEventListener("scroll", hideTooltip, {
    capture: true,
    signal: tipEvents.signal,
  });
  window.addEventListener("resize", positionSpeedMenu, {
    signal: tipEvents.signal,
  });
  window.addEventListener("scroll", positionSpeedMenu, {
    capture: true,
    signal: tipEvents.signal,
  });
  document.addEventListener("fullscreenchange", () => closeSpeedMenu(), {
    signal: tipEvents.signal,
  });
  document.addEventListener("pointerdown", speedOutsidePointer, {
    capture: true,
    signal: tipEvents.signal,
  });
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape") hideTooltip();
    },
    { signal: tipEvents.signal },
  );
});
onBeforeUnmount(() => {
  hideTooltip();
  tipEvents.abort();
  clearNotice();
});
</script>
<template>
  <component :is="'style'">{{ css }}</component>
  <Teleport v-if="toolbarTarget" :to="toolbarTarget">
    <component :is="'style'">{{ css }}</component>
    <nav
      class="toolbar"
      :class="{ centered: s.toolbarCentered, autohide: s.toolbarAutohide }"
      :lang="locale"
      :aria-label="t('TubeCue 工具栏')"
    >
      <div class="toolbar-dock">
        <template v-for="(key, index) in controls" :key="key">
          <span
            v-if="
              index > 0 &&
              commandGroup(key) !== commandGroup(controls[index - 1]!)
            "
            class="tool-divider"
            aria-hidden="true"
          ></span>
          <button
            class="tool"
            :data-action="key"
            :class="{ active: active(key) }"
            :aria-pressed="active(key)"
            :aria-label="
              key === 'speed'
                ? t('默认倍速，当前 {speed} 倍', { speed: ui.speed.toFixed(2) })
                : translate(commands[key])
            "
            @click="
              hideTooltip();
              action(key);
            "
            @wheel="speedWheel(key, $event)"
            @contextmenu.prevent="contextAction(key)"
            @mouseenter="showTooltip($event, commandHint(key))"
            @focus="showTooltip($event, commandHint(key))"
            @mouseleave="hideTooltip"
            @blur="hideTooltip"
          >
            <UiIcon :name="commandIcons[key]!" />
          </button>
        </template>
        <span
          v-if="showSpeed && controls.length"
          class="tool-divider"
          aria-hidden="true"
        ></span>
        <div
          v-if="s.speedEnabled"
          ref="speedControl"
          class="speed-control"
          @keydown="speedMenuKeydown"
          @focusout="speedFocusOut"
        >
          <button
            ref="speedTrigger"
            class="speed-trigger"
            :aria-label="t('播放倍速，当前 {speed} 倍', { speed: ui.speed.toFixed(2) })"
            aria-haspopup="menu"
            :aria-expanded="speedOpen"
            :aria-controls="speedOpen ? 'ye-speed-menu' : undefined"
            @click="toggleSpeedMenu"
          >
            <span class="speed-value" data-testid="current-speed">{{
              `${ui.speed.toFixed(2)}×`
            }}</span>
            <UiIcon name="chevron" />
          </button>
          <div
            v-if="speedOpen"
            id="ye-speed-menu"
            ref="speedMenu"
            class="speed-menu"
            :popover="supportsSpeedPopover ? 'manual' : undefined"
            :style="speedMenuPosition || { visibility: 'hidden' }"
            role="menu"
            :aria-label="t('播放倍速预设')"
          >
            <button
              v-for="(n, index) in speedOptions"
              :key="index"
              role="menuitemradio"
              :aria-checked="index === selectedSpeedIndex"
              tabindex="-1"
              @focus="activeSpeedIndex = index"
              @click="chooseSpeed(n)"
            >
              {{ n }}×
              <UiIcon v-if="index === selectedSpeedIndex" name="check" />
            </button>
          </div>
        </div>
        <button
          ref="touchTrigger"
          class="tool touch-only"
          aria-haspopup="dialog"
          :aria-label="t('音量与更多播放控制')"
          @click="openTouchControls"
        >
          <UiIcon name="volume" />
        </button>
        <output
          v-if="!s.speedEnabled && showSpeed"
          class="speed-value"
          data-testid="current-speed"
          :aria-label="t('当前倍速')"
        >{{ ui.speed.toFixed(2) }}×</output>
      </div>
      <span
        class="inline-feedback"
        :class="{ error: ui.messageLevel === 'error' }"
        role="status"
        aria-live="polite"
        >{{ messagePlace === "toolbar" ? ui.message : "" }}</span
      >
    </nav>
  </Teleport>
  <div v-if="ui.open" class="overlay" @click.self="ui.open = false">
    <section
      ref="panel"
      class="panel"
      role="dialog"
      aria-modal="true"
      :aria-label="t('TubeCue 设置')"
      @keydown.esc="ui.open = false"
      @keydown.tab="trapFocus"
    >
      <header class="header">
        <div class="app-brand">
          <span class="brand-mark"><UiIcon name="play" /></span>
          <div>
            <div class="brand-title">
              <h2>TubeCue</h2>
              <span class="version">{{ VERSION }}</span>
            </div>
          </div>
        </div>
        <select
          class="language-picker"
          :data-setting="languageField.key"
          :aria-label="t('界面语言')"
          :title="t('界面语言')"
          :value="s.uiLanguage"
          @change="change(languageField, $event)"
        >
          <option value="auto">{{ t('跟随 YouTube') }}</option>
          <option v-for="(name, code) in languageNames" :key="code" :lang="code" :value="code">{{ name }}</option>
        </select>
        <button
          class="icon-button"
          data-testid="close-settings"
          :aria-label="t('关闭设置')"
          @click="ui.open = false"
        >
          <UiIcon name="close" />
        </button>
      </header>
      <div class="body">
        <nav class="tabs" :aria-label="t('设置分类')">
          <div
            v-for="nav in navigationGroups"
            :key="nav.title"
            class="nav-section"
          >
            <p class="nav-heading">{{ translate(nav.title) }}</p>
            <button
              v-for="tab in nav.tabs"
              :key="tab"
              :class="{ active: ui.tab === tab }"
              :aria-current="ui.tab === tab ? 'page' : undefined"
              @click="ui.tab = tab"
            >
              <UiIcon :name="tabMeta[tab]!.icon" /><span>{{ translate(tab) }}</span>
            </button>
          </div>
        </nav>
        <main ref="content" class="content">
          <div class="page-heading">
            <h3>{{ translate(ui.tab) }}</h3>
            <p>{{ translate(tabMeta[ui.tab]?.description || '') }}</p>
          </div>
          <p v-if="error" class="error validation-error" role="alert">
            <UiIcon name="warning" />{{ error }}
          </p>
          <p v-if="ui.tab === '画质与格式'" class="status-note" role="status">
            {{
              ui.qualityStatus ||
              t("选择 1080p 时优先使用可播放的 1080p Premium（增强码率）。编码与帧率选项需刷新页面。")
            }}
          </p>
          <div class="card-grid">
            <component
              :is="section.advanced ? 'details' : 'section'"
              v-for="section in cards"
              :key="section.title"
              class="settings-card"
              :class="{
                'card-wide': section.wide,
                'advanced-card': section.advanced,
              }"
              :data-section="section.title"
            >
              <component
                :is="section.advanced ? 'summary' : 'header'"
                class="card-heading"
                ><UiIcon :name="section.icon" />
                <h4>{{ translate(section.title) }}</h4>
                <UiIcon
                  v-if="section.advanced"
                  name="chevron"
                  class="disclosure-icon"
              /></component>
              <div class="card-fields">
                <SubtitlePanel v-if="ui.tab === '字幕'" :section="section.title" :draft="subtitleDraft" />
                <UiField
                  v-for="f in section.fields"
                  :key="f.key"
                  :field="f"
                  :value="s[f.key]!"
                  @preview="ui.tab === '字幕' && (subtitleDraft = $event === null ? {} : {[f.key]:$event})"
                  @change="change(f, $event)"
                />
              </div>
              <div
                v-if="ui.tab === '评论弹幕' && section.title === '启用与状态'"
              >
                <p class="field-hint" role="status" aria-live="polite">
                  {{ ui.danmakuStatus }}
                </p>
                <p class="field-hint">
                  {{ t('直播优先跟随原生聊天；隐藏或未加载聊天时使用站点轮询，可能有数秒延迟。直播回看不做时间同步；原生画中画和独立 Shorts 页暂不支持。') }}
                </p>
                <div class="card-actions">
                  <button
                    :disabled="!s.danmakuEnabled"
                    @click="ui.danmakuRetry++"
                  >
                    <UiIcon name="refresh" />{{ t('重新读取弹幕来源') }}
                  </button>
                </div>
              </div>
              <div
                v-if="ui.tab === '音量与倍速' && section.title === '播放倍速'"
                class="preset-row"
              >
                <span class="preset-label">{{ t('常用预设') }}</span
                ><button
                  v-for="(n, index) in speedOptions"
                  :key="index"
                  class="preset"
                  :aria-pressed="Number(s.speed) === n"
                  @click="s.speed = n"
                >
                  {{ n }}×
                </button>
              </div>
              <div
                v-if="ui.tab === '主题' && section.title === '基础主题'"
                class="theme-presets"
              >
                <p v-if="s.themeMode === 'deep'" class="field-hint">
                  {{ t('18 种同名风格为独立配色实现，不包含第三方主题文件。') }}
                </p>
                <figure
                  v-if="themePreview"
                  class="site-theme-preview"
                  :style="{
                    background: themePreview.background,
                    color: themePreview.textColor,
                    borderColor: themePreview.hoverColor,
                  }"
                  :aria-label="t('网站主题配色预览')"
                >
                  <figcaption>{{ t('网站配色预览') }}</figcaption>
                  <div class="theme-preview-body">
                    <div
                      class="theme-preview-player"
                      :style="{ background: themePreview.surface }"
                      aria-hidden="true"
                    >
                      <UiIcon name="play" />
                      <span
                        class="theme-preview-track"
                        :style="{ background: themePreview.mutedColor }"
                      >
                        <span :style="{ background: themePreview.accent }"></span>
                      </span>
                    </div>
                    <div class="theme-preview-copy">
                      <strong>{{ t('视频标题') }}</strong>
                      <span :style="{ color: themePreview.mutedColor }"
                        >{{ t('频道名称') }}</span
                      >
                    </div>
                  </div>
                </figure>
                <p
                  v-if="
                    s.themeMode === 'enhanced' && s.enhancedPreset === 'free'
                  "
                  class="field-hint"
                >
                  {{ t('自由色相 · 14 色 × 4 明暗层次') }}
                </p>
                <div
                  v-if="
                    s.themeMode === 'enhanced' && s.enhancedPreset === 'free'
                  "
                  class="presets"
                >
                  <button
                    v-for="h in hues"
                    :key="h"
                    class="swatch"
                    :style="{ background: `hsl(${h} 85% 58%)` }"
                    :aria-label="t('主题色相 {hue}', { hue: h })"
                    :aria-pressed="Number(s.themeHue) === h"
                    @click="
                      s.themeHue = h;
                      s.enhancedPreset = 'free';
                      s.themeMode = 'enhanced';
                    "
                  />
                </div>
              </div>
              <div
                v-if="ui.tab === '主题' && section.title === '自定义配色'"
                class="card-actions"
              >
                <button
                  data-action="reset-theme-colors"
                  @click="resetThemeColors"
                >
                  {{ t('重置 7 项配色') }}
                </button>
              </div>
              <div
                v-if="ui.tab === '滤镜' && section.title === '明暗与色彩'"
                class="card-actions"
              >
                <button
                  :aria-pressed="ui.filters"
                  @click="ui.filters = !ui.filters"
                >
                  <UiIcon name="sliders" />{{
                    t(ui.filters ? "关闭滤镜" : "启用滤镜")
                  }}</button
                ><button @click="resetFilters">
                  <UiIcon name="refresh" />{{ t('重置滤镜') }}
                </button>
              </div>
              <div
                v-if="ui.tab === '播放器与影院' && section.title === '影院氛围'"
                class="card-actions"
              >
                <button @click="action('cinema')">
                  <UiIcon name="cinema" />{{ t('预览影院模式') }}</button
                ><button @click="action('popup')">
                  <UiIcon name="external" />{{ t('弹出播放器') }}</button
                ><button @click="action('pip')">
                  <UiIcon name="pip" />{{ t('画中画') }}
                </button>
              </div>
              <div
                v-if="ui.tab === '工具栏' && section.title === '图标选择与顺序'"
                class="control-options"
              >
                <label
                  v-for="(label, key) in commands"
                  :key="key"
                  :class="{ selected: controls.includes(String(key)) }"
                  ><input
                    type="checkbox"
                    :aria-label="translate(label)"
                    :checked="controls.includes(String(key))"
                    @change="toggleControl(String(key))"
                  /><UiIcon :name="commandIcons[String(key)]!" /><span>{{
                    translate(label)
                  }}</span></label
                >
              </div>
              <template
                v-if="
                  ui.tab === '脚本与快捷键' && section.title === '自定义脚本'
                "
                ><div class="card-actions">
                  <button @click="action('script', 'settings')">
                    <UiIcon name="play" />{{ t('执行已保存脚本') }}
                  </button>
                </div></template
              >
              <template v-if="section.special === 'shortcuts'"
                ><p class="field-hint shortcut-hint">
                  {{ t('点击按键框录入，退格键清除。快捷键仅在当前页面生效，输入时不拦截。') }}
                </p>
                <a
                  class="reference-link"
                  href="https://www.mrfdev.com/youtube-keyboard-shortcuts"
                  target="_blank"
                  rel="noopener"
                  >{{ t('YouTube 原生快捷键说明') }} <UiIcon name="external"
                /></a>
                <div class="shortcut-grid">
                  <div
                    v-for="(label, key) in commands"
                    :key="key"
                    class="shortcut-row"
                  >
                    <label :for="`key-${key}`"
                      ><UiIcon :name="commandIcons[String(key)]!" />{{
                        translate(label)
                      }}</label
                    ><input
                      :id="`key-${key}`"
                      :value="shortcutMap[key] || ''"
                      readonly
                      :placeholder="t('点击录入')"
                      @keydown="capture(String(key), $event)"
                    />
                  </div>
                  <div v-for="q in qualities" :key="q" class="shortcut-row">
                    <label :for="`key-quality-${q}`"
                      >{{ t('画质 {quality}', { quality: optionLabel('quality', q) }) }}</label
                    ><input
                      :id="`key-quality-${q}`"
                      readonly
                      :value="shortcutMap[`quality:${q}`] || ''"
                      :placeholder="t('点击录入')"
                      @keydown="capture(`quality:${q}`, $event)"
                    />
                  </div></div
              ></template>
            </component>
            <template v-if="ui.tab === '备份与诊断'">
              <section class="settings-card card-wide">
                <header class="card-heading">
                  <UiIcon name="archive" />
                  <h4>{{ t('备份导入导出') }}</h4>
                </header>
                <p class="field-hint">
                  {{ t('将偏好保存为 JSON 文件，或迁移到另一台设备。') }}
                </p>
                <div class="card-actions">
                  <button
                    @click="
                      download(
                        exportSettings(),
                        'youtube-enhancer-settings.json',
                      )
                    "
                  >
                    <UiIcon name="download" />{{ t('下载备份') }}</button
                  ><button @click="copyBackup">
                    <UiIcon name="copy" />{{ t('复制备份') }}</button
                  ><button @click="backup = exportSettings()">{{ t('显示备份') }}</button
                  ><label class="file-button"
                    ><UiIcon name="upload" />{{ t('导入文件') }}<input
                      type="file"
                      accept="application/json,.json"
                      :aria-label="t('导入配置文件')"
                      @change="file"
                  /></label>
                </div>
                <label for="backup-json" class="code-label">{{ t('备份 JSON') }}</label
                ><textarea
                  id="backup-json"
                  v-model="backup"
                  rows="8"
                  :aria-label="t('备份 JSON')"
                  spellcheck="false"
                />
                <div class="card-actions">
                  <button class="primary" @click="loadBackup">
                    <UiIcon name="upload" />{{ t('导入 JSON') }}
                  </button>
                </div>
              </section>
              <section class="settings-card card-wide">
                <header class="card-heading">
                  <UiIcon name="refresh" />
                  <h4>{{ t('恢复默认值') }}</h4>
                </header>
                <p class="field-hint">
                  {{ t('覆盖当前设置。建议先下载备份，以便恢复自己的偏好。') }}
                </p>
                <div class="card-actions">
                  <button class="danger-button" @click="resetSettings">
                    {{ t('恢复默认值') }}
                  </button>
                </div>
              </section>
              <section class="settings-card card-wide">
                <header class="card-heading">
                  <UiIcon name="tools" />
                  <h4>{{ t('运行诊断') }}</h4>
                </header>
                <p class="field-hint">
                  {{ t('截图、弹出窗口和画中画权限仍由浏览器及 YouTube 决定。') }}
                </p>
                <div class="card-actions">
                  <button @click="diagnostics">
                    <UiIcon name="refresh" />{{ t('刷新诊断') }}
                  </button>
                </div>
                <pre v-if="diag" class="diagnostic">{{ diag }}</pre>
              </section>
            </template>
          </div>
        </main>
      </div>
      <footer class="footer">
        <div>
          <span class="saved"
            ><UiIcon name="check" />{{ t('修改后自动保存，无需另存') }}</span
          >
          <div
            class="inline-feedback"
            :class="{ error: ui.messageLevel === 'error' }"
            role="status"
            aria-live="polite"
          >
            {{ messagePlace === "settings" ? ui.message : "" }}
          </div>
        </div>
        <button class="primary" @click="ui.open = false">{{ t('完成') }}</button>
      </footer>
    </section>
  </div>
  <div v-if="touchControlsOpen" class="overlay" @click.self="closeTouchControls()">
    <section class="loop touch-controls" role="dialog" :aria-label="t('播放控制')" aria-modal="true"
      @keydown.esc="closeTouchControls()" @keydown.tab="trapFocus">
      <header class="loop-heading">
        <h3>{{ t('播放控制') }}</h3>
        <button ref="touchClose" class="icon-button" :aria-label="t('关闭播放控制')" @click="closeTouchControls()">
          <UiIcon name="close" />
        </button>
      </header>
      <label for="ye-touch-volume">{{ t('音量 {volume}%', { volume: touchVolume }) }}</label>
      <div class="touch-volume">
        <button :aria-label="t('降低音量')" @click="changeTouchVolume(-Number(s.volumeStep))">−</button>
        <input id="ye-touch-volume" type="range" min="0" max="100" :value="touchVolume" @input="setTouchVolume" />
        <button :aria-label="t('提高音量')" @click="changeTouchVolume(Number(s.volumeStep))">+</button>
      </div>
      <div class="touch-actions">
        <button v-for="[key, label] in touchActions" :key="key"
          @click="closeTouchControls(key !== 'filtersPanel'); action(key)">{{ t(label) }}</button>
      </div>
    </section>
  </div>
  <section
    v-if="ui.loopOpen"
    class="loop"
    role="dialog"
    :aria-label="t('循环设置')"
    @keydown.esc="ui.loopOpen = false"
  >
    <header class="loop-heading">
      <div class="app-brand">
        <span class="brand-mark"><UiIcon name="loop" /></span>
        <div>
          <h3>{{ t('循环设置') }}</h3>
          <p class="field-hint">{{ t('重复播放整段视频，或指定一个区间') }}</p>
        </div>
      </div>
      <button
        class="icon-button"
        :aria-label="t('关闭循环设置')"
        @click="ui.loopOpen = false"
      >
        <UiIcon name="close" />
      </button>
    </header>
    <div class="field loop-toggle">
      <label for="whole-loop">{{ t('整段循环') }}</label
      ><label class="switch"
        ><input
          id="whole-loop"
          type="checkbox"
          role="switch"
          :aria-label="t('整段循环')"
          v-model="ui.loop"
          @change="ui.abLoop = false" /><span
          class="track"
          aria-hidden="true"
        ></span
      ></label>
    </div>
    <div class="loop-points">
      <div class="point">
        <label for="loop-start">{{ t('起点（秒）') }}</label>
        <div class="time-input">
          <input
            id="loop-start"
            type="number"
            min="0"
            step="0.1"
            v-model.number="ui.loopStart"
            @wheel.prevent="
              ui.loopStart = Math.max(
                0,
                ui.loopStart + ($event.deltaY < 0 ? 0.1 : -0.1),
              )
            "
          /><span class="time-unit">{{ t('秒') }}</span
          ><button
            class="icon-button"
            :aria-label="t('使用当前播放时间作为起点')"
            @click="loopNow('loopStart')"
            @mouseenter="showTooltip($event, t('使用当前播放时间作为起点'))"
            @focus="showTooltip($event, t('使用当前播放时间作为起点'))"
            @mouseleave="hideTooltip"
            @blur="hideTooltip"
          >
            <UiIcon name="target" />
          </button>
        </div>
      </div>
      <div class="point">
        <label for="loop-end">{{ t('终点（秒）') }}</label>
        <div class="time-input">
          <input
            id="loop-end"
            type="number"
            min="0"
            step="0.1"
            v-model.number="ui.loopEnd"
            @wheel.prevent="
              ui.loopEnd = Math.max(
                0,
                ui.loopEnd + ($event.deltaY < 0 ? 0.1 : -0.1),
              )
            "
          /><span class="time-unit">{{ t('秒') }}</span
          ><button
            class="icon-button"
            :aria-label="t('使用当前播放时间作为终点')"
            @click="loopNow('loopEnd')"
            @mouseenter="showTooltip($event, t('使用当前播放时间作为终点'))"
            @focus="showTooltip($event, t('使用当前播放时间作为终点'))"
            @mouseleave="hideTooltip"
            @blur="hideTooltip"
          >
            <UiIcon name="target" />
          </button>
        </div>
      </div>
    </div>
    <div class="interval">
      <span>{{ Number(ui.loopStart).toFixed(1) }}s</span
      ><span class="interval-track"></span
      ><span>{{ Number(ui.loopEnd).toFixed(1) }}s</span>
    </div>
    <div class="loop-summary">
      <span>{{ t('区间时长') }}</span
      ><strong
        >{{ Math.max(0, ui.loopEnd - ui.loopStart).toFixed(1) }} {{ t('秒') }}</strong
      >
    </div>
    <button class="primary loop-primary" @click="setLoop">
      <UiIcon :name="ui.abLoop ? 'stop' : 'play'" />{{
        t(ui.abLoop ? "停止区间循环" : "开始区间循环")
      }}
    </button>
    <p class="loop-help">
      <UiIcon name="mouse" />{{ t('在时间输入框上滚轮微调，每次 0.1 秒') }}
    </p>
    <p
      class="inline-feedback"
      :class="{ error: ui.messageLevel === 'error' }"
      role="status"
      aria-live="polite"
    >
      {{ messagePlace === "loop" ? ui.message : "" }}
    </p>
  </section>
  <div role="status" aria-live="polite">
    <div v-if="ui.message && messagePlace === 'toast'" class="toast">
      <UiIcon name="warning" /><span>{{ ui.message }}</span
      ><button class="icon-button" :aria-label="t('关闭提示')" @click="clearNotice">
        <UiIcon name="close" />
      </button>
    </div>
  </div>
  <div
    v-if="tooltip"
    ref="tipElement"
    class="tooltip"
    role="tooltip"
    :style="{ left: `${tooltip.left}px`, top: `${tooltip.top}px` }"
  >
    {{ tooltip.text }}
  </div>
</template>
