import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4 transition-colors",
  {
    variants: {
      variant: {
        default: "border-primary/15 bg-primary/[0.07] text-primary",
        secondary: "border-transparent bg-secondary text-secondary-foreground",
        outline: "border-border/80 bg-muted/30 text-muted-foreground",
        success: "border-emerald-500/20 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
        warning: "border-amber-500/20 bg-amber-500/10 text-amber-600 dark:text-amber-400",
        destructive: "border-red-500/20 bg-red-500/10 text-red-600 dark:text-red-400",
        muted: "border-transparent bg-muted text-muted-foreground",
        sky: "border-sky-500/20 bg-sky-500/10 text-sky-600 dark:text-sky-400",
        violet: "border-violet-500/20 bg-violet-500/10 text-violet-600 dark:text-violet-400",
        teal: "border-teal-500/20 bg-teal-500/10 text-teal-600 dark:text-teal-400",
        orange: "border-orange-500/20 bg-orange-500/10 text-orange-600 dark:text-orange-400",
        rose: "border-rose-500/20 bg-rose-500/10 text-rose-600 dark:text-rose-400",
        indigo: "border-indigo-500/20 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400",
      },
    },
    defaultVariants: { variant: "default" },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
