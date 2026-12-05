import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Boxes } from "lucide-react";
import { AppShowcase } from "@/components/app-showcase";
import { EmptyState, LoadingScreen } from "@/components/common";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { AppDetail } from "@/lib/types";

export function PublicAppPage() {
  const { token = "" } = useParams();
  const { data, isLoading } = useQuery({
    queryKey: ["public-app", token],
    queryFn: () => api<AppDetail>(`/public/apps/${token}`),
    retry: false,
  });

  if (isLoading) return <LoadingScreen />;
  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <EmptyState
          title="分享不存在或已失效"
          description="请联系分享者重新生成软件页面链接。"
          action={
            <Button asChild>
              <Link to="/">返回 App Shelf</Link>
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-muted/20">
      <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2 text-sm font-semibold">
            <Boxes className="h-5 w-5 text-primary" />
            App Shelf
          </Link>
          <Button variant="ghost" size="sm" asChild>
            <Link to="/">打开应用库</Link>
          </Button>
        </div>
      </header>
      <AppShowcase app={data} publicMode />
    </div>
  );
}
