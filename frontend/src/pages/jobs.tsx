import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ListTodo, RefreshCw, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState, LoadingScreen } from "@/components/common";
import { api, post } from "@/lib/api";
import { JOB_STATUS_LABELS, JOB_TYPE_LABELS, formatDate, formatRelative } from "@/lib/format";
import type { Job, Page } from "@/lib/types";
import { cn } from "@/lib/utils";

const STATUS_VARIANT: Record<string, "default" | "secondary" | "success" | "warning" | "destructive" | "muted"> = {
  pending: "muted",
  running: "default",
  success: "success",
  failed: "destructive",
  canceled: "warning",
};

export function JobsPage() {
  const [statusFilter, setStatusFilter] = useState("");
  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["jobs", statusFilter],
    queryFn: () =>
      api<Page<Job>>(
        `/jobs?page_size=50${statusFilter ? `&status_filter=${statusFilter}` : ""}`
      ),
    refetchInterval: 3000,
  });

  async function cancel(job: Job) {
    try {
      const result = await post<{ message: string }>(`/jobs/${job.id}/cancel`);
      toast.success(result.message);
      void refetch();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "取消失败");
    }
  }

  return (
    <div className="page-container grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div>
          <h1 className="text-lg font-semibold">任务中心</h1>
          <p className="text-xs text-muted-foreground">扫描、解析、重命名与整理任务</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            className="h-8 rounded-md border bg-background px-2 text-xs"
          >
            <option value="">全部状态</option>
            {Object.entries(JOB_STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            <RefreshCw className={cn("h-3.5 w-3.5", isFetching && "animate-spin")} /> 刷新
          </Button>
        </div>
      </div>

      <Card>
        {isLoading ? (
          <LoadingScreen />
        ) : !data || data.items.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={<ListTodo className="h-8 w-8" />}
              title="暂无任务"
              description="扫描来源、整理产物后，任务会显示在这里。"
            />
          </div>
        ) : (
          <>
            <div className="divide-y md:hidden">
              {data.items.map((job) => {
                const duration = jobDuration(job);
                return (
                  <div key={job.id} className="grid gap-2 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-medium">
                            {JOB_TYPE_LABELS[job.type] || job.type}
                          </span>
                          <Badge variant={STATUS_VARIANT[job.status] || "muted"}>
                            {JOB_STATUS_LABELS[job.status] || job.status}
                          </Badge>
                          {job.attempts > 1 ? (
                            <span className="text-[10px] text-muted-foreground">
                              第 {job.attempts} 次
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">
                          #{job.id} ·{" "}
                          {Object.entries(job.payload || {})
                            .map(([key, value]) => `${key}=${String(value)}`)
                            .join(" ") || "—"}
                        </div>
                      </div>
                      {job.status === "pending" ? (
                        <Button variant="ghost" size="icon-sm" onClick={() => void cancel(job)}>
                          <XCircle className="h-4 w-4" />
                        </Button>
                      ) : null}
                    </div>
                    {job.total > 0 ? (
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${Math.min(100, (job.progress / job.total) * 100)}%` }}
                          />
                        </div>
                        <span className="text-[10px] text-muted-foreground">
                          {job.progress}/{job.total}
                        </span>
                      </div>
                    ) : null}
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                      <span>{formatRelative(job.created_at)}</span>
                      <span>耗时 {duration}</span>
                    </div>
                    <div
                      className={cn(
                        "break-words text-[11px]",
                        job.error ? "text-destructive" : "text-muted-foreground"
                      )}
                    >
                      {job.error || summarize(job)}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="hidden overflow-x-auto md:block">
            <table className="table-dense w-full min-w-[820px]">
              <thead>
                <tr>
                  <th className="w-16">#</th>
                  <th>类型</th>
                  <th>状态</th>
                  <th>进度</th>
                  <th>创建</th>
                  <th>耗时</th>
                  <th>结果 / 错误</th>
                  <th className="w-16" />
                </tr>
              </thead>
              <tbody>
                {data.items.map((job) => {
                  const duration = jobDuration(job);
                  return (
                    <tr key={job.id}>
                      <td className="font-mono text-xs text-muted-foreground">{job.id}</td>
                      <td>
                        <div className="text-sm">{JOB_TYPE_LABELS[job.type] || job.type}</div>
                        <div className="text-[10px] text-muted-foreground">
                          {Object.entries(job.payload || {})
                            .map(([key, value]) => `${key}=${String(value)}`)
                            .join(" ") || "—"}
                        </div>
                      </td>
                      <td>
                        <Badge variant={STATUS_VARIANT[job.status] || "muted"}>
                          {JOB_STATUS_LABELS[job.status] || job.status}
                        </Badge>
                        {job.attempts > 1 ? (
                          <div className="mt-0.5 text-[10px] text-muted-foreground">
                            第 {job.attempts} 次
                          </div>
                        ) : null}
                      </td>
                      <td className="w-28">
                        {job.total > 0 ? (
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                              <div
                                className="h-full rounded-full bg-primary"
                                style={{ width: `${Math.min(100, (job.progress / job.total) * 100)}%` }}
                              />
                            </div>
                            <span className="text-[10px] text-muted-foreground">
                              {job.progress}/{job.total}
                            </span>
                          </div>
                        ) : (
                          <span className="text-[10px] text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap text-xs text-muted-foreground">
                        <div>{formatRelative(job.created_at)}</div>
                        <div className="text-[10px]">{formatDate(job.created_at)}</div>
                      </td>
                      <td className="whitespace-nowrap text-xs">{duration}</td>
                      <td>
                        <div
                          className={cn(
                            "max-w-[320px] truncate text-xs",
                            job.error ? "text-destructive" : "text-muted-foreground"
                          )}
                          title={job.error || JSON.stringify(job.result)}
                        >
                          {job.error || summarize(job)}
                        </div>
                      </td>
                      <td>
                        {job.status === "pending" ? (
                          <Button variant="ghost" size="icon-sm" onClick={() => void cancel(job)}>
                            <XCircle className="h-4 w-4" />
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

function jobDuration(job: Job): string {
  if (job.started_at && job.finished_at) {
    const seconds = Math.max(
      0,
      Math.round(
        (new Date(job.finished_at).getTime() - new Date(job.started_at).getTime()) / 1000
      )
    );
    return `${seconds}s`;
  }
  return job.status === "running" ? "运行中" : "—";
}

function summarize(job: Job): string {
  if (!job.result || Object.keys(job.result).length === 0) return "—";
  const result = job.result as Record<string, unknown>;
  if (result.imported !== undefined) {
    return `导入 ${result.imported} · 跳过 ${result.skipped ?? 0} · 失败 ${result.failed ?? 0}`;
  }
  if (result.path) return String(result.path);
  if (result.purged !== undefined) return `清理 ${result.purged} 项`;
  return JSON.stringify(result).slice(0, 120);
}
