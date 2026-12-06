import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  FolderSearch,
  LayoutGrid,
  List,
  Package,
  RefreshCw,
  Search,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Segmented } from "@/components/ui/segmented";
import { UploadDialog } from "@/components/upload-dialog";
import { AppIcon, EmptyState, LoadingScreen } from "@/components/common";
import { useAuth } from "@/components/auth";
import { api, post } from "@/lib/api";
import { CATEGORY_BADGE, PLATFORM_BADGE } from "@/lib/badge-colors";
import { CATEGORY_LABELS, PLATFORM_LABELS, formatBytes, formatRelative } from "@/lib/format";
import { useIconGradient } from "@/lib/icon-color";
import type { AppFacets, AppListItem, Page } from "@/lib/types";
import { cn } from "@/lib/utils";

const PLATFORM_OPTIONS = [
  { value: "", label: "全部平台" },
  ...Object.entries(PLATFORM_LABELS).map(([value, label]) => ({ value, label })),
];

const STATUS_OPTIONS = [
  { value: "", label: "全部状态" },
  { value: "low_confidence", label: "待确认" },
  { value: "missing", label: "文件缺失" },
];

const SORT_OPTIONS = [
  { value: "name", label: "按名称" },
  { value: "updated", label: "按更新时间" },
  { value: "created", label: "按加入时间" },
];

