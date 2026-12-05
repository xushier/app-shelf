import { useQuery } from "@tanstack/react-query";
import {
  Boxes,
  Download,
  Github,
  LayoutGrid,
  ScanLine,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  UploadCloud,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { api } from "@/lib/api";

const FEATURES = [
  {
    icon: ScanLine,
    title: "自动识别",
    description: "扫描安装包并解析名称、版本、平台与图标，支持 exe / msi / apk / iso / 压缩包等格式。",
  },
  {
    icon: LayoutGrid,
    title: "下载站式浏览",
    description: "分类导航、卡片与列表视图切换，按平台、状态快速筛选。",
  },
  {
    icon: Download,
    title: "分类下载",
    description: "官方安装包、绿色版、插件等按类别分组，支持文件下载与单文件分享。",
  },
  {
    icon: Share2,
    title: "整页分享",
    description: "将软件详情页公开分享，未登录用户也能查看信息并下载。",
  },
  {
    icon: UploadCloud,
    title: "上传与截图",
    description: "分片上传安装包到收件箱自动扫描，详情页可上传截图并维护安装教程。",
  },
  {
    icon: ShieldCheck,
    title: "权限与安全",
    description: "管理员与普通用户细粒度权限，分享链接支持口令、有效期与下载次数限制。",
  },
  {
    icon: Smartphone,
    title: "全端适配",
    description: "桌面侧栏可折叠，手机端抽屉导航与卡片布局，告别横向滚动。",
  },
  {
    icon: Sparkles,
    title: "AI 辅助",
    description: "兼容 OpenAI / Anthropic 协议，可用于名称与信息的智能识别。",
  },
];

const STACK = ["React 18", "TypeScript", "Tailwind CSS", "FastAPI", "SQLAlchemy", "SQLite / PostgreSQL", "Docker"];

export function AboutPage() {
  const { data } = useQuery({
    queryKey: ["health"],
    queryFn: () => api<{ ok: boolean; version: string }>("/health"),
    staleTime: Infinity,
  });

  return (
    <div className="page-container grid gap-4">
      <Card className="overflow-hidden border-0 bg-[linear-gradient(135deg,hsl(var(--primary)/0.08),hsl(210_90%_55%/0.06)_55%,transparent)]">
        <CardContent className="flex flex-wrap items-center gap-4 p-5 sm:p-6">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-sky-500 text-white shadow-lg shadow-indigo-500/20">
            <Boxes className="h-8 w-8" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold">App Shelf</h1>
              <Badge variant="outline">v{data?.version ?? "—"}</Badge>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              自托管的 NAS 软件库与下载站，把散落在磁盘里的安装包整理成可浏览、可搜索、可分享的软件库。
            </p>
          </div>
          <a
            href="https://github.com/xushier/app-shelf"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
          >
            <Github className="h-3.5 w-3.5" /> GitHub
          </a>
        </CardContent>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {FEATURES.map((feature) => (
          <Card key={feature.title} className="border-border/70 bg-card/60">
            <CardContent className="grid gap-2 p-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/[0.07] text-primary">
                <feature.icon className="h-4 w-4" />
              </div>
              <div className="text-sm font-medium">{feature.title}</div>
              <p className="text-xs leading-5 text-muted-foreground">{feature.description}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-center gap-2 p-4">
          <span className="text-xs text-muted-foreground">技术栈</span>
          {STACK.map((item) => (
            <Badge key={item} variant="muted">
              {item}
            </Badge>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
