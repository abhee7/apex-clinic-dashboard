import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Loader2, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "secondary" | "ghost" | "subtle" | "danger" | "dark";
type Size = "xs" | "sm" | "md" | "lg" | "icon" | "icon-sm";

const variants: Record<Variant, string> = {
  primary:
    "bg-gradient-to-b from-brand-600 to-brand-700 text-white shadow-[0_1px_0_0_rgb(255_255_255/0.18)_inset,0_1px_2px_rgb(15_118_110/0.35),0_0_0_1px_rgb(15_118_110/0.9)] hover:from-brand-500 hover:to-brand-700 active:from-brand-700 active:to-brand-700",
  secondary:
    "bg-white text-ink-800 shadow-[0_1px_2px_rgb(15_23_42/0.05),0_0_0_1px_var(--color-line-strong)] hover:bg-canvas hover:text-ink-900 active:bg-muted",
  ghost: "text-ink-600 hover:bg-ink-900/[0.045] hover:text-ink-900 active:bg-ink-900/[0.07]",
  subtle: "bg-brand-50 text-brand-800 hover:bg-brand-100 active:bg-brand-200/70",
  danger:
    "bg-rose-600 text-white shadow-[0_1px_2px_rgb(190_18_60/0.3),0_0_0_1px_rgb(190_18_60/0.9)] hover:bg-rose-500 active:bg-rose-700",
  dark: "bg-navy-900 text-white shadow-[0_1px_0_0_rgb(255_255_255/0.08)_inset,0_1px_2px_rgb(8_16_41/0.4)] hover:bg-navy-800 active:bg-navy-950",
};

const sizes: Record<Size, string> = {
  xs: "h-7 px-2.5 text-xs gap-1.5 rounded-lg",
  sm: "h-8 px-3 text-[13px] gap-1.5 rounded-lg",
  md: "h-9 px-3.5 text-[13.5px] gap-2 rounded-[10px]",
  lg: "h-11 px-5 text-[14.5px] gap-2 rounded-xl",
  icon: "h-9 w-9 rounded-[10px] justify-center",
  "icon-sm": "h-8 w-8 rounded-lg justify-center",
};

const iconSize: Record<Size, number> = { xs: 13, sm: 14, md: 15, lg: 16, icon: 17, "icon-sm": 15 };

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: LucideIcon;
  iconRight?: LucideIcon;
  loading?: boolean;
  children?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", icon: Icon, iconRight: IconRight, loading, className, children, disabled, type = "button", ...rest },
  ref,
) {
  const s = iconSize[size];
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(
        "relative inline-flex select-none items-center whitespace-nowrap font-medium tracking-[-0.005em] transition-[background,color,box-shadow,transform] duration-150 ease-out active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50",
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 size={s} className="animate-spin" /> : Icon ? <Icon size={s} strokeWidth={2} className="shrink-0" /> : null}
      {children}
      {IconRight && !loading ? <IconRight size={s} strokeWidth={2} className="shrink-0 opacity-70" /> : null}
    </button>
  );
});
