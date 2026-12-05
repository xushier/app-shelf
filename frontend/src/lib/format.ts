export const CATEGORY_LABELS: Record<string, string> = {
  official_installer: "官方安装包",
  official_portable: "官方绿色版",
  third_party_portable: "第三方绿色版",
  cracked: "破解版",
  plugin: "插件",
  skin: "皮肤",
  auxiliary: "辅助",
  other: "其他",
};

export const PLATFORM_LABELS: Record<string, string> = {
  windows: "Windows",
  macos: "macOS",
  linux: "Linux",
  android: "Android",
  ios: "iOS",
  universal: "通用",
};

export const JOB_TYPE_LABELS: Record<string, string> = {
  scan_source: "扫描来源",
  scan_inbox: "扫描收件箱",
  reconcile_library: "库对账",
  parse_file: "解析文件",
  rename_artifact: "重命名",
  organize_artifact: "整理",
  check_link: "检查链接",
  purge_trash: "清理回收站",
  cleanup_jobs: "清理任务记录",
  ai_recognize: "AI 识别",
};

export const JOB_STATUS_LABELS: Record<string, string> = {
  pending: "等待中",
  running: "执行中",
  success: "成功",
  failed: "失败",
  canceled: "已取消",
};

export function formatBytes(size: number): string {
  if (!size) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = size;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${index === 0 ? value : value.toFixed(1)} ${units[index]}`;
}

function parseUtc(value: string): Date {
  // 后端 SQLite 返回无时区的 UTC 时间，浏览器会按本地时区解析，这里显式补 Z
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value);
  return new Date(hasZone ? value : `${value}Z`);
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = parseUtc(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatRelative(value: string | null | undefined): string {
  if (!value) return "—";
  const date = parseUtc(value);
  if (Number.isNaN(date.getTime())) return "—";
  const diff = Date.now() - date.getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} 天前`;
  return formatDate(value);
}

export function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}
