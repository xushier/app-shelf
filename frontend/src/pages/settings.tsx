import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bot,
  Database,
  FolderTree,
  HardDrive,
  KeyRound,
  Link2,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ScanLine,
  ShieldAlert,
  Trash2,
  Users,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Combobox } from "@/components/ui/combobox";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState, LoadingScreen } from "@/components/common";
import { useAuth } from "@/components/auth";
import { api, del, patch, post, put } from "@/lib/api";
import {
  CATEGORY_LABELS,
  PLATFORM_LABELS,
  formatBytes,
  formatDate,
  formatRelative,
  percent,
} from "@/lib/format";
import type {
  LinkItem,
  MetaOptions,
  SettingsPayload,
  Source,
  StorageStatus,
  TrashItem,
  User,
} from "@/lib/types";

type SetForm = Dispatch<SetStateAction<SettingsForm | null>>;

interface AIConfig {
  protocol: string;
  base_url: string;
  model: string;
  enabled: boolean;
  use_icon: boolean;
  timeout: number;
  has_key: boolean;
  api_key_masked: string;
}

interface SettingsForm {
  naming_templates: Record<string, string>;
  dir_templates: Record<string, string>;
  ai: AIConfig;
  scanner: { interval_minutes: number };
  share: { expires_in_days: number | null; max_downloads: number | null };
  system: Record<string, unknown>;
}

const CATEGORY_KEYS = Object.keys(CATEGORY_LABELS);
const PLATFORM_KEYS = Object.keys(PLATFORM_LABELS);

const FALLBACK_PERMISSION_LABELS: Record<string, string> = {
  upload: "上传",
  edit: "编辑元数据",
  rename: "重命名",
  organize: "整理",
  delete: "删除",
  manage_links: "管理监控",
  manage_users: "管理用户",
  manage_settings: "管理设置",
};

