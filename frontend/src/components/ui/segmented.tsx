import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export interface SegmentedOption {
  value: string;
  label: string;
}

interface SegmentedProps {
  options: SegmentedOption[];
  value: string;
  onChange: (value: string) => void;
  /** 选项较多时换行排版（不显示滑动指示块） */
  wrap?: boolean;
  size?: "sm" | "md";
  className?: string;
  ariaLabel?: string;
}

/** 滑块样式的单选组：选中项由滑动的胶囊指示 */
export function Segmented({
  options,
  value,
  onChange,
  wrap = false,
  size = "md",
  className,
  ariaLabel,
}: SegmentedProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const buttons = useRef<Record<string, HTMLButtonElement | null>>({});
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);

  const measure = useCallback(() => {
    const element = buttons.current[value];
    if (!element) {
      setThumb(null);
      return;
    }
    setThumb({ left: element.offsetLeft, width: element.offsetWidth });
  }, [value]);

  useLayoutEffect(() => {
    if (wrap) return;
    measure();
  }, [measure, wrap, options.length]);

  useEffect(() => {
    if (wrap || !containerRef.current) return;
    const observer = new ResizeObserver(measure);
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [measure, wrap]);

  const sizeClass = size === "sm" ? "h-6 px-2.5 text-[11px]" : "h-7 px-3 text-xs";

  if (wrap) {
    return (
      <div role="radiogroup" aria-label={ariaLabel} className={cn("flex flex-wrap gap-1", className)}>
        {options.map((option) => {
          const active = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(option.value)}
              className={cn(
                "rounded-full border transition-colors",
                sizeClass,
                active
                  ? "border-primary/20 bg-primary font-medium text-primary-foreground shadow-sm"
                  : "border-transparent bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "relative max-w-full overflow-x-auto rounded-full border bg-muted/50 p-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        className
      )}
    >
      <div ref={containerRef} className="relative inline-flex items-center" role="radiogroup" aria-label={ariaLabel}>
        {thumb ? (
          <span
            className="absolute inset-y-0 rounded-full border border-border/60 bg-background shadow-sm transition-[left,width] duration-200 ease-out"
            style={{ left: thumb.left, width: thumb.width }}
          />
        ) : null}
        {options.map((option) => {
          const active = option.value === value;
          return (
            <button
              key={option.value}
              ref={(element) => {
                buttons.current[option.value] = element;
              }}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(option.value)}
              className={cn(
                "relative z-10 shrink-0 whitespace-nowrap rounded-full font-medium transition-colors",
                sizeClass,
                active ? "text-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
