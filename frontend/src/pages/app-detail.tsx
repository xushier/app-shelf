import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Download,
  ExternalLink,
  FolderInput,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  ScanSearch,
  Share2,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Combobox } from "@/components/ui/combobox";
import { Label } from "@/components/ui/label";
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
import { EmptyState, LoadingScreen } from "@/components/common";
import { AppShowcase } from "@/components/app-showcase";
import { useAuth } from "@/components/auth";
import { api, del, patch, post } from "@/lib/api";
import { CATEGORY_LABELS, PLATFORM_LABELS, formatDate } from "@/lib/format";
import type {
  AppDetail,
  AppFacets,
  AppShareInfo,
  Artifact,
  MetaOptions,
  RenamePreview,
  ShareInfo,
} from "@/lib/types";

type DialogState =
  | { type: "edit-app" }
  | { type: "edit-artifact"; artifact: Artifact }
  | { type: "preview"; artifact: Artifact; preview: RenamePreview }
  | { type: "share"; artifact: Artifact; share?: ShareInfo }
  | { type: "share-page" }
  | { type: "ai"; artifact: Artifact; suggestion?: Record<string, unknown> }
  | { type: "delete"; artifact: Artifact }
  | { type: "reparse-app" }
  | { type: "delete-app" }
  | null;

