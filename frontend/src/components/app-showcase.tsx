import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  Copy,
  Download,
  ExternalLink,
  FileArchive,
  Link2,
  MoreHorizontal,
  ScanSearch,
  Share2,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AppIcon } from "@/components/common";
import { CATEGORY_BADGE, PLATFORM_BADGE, SOURCE_BADGE } from "@/lib/badge-colors";
import {
  CATEGORY_LABELS,
  PLATFORM_LABELS,
  formatBytes,
  formatDate,
} from "@/lib/format";
import { useIconGradient } from "@/lib/icon-color";
import type { AppDetail, Artifact } from "@/lib/types";

const CATEGORY_ORDER = [
  "official_installer",
  "official_portable",
  "third_party_portable",
  "cracked",
  "plugin",
  "skin",
  "auxiliary",
  "other",
];

export function AppShowcase({
  app,
  publicMode = false,
  backHref,
  onEditApp,
  onSharePage,
  onReparseApp,
  onDeleteApp,
  renderArtifactMenu,
}: {
  app: AppDetail;
  publicMode?: boolean;
  backHref?: string;
  onEditApp?: () => void;
  onSharePage?: () => void;
  onReparseApp?: () => void;
  onDeleteApp?: () => void;
  renderArtifactMenu?: (artifact: Artifact) => ReactNode;
}) {
  const gradient = useIconGradient(app.icon_url, app.name);
  const platforms = [...new Set(app.artifacts.map((item) => item.platform).filter(Boolean))] as string[];
  const totalSize = app.artifacts.reduce((sum, item) => sum + (item.file?.size || 0), 0);
  const groups = CATEGORY_ORDER.map((category) => ({
    category,
    label: CATEGORY_LABELS[category] || category,
    items: app.artifacts.filter((item) => item.category === category),
  })).filter((group) => group.items.length > 0);
  const otherItems = app.artifacts.filter((item) => !CATEGORY_ORDER.includes(item.category));
  if (otherItems.length > 0) {
    groups.push({ category: "other", label: "其他", items: otherItems });
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("已复制链接");
    } catch {
      toast.error("复制失败，请手动复制");
    }
  }

  return (
    <div className="relative isolate mx-auto grid w-full max-w-[1500px] gap-4 px-3 py-4 sm:px-6">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[560px]"
        style={{ backgroundImage: gradient.page }}
      />
      {backHref ? (
        <Link
          to={backHref}
          className="inline-flex w-fit items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> 返回应用库
        </Link>
      ) : null}

      <section className="relative overflow-hidden rounded-2xl border bg-card shadow-sm">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{ backgroundImage: gradient.hero }}
        />
        <div className="relative grid gap-3 p-4 sm:p-6">
          <div className="flex flex-wrap items-center gap-4">
            <AppIcon
              src={app.icon_url}
              name={app.name}
              className="h-20 w-20 shrink-0 rounded-2xl border border-border/60 bg-background p-1.5 shadow-md sm:h-24 sm:w-24"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-semibold leading-tight sm:text-3xl">{app.name}</h1>
                {app.latest_version ? (
                  <Badge variant="secondary">v{app.latest_version}</Badge>
                ) : null}
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                {app.developer || "未知开发商"}
                {app.category ? ` · ${app.category}` : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {app.artifacts.length > 0 ? (
                <Button asChild>
                  <a href="#downloads">
                    <Download className="h-4 w-4" /> 查看下载
                  </a>
                </Button>
              ) : null}
              {onSharePage ? (
                <Button variant="outline" onClick={onSharePage}>
                  <Share2 className="h-4 w-4" /> 分享页面
                </Button>
              ) : publicMode ? (
                <Button variant="outline" onClick={() => void copy(window.location.href)}>
                  <Copy className="h-4 w-4" /> 复制本页
                </Button>
              ) : null}
              {onEditApp ? (
                <Button variant="outline" onClick={onEditApp}>
                  编辑资料
                </Button>
              ) : null}
              {onReparseApp || onDeleteApp ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="icon" aria-label="更多操作">
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    {onReparseApp ? (
                      <DropdownMenuItem onClick={onReparseApp}>
                        <ScanSearch className="h-4 w-4" /> 重新识别信息
                      </DropdownMenuItem>
                    ) : null}
                    {onDeleteApp ? (
                      <>
                        <DropdownMenuSeparator className="my-1 h-px bg-border" />
                        <DropdownMenuItem
                          onClick={onDeleteApp}
                          className="text-destructive focus:text-destructive"
                        >
                          <Trash2 className="h-4 w-4" /> 删除软件
                        </DropdownMenuItem>
                      </>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {platforms.map((platform) => (
              <Badge key={platform} variant={PLATFORM_BADGE[platform] || "outline"}>
                {PLATFORM_LABELS[platform] || platform}
              </Badge>
            ))}
            {app.category ? (
              <Badge variant={CATEGORY_BADGE[app.category] || "muted"}>
                {CATEGORY_LABELS[app.category] || app.category}
              </Badge>
            ) : null}
            <Badge variant="outline">{app.artifacts.length} 个下载</Badge>
            <Badge variant="outline">{formatBytes(totalSize)}</Badge>
            {app.tags.map((tag) => (
              <Badge key={tag.id} variant="muted">
                {tag.name}
              </Badge>
            ))}
          </div>
        </div>
      </section>

      {app.screenshots.length > 0 ? (
        <section className="grid gap-2.5">
          <h2 className="text-base font-semibold">截图</h2>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {app.screenshots.map((src, index) => (
              <a
                key={`${src}-${index}`}
                href={src}
                target="_blank"
                rel="noreferrer"
                className="group overflow-hidden rounded-lg border bg-muted"
              >
                <img
                  src={src}
                  alt={`${app.name} 截图 ${index + 1}`}
                  loading="lazy"
                  className="aspect-video w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                />
              </a>
            ))}
          </div>
        </section>
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="grid gap-4">
          <section className="rounded-xl border bg-card p-4">
            <h2 className="text-base font-semibold">软件简介</h2>
            <p className="mt-2 whitespace-pre-line text-sm leading-6 text-muted-foreground">
              {app.description || "暂无简介，可在“编辑资料”中补充软件介绍。"}
            </p>
          </section>

          {app.install_guide ? (
            <section className="rounded-xl border bg-card p-4">
              <h2 className="text-base font-semibold">安装教程</h2>
              <p className="mt-2 whitespace-pre-line text-sm leading-6 text-muted-foreground">
                {app.install_guide}
              </p>
            </section>
          ) : null}
        </div>

        <aside className="grid gap-4">
          <section className="rounded-xl border bg-card p-4">
            <h2 className="text-sm font-semibold">软件信息</h2>
            <dl className="mt-3 grid gap-2 text-xs">
              <InfoRow label="当前版本" value={app.latest_version || "—"} />
              <InfoRow
                label="支持平台"
                value={platforms.map((item) => PLATFORM_LABELS[item] || item).join(" / ") || "—"}
              />
              <InfoRow label="分类" value={app.category || "未分类"} />
              <InfoRow label="下载数量" value={`${app.artifacts.length} 个`} />
              <InfoRow label="文件大小" value={formatBytes(totalSize)} />
              <InfoRow label="更新时间" value={formatDate(app.updated_at)} />
            </dl>
          </section>

          {app.tags.length > 0 ? (
            <section className="rounded-xl border bg-card p-4">
              <h2 className="text-sm font-semibold">标签</h2>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {app.tags.map((tag) => (
                  <Badge key={tag.id} variant="secondary">
                    {tag.name}
                  </Badge>
                ))}
              </div>
            </section>
          ) : null}
        </aside>
      </div>

      <section id="downloads" className="scroll-mt-20 rounded-xl border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 p-4 pb-2.5">
          <h2 className="text-base font-semibold">下载</h2>
          <span className="text-xs text-muted-foreground">
            共 {app.artifacts.length} 个下载项
          </span>
        </div>
        {groups.length === 0 ? (
          <p className="px-4 pb-5 text-sm text-muted-foreground">暂无可下载的文件或链接。</p>
        ) : (
          <Tabs
            defaultValue={groups[0].category}
            key={groups.map((group) => group.category).join("-")}
            className="px-4 pb-4"
          >
            <TabsList className="flex h-auto w-full flex-wrap justify-start">
              {groups.map((group) => (
                <TabsTrigger key={group.category} value={group.category} className="gap-1.5">
                  {group.label}
                  <span className="text-[10px] text-muted-foreground">{group.items.length}</span>
                </TabsTrigger>
              ))}
            </TabsList>
            {groups.map((group) => (
              <TabsContent key={group.category} value={group.category} className="grid gap-2">
                {group.items.map((artifact) => (
                  <ArtifactRow
                    key={artifact.id}
                    artifact={artifact}
                    onCopy={copy}
                    menu={renderArtifactMenu?.(artifact)}
                  />
                ))}
              </TabsContent>
            ))}
          </Tabs>
        )}
      </section>

      <p className="pb-4 text-center text-[11px] text-muted-foreground">
        {publicMode ? `由 ${app.name} 的分享页提供` : "App Shelf · 你的私有软件库"}
      </p>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-right">{value}</dd>
    </div>
  );
}

function ArtifactRow({
  artifact,
  onCopy,
  menu,
}: {
  artifact: Artifact;
  onCopy: (text: string) => void;
  menu?: ReactNode;
}) {
  const isLink = artifact.entry_type === "link";
  const title =
    artifact.display_name ||
    artifact.item_name ||
    (isLink ? artifact.source_url : null) ||
    "未命名下载项";
  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-background p-3 sm:flex-row sm:items-center">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        {isLink ? <Link2 className="h-4 w-4" /> : <FileArchive className="h-4 w-4" />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate text-sm font-medium">{title}</span>
          {artifact.version_label ? (
            <Badge variant="secondary">v{artifact.version_label}</Badge>
          ) : null}
          {artifact.source_label ? (
            <Badge variant={SOURCE_BADGE[artifact.source_type] || "muted"}>
              {artifact.source_label}
            </Badge>
          ) : null}
        </div>
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
          {artifact.platform ? (
            <span>{PLATFORM_LABELS[artifact.platform] || artifact.platform}</span>
          ) : null}
          {artifact.arch ? <span>{artifact.arch}</span> : null}
          {artifact.file ? <span>{formatBytes(artifact.file.size)}</span> : null}
          {[artifact.origin, artifact.credit, artifact.variant].filter(Boolean).map((value) => (
            <span key={value}>{value}</span>
          ))}
        </div>
        {artifact.note ? (
          <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">{artifact.note}</p>
        ) : null}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        {!isLink && artifact.download_url ? (
          <Button size="sm" asChild>
            <a href={artifact.download_url}>
              <Download className="h-3.5 w-3.5" /> 下载
            </a>
          </Button>
        ) : null}
        {isLink && artifact.source_url ? (
          <>
            <Button size="sm" asChild>
              <a href={artifact.source_url} target="_blank" rel="noreferrer">
                <ExternalLink className="h-3.5 w-3.5" /> 打开
              </a>
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => onCopy(artifact.source_url || "")}
            >
              <Copy className="h-3.5 w-3.5" /> 复制
            </Button>
          </>
        ) : null}
        {menu}
      </div>
    </div>
  );
}
