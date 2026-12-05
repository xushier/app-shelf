import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import type { ReactNode } from "react";

export function LoadingScreen({ label = "加载中…" }: { label?: string }) {
  return (
    <div className="flex h-full min-h-[240px] w-full items-center justify-center gap-2 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" />
      {label}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed bg-card/40 px-6 py-16 text-center">
      {icon ? <div className="text-muted-foreground">{icon}</div> : null}
      <div className="text-sm font-medium">{title}</div>
      {description ? (
        <div className="max-w-md text-xs leading-5 text-muted-foreground">{description}</div>
      ) : null}
      {action}
    </div>
  );
}

export function AppIcon({
  src,
  name,
  className,
}: {
  src?: string | null;
  name: string;
  className?: string;
}) {
  if (src) {
    return (
      <img
        src={src}
        alt={name}
        className={cn("h-10 w-10 shrink-0 rounded-lg border bg-muted object-contain p-1", className)}
        loading="lazy"
      />
    );
  }
  return (
    <div
      className={cn(
        "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-gradient-to-br from-muted to-accent text-sm font-semibold text-muted-foreground",
        className
      )}
    >
      {name.slice(0, 1).toUpperCase()}
    </div>
  );
}

export function StatusBadge({
  status,
  confidence,
}: {
  status: string;
  confidence: number;
}) {
  if (status === "missing") return <Badge variant="warning">文件缺失</Badge>;
  if (status === "trashed") return <Badge variant="muted">回收站</Badge>;
  if (confidence > 0 && confidence < 0.65) return <Badge variant="warning">待确认</Badge>;
  return null;
}