export function AppDetailPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<DialogState>(null);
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
  const { data: facets } = useQuery({
    queryKey: ["app-facets"],
    queryFn: () => api<AppFacets>("/apps/facets"),
    staleTime: 30_000,
  });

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

  async function reparseArtifact(artifact: Artifact) {
    try {
      const result = await post<{ message: string }>(`/artifacts/${artifact.id}/reparse`);
      toast.success(result.message);
      refreshSoon();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "重新识别失败");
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

  function renderArtifactMenu(artifact: Artifact) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon-sm">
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
          {artifact.source_url ? (
            <DropdownMenuItem asChild>
              <a href={artifact.source_url} target="_blank" rel="noreferrer">
                <ExternalLink className="h-4 w-4" /> 打开链接
              </a>
            </DropdownMenuItem>
          ) : null}
          {canEdit ? (
            <DropdownMenuItem onClick={() => setDialog({ type: "edit-artifact", artifact })}>
              <Pencil className="h-4 w-4" /> 编辑元数据
            </DropdownMenuItem>
          ) : null}
          {artifact.download_url ? (
            <DropdownMenuItem onClick={() => setDialog({ type: "share", artifact })}>
              <Share2 className="h-4 w-4" /> 创建分享
            </DropdownMenuItem>
          ) : null}
          {canRename || canOrganize ? (
            <DropdownMenuItem onClick={() => void openPreview(artifact)}>
              <Wand2 className="h-4 w-4" /> 重命名 / 整理…
            </DropdownMenuItem>
          ) : null}
          {canEdit ? (
            <DropdownMenuItem onClick={() => void reparseArtifact(artifact)}>
              <RefreshCw className="h-4 w-4" /> 重新检测文件信息
            </DropdownMenuItem>
          ) : null}
          {canEdit ? (
            <DropdownMenuItem onClick={() => void openAi(artifact)}>
              <Sparkles className="h-4 w-4" /> AI 识别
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
    );
  }

  return (
    <div>
      <AppShowcase
        app={app}
        backHref="/"
        onEditApp={canEdit ? () => setDialog({ type: "edit-app" }) : undefined}
        onSharePage={() => setDialog({ type: "share-page" })}
        onReparseApp={canEdit ? () => setDialog({ type: "reparse-app" }) : undefined}
        onDeleteApp={canDelete ? () => setDialog({ type: "delete-app" }) : undefined}
        renderArtifactMenu={renderArtifactMenu}
      />

      {dialog?.type === "edit-app" ? (
        <EditAppDialog
          app={app}
          facets={facets}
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

      {dialog?.type === "share-page" ? (
        <SharePageDialog app={app} onClose={() => setDialog(null)} />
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

      {dialog?.type === "reparse-app" ? (
        <ReparseAppDialog
          app={app}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            void refetch();
          }}
        />
      ) : null}

      {dialog?.type === "delete-app" ? (
        <DeleteAppDialog
          app={app}
          onClose={() => setDialog(null)}
          onDeleted={async () => {
            await queryClient.invalidateQueries({ queryKey: ["apps"] });
            await queryClient.invalidateQueries({ queryKey: ["facets"] });
            navigate("/", { replace: true });
          }}
        />
      ) : null}
    </div>
  );
}

function EditAppDialog({
  app,
  facets,
  onClose,
  onSaved,
}: {
  app: AppDetail;
  facets?: AppFacets;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(app.name);
  const [developer, setDeveloper] = useState(app.developer || "");
  const [category, setCategory] = useState(app.category || "");
  const developerOptions = useMemo(() => {
    const values = new Set(facets?.developers ?? []);
    if (developer) values.add(developer);
    return Array.from(values).map((value) => ({ value, label: value }));
  }, [facets, developer]);
  const categoryOptions = useMemo(() => {
    const values = new Set(
      (facets?.categories ?? [])
        .map((item) => item.label)
        .filter((label) => label && label !== "未分类")
    );
    if (category) values.add(category);
    return Array.from(values).map((value) => ({ value, label: value }));
  }, [facets, category]);
  const [description, setDescription] = useState(app.description || "");
  const [installGuide, setInstallGuide] = useState(app.install_guide || "");
  const [screenshots, setScreenshots] = useState(app.screenshots.join("\n"));
  const [uploadingShots, setUploadingShots] = useState(false);
  const [tags, setTags] = useState(app.tags.map((tag) => tag.name).join(", "));
  const [busy, setBusy] = useState(false);
  const screenshotItems = screenshots
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);

  async function uploadScreenshots(input: HTMLInputElement) {
    const files = Array.from(input.files || []);
    input.value = "";
    if (files.length === 0) return;
    setUploadingShots(true);
    try {
      const urls: string[] = [];
      for (const file of files) {
        const form = new FormData();
        form.append("file", file);
        const result = await api<{ url: string }>(`/apps/${app.id}/screenshots`, {
          method: "POST",
          body: form,
        });
        urls.push(result.url);
      }
      setScreenshots((previous) =>
        [...previous.split(/\r?\n/).map((item) => item.trim()).filter(Boolean), ...urls].join("\n")
      );
      toast.success(`已上传 ${urls.length} 张截图`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "截图上传失败");
    } finally {
      setUploadingShots(false);
    }
  }

  function removeScreenshot(target: string) {
    setScreenshots((previous) =>
      previous
        .split(/\r?\n/)
        .map((item) => item.trim())
        .filter((item) => item && item !== target)
        .join("\n")
    );
  }

  async function save() {
    setBusy(true);
    try {
      await patch(`/apps/${app.id}`, {
        name,
        developer: developer || null,
        category: category || null,
        description: description || null,
        install_guide: installGuide || null,
        screenshots: screenshots
          .split(/\r?\n/)
          .map((item) => item.trim())
          .filter(Boolean),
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
      <DialogContent className="grid max-h-[85vh] grid-rows-[auto_minmax(0,1fr)_auto] !gap-0 !p-0">
        <DialogHeader className="shrink-0 border-b px-6 py-4 pr-12">
          <DialogTitle>编辑应用</DialogTitle>
          <DialogDescription>修改名称或分类后，相关产物将标记为“建议重命名”。</DialogDescription>
        </DialogHeader>
        <div className="grid min-h-0 gap-3 overflow-y-auto px-6 py-4">
          <div className="grid gap-1.5">
            <Label>名称</Label>
            <Input value={name} onChange={(event) => setName(event.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label>开发商</Label>
              <Combobox
                options={developerOptions}
                value={developer}
                onChange={setDeveloper}
                placeholder="选择或输入开发商"
                allowCustom
                customHint="使用开发商"
                ariaLabel="开发商"
              />
            </div>
            <div className="grid gap-1.5">
              <Label>应用分类</Label>
              <Combobox
                options={categoryOptions}
                value={category}
                onChange={setCategory}
                placeholder="选择或输入分类"
                allowCustom
                customHint="使用分类"
                ariaLabel="应用分类"
              />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label>标签（逗号分隔）</Label>
            <Input value={tags} onChange={(event) => setTags(event.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label>简介</Label>
            <Textarea
              rows={4}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="向用户介绍这款软件的功能和特点"
            />
          </div>
          <div className="grid gap-2">
            <div className="flex items-center justify-between">
              <Label>截图</Label>
              <Button type="button" variant="outline" size="sm" asChild>
                <label htmlFor="app-screenshot-input" className="cursor-pointer">
                  {uploadingShots ? "上传中…" : "上传截图"}
                </label>
              </Button>
              <input
                id="app-screenshot-input"
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(event) => void uploadScreenshots(event.currentTarget)}
              />
            </div>
            {screenshotItems.length > 0 ? (
              <div className="grid grid-cols-3 gap-2">
                {screenshotItems.map((src, index) => (
                  <div key={`${src}-${index}`} className="group relative overflow-hidden rounded-md border bg-muted">
                    <img
                      src={src}
                      alt={`截图 ${index + 1}`}
                      className="aspect-video w-full object-cover"
                    />
                    <button
                      type="button"
                      title="移除截图"
                      onClick={() => removeScreenshot(src)}
                      className="absolute right-1 top-1 rounded bg-black/60 p-1 text-white opacity-0 transition-opacity group-hover:opacity-100"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                还没有截图，点击“上传截图”添加，保存后展示在详情页。
              </p>
            )}
            <Textarea
              rows={2}
              value={screenshots}
              onChange={(event) => setScreenshots(event.target.value)}
              placeholder="也可以粘贴图片链接，每行一个"
            />
          </div>
          <div className="grid gap-1.5">
            <Label>安装教程</Label>
            <Textarea
              rows={5}
              value={installGuide}
              onChange={(event) => setInstallGuide(event.target.value)}
              placeholder="1. 下载安装包&#10;2. 双击运行并按提示完成安装"
            />
          </div>
        </div>
        <DialogFooter className="shrink-0 border-t px-6 py-3">
          <Button variant="outline" onClick={onClose}>取消</Button>
          <Button onClick={save} disabled={busy || !name.trim()}>保存</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SharePageDialog({ app, onClose }: { app: AppDetail; onClose: () => void }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    post<AppShareInfo>(`/apps/${app.id}/share`)
      .then((result) => {
        if (active) setUrl(`${window.location.origin}${result.url}`);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : "生成分享链接失败");
      });
    return () => {
      active = false;
    };
  }, [app.id]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("分享链接已复制");
    } catch {
      toast.error("复制失败，请手动复制");
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>分享软件页面</DialogTitle>
          <DialogDescription>
            获得链接的人无需登录即可查看软件介绍、截图、教程和全部下载。
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Label>分享链接</Label>
          <Input readOnly value={url || (error ? error : "正在生成…")} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>关闭</Button>
          {url ? (
            <Button variant="outline" asChild>
              <a href={url} target="_blank" rel="noreferrer">
                <ExternalLink className="h-4 w-4" /> 预览
              </a>
            </Button>
          ) : null}
          <Button onClick={copy} disabled={!url}>复制链接</Button>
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
      <DialogContent className="grid max-h-[85vh] max-w-xl grid-rows-[auto_minmax(0,1fr)_auto] !gap-0 !p-0">
        <DialogHeader className="shrink-0 border-b px-6 py-4 pr-12">
          <DialogTitle>编辑产物元数据</DialogTitle>
          <DialogDescription className="break-all font-mono text-[10px]">
            {artifact.file?.path}
          </DialogDescription>
        </DialogHeader>
        <div className="grid min-h-0 grid-cols-2 gap-3 overflow-y-auto px-6 py-4">
          <div className="grid gap-1.5">
            <Label>类别</Label>
            <Combobox
              options={meta?.categories || Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label }))}
              value={form.category}
              onChange={(value) => set("category", value)}
              ariaLabel="产物类别"
            />
          </div>
          <div className="grid gap-1.5">
            <Label>版本</Label>
            <Input value={form.version_label} onChange={(event) => set("version_label", event.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label>平台</Label>
            <Combobox
              options={[
                { value: "", label: "未标注" },
                ...(meta?.platforms || Object.entries(PLATFORM_LABELS).map(([value, label]) => ({ value, label }))),
              ]}
              value={form.platform}
              onChange={(value) => set("platform", value)}
              ariaLabel="产物平台"
            />
          </div>
          <div className="grid gap-1.5">
            <Label>架构</Label>
            <Combobox
              options={[{ value: "", label: "未标注" }, ...(meta?.archs || []).map((item) => ({ value: item, label: item }))]}
              value={form.arch}
              onChange={(value) => set("arch", value)}
              ariaLabel="产物架构"
            />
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
        <DialogFooter className="shrink-0 border-t px-6 py-3">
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

function ReparseAppDialog({
  app,
  onClose,
  onDone,
}: {
  app: AppDetail;
  onClose: () => void;
  onDone: () => void;
}) {
  const candidates = app.artifacts.filter(
    (item) => item.entry_type === "file" && item.status === "active" && item.file
  );
  const [artifactId, setArtifactId] = useState(String(candidates[0]?.id ?? ""));
  const [busy, setBusy] = useState(false);

  async function run() {
    if (!artifactId) return;
    setBusy(true);
    try {
      const result = await post<{ message: string }>(`/apps/${app.id}/reparse`, {
        artifact_id: Number(artifactId),
      });
      toast.success(result.message);
      onDone();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "重新识别失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ScanSearch className="h-4 w-4" /> 重新识别软件信息
          </DialogTitle>
          <DialogDescription>
            选择一个安装包重新读取名称、版本、平台与图标，识别结果会覆盖对应字段。
          </DialogDescription>
        </DialogHeader>
        {candidates.length > 0 ? (
          <div className="grid gap-2">
            <Label>用于识别的安装包</Label>
            <Combobox
              options={candidates.map((artifact) => ({
                value: String(artifact.id),
                label: artifact.display_name || artifact.file?.path || "未命名安装包",
              }))}
              value={artifactId}
              onChange={setArtifactId}
              ariaLabel="用于识别的安装包"
            />
            <p className="text-[11px] text-muted-foreground">
              即使之后删除全部下载资源，软件名称、图标与介绍仍会保留。
            </p>
          </div>
        ) : (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            暂无可用于识别的安装包文件。请先上传或保留至少一个安装包。
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>取消</Button>
          <Button onClick={run} disabled={busy || !artifactId}>
            {busy ? "识别中…" : "开始识别"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteAppDialog({
  app,
  onClose,
  onDeleted,
}: {
  app: AppDetail;
  onClose: () => void;
  onDeleted: () => Promise<void> | void;
}) {
  const activeArtifacts = app.artifacts.filter((item) => item.status !== "trashed");
  const blocked = activeArtifacts.length > 0;
  const [busy, setBusy] = useState(false);

  async function remove() {
    setBusy(true);
    try {
      const result = await del<{ message: string }>(`/apps/${app.id}`);
      toast.success(result.message);
      await onDeleted();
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
          <DialogTitle>删除「{app.name}」？</DialogTitle>
          <DialogDescription>
            将删除软件页、图标与其他信息，此操作不可撤销。
          </DialogDescription>
        </DialogHeader>
        {blocked ? (
          <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-600 dark:text-amber-400">
            下载区还有 {activeArtifacts.length} 个资源，请先在下载区删除全部资源后再删除软件。
          </p>
        ) : (
          <p className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
            下载区已无资源，软件名称、图标等信息将一并移除。回收站中的相关文件会自动清理。
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>取消</Button>
          <Button variant="destructive" onClick={remove} disabled={busy || blocked}>
            <Trash2 className="h-3.5 w-3.5" /> 确认删除
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