const DEFAULT_USER_PERMISSIONS: Record<string, boolean> = {
  upload: true,
  edit: true,
  rename: false,
  organize: true,
  delete: false,
  manage_links: false,
  manage_users: false,
  manage_settings: false,
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function normalizeSettings(raw: SettingsPayload): SettingsForm {
  const ai = asRecord(raw.ai);
  const scanner = asRecord(raw.scanner);
  const share = asRecord(raw.share);
  const timeout = Number(ai.timeout ?? 60);
  const interval = Number(scanner.interval_minutes ?? 30);
  return {
    naming_templates: { ...raw.naming_templates },
    dir_templates: { ...raw.dir_templates },
    ai: {
      protocol: typeof ai.protocol === "string" ? ai.protocol : "openai",
      base_url: typeof ai.base_url === "string" ? ai.base_url : "",
      model: typeof ai.model === "string" ? ai.model : "",
      enabled: Boolean(ai.enabled),
      use_icon: ai.use_icon === undefined ? true : Boolean(ai.use_icon),
      timeout: Number.isFinite(timeout) && timeout > 0 ? timeout : 60,
      has_key: Boolean(ai.has_key),
      api_key_masked: typeof ai.api_key_masked === "string" ? ai.api_key_masked : "",
    },
    scanner: { interval_minutes: Number.isFinite(interval) && interval > 0 ? interval : 30 },
    share: {
      expires_in_days:
        share.expires_in_days === null || share.expires_in_days === undefined
          ? null
          : Number(share.expires_in_days) || null,
      max_downloads:
        share.max_downloads === null || share.max_downloads === undefined
          ? null
          : Number(share.max_downloads) || null,
    },
    system: { ...raw.system },
  };
}

export function SettingsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const queryClient = useQueryClient();
  const [tab, setTab] = useState("storage");
  const [form, setForm] = useState<SettingsForm | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);

  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => api<SettingsPayload>("/settings"),
    enabled: isAdmin,
    staleTime: 60_000,
  });
  const metaQuery = useQuery({
    queryKey: ["meta"],
    queryFn: () => api<MetaOptions>("/meta/options"),
    enabled: isAdmin,
    staleTime: Infinity,
  });

  useEffect(() => {
    if (settingsQuery.data) setForm(normalizeSettings(settingsQuery.data));
  }, [settingsQuery.data]);

  async function saveSettings() {
    if (!form) return;
    setSaving(true);
    try {
      const aiPayload: Record<string, unknown> = { ...form.ai };
      delete aiPayload.has_key;
      delete aiPayload.api_key_masked;
      if (apiKey.trim()) aiPayload.api_key = apiKey.trim();
      await put("/settings", {
        naming_templates: form.naming_templates,
        dir_templates: form.dir_templates,
        ai: aiPayload,
        scanner: form.scanner,
        share: form.share,
        system: form.system,
      });
      toast.success("设置已保存");
      setApiKey("");
      await queryClient.invalidateQueries({ queryKey: ["settings"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  if (!isAdmin) {
    return (
      <div className="page-container">
        <EmptyState
          icon={<ShieldAlert className="h-8 w-8" />}
          title="需要管理员权限"
          description="设置、用户与维护操作仅对管理员开放。"
        />
      </div>
    );
  }

  if (settingsQuery.isError) {
    return (
      <div className="page-container">
        <EmptyState
          icon={<ShieldAlert className="h-8 w-8" />}
          title="无法加载设置"
          description={settingsQuery.error instanceof Error ? settingsQuery.error.message : "请稍后重试"}
          action={
            <Button size="sm" onClick={() => void settingsQuery.refetch()}>
              <RefreshCw className="h-3.5 w-3.5" /> 重试
            </Button>
          }
        />
      </div>
    );
  }

  if (settingsQuery.isLoading || !form) {
    return <LoadingScreen label="加载设置…" />;
  }

  return (
    <div className="page-container grid gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-lg font-semibold">设置</h1>
          <p className="text-xs text-muted-foreground">存储、命名、AI、用户与维护</p>
        </div>
        <Button className="ml-auto" size="sm" onClick={() => void saveSettings()} disabled={saving}>
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          {saving ? "保存中…" : "保存设置"}
        </Button>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex h-auto w-full flex-wrap justify-start">
          <TabsTrigger value="storage" className="gap-1.5">
            <HardDrive className="h-3.5 w-3.5" /> 存储与来源
          </TabsTrigger>
          <TabsTrigger value="naming" className="gap-1.5">
            <FolderTree className="h-3.5 w-3.5" /> 命名与整理
          </TabsTrigger>
          <TabsTrigger value="ai" className="gap-1.5">
            <Bot className="h-3.5 w-3.5" /> AI 识别
          </TabsTrigger>
          <TabsTrigger value="users" className="gap-1.5">
            <Users className="h-3.5 w-3.5" /> 用户与权限
          </TabsTrigger>
          <TabsTrigger value="maintenance" className="gap-1.5">
            <Wrench className="h-3.5 w-3.5" /> 维护
          </TabsTrigger>
        </TabsList>

        <TabsContent value="storage">
          <StorageTab form={form} setForm={setForm} />
        </TabsContent>
        <TabsContent value="naming">
          <NamingTab form={form} setForm={setForm} meta={metaQuery.data} />
        </TabsContent>
        <TabsContent value="ai">
          <AITab
            form={form}
            setForm={setForm}
            apiKey={apiKey}
            setApiKey={setApiKey}
          />
        </TabsContent>
        <TabsContent value="users">
          <UsersTab permissionLabels={metaQuery.data?.permissions || FALLBACK_PERMISSION_LABELS} />
        </TabsContent>
        <TabsContent value="maintenance">
          <MaintenanceTab meta={metaQuery.data} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function StorageTab({ form, setForm }: { form: SettingsForm; setForm: SetForm }) {
  const queryClient = useQueryClient();
  const [sourceDialog, setSourceDialog] = useState<{ source: Source | null } | null>(null);
  const [deleteSource, setDeleteSource] = useState<Source | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [scanning, setScanning] = useState<string | null>(null);
  const [busySource, setBusySource] = useState<number | null>(null);

  const sourcesQuery = useQuery({
    queryKey: ["sources"],
    queryFn: () => api<Source[]>("/sources"),
  });
  const storageQuery = useQuery({
    queryKey: ["storage-status"],
    queryFn: () => api<StorageStatus>("/storage/status"),
  });

  const sources = sourcesQuery.data || [];
  const storage = storageQuery.data;
  const activeSource = sources.find((source) => source.is_active);
  const inboxSync = storage?.inbox_in_sync ?? activeSource?.inbox_in_sync ?? false;
  const librarySync = storage?.library_in_sync ?? activeSource?.library_in_sync ?? false;
  const usedBytes = storage ? Math.max(storage.total_bytes - storage.free_bytes, 0) : 0;
  const usedPercent = storage?.total_bytes
    ? Math.min(100, Math.round((usedBytes / storage.total_bytes) * 100))
    : 0;

  async function refreshSources() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["sources"] }),
      queryClient.invalidateQueries({ queryKey: ["storage-status"] }),
    ]);
  }

  async function triggerScan(target: "inbox" | "library" | "source", sourceId?: number) {
    const key = sourceId ? `source-${sourceId}` : target;
    setScanning(key);
    try {
      const result = await post<{ message: string }>("/scan", {
        target,
        source_id: sourceId ?? null,
      });
      toast.success(result.message);
      await queryClient.invalidateQueries({ queryKey: ["jobs"] });
      await queryClient.invalidateQueries({ queryKey: ["stats"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "扫描失败");
    } finally {
      setScanning(null);
    }
  }

  async function updateSource(source: Source, values: Record<string, unknown>) {
    setBusySource(source.id);
    try {
      await patch(`/sources/${source.id}`, values);
      toast.success("来源已更新");
      await refreshSources();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "更新失败");
    } finally {
      setBusySource(null);
    }
  }

  async function confirmDelete() {
    if (!deleteSource) return;
    setDeleting(true);
    try {
      await del(`/sources/${deleteSource.id}`);
      toast.success("来源已删除");
      setDeleteSource(null);
      await refreshSources();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "删除失败");
    } finally {
      setDeleting(false);
    }
  }

  function sourceActions(source: Source) {
    return (
      <div className="flex items-center justify-end gap-1">
        <Button
          variant="ghost"
          size="icon-sm"
          title="扫描来源"
          disabled={scanning !== null}
          onClick={() => void triggerScan("source", source.id)}
        >
          <ScanLine className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          title="编辑来源"
          onClick={() => setSourceDialog({ source })}
        >
          <Pencil className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          title="删除来源"
          onClick={() => setDeleteSource(source)}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>
    );
  }

  function sourceToggles(source: Source) {
    return (
      <div className="flex flex-wrap gap-3 text-xs">
        <label className="flex items-center gap-1.5">
          <Checkbox
            checked={source.auto_rename}
            disabled={busySource === source.id}
            onCheckedChange={(checked) =>
              void updateSource(source, { auto_rename: checked === true })
            }
          />
          重命名
        </label>
        <label className="flex items-center gap-1.5">
          <Checkbox
            checked={source.auto_organize}
            disabled={busySource === source.id}
            onCheckedChange={(checked) =>
              void updateSource(source, { auto_organize: checked === true })
            }
          />
          整理
        </label>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-start justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Database className="h-4 w-4" /> 挂载与同步
              </CardTitle>
              <CardDescription>受管目录固定位于挂载根目录下</CardDescription>
            </div>
            <Badge variant={storage?.mount_writable ? "success" : "destructive"}>
              {storage?.mount_writable ? "挂载可写" : "挂载不可写"}
            </Badge>
          </CardHeader>
          <CardContent className="grid gap-3 text-xs">
            <div className="grid gap-2 rounded-md border bg-muted/30 p-3">
              <InfoRow label="挂载根目录" value={storage?.mount_root || "—"} mono />
              <InfoRow label="数据目录" value={storage?.data_dir || "—"} mono />
              <InfoRow label="当前来源" value={storage?.source_path || activeSource?.path || "未设置"} mono />
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="flex items-center justify-between rounded-md border px-3 py-2">
                <span className="text-muted-foreground">inbox/ 参与同步</span>
                <Badge variant={inboxSync ? "warning" : "success"}>
                  {inboxSync ? "是" : "否"}
                </Badge>
              </div>
              <div className="flex items-center justify-between rounded-md border px-3 py-2">
                <span className="text-muted-foreground">Z/ 参与同步</span>
                <Badge variant={librarySync ? "warning" : "success"}>
                  {librarySync ? "是" : "否"}
                </Badge>
              </div>
            </div>
            {inboxSync ? (
              <p className="text-[11px] leading-5 text-amber-600 dark:text-amber-400">
                来源为挂载根目录，受管目录会参与同步；整理后的文件和回收站内容也会同步到其他设备。
              </p>
            ) : (
              <p className="text-[11px] leading-5 text-muted-foreground">
                来源为子目录，inbox/ 与 Z/ 位于同步范围之外，但仍与来源位于同一挂载卷。
              </p>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                size="sm"
                onClick={() => void triggerScan("inbox")}
                disabled={scanning !== null}
              >
                {scanning === "inbox" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ScanLine className="h-3.5 w-3.5" />
                )}
                扫描收件箱
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void triggerScan("source", activeSource?.id)}
                disabled={!activeSource || scanning !== null}
              >
                {scanning?.startsWith("source") ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                扫描来源
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void triggerScan("library")}
                disabled={scanning !== null}
              >
                {scanning === "library" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5" />
                )}
                对账 Z
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <HardDrive className="h-4 w-4" /> 磁盘空间
            </CardTitle>
            <CardDescription>挂载卷容量</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            <div>
              <div className="mb-1 flex items-center justify-between text-xs">
                <span className="text-muted-foreground">已用 {formatBytes(usedBytes)}</span>
                <span className="font-mono">{storage ? formatBytes(storage.total_bytes) : "—"}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary" style={{ width: `${usedPercent}%` }} />
              </div>
            </div>
            <div className="grid gap-2 rounded-md border bg-muted/30 p-3 text-xs">
              <InfoRow label="可用空间" value={storage ? formatBytes(storage.free_bytes) : "—"} />
              <InfoRow label="任务并发" value="单 worker 串行" />
              <InfoRow label="临时目录" value="数据目录 /tmp" mono />
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <FolderTree className="h-4 w-4" /> 软件来源
            </CardTitle>
            <CardDescription>同一时间仅启用一个来源；自动处理默认关闭</CardDescription>
          </div>
          <Button size="sm" onClick={() => setSourceDialog({ source: null })}>
            <Plus className="h-3.5 w-3.5" /> 添加来源
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          {sourcesQuery.isLoading ? (
            <LoadingScreen />
          ) : sources.length === 0 ? (
            <div className="p-4">
              <EmptyState
                title="还没有来源"
                description="添加映射目录中的根目录或子目录作为软件来源。"
                action={
                  <Button size="sm" onClick={() => setSourceDialog({ source: null })}>
                    <Plus className="h-3.5 w-3.5" /> 添加来源
                  </Button>
                }
              />
            </div>
          ) : (
            <>
              <div className="divide-y md:hidden">
                {sources.map((source) => (
                  <div key={source.id} className="grid gap-2 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-medium">{source.name}</span>
                          {!source.exists ? (
                            <Badge variant="destructive">目录不存在</Badge>
                          ) : null}
                        </div>
                        <div
                          className="truncate font-mono text-[10px] text-muted-foreground"
                          title={source.path}
                        >
                          {source.path === "." ? "（挂载根目录）" : source.path}
                        </div>
                      </div>
                      {source.is_active ? (
                        <Badge variant="success">已启用</Badge>
                      ) : (
                        <Button
                          variant="outline"
                          size="xs"
                          disabled={busySource === source.id}
                          onClick={() => void updateSource(source, { is_active: true })}
                        >
                          启用
                        </Button>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      <Badge variant={source.inbox_in_sync ? "warning" : "muted"}>
                        inbox {source.inbox_in_sync ? "同步" : "不同步"}
                      </Badge>
                      <Badge variant={source.library_in_sync ? "warning" : "muted"}>
                        Z {source.library_in_sync ? "同步" : "不同步"}
                      </Badge>
                    </div>
                    {sourceToggles(source)}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                      <span>
                        置信度 {percent(source.confidence_threshold)} · 最近扫描{" "}
                        {formatRelative(source.last_scan_at)}
                      </span>
                      {sourceActions(source)}
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden overflow-x-auto md:block">
              <table className="table-dense w-full min-w-[960px]">
                <thead>
                  <tr>
                    <th className="w-[26%]">来源</th>
                    <th>启用</th>
                    <th>同步范围</th>
                    <th>自动处理</th>
                    <th>置信度</th>
                    <th>最近扫描</th>
                    <th className="w-28" />
                  </tr>
                </thead>
                <tbody>
                  {sources.map((source) => (
                    <tr key={source.id}>
                      <td>
                        <div className="font-medium">{source.name}</div>
                        <div className="max-w-[280px] truncate font-mono text-[10px] text-muted-foreground" title={source.path}>
                          {source.path === "." ? "（挂载根目录）" : source.path}
                        </div>
                        {!source.exists ? <Badge variant="destructive">目录不存在</Badge> : null}
                      </td>
                      <td>
                        {source.is_active ? (
                          <Badge variant="success">已启用</Badge>
                        ) : (
                          <Button
                            variant="outline"
                            size="xs"
                            disabled={busySource === source.id}
                            onClick={() => void updateSource(source, { is_active: true })}
                          >
                            启用
                          </Button>
                        )}
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          <Badge variant={source.inbox_in_sync ? "warning" : "muted"}>
                            inbox {source.inbox_in_sync ? "同步" : "不同步"}
                          </Badge>
                          <Badge variant={source.library_in_sync ? "warning" : "muted"}>
                            Z {source.library_in_sync ? "同步" : "不同步"}
                          </Badge>
                        </div>
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-3 text-xs">
                          <label className="flex items-center gap-1.5">
                            <Checkbox
                              checked={source.auto_rename}
                              disabled={busySource === source.id}
                              onCheckedChange={(checked) =>
                                void updateSource(source, { auto_rename: checked === true })
                              }
                            />
                            重命名
                          </label>
                          <label className="flex items-center gap-1.5">
                            <Checkbox
                              checked={source.auto_organize}
                              disabled={busySource === source.id}
                              onCheckedChange={(checked) =>
                                void updateSource(source, { auto_organize: checked === true })
                              }
                            />
                            整理
                          </label>
                        </div>
                      </td>
                      <td className="font-mono text-xs">{percent(source.confidence_threshold)}</td>
                      <td className="whitespace-nowrap text-xs text-muted-foreground">
                        {formatRelative(source.last_scan_at)}
                      </td>
                      <td>
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title="扫描来源"
                            disabled={scanning !== null}
                            onClick={() => void triggerScan("source", source.id)}
                          >
                            <ScanLine className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title="编辑来源"
                            onClick={() => setSourceDialog({ source })}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title="删除来源"
                            onClick={() => setDeleteSource(source)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ScanLine className="h-4 w-4" /> 扫描设置
          </CardTitle>
          <CardDescription>自动扫描由 APScheduler 定时触发</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-3">
          <div className="grid w-48 gap-1.5">
            <Label htmlFor="scan-interval">扫描间隔（分钟）</Label>
            <Input
              id="scan-interval"
              type="number"
              min={1}
              max={10080}
              value={form.scanner.interval_minutes}
              onChange={(event) =>
                setForm((prev) =>
                  prev
                    ? {
                        ...prev,
                        scanner: {
                          interval_minutes: Math.max(1, Number(event.target.value) || 1),
                        },
                      }
                    : prev
                )
              }
            />
          </div>
          <p className="pb-2 text-[11px] text-muted-foreground">
            保存后下次容器启动生效；默认值也可通过 APP_SCAN_INTERVAL_MINUTES 配置。
          </p>
        </CardContent>
      </Card>

      <SourceDialog
        open={sourceDialog !== null}
        source={sourceDialog?.source ?? null}
        onOpenChange={(open) => {
          if (!open) setSourceDialog(null);
        }}
        onSaved={async () => {
          setSourceDialog(null);
          await refreshSources();
        }}
      />

      <ConfirmDialog
        open={deleteSource !== null}
        title="删除来源"
        description={`确认删除来源“${deleteSource?.name || ""}”？磁盘文件不会被删除。`}
        busy={deleting}
        onOpenChange={(open) => {
          if (!open) setDeleteSource(null);
        }}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

function SourceDialog({
  open,
  source,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  source: Source | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void | Promise<void>;
}) {
  const [form, setForm] = useState({
    name: "同步目录",
    path: ".",
    is_active: true,
    auto_rename: false,
    auto_organize: false,
    confidence_threshold: 0.75,
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm({
      name: source?.name || "同步目录",
      path: source?.path || ".",
      is_active: source?.is_active ?? true,
      auto_rename: source?.auto_rename ?? false,
      auto_organize: source?.auto_organize ?? false,
      confidence_threshold: source?.confidence_threshold ?? 0.75,
    });
  }, [open, source]);

  const normalized = form.path.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "") || ".";
  const sync = normalized === ".";

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        name: form.name.trim(),
        path: normalized,
        confidence_threshold: Number(form.confidence_threshold),
      };
      if (source) {
        await patch(`/sources/${source.id}`, payload);
        toast.success("来源已更新");
      } else {
        await post("/sources", payload);
        toast.success("来源已添加");
      }
      await onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{source ? "编辑来源" : "添加来源"}</DialogTitle>
          <DialogDescription>路径相对于挂载根目录，可填写 . 或子目录</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="source-name">显示名称</Label>
            <Input
              id="source-name"
              value={form.name}
              onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
              required
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="source-path">路径</Label>
            <Input
              id="source-path"
              value={form.path}
              onChange={(event) => setForm((prev) => ({ ...prev, path: event.target.value }))}
              placeholder=". 或 software"
              required
            />
            <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
              同步范围：
              <Badge variant={sync ? "warning" : "success"}>
                inbox / Z {sync ? "参与同步" : "不参与同步"}
              </Badge>
            </div>
          </div>
          <div className="grid gap-3 rounded-md border p-3 sm:grid-cols-2">
            <label className="flex items-center gap-2 text-xs">
              <Checkbox
                checked={form.is_active}
                onCheckedChange={(checked) =>
                  setForm((prev) => ({ ...prev, is_active: checked === true }))
                }
              />
              设为活动来源
            </label>
            <label className="flex items-center gap-2 text-xs">
              <Checkbox
                checked={form.auto_rename}
                onCheckedChange={(checked) =>
                  setForm((prev) => ({ ...prev, auto_rename: checked === true }))
                }
              />
              自动重命名
            </label>
            <label className="flex items-center gap-2 text-xs">
              <Checkbox
                checked={form.auto_organize}
                onCheckedChange={(checked) =>
                  setForm((prev) => ({ ...prev, auto_organize: checked === true }))
                }
              />
              自动整理到 Z
            </label>
            <div className="grid gap-1">
              <Label htmlFor="source-confidence" className="text-xs">
                自动处理置信度阈值
              </Label>
              <Input
                id="source-confidence"
                type="number"
                min={0}
                max={1}
                step={0.05}
                value={form.confidence_threshold}
                onChange={(event) =>
                  setForm((prev) => ({
                    ...prev,
                    confidence_threshold: Number(event.target.value),
                  }))
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              保存
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function NamingTab({
  form,
  setForm,
  meta,
}: {
  form: SettingsForm;
  setForm: SetForm;
  meta?: MetaOptions;
}) {
  function updateTemplate(kind: "naming_templates" | "dir_templates", key: string, value: string) {
    setForm((prev) =>
      prev ? { ...prev, [kind]: { ...prev[kind], [key]: value } } : prev
    );
  }

  function resetDefaults() {
    if (!meta) return;
    setForm((prev) =>
      prev
        ? {
            ...prev,
            naming_templates: { ...meta.default_filename_templates },
            dir_templates: { ...meta.default_dir_templates },
          }
        : prev
    );
    toast.info("已恢复默认模板，点击“保存设置”后生效");
  }

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader className="flex-row items-start justify-between">
          <div>
            <CardTitle>命名模板</CardTitle>
            <CardDescription>空占位符会被折叠；扩展名自动追加</CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={resetDefaults} disabled={!meta}>
            <RotateCcw className="h-3.5 w-3.5" /> 恢复默认
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          <div className="grid gap-3 p-4 md:hidden">
            {CATEGORY_KEYS.map((key) => (
              <div key={key} className="grid gap-2 rounded-lg border p-3">
                <div className="text-xs font-medium">
                  {CATEGORY_LABELS[key]}
                  <span className="ml-1 font-mono text-[10px] text-muted-foreground">{key}</span>
                </div>
                <div className="grid gap-1">
                  <Label className="text-[11px] text-muted-foreground">文件名模板</Label>
                  <Input
                    value={form.naming_templates[key] ?? ""}
                    onChange={(event) => updateTemplate("naming_templates", key, event.target.value)}
                    className="h-8 font-mono text-xs"
                  />
                </div>
                <div className="grid gap-1">
                  <Label className="text-[11px] text-muted-foreground">目录模板</Label>
                  <Input
                    value={form.dir_templates[key] ?? ""}
                    onChange={(event) => updateTemplate("dir_templates", key, event.target.value)}
                    className="h-8 font-mono text-xs"
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="hidden overflow-x-auto md:block">
            <table className="table-dense w-full min-w-[760px]">
              <thead>
                <tr>
                  <th className="w-36">类别</th>
                  <th>文件名模板</th>
                  <th>目录模板（相对 App 根）</th>
                </tr>
              </thead>
              <tbody>
                {CATEGORY_KEYS.map((key) => (
                  <tr key={key}>
                    <td>
                      <div className="text-xs font-medium">{CATEGORY_LABELS[key]}</div>
                      <div className="font-mono text-[10px] text-muted-foreground">{key}</div>
                    </td>
                    <td>
                      <Input
                        value={form.naming_templates[key] ?? ""}
                        onChange={(event) => updateTemplate("naming_templates", key, event.target.value)}
                        className="h-8 font-mono text-xs"
                      />
                    </td>
                    <td>
                      <Input
                        value={form.dir_templates[key] ?? ""}
                        onChange={(event) => updateTemplate("dir_templates", key, event.target.value)}
                        className="h-8 font-mono text-xs"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>可用占位符</CardTitle>
          <CardDescription>适用版本与平台可由元数据兼容性字段控制</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-1.5">
          {(meta?.placeholders || [
            "{app}",
            "{developer}",
            "{app_category}",
            "{version}",
            "{platform}",
            "{arch}",
            "{item}",
            "{category}",
            "{credit}",
            "{origin}",
            "{variant}",
            "{note}",
            "{ext}",
            "{year}",
          ]).map((item) => (
            <code key={item} className="rounded-md border bg-muted px-2 py-1 text-[11px]">
              {item}
            </code>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-xs">目录约定</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-1 text-[11px] leading-5 text-muted-foreground">
          <div>App 根目录：<code className="rounded bg-muted px-1">Z/&#123;app_category?&#125;/&#123;app&#125;/</code></div>
          <div>安装包：<code className="rounded bg-muted px-1">安装包/&#123;platform&#125;/&#123;version&#125;/&#123;arch&#125;/</code></div>
          <div>插件、皮肤与辅助：<code className="rounded bg-muted px-1">&#123;item&#125;/&#123;version?&#125;</code>，版本可省略</div>
          <div>同版本多个破解来源写入文件名，不额外建立目录</div>
        </CardContent>
      </Card>
    </div>
  );
}

function AITab({
  form,
  setForm,
  apiKey,
  setApiKey,
}: {
  form: SettingsForm;
  setForm: SetForm;
  apiKey: string;
  setApiKey: (value: string) => void;
}) {
  const [testing, setTesting] = useState(false);

  function updateAI(values: Partial<AIConfig>) {
    setForm((prev) => (prev ? { ...prev, ai: { ...prev.ai, ...values } } : prev));
  }

  async function testConnection() {
    setTesting(true);
    try {
      const result = await post<{ ok: boolean }>("/ai/test", {
        protocol: form.ai.protocol,
        base_url: form.ai.base_url,
        model: form.ai.model,
        api_key: apiKey.trim() || null,
        use_saved_key: !apiKey.trim(),
      });
      if (result.ok) toast.success("AI 连接成功");
      else toast.warning("连接成功，但响应格式不是预期的 JSON");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "连接失败");
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bot className="h-4 w-4" /> AI 识别配置
          </CardTitle>
          <CardDescription>兼容 OpenAI Chat Completions 与 Anthropic Messages</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="ai-protocol">协议</Label>
              <Combobox
                options={[
                  { value: "openai", label: "OpenAI 兼容" },
                  { value: "anthropic", label: "Anthropic 兼容" },
                ]}
                value={form.ai.protocol}
                onChange={(value) => updateAI({ protocol: value })}
                ariaLabel="AI 协议"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ai-model">模型</Label>
              <Input
                id="ai-model"
                value={form.ai.model}
                onChange={(event) => updateAI({ model: event.target.value })}
                placeholder={form.ai.protocol === "anthropic" ? "claude-3-5-sonnet-latest" : "gpt-4o-mini"}
              />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ai-base-url">Base URL</Label>
            <Input
              id="ai-base-url"
              value={form.ai.base_url}
              onChange={(event) => updateAI({ base_url: event.target.value })}
              placeholder={
                form.ai.protocol === "anthropic"
                  ? "https://api.anthropic.com"
                  : "https://api.openai.com/v1"
              }
            />
            <p className="text-[11px] text-muted-foreground">
              OpenAI 协议会自动追加 <code className="rounded bg-muted px-1">/chat/completions</code>，
              Anthropic 会追加 <code className="rounded bg-muted px-1">/v1/messages</code>。
            </p>
          </div>
          <div className="grid gap-1.5">
            <div className="flex items-center gap-2">
              <Label htmlFor="ai-key">API Key</Label>
              {form.ai.has_key ? (
                <Badge variant="success">
                  <KeyRound className="mr-1 h-3 w-3" /> 已保存
                </Badge>
              ) : null}
            </div>
            <Input
              id="ai-key"
              type="password"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder={form.ai.has_key ? "留空保留已保存密钥" : "输入 API Key"}
              autoComplete="new-password"
            />
            <p className="text-[11px] text-muted-foreground">
              密钥使用服务端密钥加密存储；保存后不会再返回明文。
            </p>
          </div>
          <div className="grid gap-3 rounded-md border p-3 sm:grid-cols-3">
            <label className="flex items-center gap-2 text-xs">
              <Checkbox
                checked={form.ai.enabled}
                onCheckedChange={(checked) => updateAI({ enabled: checked === true })}
              />
              启用 AI 识别
            </label>
            <label className="flex items-center gap-2 text-xs">
              <Checkbox
                checked={form.ai.use_icon}
                onCheckedChange={(checked) => updateAI({ use_icon: checked === true })}
              />
              发送图标
            </label>
            <div className="grid gap-1">
              <Label htmlFor="ai-timeout" className="text-xs">超时（秒）</Label>
              <Input
                id="ai-timeout"
                type="number"
                min={5}
                max={300}
                value={form.ai.timeout}
                onChange={(event) =>
                  updateAI({ timeout: Math.max(5, Number(event.target.value) || 60) })
                }
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => void testConnection()} disabled={testing}>
              {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              测试连接
            </Button>
            <p className="self-center text-[11px] text-muted-foreground">
              测试使用当前表单中的地址与模型；未填写新密钥时使用已保存密钥。
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-xs">识别行为</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 text-[11px] leading-5 text-muted-foreground">
          <p>AI 仅提供元数据建议，不会执行文件内容。</p>
          <p>应用建议后可标记待重命名；自动处理仍受来源置信度阈值约束。</p>
          <p>发送图标会增加 token 消耗；仅支持图片格式图标。</p>
          <div className="rounded-md border bg-muted/30 p-2">
            <div className="font-medium text-foreground">当前状态</div>
            <div>{form.ai.enabled ? "AI 识别已启用" : "AI 识别未启用"}</div>
            <div>{form.ai.has_key ? "已配置 API Key" : "尚未配置 API Key"}</div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function UsersTab({ permissionLabels }: { permissionLabels: Record<string, string> }) {
  const queryClient = useQueryClient();
  const { user: currentUser, refresh } = useAuth();
  const [dialogUser, setDialogUser] = useState<{ user: User | null } | null>(null);
  const [deleteUser, setDeleteUser] = useState<User | null>(null);
  const [deleting, setDeleting] = useState(false);

  const usersQuery = useQuery({
    queryKey: ["users"],
    queryFn: () => api<User[]>("/users"),
  });

  async function refreshUsers() {
    await queryClient.invalidateQueries({ queryKey: ["users"] });
    await refresh();
  }

  async function confirmDelete() {
    if (!deleteUser) return;
    setDeleting(true);
    try {
      await del(`/users/${deleteUser.id}`);
      toast.success("用户已删除");
      setDeleteUser(null);
      await refreshUsers();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "删除失败");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-4 w-4" /> 用户与权限
            </CardTitle>
            <CardDescription>管理员拥有全部权限；普通用户按细粒度开关授权</CardDescription>
          </div>
          <Button size="sm" onClick={() => setDialogUser({ user: null })}>
            <Plus className="h-3.5 w-3.5" /> 添加用户
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          {usersQuery.isLoading ? (
            <LoadingScreen />
          ) : !usersQuery.data?.length ? (
            <div className="p-4">
              <EmptyState title="暂无用户" />
            </div>
          ) : (
            <>
              <div className="divide-y md:hidden">
                {usersQuery.data.map((item) => {
                  const enabledPermissions = Object.entries(item.permissions || {})
                    .filter(([, value]) => value)
                    .map(([key]) => permissionLabels[key] || key);
                  return (
                    <div key={item.id} className="grid gap-2 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium">{item.username}</div>
                          <div className="text-[10px] text-muted-foreground">
                            创建于 {formatDate(item.created_at)}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <Badge variant={item.role === "admin" ? "default" : "muted"}>
                            {item.role === "admin" ? "管理员" : "普通用户"}
                          </Badge>
                          <Badge variant={item.is_active ? "success" : "destructive"}>
                            {item.is_active ? "启用" : "禁用"}
                          </Badge>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {item.role === "admin" ? (
                          <Badge variant="outline">全部权限</Badge>
                        ) : enabledPermissions.length ? (
                          enabledPermissions.slice(0, 8).map((label) => (
                            <Badge key={label} variant="muted">{label}</Badge>
                          ))
                        ) : (
                          <span className="text-xs text-muted-foreground">仅浏览</span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                        <span>最近登录 {formatRelative(item.last_login_at)}</span>
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setDialogUser({ user: item })}
                          >
                            <Pencil className="h-3.5 w-3.5" /> 编辑
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive"
                            title={item.id === currentUser?.id ? "不能删除当前账号" : "删除用户"}
                            disabled={item.id === currentUser?.id}
                            onClick={() => setDeleteUser(item)}
                          >
                            <Trash2 className="h-3.5 w-3.5" /> 删除
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="hidden overflow-x-auto md:block">
              <table className="table-dense w-full min-w-[820px]">
                <thead>
                  <tr>
                    <th>用户</th>
                    <th>角色</th>
                    <th>状态</th>
                    <th>权限</th>
                    <th>最近登录</th>
                    <th className="w-20" />
                  </tr>
                </thead>
                <tbody>
                  {usersQuery.data.map((item) => {
                    const enabledPermissions = Object.entries(item.permissions || {})
                      .filter(([, value]) => value)
                      .map(([key]) => permissionLabels[key] || key);
                    return (
                      <tr key={item.id}>
                        <td>
                          <div className="font-medium">{item.username}</div>
                          <div className="text-[10px] text-muted-foreground">
                            创建于 {formatDate(item.created_at)}
                          </div>
                        </td>
                        <td>
                          <Badge variant={item.role === "admin" ? "default" : "muted"}>
                            {item.role === "admin" ? "管理员" : "普通用户"}
                          </Badge>
                        </td>
                        <td>
                          <Badge variant={item.is_active ? "success" : "destructive"}>
                            {item.is_active ? "启用" : "禁用"}
                          </Badge>
                        </td>
                        <td>
                          <div className="flex max-w-[320px] flex-wrap gap-1">
                            {item.role === "admin" ? (
                              <Badge variant="outline">全部权限</Badge>
                            ) : enabledPermissions.length ? (
                              enabledPermissions.slice(0, 8).map((label) => (
                                <Badge key={label} variant="muted">{label}</Badge>
                              ))
                            ) : (
                              <span className="text-xs text-muted-foreground">仅浏览</span>
                            )}
                          </div>
                        </td>
                        <td className="whitespace-nowrap text-xs text-muted-foreground">
                          {formatRelative(item.last_login_at)}
                        </td>
                        <td>
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              title="编辑用户"
                              onClick={() => setDialogUser({ user: item })}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              title={item.id === currentUser?.id ? "不能删除当前账号" : "删除用户"}
                              disabled={item.id === currentUser?.id}
                              onClick={() => setDeleteUser(item)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <UserDialog
        open={dialogUser !== null}
        target={dialogUser?.user ?? null}
        permissionLabels={permissionLabels}
        onOpenChange={(open) => {
          if (!open) setDialogUser(null);
        }}
        onSaved={async () => {
          setDialogUser(null);
          await refreshUsers();
        }}
      />

      <ConfirmDialog
        open={deleteUser !== null}
        title="删除用户"
        description={`确认删除用户“${deleteUser?.username || ""}”？该操作不可撤销。`}
        busy={deleting}
        onOpenChange={(open) => {
          if (!open) setDeleteUser(null);
        }}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

function UserDialog({
  open,
  target,
  permissionLabels,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  target: User | null;
  permissionLabels: Record<string, string>;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void | Promise<void>;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("user");
  const [isActive, setIsActive] = useState(true);
  const [permissions, setPermissions] = useState<Record<string, boolean>>(DEFAULT_USER_PERMISSIONS);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setUsername(target?.username || "");
    setPassword("");
    setRole(target?.role || "user");
    setIsActive(target?.is_active ?? true);
    setPermissions({ ...DEFAULT_USER_PERMISSIONS, ...(target?.permissions || {}) });
  }, [open, target]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      if (target) {
        const payload: Record<string, unknown> = {
          username: username.trim(),
          role,
          permissions,
          is_active: isActive,
        };
        if (password) payload.password = password;
        await patch(`/users/${target.id}`, payload);
        toast.success("用户已更新");
      } else {
        await post("/users", {
          username: username.trim(),
          password,
          role,
          permissions,
        });
        toast.success("用户已创建");
      }
      await onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{target ? "编辑用户" : "添加用户"}</DialogTitle>
          <DialogDescription>普通用户可通过浏览资源库，并按权限执行操作</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="user-name">用户名</Label>
              <Input
                id="user-name"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                minLength={2}
                required
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="user-password">
                {target ? "新密码（留空不改）" : "密码"}
              </Label>
              <Input
                id="user-password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                minLength={6}
                required={!target}
                autoComplete="new-password"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="user-role">角色</Label>
              <Combobox
                options={[
                  { value: "user", label: "普通用户" },
                  { value: "admin", label: "管理员" },
                ]}
                value={role}
                onChange={setRole}
                ariaLabel="用户角色"
              />
            </div>
            <label className="flex items-center gap-2 self-end pb-2 text-xs">
              <Checkbox
                checked={isActive}
                disabled={!target}
                onCheckedChange={(checked) => setIsActive(checked === true)}
              />
              启用账号
            </label>
          </div>

          <div className="grid gap-2 rounded-md border p-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-medium">操作权限</div>
              {role === "admin" ? (
                <Badge variant="outline">管理员自动拥有全部权限</Badge>
              ) : null}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {Object.entries(permissionLabels).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 text-xs">
                  <Checkbox
                    checked={role === "admin" ? true : Boolean(permissions[key])}
                    disabled={role === "admin"}
                    onCheckedChange={(checked) =>
                      setPermissions((prev) => ({ ...prev, [key]: checked === true }))
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              保存
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MaintenanceTab({ meta }: { meta?: MetaOptions }) {
  const queryClient = useQueryClient();
  const [linkDialog, setLinkDialog] = useState<{ link: LinkItem | null } | null>(null);
  const [deleteLink, setDeleteLink] = useState<LinkItem | null>(null);
  const [purgeItem, setPurgeItem] = useState<TrashItem | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);

  const trashQuery = useQuery({
    queryKey: ["trash"],
    queryFn: () => api<TrashItem[]>("/trash"),
  });
  const linksQuery = useQuery({
    queryKey: ["links"],
    queryFn: () => api<LinkItem[]>("/links"),
  });
  const appOptionsQuery = useQuery({
    queryKey: ["apps", "link-options"],
    queryFn: () => api<{ items: { id: number; name: string }[] }>("/apps?page_size=500"),
    staleTime: 60_000,
  });
  const appNames = new Map((appOptionsQuery.data?.items || []).map((item) => [item.id, item.name]));

  async function refreshMaintenance() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["trash"] }),
      queryClient.invalidateQueries({ queryKey: ["links"] }),
      queryClient.invalidateQueries({ queryKey: ["apps"] }),
      queryClient.invalidateQueries({ queryKey: ["stats"] }),
    ]);
  }

  async function restore(item: TrashItem) {
    setBusyId(item.id);
    try {
      const result = await post<{ message: string }>(`/trash/${item.id}/restore`);
      toast.success(result.message);
      await refreshMaintenance();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "恢复失败");
    } finally {
      setBusyId(null);
    }
  }

  async function confirmPurge() {
    if (!purgeItem) return;
    setDeleting(true);
    try {
      await del(`/trash/${purgeItem.id}`);
      toast.success("已彻底删除");
      setPurgeItem(null);
      await refreshMaintenance();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "删除失败");
    } finally {
      setDeleting(false);
    }
  }

  async function toggleLink(link: LinkItem, enabled: boolean) {
    setBusyId(link.id);
    try {
      await patch(`/links/${link.id}`, { enabled });
      toast.success(enabled ? "监控已启用" : "监控已暂停");
      await queryClient.invalidateQueries({ queryKey: ["links"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "更新失败");
    } finally {
      setBusyId(null);
    }
  }

  async function checkLink(link: LinkItem) {
    setBusyId(link.id);
    try {
      const result = await post<{ message: string }>(`/links/${link.id}/check`);
      toast.success(result.message);
      await queryClient.invalidateQueries({ queryKey: ["links"] });
      await queryClient.invalidateQueries({ queryKey: ["jobs"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "检查失败");
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDeleteLink() {
    if (!deleteLink) return;
    setDeleting(true);
    try {
      await del(`/links/${deleteLink.id}`);
      toast.success("监控项已删除");
      setDeleteLink(null);
      await queryClient.invalidateQueries({ queryKey: ["links"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "删除失败");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Link2 className="h-4 w-4" /> 官方链接监控
            </CardTitle>
            <CardDescription>v1 支持直链条件 GET 与 JSON 接口提取</CardDescription>
          </div>
          <Button size="sm" onClick={() => setLinkDialog({ link: null })}>
            <Plus className="h-3.5 w-3.5" /> 添加监控
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          {linksQuery.isLoading ? (
            <LoadingScreen />
          ) : !linksQuery.data?.length ? (
            <div className="p-4">
              <EmptyState
                title="暂无监控项"
                description="添加官方下载页直链或 JSON 接口，定时检查新版本。"
              />
            </div>
          ) : (
            <>
              <div className="divide-y md:hidden">
                {linksQuery.data.map((link) => (
                  <div key={link.id} className="grid gap-2 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{link.name}</div>
                        <div
                          className="truncate font-mono text-[10px] text-muted-foreground"
                          title={link.url}
                        >
                          {link.url}
                        </div>
                        {link.last_version ? (
                          <div className="text-[10px] text-muted-foreground">
                            最新：{link.last_version}
                          </div>
                        ) : null}
                        {link.app_id ? (
                          <div className="text-[10px] text-muted-foreground">
                            绑定：{appNames.get(link.app_id) || `#${link.app_id}`}
                          </div>
                        ) : null}
                      </div>
                      <Checkbox
                        checked={link.enabled}
                        disabled={busyId === link.id}
                        onCheckedChange={(checked) => void toggleLink(link, checked === true)}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                      <Badge variant="outline">{link.mode === "json" ? "JSON" : "直链"}</Badge>
                      <span>
                        {CATEGORY_LABELS[link.category] || link.category}
                        {link.platform
                          ? ` · ${PLATFORM_LABELS[link.platform] || link.platform}`
                          : ""}
                      </span>
                      <span>{link.interval_minutes} 分钟</span>
                      <span>最近检查 {formatRelative(link.last_checked_at)}</span>
                    </div>
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busyId === link.id}
                        onClick={() => void checkLink(link)}
                      >
                        {busyId === link.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        检查
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setLinkDialog({ link })}
                      >
                        <Pencil className="h-3.5 w-3.5" /> 编辑
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive"
                        onClick={() => setDeleteLink(link)}
                      >
                        <Trash2 className="h-3.5 w-3.5" /> 删除
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden overflow-x-auto md:block">
              <table className="table-dense w-full min-w-[900px]">
                <thead>
                  <tr>
                    <th>监控项</th>
                    <th>模式</th>
                    <th>类别 / 平台</th>
                    <th>间隔</th>
                    <th>最近检查</th>
                    <th>启用</th>
                    <th className="w-28" />
                  </tr>
                </thead>
                <tbody>
                  {linksQuery.data.map((link) => (
                    <tr key={link.id}>
                      <td>
                        <div className="font-medium">{link.name}</div>
                        <div className="max-w-[320px] truncate font-mono text-[10px] text-muted-foreground" title={link.url}>
                          {link.url}
                        </div>
                        {link.last_version ? (
                          <div className="text-[10px] text-muted-foreground">
                            最新：{link.last_version}
                          </div>
                        ) : null}
                        {link.app_id ? (
                          <div className="text-[10px] text-muted-foreground">
                            绑定：{appNames.get(link.app_id) || `#${link.app_id}`}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <Badge variant="outline">{link.mode === "json" ? "JSON" : "直链"}</Badge>
                      </td>
                      <td className="text-xs">
                        {CATEGORY_LABELS[link.category] || link.category}
                        {link.platform ? ` · ${PLATFORM_LABELS[link.platform] || link.platform}` : ""}
                      </td>
                      <td className="whitespace-nowrap text-xs">{link.interval_minutes} 分钟</td>
                      <td className="whitespace-nowrap text-xs text-muted-foreground">
                        {formatRelative(link.last_checked_at)}
                      </td>
                      <td>
                        <Checkbox
                          checked={link.enabled}
                          disabled={busyId === link.id}
                          onCheckedChange={(checked) => void toggleLink(link, checked === true)}
                        />
                      </td>
                      <td>
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title="立即检查"
                            disabled={busyId === link.id}
                            onClick={() => void checkLink(link)}
                          >
                            {busyId === link.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <RefreshCw className="h-3.5 w-3.5" />
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title="编辑监控"
                            onClick={() => setLinkDialog({ link })}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title="删除监控"
                            onClick={() => setDeleteLink(link)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Trash2 className="h-4 w-4" /> 回收站
          </CardTitle>
          <CardDescription>恢复或彻底删除已移入回收站的产物</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {trashQuery.isLoading ? (
            <LoadingScreen />
          ) : !trashQuery.data?.length ? (
            <div className="p-4">
              <EmptyState title="回收站为空" description="删除的产物会先进入回收站，可按保留策略清理。" />
            </div>
          ) : (
            <>
              <div className="divide-y md:hidden">
                {trashQuery.data.map((item) => (
                  <div key={item.id} className="grid gap-2 p-3">
                    <div className="min-w-0">
                      <div className="break-all text-sm">{item.name}</div>
                      <div className="break-all font-mono text-[10px] text-muted-foreground">
                        {item.path || "—"}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                      <span>{item.app_name || "—"}</span>
                      <span>{formatBytes(item.size)}</span>
                      <span>{formatDate(item.deleted_at)}</span>
                    </div>
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busyId === item.id}
                        onClick={() => void restore(item)}
                      >
                        恢复
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive"
                        onClick={() => setPurgeItem(item)}
                      >
                        彻底删除
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden overflow-x-auto md:block">
              <table className="table-dense w-full min-w-[720px]">
                <thead>
                  <tr>
                    <th>文件</th>
                    <th>应用</th>
                    <th className="text-right">大小</th>
                    <th>删除时间</th>
                    <th className="w-32" />
                  </tr>
                </thead>
                <tbody>
                  {trashQuery.data.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div className="max-w-[360px] truncate text-sm">{item.name}</div>
                        <div className="max-w-[360px] truncate font-mono text-[10px] text-muted-foreground">
                          {item.path || "—"}
                        </div>
                      </td>
                      <td className="text-xs">{item.app_name || "—"}</td>
                      <td className="text-right font-mono text-xs">{formatBytes(item.size)}</td>
                      <td className="whitespace-nowrap text-xs text-muted-foreground">
                        {formatDate(item.deleted_at)}
                      </td>
                      <td>
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="outline"
                            size="xs"
                            disabled={busyId === item.id}
                            onClick={() => void restore(item)}
                          >
                            恢复
                          </Button>
                          <Button
                            variant="ghost"
                            size="xs"
                            className="text-destructive"
                            onClick={() => setPurgeItem(item)}
                          >
                            彻底删除
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <LinkDialog
        open={linkDialog !== null}
        link={linkDialog?.link ?? null}
        meta={meta}
        apps={appOptionsQuery.data?.items || []}
        onOpenChange={(open) => {
          if (!open) setLinkDialog(null);
        }}
        onSaved={async () => {
          setLinkDialog(null);
          await queryClient.invalidateQueries({ queryKey: ["links"] });
        }}
      />

      <ConfirmDialog
        open={purgeItem !== null}
        title="彻底删除"
        description={`确认永久删除“${purgeItem?.name || ""}”？文件将从回收站移除，且无法恢复。`}
        confirmLabel="彻底删除"
        busy={deleting}
        onOpenChange={(open) => {
          if (!open) setPurgeItem(null);
        }}
        onConfirm={() => void confirmPurge()}
      />

      <ConfirmDialog
        open={deleteLink !== null}
        title="删除监控项"
        description={`确认删除监控“${deleteLink?.name || ""}”？已下载文件不受影响。`}
        busy={deleting}
        onOpenChange={(open) => {
          if (!open) setDeleteLink(null);
        }}
        onConfirm={() => void confirmDeleteLink()}
      />
    </div>
  );
}

interface LinkForm {
  name: string;
  url: string;
  app_id: number | null;
  mode: string;
  category: string;
  platform: string;
  json_path_version: string;
  json_path_url: string;
  headers_text: string;
  interval_minutes: number;
  enabled: boolean;
}

function LinkDialog({
  open,
  link,
  meta,
  apps,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  link: LinkItem | null;
  meta?: MetaOptions;
  apps: { id: number; name: string }[];
  onOpenChange: (open: boolean) => void;
  onSaved: () => void | Promise<void>;
}) {
  const [form, setForm] = useState<LinkForm>({
    name: "",
    url: "",
    app_id: null,
    mode: "direct",
    category: "official_installer",
    platform: "",
    json_path_version: "version",
    json_path_url: "download_url",
    headers_text: "{}",
    interval_minutes: 1440,
    enabled: true,
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm({
      name: link?.name || "",
      url: link?.url || "",
      app_id: link?.app_id ?? null,
      mode: link?.mode || "direct",
      category: link?.category || "official_installer",
      platform: link?.platform || "",
      json_path_version: link?.json_path_version || "version",
      json_path_url: link?.json_path_url || "download_url",
      headers_text: JSON.stringify(link?.headers || {}, null, 2),
      interval_minutes: link?.interval_minutes || 1440,
      enabled: link?.enabled ?? true,
    });
  }, [open, link]);

  const categoryOptions = meta?.categories || CATEGORY_KEYS.map((key) => ({
    value: key,
    label: CATEGORY_LABELS[key],
  }));
  const platformOptions = meta?.platforms || PLATFORM_KEYS.map((key) => ({
    value: key,
    label: PLATFORM_LABELS[key],
  }));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (form.mode === "json" && (!form.json_path_url.trim())) {
      toast.error("JSON 模式需要填写下载地址路径");
      return;
    }
    let headers: Record<string, string>;
    try {
      const parsed = JSON.parse(form.headers_text || "{}");
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("必须是 JSON 对象");
      }
      headers = Object.fromEntries(
        Object.entries(parsed as Record<string, unknown>).map(([key, value]) => [key, String(value)])
      );
    } catch (error) {
      toast.error(error instanceof Error ? `请求头格式错误：${error.message}` : "请求头格式错误");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        url: form.url.trim(),
        app_id: form.app_id,
        mode: form.mode,
        category: form.category,
        platform: form.platform || null,
        json_path_version: form.mode === "json" ? form.json_path_version.trim() || null : null,
        json_path_url: form.mode === "json" ? form.json_path_url.trim() : null,
        headers,
        interval_minutes: Math.max(1, Number(form.interval_minutes) || 1440),
        enabled: form.enabled,
      };
      if (link) {
        await patch(`/links/${link.id}`, payload);
        toast.success("监控项已更新");
      } else {
        await post("/links", payload);
        toast.success("监控项已添加");
      }
      await onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{link ? "编辑监控" : "添加监控"}</DialogTitle>
          <DialogDescription>
            直链模式使用 ETag / Last-Modified 条件请求；JSON 模式按点路径提取版本与下载地址
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="link-name">名称</Label>
              <Input
                id="link-name"
                value={form.name}
                onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
                required
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="link-interval">检查间隔（分钟）</Label>
              <Input
                id="link-interval"
                type="number"
                min={1}
                value={form.interval_minutes}
                onChange={(event) =>
                  setForm((prev) => ({
                    ...prev,
                    interval_minutes: Math.max(1, Number(event.target.value) || 1440),
                  }))
                }
              />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label>绑定应用（可选）</Label>
            <Combobox
              options={[
                { value: "", label: "不绑定，按独立下载处理" },
                ...apps.map((item) => ({ value: String(item.id), label: item.name })),
              ]}
              value={form.app_id === null ? "" : String(form.app_id)}
              onChange={(value) =>
                setForm((prev) => ({ ...prev, app_id: value ? Number(value) : null }))
              }
              ariaLabel="绑定应用"
            />
            <p className="text-[10px] text-muted-foreground">
              绑定后，检测到的新版本会下载并归入该软件。
            </p>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="link-url">URL</Label>
            <Input
              id="link-url"
              value={form.url}
              onChange={(event) => setForm((prev) => ({ ...prev, url: event.target.value }))}
              placeholder="https://example.com/download/latest"
              required
            />
          </div>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="link-mode">模式</Label>
              <Combobox
                options={[
                  { value: "direct", label: "直链" },
                  { value: "json", label: "JSON 接口" },
                ]}
                value={form.mode}
                onChange={(value) => setForm((prev) => ({ ...prev, mode: value }))}
                ariaLabel="链接模式"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="link-category">类别</Label>
              <Combobox
                options={categoryOptions}
                value={form.category}
                onChange={(value) => setForm((prev) => ({ ...prev, category: value }))}
                ariaLabel="链接类别"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="link-platform">平台</Label>
              <Combobox
                options={[{ value: "", label: "自动判断" }, ...platformOptions]}
                value={form.platform}
                onChange={(value) => setForm((prev) => ({ ...prev, platform: value }))}
                ariaLabel="链接平台"
              />
            </div>
          </div>

          {form.mode === "json" ? (
            <div className="grid gap-3 rounded-md border p-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="json-version">版本字段路径</Label>
                <Input
                  id="json-version"
                  value={form.json_path_version}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, json_path_version: event.target.value }))
                  }
                  placeholder="version 或 data.latest.version"
                  className="font-mono text-xs"
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="json-url">下载地址路径</Label>
                <Input
                  id="json-url"
                  value={form.json_path_url}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, json_path_url: event.target.value }))
                  }
                  placeholder="download_url"
                  className="font-mono text-xs"
                />
              </div>
            </div>
          ) : null}

          <div className="grid gap-1.5">
            <Label htmlFor="link-headers">请求头（JSON 对象，可留空）</Label>
            <textarea
              id="link-headers"
              className="min-h-[72px] w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              value={form.headers_text}
              onChange={(event) => setForm((prev) => ({ ...prev, headers_text: event.target.value }))}
              spellCheck={false}
            />
          </div>

          <label className="flex items-center gap-2 text-xs">
            <Checkbox
              checked={form.enabled}
              onCheckedChange={(checked) => setForm((prev) => ({ ...prev, enabled: checked === true }))}
            />
            启用监控
          </label>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              保存
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "删除",
  busy = false,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  busy?: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            取消
          </Button>
          <Button variant="destructive" onClick={onConfirm} disabled={busy}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function InfoRow({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className={`break-all text-right ${mono ? "font-mono text-[11px]" : ""}`}>{value}</span>
    </div>
  );
}
