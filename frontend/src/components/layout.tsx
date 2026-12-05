import { useEffect, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Boxes,
  CircleUser,
  LayoutGrid,
  ListTodo,
  LogOut,
  Search,
  Settings,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ThemeSwitcher, ThemeDots } from "@/components/theme";
import { useAuth } from "@/components/auth";
import { api } from "@/lib/api";
import type { DashboardStats } from "@/lib/types";
import { cn } from "@/lib/utils";

const NAV = [
  { to: "/", label: "资源库", icon: LayoutGrid, end: true },
  { to: "/jobs", label: "任务", icon: ListTodo, end: false },
  { to: "/settings", label: "设置", icon: Settings, end: false },
];

export function AppLayout() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const navItems = NAV.filter((item) => item.to !== "/settings" || user?.role === "admin");
  const [search, setSearch] = useState("");
  const { data: stats } = useQuery({
    queryKey: ["stats"],
    queryFn: () => api<DashboardStats>("/dashboard/stats"),
    refetchInterval: 15000,
  });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setSearch(params.get("q") || "");
  }, []);

  function submitSearch(event: React.FormEvent) {
    event.preventDefault();
    const value = search.trim();
    navigate(value ? `/?q=${encodeURIComponent(value)}` : "/");
  }

  return (
    <div className="flex h-full min-h-screen">
      <aside className="flex w-16 shrink-0 flex-col border-r bg-card/60 md:w-56">
        <div className="flex h-14 items-center gap-2.5 px-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Boxes className="h-4 w-4" />
          </div>
          <div className="hidden md:block">
            <div className="text-sm font-semibold leading-4">App Manager</div>
            <div className="text-[10px] text-muted-foreground">NAS 软件库</div>
          </div>
        </div>
        <nav className="flex flex-1 flex-col gap-1 px-2 py-3">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
                  isActive && "bg-accent font-medium text-foreground"
                )
              }
            >
              <item.icon className="h-4 w-4 shrink-0" />
              <span className="hidden md:inline">{item.label}</span>
              {item.to === "/jobs" && (stats?.pending_jobs || 0) > 0 ? (
                <span className="ml-auto hidden rounded-full bg-primary px-1.5 text-[10px] leading-4 text-primary-foreground md:inline">
                  {stats?.pending_jobs}
                </span>
              ) : null}
            </NavLink>
          ))}
        </nav>
        <div className="hidden px-4 py-3 text-[10px] leading-4 text-muted-foreground md:block">
          <div>{stats?.apps ?? 0} 个应用 · {stats?.artifacts ?? 0} 个产物</div>
          <div className="truncate">挂载目录内有序归档</div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/85 px-4 backdrop-blur">
          <form onSubmit={submitSearch} className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="搜索应用、开发商…"
              className="h-8 pl-8"
            />
          </form>
          <div className="ml-auto flex items-center gap-1">
            <ThemeSwitcher />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="gap-2">
                  <CircleUser className="h-4 w-4" />
                  <span className="hidden max-w-[8rem] truncate sm:inline">
                    {user?.username}
                  </span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuLabel>{user?.role === "admin" ? "管理员" : "普通用户"}</DropdownMenuLabel>
                <DropdownMenuSeparator className="my-1 h-px bg-border" />
                <DropdownMenuItem
                  onClick={async () => {
                    await logout();
                    navigate("/login");
                  }}
                >
                  <LogOut className="h-4 w-4" />
                  退出登录
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main className="min-h-0 flex-1 overflow-auto">
          <Outlet />
        </main>
      </div>
      <ThemeDots />
    </div>
  );
}
