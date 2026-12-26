<script setup lang="ts">
import { settings as s } from "../store";
import { label, locale, t, type MessageKey } from "../i18n";
import {
  applyPreset,
  presets,
  lineStyle,
  layoutStyle,
} from "../subtitle-style";
import { computed, ref, watch, nextTick } from "vue";
import { customMode, subtitles as st, seekSubtitle } from "../subtitles";
import { download } from "../actions";
import { video, identity } from "../player";
import { align, clock, parseFile, serialize, maxBytes } from "../subtitle-data";
const props = defineProps<{
  section: string;
  draft: Record<string, string | number>;
}>();
const sample = computed(() => ({ ...s, ...props.draft }));
const input = ref<HTMLInputElement>(),
  list = ref<HTMLElement>(),
  slot = ref<"primary" | "secondary">("primary");
const error = ref<MessageKey | "">(""),
  search = ref(""),
  page = ref(0),
  follow = ref(true),
  track = ref("原文"),
  shift = ref(false);
const status = computed(() => {
  const count = st.loadedCount;
  const result = count === null
    ? ""
    : count
      ? t("已加载 {count} 段。", { count })
      : t("没有完整时间轴，无法列出或下载。");
  return [label(st.mode), label(st.status), result].filter(Boolean).join(" ");
});
const limit = 80;
const filtered = computed(() => {
  const needle = search.value.trim().toLowerCase();
  return st.rows.filter(
    (row) =>
      !needle || `${row.text}\n${row.second}`.toLowerCase().includes(needle),
  );
});
const visible = computed(() =>
  filtered.value.slice(page.value * limit, (page.value + 1) * limit),
);
if (props.section === "字幕工具") {
  watch(
    () => st.id,
    () => {
      search.value = "";
      error.value = "";
      track.value = "原文";
      shift.value = false;
      follow.value = true;
    },
  );
  watch(
    [search, () => st.rows],
    () => {
      page.value = 0;
      if (!st.a.length && st.b.length) track.value = "译文";
      else if (!st.b.length) track.value = "原文";
    },
    { immediate: true },
  );
  watch(
    [() => st.index, follow, search],
    async () => {
      if (!follow.value || search.value || st.index < 0) return;
      page.value = Math.floor(st.index / limit);
      await nextTick();
      const current = list.value?.querySelector<HTMLElement>(
        "[aria-current=true]",
      );
      if (current && list.value)
        list.value.scrollTop = current.offsetTop - list.value.clientHeight / 3;
    },
    { immediate: true },
  );
}
function read() {
  st.demand = true;
  st.retry++;
  error.value = "";
}
function offset(value: number) {
  if (!Number.isFinite(value)) return;
  if (value) s.subEnabled = true;
  st.offset = Math.max(-600000, Math.min(600000, Math.round(value)));
}
function pick(role: typeof slot.value) {
  slot.value = role;
  input.value?.click();
}
async function upload() {
  const file = input.value?.files?.[0],
    v = video(),
    id = v && identity(v),
    role = slot.value;
  if (!file || !input.value) return;
  input.value.value = "";
  error.value = "";
  if (!v || !id) {
    error.value = "请先打开视频。";
    return;
  }
  if (file.size > maxBytes) {
    error.value = "文件超过 5 MB。";
    return;
  }
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(
      await file.arrayBuffer(),
    );
    const cues = parseFile(text);
    if (video() !== v || identity(v) !== id) return;
    s.subEnabled = true;
    st[role] = { name: file.name, cues };
    read();
  } catch {
    error.value =
      "无法读取，请检查 UTF-8 编码、SRT / WebVTT 时间轴及 30000 条上限。";
  }
}
function save(format: "srt" | "txt") {
  error.value = "";
  try {
    const cues =
      track.value === "原文"
        ? st.a
        : track.value === "译文"
          ? st.b
          : align(st.a, st.b).map((r) => ({
              ...r,
              text: [r.text, r.second].filter(Boolean).join("\n"),
            }));
    const text = serialize(cues, format, shift.value ? st.offset : 0);
    if (!text) {
      error.value = "选定的轨道没有可导出的内容。";
      return;
    }
    const name = /^[\w-]{1,64}$/.test(st.id) ? st.id : "video";
    download(text, `${name}-${label(track.value)}.${format}`);
  } catch {
    error.value = "导出失败，请检查字幕或浏览器下载权限。";
  }
}
</script>
<template>
  <div
    v-if="section.includes('预览') || section.endsWith('样式')"
    class="subtitle-panel"
    :style="
      section.endsWith('样式')
        ? { position: 'sticky', top: '0', zIndex: 2 }
        : {}
    "
  >
    <div class="subtitle-preview" :aria-label="t('字幕预览')">
      <div :style="layoutStyle(sample)">
        <div>
          <span :lang="locale === 'en' ? 'ja' : 'en'" :style="lineStyle(sample)">{{
            locale === 'en' ? '新しい一日が始まる。' : 'A new day begins.'
          }}</span>
        </div>
        <div>
          <span :style="lineStyle(sample, 'subB')">{{ t("新的一天开始了。") }}</span>
        </div>
      </div>
    </div>
    <div v-if="section.includes('预览')" class="subtitle-actions">
      <button v-for="name of presets" :key="name" @click="applyPreset(s, name)">
        {{ label(name) }}
      </button>
      <button @click="applyPreset(s)">{{ t("重置字幕样式") }}</button>
    </div>
  </div>
  <div v-if="section === '字幕工具'" class="subtitle-panel">
    <p role="status">{{ status }}</p>
    <div class="subtitle-actions">
      <button @click="read" :disabled="st.busy">
        {{ t(st.demand || st.rows.length ? "重新读取" : "读取字幕") }}
      </button>
      <button
        v-if="s.subMode === '原生' && !customMode()"
        @click="
          s.subEnabled = true;
          s.subMode = '自定义';
        "
      >
        {{ t("使用自定义显示") }}
      </button>
      <input
        hidden
        type="file"
        ref="input"
        accept=".srt,.vtt,text/vtt,application/x-subrip"
        @change="upload"
      />
      <button @click="pick('primary')">{{ t("加载本地原文") }}</button>
      <button @click="pick('secondary')">{{ t("加载本地译文") }}</button>
    </div>
    <p class="field-hint">
      {{ t("SRT / WebVTT · UTF-8 · 最大 5 MB，仅在当前视频使用。本地字幕会开启增强。") }}
    </p>
    <template v-for="role in ['primary', 'secondary'] as const" :key="role"
      ><button
        v-if="st[role]"
        @click="
          st[role] = null;
          read();
        "
      >
        {{ t(role === "primary" ? "移除原文" : "移除译文") }} · {{ st[role]?.name }}
      </button></template
    >
    <div class="subtitle-actions">
      <label
        >{{ t("偏移（毫秒）") }}
        <input
          :aria-label="t('字幕偏移毫秒')"
          type="number"
          min="-600000"
          max="600000"
          step="100"
          :value="st.offset"
          @change="offset(($event.target as HTMLInputElement).valueAsNumber)"
      /></label>
      <button @click="offset(st.offset - 100)">{{ t("提前 0.1 秒") }}</button>
      <button @click="offset(st.offset + 100)">{{ t("延后 0.1 秒") }}</button>
      <button @click="offset(0)">{{ t("归零") }}</button>
    </div>
    <p
      v-if="s.subEnabled && (st.offset || st.primary || st.secondary || s.subDual || s.subTranslate)"
      class="field-hint"
    >
      {{ t("要恢复原生字幕，请选择「原生」，关闭双语和自动翻译，移除外挂字幕并归零偏移。") }}
    </p>
    <p v-if="error" role="alert">{{ t(error) }}</p>
    <template v-if="st.rows.length">
      <div class="subtitle-actions">
        <input
          v-model="search"
          :placeholder="t('搜索原文或译文')"
          :aria-label="t('搜索字幕')"
          type="search"
        />
        <label><input type="checkbox" v-model="follow" /> {{ t("跟随播放") }}</label>
      </div>
      <div
        class="subtitle-list"
        ref="list"
        @wheel="follow = false"
        @touchmove.passive="follow = false"
      >
        <button
          v-for="r in visible"
          :key="r.start"
          :aria-current="r === st.rows[st.index]"
          @click="seekSubtitle(r)"
        >
          <time>{{ clock(Math.max(0, r.start + st.offset)).slice(0, -4) }}</time
          ><span>{{ [r.text, r.second].filter(Boolean).join("\n") }}</span>
        </button>
      </div>
      <div class="subtitle-actions">
        <button
          :disabled="!page"
          @click="
            follow = false;
            page--;
          "
        >
          {{ t("上一页") }}
        </button>
        {{ t("{count} 段 · 第 {page} 页", { count: filtered.length, page: page + 1 }) }}
        <button
          :disabled="(page + 1) * limit >= filtered.length"
          @click="
            follow = false;
            page++;
          "
        >
          {{ t("下一页") }}
        </button>
      </div>
      <div class="subtitle-actions">
        <select :aria-label="t('下载轨道')" v-model="track">
          <option v-if="st.a.length" value="原文">{{ t("原文") }}</option>
          <option v-if="st.b.length" value="译文">{{ t("译文") }}</option>
          <option v-if="st.a.length && st.b.length" value="双语">{{ t("双语") }}</option>
        </select>
        <label><input type="checkbox" v-model="shift" /> {{ t("应用偏移") }}</label>
        <button @click="save('srt')">{{ t("下载 SRT") }}</button>
        <button @click="save('txt')">{{ t("下载 TXT") }}</button>
      </div>
    </template>
  </div>
</template>
