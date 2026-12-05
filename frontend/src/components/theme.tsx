import * as React from "react";
import { Check, Palette } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export type ThemeName = "zinc" | "slate" | "green" | "violet" | "rose" | "amber";

const THEMES: { value: ThemeName; label: string; color: string }[] = [
  { value: "zinc", label: "锌灰", color: "#3f3f46" },
  { value: "slate", label: "石板蓝", color: "#334155" },
  { value: "green", label: "森林绿", color: "#16803c" },
  { value: "violet", label: "紫罗兰", color: "#6d28d9" },
  { value: "rose", label: "玫瑰红", color: "#be123c" },
  { value: "amber", label: "琥珀", color: "#b45309" },
];

interface ThemeContextValue {
  theme: ThemeName;
  dark: boolean;
  setTheme: (theme: ThemeName) => void;
  toggleDark: () => void;
}

const ThemeContext = React.createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = React.useState<ThemeName>(() => {
    const saved = localStorage.getItem("appm-theme") as ThemeName | null;
    return saved && THEMES.some((item) => item.value === saved) ? saved : "zinc";
  });
  const [dark, setDark] = React.useState(() => {
    const saved = localStorage.getItem("appm-dark");
    if (saved !== null) return saved === "1";
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  });

  React.useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.toggle("dark", dark);
    localStorage.setItem("appm-theme", theme);
    localStorage.setItem("appm-dark", dark ? "1" : "0");
  }, [theme, dark]);

  const value: ThemeContextValue = {
    theme,
    dark,
    setTheme: setThemeState,
    toggleDark: () => setDark((prev) => !prev),
  };
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = React.useContext(ThemeContext);
  if (!context) throw new Error("useTheme 必须在 ThemeProvider 内使用");
  return context;
}

export function ThemeSwitcher({ className }: { className?: string }) {
  const { theme, dark, setTheme, toggleDark } = useTheme();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" className={className} title="切换主题">
          <Palette className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuLabel>主题预设</DropdownMenuLabel>
        {THEMES.map((item) => (
          <DropdownMenuItem key={item.value} onClick={() => setTheme(item.value)}>
            <span
              className="h-3.5 w-3.5 rounded-full border border-black/10"
              style={{ backgroundColor: item.color }}
            />
            <span className="flex-1">{item.label}</span>
            {theme === item.value ? <Check className="h-3.5 w-3.5" /> : null}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator className="my-1 h-px bg-border" />
        <DropdownMenuItem onClick={toggleDark}>
          <span className="flex h-4 w-4 items-center justify-center text-xs">
            {dark ? "☾" : "☀"}
          </span>
          <span className="flex-1">{dark ? "切换到浅色" : "切换到深色"}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ThemeDots() {
  const { theme, setTheme } = useTheme();
  return (
    <div className="fixed bottom-4 left-4 z-40 hidden items-center gap-1.5 rounded-full border bg-card/90 px-2.5 py-1.5 shadow-sm backdrop-blur md:flex">
      {THEMES.map((item) => (
        <button
          key={item.value}
          type="button"
          title={item.label}
          onClick={() => setTheme(item.value)}
          className={cn(
            "h-3.5 w-3.5 rounded-full border border-black/10 transition-transform hover:scale-110",
            theme === item.value && "ring-2 ring-ring ring-offset-2 ring-offset-card"
          )}
          style={{ backgroundColor: item.color }}
        />
      ))}
    </div>
  );
}
