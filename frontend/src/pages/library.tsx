import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  FolderSearch,
  HardDrive,
  Package,
  RefreshCw,
  AppWindow,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AppIcon, EmptyState, LoadingScreen } from "@/components/common";
import { useAuth } from "@/components/auth";
import { api, post } from "@/lib/api";
import { CATEGORY_LABELS, PLATFORM_LABELS, formatBytes, formatRelative } from "@/lib/format";
import type { AppListItem, DashboardStats, Page } from "@/lib/types";
import { cn } from "@/lib/utils";

const CATEGORY_OPTIONS = [
  { value: "", label: "全部类别" },
  ...Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label })),
];

const PLATFORM_OPTIONS = [
  { value: "", label: "全部平台" },
  ...Object.entries(PLATFORM_LABELS).map(([value, label]) => ({ value, label })),
];

export function LibraryPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const q = searchParams.get("q") || "";
  const category = searchParams.get("category") || "";
  const platform = searchParams.get("platform") || "";
  const status = searchParams.get("status") || "";
  const sort = searchParams.get("sort") || "name";
  const page = Number(searchParams.get("page") || "1") || 1;
  const [search, setSearch] = useState(q);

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

  const query = new URLSearchParams({ page: String(page), page_size: "50", sort });
  if (q) query.set("q", q);
  if (category) query.set("category", category);
  if (platform) query.set("platform", platform);
  if (status) query.set("status_filter", status);

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["apps", query.toString()],
    queryFn: () => api<Page<AppListItem>>(`/apps?${query.toString()}`),
  });
  const { data: stats } = useQuery({
    queryKey: ["stats"],
    queryFn: () => api<DashboardStats>("/dashboard/stats"),
  });

  const canScan = user?.role === "admin" || user?.permissions?.manage_settings;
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
    <div className="page-container grid gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={<AppWindow className="h-4 w-4" />} label="应用" value={String(stats?.apps ?? 0)} />
        <StatCard icon={<Package className="h-4 w-4" />} label="产物" value={String(stats?.artifacts ?? 0)} />
        <StatCard icon={<HardDrive className="h-4 w-4" />} label="占用空间" value={formatBytes(stats?.total_size ?? 0)} />
        <StatCard
          icon={<TriangleAlert className="h-4 w-4" />}
          label="待处理"
          value={String((stats?.low_confidence ?? 0) + (stats?.missing ?? 0))}
          hint={`${stats?.low_confidence ?? 0} 待确认 · ${stats?.missing ?? 0} 缺失`}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="在当前库中搜索…"
          className="h-8 w-full sm:w-64"
        />
        <select
          value={category}
          onChange={(event) => update({ category: event.target.value, page: null })}
          className="h-8 rounded-md border bg-background px-2 text-xs"
        >
          {CATEGORY_OPTIONS.map((item) => (
            <option key={item.value} value={item.value}>{item.label}</option>
          ))}
        </select>
        <select
          value={platform}
          onChange={(event) => update({ platform: event.target.value, page: null })}
          className="h-8 rounded-md border bg-background px-2 text-xs"
        >
          {PLATFORM_OPTIONS.map((item) => (
            <option key={item.value} value={item.value}>{item.label}</option>
          ))}
        </select>
        <select
          value={status}
          onChange={(event) => update({ status: event.target.value, page: null })}
          className="h-8 rounded-md border bg-background px-2 text-xs"
        >
          <option value="">全部状态</option>
          <option value="low_confidence">待确认</option>
          <option value="missing">文件缺失</option>
        </select>
        <select
          value={sort}
          onChange={(event) => update({ sort: event.target.value, page: null })}
          className="h-8 rounded-md border bg-background px-2 text-xs"
        >
          <option value="name">按名称</option>
          <option value="updated">按更新时间</option>
          <option value="created">按加入时间</option>
        </select>
        <div className="ml-auto flex items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
                <RefreshCw className={cn("h-3.5 w-3.5", isFetching && "animate-spin")} />
                刷新
              </Button>
            </TooltipTrigger>
            <TooltipContent>重新加载当前列表</TooltipContent>
          </Tooltip>
          {canScan ? (
            <Button size="sm" onClick={scan}>
              <FolderSearch className="h-3.5 w-3.5" />
              扫描收件箱
            </Button>
          ) : null}
        </div>
      </div>

      <Card>
        {isLoading ? (
          <LoadingScreen />
        ) : !data || data.items.length === 0 ? (
          <CardContent className="p-4">
            <EmptyState
              icon={<Package className="h-8 w-8" />}
              title={q ? "没有匹配的应用" : "资源库还是空的"}
              description={
                q
                  ? "尝试调整关键词或筛选条件。"
                  : "把安装包放入映射目录或 inbox，然后点击“扫描收件箱”。也可以在设置中配置来源目录并立即扫描。"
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
        ) : (
          <div className="overflow-x-auto">
            <table className="table-dense w-full min-w-[860px]">
              <thead>
                <tr>
                  <th className="w-[38%]">应用</th>
                  <th>版本</th>
                  <th>类别</th>
                  <th>平台</th>
                  <th className="text-right">大小</th>
                  <th>更新</th>
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {data.items.map((app) => (
                  <tr
                    key={app.id}
                    className="cursor-pointer"
                    onClick={() => navigate(`/apps/${app.id}`)}
                  >
                    <td>
                      <div className="flex items-center gap-3">
                        <AppIcon src={app.icon_url} name={app.name} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate font-medium">{app.name}</span>
                            {app.low_confidence ? <Badge variant="warning">待确认</Badge> : null}
                          </div>
                          <div className="truncate text-[11px] text-muted-foreground">
                            {app.developer || "未知开发商"}
                            {app.artifact_count > 1 ? ` · ${app.artifact_count} 个产物` : ""}
                          </div>
                          {app.tags.length ? (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {app.tags.slice(0, 4).map((tag) => (
                                <Badge key={tag} variant="muted">{tag}</Badge>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap font-mono text-xs">{app.latest_version || "—"}</td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {app.categories.slice(0, 3).map((item) => (
                          <Badge key={item} variant="secondary">{CATEGORY_LABELS[item] || item}</Badge>
                        ))}
                      </div>
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {app.platforms.length ? (
                          app.platforms.slice(0, 2).map((item) => (
                            <Badge key={item} variant="outline">{PLATFORM_LABELS[item] || item}</Badge>
                          ))
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </div>
                    </td>
                    <td className="text-right font-mono text-xs">{formatBytes(app.total_size)}</td>
                    <td className="whitespace-nowrap text-xs text-muted-foreground">
                      {formatRelative(app.updated_at)}
                    </td>
                    <td>
                      <ChevronRight className="h-4 w-4 text-muted-foreground" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > 0 ? (
          <div className="flex items-center justify-between border-t px-3 py-2 text-xs text-muted-foreground">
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
      </Card>
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  hint,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <Card>
      <CardContent className="flex items-center gap-3 p-3.5">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          {icon}
        </div>
        <div className="min-w-0">
          <div className="truncate text-[11px] text-muted-foreground">{label}</div>
          <div className="text-lg font-semibold leading-6">{value}</div>
          {hint ? <div className="truncate text-[10px] text-muted-foreground">{hint}</div> : null}
        </div>
      </CardContent>
    </Card>
  );
}
