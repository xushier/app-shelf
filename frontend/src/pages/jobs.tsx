import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ListTodo, Loader2, RefreshCw, Trash2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Segmented } from "@/components/ui/segmented";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState, LoadingScreen } from "@/components/common";
import { useAuth } from "@/components/auth";
import { api, del, post } from "@/lib/api";
import { JOB_STATUS_LABELS, JOB_TYPE_LABELS, formatRelative } from "@/lib/format";
import type { Job, Page } from "@/lib/types";
import { cn } from "@/lib/utils";

const FINISHED = ["success", "failed", "canceled"];

const STATUS_VARIANT: Record<
  string,
  "default" | "secondary" | "success" | "warning" | "destructive" | "muted"
> = {
  pending: "muted",
  running: "default",
  success: "success",
  failed: "destructive",
  canceled: "warning",
};

const STATUS_DOT: Record<string, string> = {
  pending: "bg-muted-foreground/40",
  running: "animate-pulse bg-sky-500",
  success: "bg-emerald-500",
  failed: "bg-red-500",
  canceled: "bg-amber-500",
};

const STATUS_OPTIONS = [
  { value: "", label: "全部" },
  ...Object.entries(JOB_STATUS_LABELS).map(([value, label]) => ({ value, label })),
];

export function JobsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [statusFilter, setStatusFilter] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["jobs", statusFilter],
    queryFn: () =>
      api<Page<Job>>(
        `/jobs?page_size=100${statusFilter ? `&status_filter=${statusFilter}` : ""}`
      ),
    refetchInterval: 3000,
  });

  const items = data?.items || [];

  async function cancel(job: Job) {
    try {
      const result = await post<{ message: string }>(`/jobs/${job.id}/cancel`);
      toast.success(result.message);
      void refetch();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "取消失败");
    }
  }

  async function removeJob(job: Job) {
    try {
      const result = await del<{ message: string }>(`/jobs/${job.id}`);
      toast.success(result.message);
      void refetch();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "删除失败");
    }
  }

  async function clearFinished() {
    setClearing(true);
    try {
      const result = await del<{ message: string }>("/jobs");
      toast.success(result.message);
      setConfirmOpen(false);
      void refetch();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "清理失败");
    } finally {
      setClearing(false);
    }
  }

  return (
    <div className="page-container grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div>
          <h1 className="text-lg font-semibold">任务中心</h1>
          <p className="text-[11px] text-muted-foreground">
            {data?.total ?? 0} 条记录 · 已结束任务会定时自动清理
          </p>
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            <RefreshCw className={cn("h-3.5 w-3.5", isFetching && "animate-spin")} /> 刷新
          </Button>
          {isAdmin ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setConfirmOpen(true)}
            >
              <Trash2 className="h-3.5 w-3.5" /> 清理已完成
            </Button>
          ) : null}
        </div>
      </div>

      <Segmented
        options={STATUS_OPTIONS}
        value={statusFilter}
        onChange={setStatusFilter}
        ariaLabel="任务状态筛选"
        className="w-fit max-w-full"
      />

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="p-4">
            <LoadingScreen />
          </div>
        ) : items.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={<ListTodo className="h-7 w-7" />}
              title="暂无任务"
              description="扫描、解析、重命名与整理任务会显示在这里。"
            />
          </div>
        ) : (
          <div className="divide-y">
            {items.map((job) => (
              <JobRow
                key={job.id}
                job={job}
                canDelete={isAdmin}
                onCancel={() => void cancel(job)}
                onDelete={() => void removeJob(job)}
              />
            ))}
          </div>
        )}
      </Card>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>清理已结束任务？</DialogTitle>
            <DialogDescription>
              将删除成功、失败与已取消的任务记录；等待中和运行中的任务不受影响。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              取消
            </Button>
            <Button variant="destructive" onClick={clearFinished} disabled={clearing}>
              {clearing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
              确认清理
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function JobRow({
  job,
  canDelete,
  onCancel,
  onDelete,
}: {
  job: Job;
  canDelete: boolean;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const finished = FINISHED.includes(job.status);
  return (
    <div className="flex items-start gap-2.5 px-3 py-2 transition-colors hover:bg-muted/30">
      <span className={cn("mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full", STATUS_DOT[job.status] || "bg-muted-foreground/40")} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <span className="text-[13px] font-medium leading-4">
            {JOB_TYPE_LABELS[job.type] || job.type}
          </span>
          <Badge variant={STATUS_VARIANT[job.status] || "muted"}>
            {JOB_STATUS_LABELS[job.status] || job.status}
          </Badge>
          <span className="font-mono text-[10px] text-muted-foreground">#{job.id}</span>
          <span className="truncate font-mono text-[10px] text-muted-foreground">
            {payloadText(job)}
          </span>
          <span className="ml-auto shrink-0 text-[10px] text-muted-foreground sm:hidden">
            {formatRelative(job.created_at)}
          </span>
        </div>

        {job.total > 0 ? (
          <div className="mt-1 flex items-center gap-2">
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-[width]"
                style={{ width: `${Math.min(100, (job.progress / job.total) * 100)}%` }}
              />
            </div>
            <span className="shrink-0 text-[10px] text-muted-foreground">
              {job.progress}/{job.total}
            </span>
          </div>
        ) : null}

        <p
          className={cn(
            "mt-0.5 truncate text-[11px]",
            job.error ? "text-destructive" : "text-muted-foreground"
          )}
          title={job.error || summarize(job)}
        >
          {job.error || summarize(job)}
        </p>
      </div>

      <div className="hidden w-28 shrink-0 text-right text-[10px] leading-4 text-muted-foreground sm:block">
        <div>{formatRelative(job.created_at)}</div>
        <div>
          {jobDuration(job)}
          {job.attempts > 1 ? ` · 第 ${job.attempts} 次` : ""}
        </div>
      </div>

      <div className="flex shrink-0 items-center">
        {job.status === "pending" ? (
          <Button
            variant="ghost"
            size="icon-sm"
            title="取消任务"
            onClick={onCancel}
          >
            <XCircle className="h-4 w-4" />
          </Button>
        ) : canDelete && finished ? (
          <Button
            variant="ghost"
            size="icon-sm"
            title="删除记录"
            className="text-muted-foreground hover:text-destructive"
            onClick={onDelete}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function payloadText(job: Job): string {
  const entries = Object.entries(job.payload || {});
  if (entries.length === 0) return "";
  return entries.map(([key, value]) => `${key}=${String(value)}`).join(" ");
}

function jobDuration(job: Job): string {
  if (job.started_at && job.finished_at) {
    const seconds = Math.max(
      0,
      Math.round(
        (new Date(job.finished_at).getTime() - new Date(job.started_at).getTime()) / 1000
      )
    );
    return `耗时 ${seconds}s`;
  }
  return job.status === "running" ? "运行中" : "—";
}

function summarize(job: Job): string {
  if (!job.result || Object.keys(job.result).length === 0) return "—";
  const result = job.result as Record<string, unknown>;
  if (result.imported !== undefined) {
    return `导入 ${result.imported} · 跳过 ${result.skipped ?? 0} · 失败 ${result.failed ?? 0}`;
  }
  if (result.deleted !== undefined) return `清理 ${result.deleted} 项`;
  if (result.path) return String(result.path);
  if (result.purged !== undefined) return `清理 ${result.purged} 项`;
  return JSON.stringify(result).slice(0, 120);
}
