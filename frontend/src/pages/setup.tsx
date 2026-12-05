import { useState } from "react";
import { Navigate, useNavigate, Link } from "react-router-dom";
import { Boxes, FolderSync, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { LoadingScreen } from "@/components/common";
import { ThemeSwitcher } from "@/components/theme";
import { useAuth } from "@/components/auth";
import { post } from "@/lib/api";
import type { User } from "@/lib/types";

export function SetupPage() {
  const { setup, loading, refresh, setUser, user } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [sourcePath, setSourcePath] = useState(".");
  const [sourceName, setSourceName] = useState("同步目录");
  const [busy, setBusy] = useState(false);

  if (loading) return <LoadingScreen />;
  if (user) return <Navigate to="/" replace />;
  if (setup?.initialized) return <Navigate to="/login" replace />;

  const normalized = sourcePath.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "") || ".";
  const sync = normalized === ".";

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (password !== confirm) {
      toast.error("两次输入的密码不一致");
      return;
    }
    setBusy(true);
    try {
      const result = await post<{ user: User }>("/setup", {
        username,
        password,
        source_path: normalized,
        source_name: sourceName,
        scan_interval_minutes: 30,
      });
      setUser(result.user);
      await refresh();
      toast.success("初始化完成");
      navigate("/", { replace: true });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "初始化失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-gradient-to-br from-background via-background to-accent/40 px-4 py-10">
      <div className="absolute right-4 top-4">
        <ThemeSwitcher />
      </div>
      <div className="w-full max-w-3xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Boxes className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-semibold">初始化 App Manager</h1>
            <p className="text-xs text-muted-foreground">
              创建一个管理员账号，并选择同步目录中的软件来源
            </p>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-5">
          <Card className="md:col-span-3">
            <CardHeader>
              <CardTitle>管理员账号</CardTitle>
              <CardDescription>仅首次启动时需要设置</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={submit} className="grid gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="username">用户名</Label>
                  <Input
                    id="username"
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    autoComplete="username"
                    required
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="password">密码</Label>
                  <Input
                    id="password"
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    minLength={6}
                    autoComplete="new-password"
                    required
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="confirm">确认密码</Label>
                  <Input
                    id="confirm"
                    type="password"
                    value={confirm}
                    onChange={(event) => setConfirm(event.target.value)}
                    minLength={6}
                    autoComplete="new-password"
                    required
                  />
                </div>
                <Button type="submit" disabled={busy} className="mt-2">
                  {busy ? "正在初始化…" : "完成初始化"}
                </Button>
              </form>
            </CardContent>
          </Card>

          <div className="grid gap-4 md:col-span-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <FolderSync className="h-4 w-4" /> 来源目录
                </CardTitle>
                <CardDescription>相对于挂载根目录</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="sourceName">显示名称</Label>
                  <Input
                    id="sourceName"
                    value={sourceName}
                    onChange={(event) => setSourceName(event.target.value)}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="sourcePath">路径</Label>
                  <Input
                    id="sourcePath"
                    value={sourcePath}
                    onChange={(event) => setSourcePath(event.target.value)}
                    placeholder=". 或 software"
                  />
                  <p className="text-[11px] leading-4 text-muted-foreground">
                    填 <code className="rounded bg-muted px-1">.</code> 表示挂载根目录，也可填写其子目录。
                  </p>
                </div>
                <div className="rounded-md border bg-muted/40 p-2.5 text-[11px] leading-5">
                  <div className="text-muted-foreground">挂载根：{setup?.mount_root}</div>
                  <div className="mt-1 flex items-center gap-1.5">
                    同步范围：
                    <Badge variant={sync ? "warning" : "success"}>
                      inbox / Z {sync ? "参与同步" : "不参与同步"}
                    </Badge>
                  </div>
                  {sync ? (
                    <p className="mt-1 text-amber-600 dark:text-amber-400">
                      受管目录会在同步目录内，回收站中的文件也会被同步到其他设备。
                    </p>
                  ) : null}
                </div>
              </CardContent>
            </Card>
            <div className="flex items-start gap-2 rounded-lg border bg-card/60 p-3 text-[11px] leading-5 text-muted-foreground">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
              初始化完成后，可随时在“设置 → 存储与来源”中调整来源、自动整理与扫描周期。
            </div>
          </div>
        </div>
        <div className="mt-4 text-center text-xs text-muted-foreground">
          已有账号？<Link to="/login" className="text-primary hover:underline">返回登录</Link>
        </div>
      </div>
    </div>
  );
}
