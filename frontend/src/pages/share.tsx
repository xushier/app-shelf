import { useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Download, LockKeyhole } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LoadingScreen, EmptyState } from "@/components/common";
import { ThemeSwitcher } from "@/components/theme";
import { api, post } from "@/lib/api";
import { formatBytes, formatDate } from "@/lib/format";
import type { PublicShare } from "@/lib/types";

export function PublicSharePage() {
  const { token = "" } = useParams();
  const [password, setPassword] = useState("");
  const [ticket, setTicket] = useState<string | null>(null);
  const { data, isLoading, error } = useQuery({
    queryKey: ["public-share", token],
    queryFn: () => api<PublicShare>(`/public/shares/${token}`),
    retry: false,
  });

  if (isLoading) return <LoadingScreen />;
  if (error || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <EmptyState title="分享不可用" description="链接可能已过期、被撤销或下载次数已用完。" />
      </div>
    );
  }

  async function unlock(event: React.FormEvent) {
    event.preventDefault();
    try {
      const result = await post<{ ticket: string }>(`/public/shares/${token}/unlock`, {
        password,
      });
      setTicket(result.ticket);
      toast.success("口令正确，可以下载");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "解锁失败");
    }
  }

  const downloadUrl = `/api/public/shares/${token}/download${ticket ? `?ticket=${encodeURIComponent(ticket)}` : ""}`;

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-gradient-to-br from-background via-background to-accent/40 px-4">
      <div className="absolute right-4 top-4">
        <ThemeSwitcher />
      </div>
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-lg">{data.app_name}</CardTitle>
          <p className="break-all text-xs text-muted-foreground">{data.display_name}</p>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="grid grid-cols-2 gap-2 rounded-md bg-muted/50 p-3 text-xs">
            <span className="text-muted-foreground">大小</span>
            <span className="text-right">{formatBytes(data.size)}</span>
            <span className="text-muted-foreground">过期时间</span>
            <span className="text-right">{data.expires_at ? formatDate(data.expires_at) : "长期有效"}</span>
            <span className="text-muted-foreground">剩余下载</span>
            <span className="text-right">{data.remaining_downloads ?? "不限"}</span>
          </div>

          {data.requires_password && !ticket ? (
            <form onSubmit={unlock} className="grid gap-2">
              <Input
                type="password"
                placeholder="输入分享口令"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
              <Button type="submit">
                <LockKeyhole className="h-4 w-4" /> 解锁下载
              </Button>
            </form>
          ) : (
            <Button asChild>
              <a href={downloadUrl}>
                <Download className="h-4 w-4" /> 下载文件
              </a>
            </Button>
          )}
          <p className="text-center text-[10px] text-muted-foreground">由 App Manager 提供分享</p>
        </CardContent>
      </Card>
    </div>
  );
}