export function LibraryPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const q = searchParams.get("q") || "";
  const appCategory = searchParams.get("app_category") || "";
  const platform = searchParams.get("platform") || "";
  const status = searchParams.get("status") || "";
  const sort = searchParams.get("sort") || "name";
  const view = searchParams.get("view") === "list" ? "list" : "grid";
  const page = Number(searchParams.get("page") || "1") || 1;
  const [search, setSearch] = useState(q);
  const [uploadOpen, setUploadOpen] = useState(false);
  const queryClient = useQueryClient();

  useEffect(() => setSearch(q), [q]);

  useEffect(() => {
    if (search === q) return;
    const timer = setTimeout(() => update({ q: search.trim() || null, page: null }), 320);
    return () => clearTimeout(timer);
  }, [search, q]);

  function update(values: Record<string, string | null>) {
    const next = new URLSearchParams(searchParams);
    Object.entries(values).forEach(([key, value]) => {
      if (value === null || value === "") next.delete(key);
      else next.set(key, value);
    });
    setSearchParams(next, { replace: true });
  }

  const query = new URLSearchParams({ page: String(page), page_size: "48", sort });
  if (q) query.set("q", q);
  if (appCategory) query.set("app_category", appCategory);
  if (platform) query.set("platform", platform);
  if (status) query.set("status_filter", status);

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["apps", query.toString()],
    queryFn: () => api<Page<AppListItem>>(`/apps?${query.toString()}`),
  });
  const { data: facets } = useQuery({
    queryKey: ["app-facets"],
    queryFn: () => api<AppFacets>("/apps/facets"),
    staleTime: 30_000,
  });

  const canScan = user?.role === "admin" || user?.permissions?.manage_settings;
  const canUpload = user?.role === "admin" || user?.permissions?.upload;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;

  async function scan() {
    try {
      const result = await post<{ message: string }>("/scan", { target: "inbox" });
      toast.success(result.message);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "扫描失败");
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1720px] px-3 py-4 sm:px-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">应用库</h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {facets?.total ?? data?.total ?? 0} 款软件
            {appCategory ? " · 已按分类筛选" : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={cn("h-3.5 w-3.5", isFetching && "animate-spin")} />
            刷新
          </Button>
          {canUpload ? (
            <Button size="sm" onClick={() => setUploadOpen(true)}>
              <Upload className="h-3.5 w-3.5" />
              上传软件
            </Button>
          ) : null}
          {canScan ? (
            <Button size="sm" onClick={scan}>
              <FolderSearch className="h-3.5 w-3.5" />
              扫描收件箱
            </Button>
          ) : null}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="搜索软件名称、开发商…"
            className="h-9 rounded-full pl-8"
          />
        </div>
        <Segmented
          options={PLATFORM_OPTIONS}
          value={platform}
          onChange={(value) => update({ platform: value, page: null })}
          ariaLabel="平台筛选"
        />
        <Segmented
          options={STATUS_OPTIONS}
          value={status}
          onChange={(value) => update({ status: value, page: null })}
          ariaLabel="状态筛选"
        />
        <Segmented
          options={SORT_OPTIONS}
          value={sort}
          onChange={(value) => update({ sort: value, page: null })}
          ariaLabel="排序方式"
        />
        <div className="ml-auto flex items-center rounded-full border p-0.5">
          <Button
            variant={view === "grid" ? "secondary" : "ghost"}
            size="icon-sm"
            title="卡片视图"
            className="rounded-full"
            onClick={() => update({ view: "grid" })}
          >
            <LayoutGrid className="h-4 w-4" />
          </Button>
          <Button
            variant={view === "list" ? "secondary" : "ghost"}
            size="icon-sm"
            title="列表视图"
            className="rounded-full"
            onClick={() => update({ view: "list" })}
          >
            <List className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[176px_minmax(0,1fr)]">
        <aside className="lg:sticky lg:top-20">
          <div className="mb-2 hidden px-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground lg:block">
            软件分类
          </div>
          <div className="flex flex-wrap gap-1 pb-1 lg:block lg:space-y-0.5">
            <CategoryButton
              active={!appCategory}
              label="全部应用"
              count={facets?.total}
              onClick={() => update({ app_category: null, page: null })}
            />
            {facets?.categories.map((item) => (
              <CategoryButton
                key={item.value}
                active={appCategory === item.value}
                label={item.label}
                count={item.count}
                onClick={() => update({ app_category: item.value, page: null })}
              />
            ))}
          </div>
        </aside>

        <div className="min-w-0">
          {isLoading ? (
            <LoadingScreen />
          ) : !data || data.items.length === 0 ? (
            <Card>
              <CardContent className="p-6">
                <EmptyState
                  icon={<Package className="h-8 w-8" />}
                  title={q ? "没有匹配的软件" : "这个分类还没有软件"}
                  description={
                    q
                      ? "尝试调整关键词或筛选条件。"
                      : "把安装包放入映射目录或 inbox，然后点击“扫描收件箱”。"
                  }
                  action={
                    canScan ? (
                      <Button size="sm" onClick={scan}>
                        <FolderSearch className="h-3.5 w-3.5" /> 扫描收件箱
                      </Button>
                    ) : undefined
                  }
                />
              </CardContent>
            </Card>
          ) : view === "grid" ? (
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {data.items.map((app) => (
                <AppCard key={app.id} app={app} />
              ))}
            </div>
          ) : (
            <Card className="overflow-hidden">
              <div className="divide-y">
                {data.items.map((app) => (
                  <AppRow key={app.id} app={app} />
                ))}
              </div>
            </Card>
          )}

          {data && data.total > 0 ? (
            <div className="mt-4 flex items-center justify-between text-xs text-muted-foreground">
              <span>共 {data.total} 个应用</span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="icon-sm"
                  disabled={page <= 1}
                  onClick={() => update({ page: String(page - 1) })}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <span>{page} / {totalPages}</span>
                <Button
                  variant="outline"
                  size="icon-sm"
                  disabled={page >= totalPages}
                  onClick={() => update({ page: String(page + 1) })}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {uploadOpen ? (
        <UploadDialog
          open
          onClose={() => setUploadOpen(false)}
          onUploaded={() => {
            refetch();
            queryClient.invalidateQueries({ queryKey: ["app-facets"] });
          }}
        />
      ) : null}
    </div>
  );
}

function CategoryButton({
  active,
  label,
  count,
  onClick,
}: {
  active: boolean;
  label: string;
  count?: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex shrink-0 items-center gap-2 rounded-full px-3 py-1.5 text-left text-xs transition-colors lg:w-full",
        active
          ? "bg-primary text-primary-foreground shadow-sm"
          : "text-muted-foreground hover:bg-muted hover:text-foreground"
      )}
    >
      <span className="truncate">{label}</span>
      {typeof count === "number" ? (
        <span className={cn("ml-auto text-[10px]", active ? "text-primary-foreground/70" : "text-muted-foreground")}>
          {count}
        </span>
      ) : null}
    </button>
  );
}

