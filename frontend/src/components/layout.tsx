import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Boxes,
  ChevronLeft,
  ChevronRight,
  CircleUser,
  Info,
  LayoutGrid,
  ListTodo,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  X,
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
import { ThemeSwitcher } from "@/components/theme";
import { useAuth } from "@/components/auth";
import { api } from "@/lib/api";
import type { DashboardStats } from "@/lib/types";
import { cn } from "@/lib/utils";

const NAV = [
  { to: "/", label: "资源库", icon: LayoutGrid, end: true },
  { to: "/jobs", label: "任务", icon: ListTodo, end: false },
  { to: "/about", label: "关于", icon: Info, end: false },
  { to: "/settings", label: "设置", icon: Settings, end: false },
];

const COLLAPSE_KEY = "app-sidebar-collapsed";

function SidebarNav({
  navItems,
  collapsed,
  stats,
  onNavigate,
}: {
  navItems: typeof NAV;
  collapsed: boolean;
  stats?: DashboardStats;
  onNavigate?: () => void;
}) {
  const pendingJobs = stats?.pending_jobs || 0;
  return (
    <nav className={cn("flex flex-1 flex-col gap-1 px-2 py-3", collapsed && "md:px-1.5")}>
      {navItems.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          onClick={onNavigate}
          title={collapsed ? item.label : undefined}
          className={({ isActive }) =>
            cn(
              "relative flex items-center gap-2.5 rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
              collapsed && "md:justify-center md:px-0",
              isActive && "bg-accent font-medium text-foreground"
            )
          }
        >
          <item.icon className="h-4 w-4 shrink-0" />
          {!collapsed ? <span className="truncate">{item.label}</span> : null}
          {item.to === "/jobs" && pendingJobs > 0 ? (
            collapsed ? (
              <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-primary" />
            ) : (
              <span className="ml-auto rounded-full bg-primary px-1.5 text-[10px] leading-4 text-primary-foreground">
                {pendingJobs}
              </span>
            )
          ) : null}
        </NavLink>
      ))}
    </nav>
  );
}

export function AppLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout } = useAuth();
  const navItems = NAV.filter((item) => item.to !== "/settings" || user?.role === "admin");
  const [search, setSearch] = useState("");
  const [collapsed, setCollapsed] = useState(
    () => window.localStorage.getItem(COLLAPSE_KEY) === "1"
  );
  const [mobileOpen, setMobileOpen] = useState(false);
  const { data: stats } = useQuery({
    queryKey: ["stats"],
    queryFn: () => api<DashboardStats>("/dashboard/stats"),
    refetchInterval: 15000,
  });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setSearch(params.get("q") || "");
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!mobileOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [mobileOpen]);

  function toggleCollapsed() {
    setCollapsed((previous) => {
      const next = !previous;
      window.localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
      return next;
    });
  }

  function submitSearch(event: React.FormEvent) {
    event.preventDefault();
    const value = search.trim();
    navigate(value ? `/?q=${encodeURIComponent(value)}` : "/");
  }

  return (
    <div className="flex h-full min-h-screen">
      <aside
        className={cn(
          "hidden shrink-0 flex-col border-r bg-card/60 transition-[width] duration-200 md:flex",
          collapsed ? "md:w-16" : "md:w-56"
        )}
      >
        <div
          className={cn(
            "flex h-14 items-center gap-2.5 px-4",
            collapsed && "md:justify-center md:px-0"
          )}
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Boxes className="h-4 w-4" />
          </div>
          {!collapsed ? (
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold leading-4">App Manager</div>
              <div className="text-[10px] text-muted-foreground">NAS 软件库</div>
            </div>
          ) : null}
        </div>
        <SidebarNav navItems={navItems} collapsed={collapsed} stats={stats} />
        {!collapsed ? (
          <div className="px-4 py-3 text-[10px] leading-4 text-muted-foreground">
            <div>{stats?.apps ?? 0} 个应用 · {stats?.artifacts ?? 0} 个产物</div>
            <div className="truncate">挂载目录内有序归档</div>
          </div>
        ) : null}
        <div className="border-t p-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={toggleCollapsed}
            title={collapsed ? "展开侧栏" : "收起侧栏"}
            className={cn(
              "w-full text-muted-foreground",
              collapsed ? "px-0" : "justify-start gap-2"
            )}
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
            {!collapsed ? <span>收起侧栏</span> : null}
          </Button>
        </div>
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 flex w-64 max-w-[85%] flex-col border-r bg-card shadow-2xl">
            <div className="flex h-14 items-center gap-2.5 border-b px-4">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <Boxes className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold leading-4">App Manager</div>
                <div className="text-[10px] text-muted-foreground">NAS 软件库</div>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="关闭导航"
                onClick={() => setMobileOpen(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <SidebarNav
              navItems={navItems}
              collapsed={false}
              stats={stats}
              onNavigate={() => setMobileOpen(false)}
            />
            <div className="border-t px-4 py-3 text-[10px] leading-4 text-muted-foreground">
              <div>{stats?.apps ?? 0} 个应用 · {stats?.artifacts ?? 0} 个产物</div>
              <div className="truncate">挂载目录内有序归档</div>
            </div>
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/85 px-3 backdrop-blur sm:gap-3 sm:px-4">
          <Button
            variant="ghost"
            size="icon-sm"
            className="shrink-0 md:hidden"
            aria-label="打开导航"
            onClick={() => setMobileOpen(true)}
          >
            <Menu className="h-5 w-5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="hidden shrink-0 md:inline-flex"
            aria-label={collapsed ? "展开侧栏" : "收起侧栏"}
            title={collapsed ? "展开侧栏" : "收起侧栏"}
            onClick={toggleCollapsed}
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </Button>
          <form onSubmit={submitSearch} className="relative min-w-0 max-w-md flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="搜索应用、开发商…"
              className="h-8 pl-8"
            />
          </form>
          <div className="ml-auto flex shrink-0 items-center gap-1">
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
        <main className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
