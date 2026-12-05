import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  Download,
  FolderInput,
  MoreHorizontal,
  Pencil,
  Share2,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AppIcon, EmptyState, LoadingScreen, StatusBadge } from "@/components/common";
import { useAuth } from "@/components/auth";
import { api, del, patch, post } from "@/lib/api";
import { CATEGORY_LABELS, PLATFORM_LABELS, formatBytes, formatDate, percent } from "@/lib/format";
import type {
  AppDetail,
  Artifact,
  MetaOptions,
  RenamePreview,
  ShareInfo,
} from "@/lib/types";
import { cn } from "@/lib/utils";

type DialogState =
  | { type: "edit-app" }
  | { type: "edit-artifact"; artifact: Artifact }
  | { type: "preview"; artifact: Artifact; preview: RenamePreview }
  | { type: "share"; artifact: Artifact; share?: ShareInfo }
  | { type: "ai"; artifact: Artifact; suggestion?: Record<string, unknown> }
  | { type: "delete"; artifact: Artifact }
  | null;

export function AppDetailPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [groupBy, setGroupBy] = useState<"category" | "platform" | "version">("category");
  const [previewing, setPreviewing] = useState(false);

  const { data: app, isLoading, refetch } = useQuery({
    queryKey: ["app", id],
    queryFn: () => api<AppDetail>(`/apps/${id}`),
  });
  const { data: meta } = useQuery({
    queryKey: ["meta"],
    queryFn: () => api<MetaOptions>("/meta/options"),
    staleTime: Infinity,
  });

  const grouped = useMemo(() => {
    if (!app) return [] as { key: string; items: Artifact[] }[];
    const map = new Map<string, Artifact[]>();
    for (const artifact of app.artifacts) {
      const key =
        groupBy === "category"
          ? CATEGORY_LABELS[artifact.category] || artifact.category
          : groupBy === "platform"
            ? PLATFORM_LABELS[artifact.platform || ""] || "未标注平台"
            : artifact.version_label || "未知版本";
      map.set(key, [...(map.get(key) || []), artifact]);
    }
    return [...map.entries()].map(([key, items]) => ({ key, items }));
  }, [app, groupBy]);

  if (isLoading) return <LoadingScreen />;
  if (!app) {
    return (
      <div className="page-container">
        <EmptyState
          title="应用不存在或不可见"
          action={<Button onClick={() => navigate("/")}>返回资源库</Button>}
        />
      </div>
    );
  }

  const canEdit = user?.role === "admin" || Boolean(user?.permissions?.edit);
  const canRename = user?.role === "admin" || Boolean(user?.permissions?.rename);
  const canOrganize = user?.role === "admin" || Boolean(user?.permissions?.organize);
  const canDelete = user?.role === "admin" || Boolean(user?.permissions?.delete);

  async function refreshSoon() {
    setTimeout(() => void refetch(), 900);
  }

  async function runJob(artifact: Artifact, action: "rename" | "organize") {
    try {
      const result = await post<{ message: string }>(`/artifacts/${artifact.id}/${action}`);
      toast.success(result.message);
      refreshSoon();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "操作失败");
    }
  }

  async function openPreview(artifact: Artifact) {
    setPreviewing(true);
    try {
      const preview = await post<RenamePreview>(`/artifacts/${artifact.id}/rename-preview`);
      setDialog({ type: "preview", artifact, preview });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "无法生成预览");
    } finally {
      setPreviewing(false);
    }
  }

  async function openAi(artifact: Artifact) {
    setDialog({ type: "ai", artifact });
    try {
      const result = await post<{ suggestion: Record<string, unknown> }>(
        `/artifacts/${artifact.id}/ai-recognize`,
        { apply: false, use_icon: true }
      );
      setDialog({ type: "ai", artifact, suggestion: result.suggestion });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "AI 识别失败");
      setDialog(null);
    }
  }

  return (
    <div className="page-container grid gap-4">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Button variant="ghost" size="sm" onClick={() => navigate("/")}>
          <ArrowLeft className="h-3.5 w-3.5" /> 资源库
        </Button>
        <span>/</span>
        <span className="truncate text-foreground">{app.name}</span>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-start gap-4 p-4">
          <AppIcon src={app.icon_url} name={app.name} className="h-16 w-16 rounded-xl" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold">{app.name}</h1>
              {app.latest_version ? <Badge variant="secondary">v{app.latest_version}</Badge> : null}
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              {app.developer || "未知开发商"}
              {app.category ? ` · ${app.category}` : ""}
              {` · 加入于 ${formatDate(app.created_at)}`}
            </div>
            {app.description ? (
              <p className="mt-2 max-w-3xl whitespace-pre-line text-xs leading-5 text-muted-foreground">
                {app.description}
              </p>
            ) : null}
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {app.tags.map((tag) => (
                <Badge key={tag.id} variant="muted">{tag.name}</Badge>
              ))}
              <Badge variant="outline">{app.artifacts.length} 个产物</Badge>
              <Badge variant="outline">{app.versions.length} 个版本</Badge>
            </div>
          </div>
          {canEdit ? (
            <Button variant="outline" size="sm" onClick={() => setDialog({ type: "edit-app" })}>
              <Pencil className="h-3.5 w-3.5" /> 编辑应用
            </Button>
          ) : null}
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <div className="text-sm font-medium">产物</div>
        <div className="ml-auto flex items-center gap-1">
          <span className="text-[11px] text-muted-foreground">分组</span>
          {([
            ["category", "类别"],
            ["platform", "平台"],
            ["version", "版本"],
          ] as const).map(([value, label]) => (
            <Button
              key={value}
              variant={groupBy === value ? "secondary" : "ghost"}
              size="xs"
              onClick={() => setGroupBy(value)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>

      {app.artifacts.length === 0 ? (
        <EmptyState title="暂无产物" description="将文件放入 inbox 或来源目录后扫描。" />
      ) : (
        <div className="grid gap-3">
          {grouped.map((group) => (
            <Card key={group.key}>
              <CardHeader className="flex-row items-center justify-between py-3">
                <CardTitle>{group.key}</CardTitle>
                <span className="text-[11px] text-muted-foreground">{group.items.length} 项</span>
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="table-dense w-full min-w-[900px]">
                    <thead>
                      <tr>
                        <th className="w-[28%]">文件</th>
                        <th>版本</th>
                        <th>平台 / 架构</th>
                        <th>来源 / 备注</th>
                        <th className="text-right">大小</th>
                        <th>状态</th>
                        <th className="w-10" />
                      </tr>
                    </thead>
                    <tbody>
                      {group.items.map((artifact) => (
                        <tr key={artifact.id} className={artifact.naming_dirty ? "stale-row" : ""}>
                          <td>
                            <div className="max-w-[360px]">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate font-medium">
                                  {artifact.display_name || artifact.app_id}
                                </span>
                              </div>
                              <div className="truncate font-mono text-[10px] text-muted-foreground" title={artifact.file?.path}>
                                {artifact.file?.path || artifact.source_url || "—"}
                              </div>
                              {artifact.item_name ? (
                                <div className="mt-0.5 text-[11px] text-muted-foreground">
                                  项目：{artifact.item_name}
                                </div>
                              ) : null}
                            </div>
                          </td>
                          <td className="whitespace-nowrap font-mono text-xs">
                            {artifact.version_label || "—"}
                          </td>
                          <td className="whitespace-nowrap text-xs">
                            {artifact.platform ? PLATFORM_LABELS[artifact.platform] || artifact.platform : "—"}
                            {artifact.arch ? ` / ${artifact.arch}` : ""}
                          </td>
                          <td>
                            <div className="max-w-[220px] truncate text-xs">
                              {[artifact.credit, artifact.origin, artifact.variant]
                                .filter(Boolean)
                                .join(" · ") || "—"}
                            </div>
                            {artifact.note ? (
                              <div className="truncate text-[10px] text-muted-foreground">{artifact.note}</div>
                            ) : null}
                          </td>
                          <td className="text-right font-mono text-xs">
                            {formatBytes(artifact.file?.size ?? 0)}
                          </td>
                          <td>
                            <div className="flex flex-col items-start gap-1">
                              <StatusBadge status={artifact.status} confidence={artifact.confidence} />
                              {artifact.naming_dirty ? <Badge variant="outline">建议重命名</Badge> : null}
                              {!artifact.status.startsWith("missing") && artifact.confidence > 0 ? (
                                <span className="text-[10px] text-muted-foreground">
                                  识别 {percent(artifact.confidence)} · {artifact.recognized_by}
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon-sm">
                                  <MoreHorizontal className="h-4 w-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-48">
                                <DropdownMenuLabel>{artifact.category_label}</DropdownMenuLabel>
                                {artifact.download_url ? (
                                  <DropdownMenuItem asChild>
                                    <a href={artifact.download_url}>
                                      <Download className="h-4 w-4" /> 下载
                                    </a>
                                  </DropdownMenuItem>
                                ) : null}
                                {canEdit ? (
                                  <DropdownMenuItem onClick={() => setDialog({ type: "edit-artifact", artifact })}>
                                    <Pencil className="h-4 w-4" /> 编辑元数据
                                  </DropdownMenuItem>
                                ) : null}
                                {canRename || canOrganize ? (
                                  <DropdownMenuItem onClick={() => void openPreview(artifact)}>
                                    <Wand2 className="h-4 w-4" /> 重命名 / 整理…
                                  </DropdownMenuItem>
                                ) : null}
                                {canEdit ? (
                                  <DropdownMenuItem onClick={() => void openAi(artifact)}>
                                    <Sparkles className="h-4 w-4" /> AI 识别
                                  </DropdownMenuItem>
                                ) : null}
                                {artifact.download_url ? (
                                  <DropdownMenuItem
                                    onClick={() => setDialog({ type: "share", artifact })}
                                  >
                                    <Share2 className="h-4 w-4" /> 创建分享
                                  </DropdownMenuItem>
                                ) : null}
                                {canDelete ? (
                                  <>
                                    <DropdownMenuSeparator className="my-1 h-px bg-border" />
                                    <DropdownMenuItem
                                      className="text-destructive focus:text-destructive"
                                      onClick={() => setDialog({ type: "delete", artifact })}
                                    >
                                      <Trash2 className="h-4 w-4" /> 移入回收站
                                    </DropdownMenuItem>
                                  </>
                                ) : null}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {dialog?.type === "edit-app" ? (
        <EditAppDialog
          app={app}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            void refetch();
          }}
        />
      ) : null}

      {dialog?.type === "edit-artifact" ? (
        <EditArtifactDialog
          artifact={dialog.artifact}
          meta={meta}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            void refetch();
          }}
        />
      ) : null}

      {dialog?.type === "preview" ? (
        <PreviewDialog
          preview={dialog.preview}
          busy={previewing}
          canRename={canRename}
          canOrganize={canOrganize}
          onClose={() => setDialog(null)}
          onRun={async (action) => {
            await runJob(dialog.artifact, action);
            setDialog(null);
          }}
        />
      ) : null}

      {dialog?.type === "share" ? (
        <ShareDialog artifact={dialog.artifact} onClose={() => setDialog(null)} />
      ) : null}

      {dialog?.type === "ai" ? (
        <AiDialog
          artifact={dialog.artifact}
          suggestion={dialog.suggestion}
          onClose={() => setDialog(null)}
          onApplied={() => {
            setDialog(null);
            void refetch();
          }}
        />
      ) : null}

      {dialog?.type === "delete" ? (
        <DeleteDialog
          artifact={dialog.artifact}
          onClose={() => setDialog(null)}
          onDeleted={() => {
            setDialog(null);
            void refetch();
          }}
        />
      ) : null}
    </div>
  );
}

function EditAppDialog({
  app,
  onClose,
  onSaved,
}: {
  app: AppDetail;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(app.name);
  const [developer, setDeveloper] = useState(app.developer || "");
  const [category, setCategory] = useState(app.category || "");
  const [description, setDescription] = useState(app.description || "");
  const [tags, setTags] = useState(app.tags.map((tag) => tag.name).join(", "));
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      await patch(`/apps/${app.id}`, {
        name,
        developer: developer || null,
        category: category || null,
        description: description || null,
        tags: tags.split(",").map((item) => item.trim()).filter(Boolean),
      });
      toast.success("应用信息已保存");
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>编辑应用</DialogTitle>
          <DialogDescription>修改名称或分类后，相关产物将标记为“建议重命名”。</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>名称</Label>
            <Input value={name} onChange={(event) => setName(event.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label>开发商</Label>
              <Input value={developer} onChange={(event) => setDeveloper(event.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label>应用分类</Label>
              <Input
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                placeholder="如：开发工具"
              />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label>标签（逗号分隔）</Label>
            <Input value={tags} onChange={(event) => setTags(event.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label>描述</Label>
            <Textarea value={description} onChange={(event) => setDescription(event.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>取消</Button>
          <Button onClick={save} disabled={busy || !name.trim()}>保存</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditArtifactDialog({
  artifact,
  meta,
  onClose,
  onSaved,
}: {
  artifact: Artifact;
  meta?: MetaOptions;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    category: artifact.category,
    platform: artifact.platform || "",
    arch: artifact.arch || "",
    version_label: artifact.version_label || "",
    item_name: artifact.item_name || "",
    credit: artifact.credit || "",
    origin: artifact.origin || "",
    variant: artifact.variant || "",
    note: artifact.note || "",
  });
  const [busy, setBusy] = useState(false);

  function set(field: keyof typeof form, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  async function save() {
    setBusy(true);
    try {
      await patch(`/artifacts/${artifact.id}`, {
        ...form,
        platform: form.platform || null,
        arch: form.arch || null,
        version_label: form.version_label || null,
        item_name: form.item_name || null,
        credit: form.credit || null,
        origin: form.origin || null,
        variant: form.variant || null,
        note: form.note || null,
      });
      toast.success("元数据已保存");
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>编辑产物元数据</DialogTitle>
          <DialogDescription className="break-all font-mono text-[10px]">
            {artifact.file?.path}
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1.5">
            <Label>类别</Label>
            <select
              className="h-9 rounded-md border bg-background px-2 text-sm"
              value={form.category}
              onChange={(event) => set("category", event.target.value)}
            >
              {(meta?.categories || Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label }))).map(
                (item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                )
              )}
            </select>
          </div>
          <div className="grid gap-1.5">
            <Label>版本</Label>
            <Input value={form.version_label} onChange={(event) => set("version_label", event.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label>平台</Label>
            <select
              className="h-9 rounded-md border bg-background px-2 text-sm"
              value={form.platform}
              onChange={(event) => set("platform", event.target.value)}
            >
              <option value="">未标注</option>
              {(meta?.platforms || Object.entries(PLATFORM_LABELS).map(([value, label]) => ({ value, label }))).map(
                (item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                )
              )}
            </select>
          </div>
          <div className="grid gap-1.5">
            <Label>架构</Label>
            <select
              className="h-9 rounded-md border bg-background px-2 text-sm"
              value={form.arch}
              onChange={(event) => set("arch", event.target.value)}
            >
              <option value="">未标注</option>
              {(meta?.archs || []).map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </div>
          <div className="grid gap-1.5">
            <Label>项目名（插件/皮肤）</Label>
            <Input value={form.item_name} onChange={(event) => set("item_name", event.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label>破解者 / 来源</Label>
            <Input value={form.credit} onChange={(event) => set("credit", event.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label>发布渠道</Label>
            <Input value={form.origin} onChange={(event) => set("origin", event.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label>变体</Label>
            <Input value={form.variant} onChange={(event) => set("variant", event.target.value)} />
          </div>
          <div className="col-span-2 grid gap-1.5">
            <Label>备注</Label>
            <Textarea value={form.note} onChange={(event) => set("note", event.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>取消</Button>
          <Button onClick={save} disabled={busy}>保存</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PreviewDialog({
  preview,
  canRename,
  canOrganize,
  onClose,
  onRun,
}: {
  preview: RenamePreview;
  busy: boolean;
  canRename: boolean;
  canOrganize: boolean;
  onClose: () => void;
  onRun: (action: "rename" | "organize") => Promise<void>;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>重命名 / 整理预览</DialogTitle>
          <DialogDescription>按当前模板计算，执行后可在任务中心查看结果。</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 text-xs">
          <div className="grid gap-1 rounded-md border bg-muted/40 p-3">
            <span className="text-muted-foreground">当前文件名</span>
            <span className="break-all font-mono">{preview.current_name || "—"}</span>
          </div>
          <div className="grid gap-1 rounded-md border bg-muted/40 p-3">
            <span className="text-muted-foreground">新文件名</span>
            <span className="break-all font-mono">{preview.filename}</span>
          </div>
          <div className="grid gap-1 rounded-md border bg-muted/40 p-3">
            <span className="text-muted-foreground">整理目标</span>
            <span className="break-all font-mono">{preview.target_path || preview.target_dir || "—"}</span>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>取消</Button>
          {canRename ? (
            <Button variant="secondary" onClick={() => void onRun("rename")}>
              <Wand2 className="h-3.5 w-3.5" /> 仅重命名
            </Button>
          ) : null}
          {canOrganize ? (
            <Button onClick={() => void onRun("organize")}>
              <FolderInput className="h-3.5 w-3.5" /> 整理到 Z
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ShareDialog({ artifact, onClose }: { artifact: Artifact; onClose: () => void }) {
  const [days, setDays] = useState("7");
  const [password, setPassword] = useState("");
  const [share, setShare] = useState<ShareInfo | null>(null);
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    try {
      const result = await post<ShareInfo>("/shares", {
        artifact_id: artifact.id,
        password: password || null,
        expires_in_days: days ? Number(days) : null,
        max_downloads: null,
      });
      setShare(result);
      toast.success("分享已创建");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "创建失败");
    } finally {
      setBusy(false);
    }
  }

  const url = share ? `${window.location.origin}${share.url}` : "";

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>创建分享链接</DialogTitle>
          <DialogDescription className="break-all">{artifact.display_name}</DialogDescription>
        </DialogHeader>
        {share ? (
          <div className="grid gap-2">
            <Label>分享地址</Label>
            <div className="flex gap-2">
              <Input readOnly value={url} />
              <Button
                variant="outline"
                onClick={async () => {
                  await navigator.clipboard.writeText(url);
                  toast.success("已复制");
                }}
              >
                复制
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              {share.has_password ? "需要口令访问。" : "无口令。"}
              {share.expires_at ? ` 过期时间：${formatDate(share.expires_at)}` : ""}
            </p>
          </div>
        ) : (
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>有效期（天，留空为长期）</Label>
              <Input value={days} onChange={(event) => setDays(event.target.value)} inputMode="numeric" />
            </div>
            <div className="grid gap-1.5">
              <Label>访问口令（可选）</Label>
              <Input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="留空则无需口令"
              />
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{share ? "关闭" : "取消"}</Button>
          {!share ? (
            <Button onClick={create} disabled={busy}>
              <Share2 className="h-3.5 w-3.5" /> 创建分享
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AiDialog({
  artifact,
  suggestion,
  onClose,
  onApplied,
}: {
  artifact: Artifact;
  suggestion?: Record<string, unknown>;
  onClose: () => void;
  onApplied: () => void;
}) {
  const [busy, setBusy] = useState(false);

  async function apply() {
    setBusy(true);
    try {
      await post(`/artifacts/${artifact.id}/ai-recognize`, { apply: true, use_icon: true });
      toast.success("已应用 AI 建议");
      onApplied();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "应用失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4" /> AI 识别建议
          </DialogTitle>
          <DialogDescription>AI 结果仅作为建议，应用后会标记为需要重新命名。</DialogDescription>
        </DialogHeader>
        {suggestion ? (
          <pre className="max-h-72 overflow-auto rounded-md border bg-muted/40 p-3 text-[11px] leading-5">
            {JSON.stringify(suggestion, null, 2)}
          </pre>
        ) : (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Sparkles className="h-4 w-4 animate-pulse" /> 正在请求模型…
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>关闭</Button>
          {suggestion ? (
            <Button onClick={apply} disabled={busy}>应用建议</Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({
  artifact,
  onClose,
  onDeleted,
}: {
  artifact: Artifact;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [busy, setBusy] = useState(false);
  async function remove() {
    setBusy(true);
    try {
      await del(`/artifacts/${artifact.id}`);
      toast.success("已移入回收站");
      onDeleted();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "删除失败");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>移入回收站？</DialogTitle>
          <DialogDescription className="break-all">
            {artifact.display_name} 将被移动到 .appmanager/trash，可在回收站中恢复。
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>取消</Button>
          <Button variant="destructive" onClick={remove} disabled={busy}>
            <Trash2 className="h-3.5 w-3.5" /> 移入回收站
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