function AppCard({ app }: { app: AppListItem }) {
  const gradient = useIconGradient(app.icon_url, app.name);
  return (
    <Link
      to={`/apps/${app.id}`}
      style={{ backgroundImage: gradient.card }}
      className="group flex flex-col rounded-xl border bg-card p-3 transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md"
    >
      <div className="flex items-start gap-2.5">
        <AppIcon
          src={app.icon_url}
          name={app.name}
          className="h-12 w-12 shrink-0 rounded-xl border bg-background"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h3 className="truncate text-[13px] font-semibold transition-colors group-hover:text-primary">
              {app.name}
            </h3>
            {app.low_confidence ? <Badge variant="warning">待确认</Badge> : null}
          </div>
          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
            {app.developer || "未知开发商"}
          </p>
          <div className="mt-1 flex items-center gap-1 text-[10px] text-muted-foreground">
            <span className="font-mono">
              {app.latest_version ? `v${app.latest_version}` : "版本未知"}
            </span>
            <span>·</span>
            <span>{app.artifact_count} 个下载</span>
          </div>
        </div>
      </div>

      <p className="mt-2 line-clamp-2 text-[11px] leading-[1.45] text-muted-foreground">
        {app.description || "暂无简介，点击查看软件详情与下载。"}
      </p>

      <div className="mt-2 flex flex-wrap items-center gap-1">
        {app.platforms.slice(0, 2).map((value) => (
          <Badge key={value} variant={PLATFORM_BADGE[value] || "outline"}>
            {PLATFORM_LABELS[value] || value}
          </Badge>
        ))}
        {app.categories.slice(0, 1).map((value) => (
          <Badge key={value} variant={CATEGORY_BADGE[value] || "secondary"}>
            {CATEGORY_LABELS[value] || value}
          </Badge>
        ))}
        <span className="ml-auto text-[10px] text-muted-foreground">
          {formatBytes(app.total_size)}
        </span>
      </div>

      <div className="mt-2 flex items-center justify-between border-t border-border/60 pt-1.5 text-[10px] text-muted-foreground">
        <span>{formatRelative(app.updated_at)}</span>
        <ChevronRight className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100" />
      </div>
    </Link>
  );
}

function AppRow({ app }: { app: AppListItem }) {
  const gradient = useIconGradient(app.icon_url, app.name);
  return (
    <Link
      to={`/apps/${app.id}`}
      style={{ backgroundImage: gradient.card }}
      className="group flex items-center gap-2.5 px-3 py-2 transition-colors hover:bg-muted/45"
    >
      <AppIcon
        src={app.icon_url}
        name={app.name}
        className="h-9 w-9 shrink-0 rounded-lg border bg-background"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-[13px] font-medium group-hover:text-primary">
            {app.name}
          </span>
          {app.low_confidence ? <Badge variant="warning">待确认</Badge> : null}
          {app.latest_version ? (
            <span className="hidden font-mono text-[10px] text-muted-foreground sm:inline">
              v{app.latest_version}
            </span>
          ) : null}
          <div className="ml-auto hidden shrink-0 items-center gap-1 lg:flex">
            {app.platforms.slice(0, 2).map((value) => (
              <Badge key={value} variant={PLATFORM_BADGE[value] || "outline"}>
                {PLATFORM_LABELS[value] || value}
              </Badge>
            ))}
          </div>
        </div>
        <p className="truncate text-[11px] text-muted-foreground">
          {app.description || app.developer || "暂无简介"}
        </p>
      </div>
      <div className="hidden w-24 shrink-0 text-right text-[10px] text-muted-foreground sm:block">
        <div>{formatBytes(app.total_size)}</div>
        <div>{app.artifact_count} 个下载</div>
      </div>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
    </Link>
  );
}
