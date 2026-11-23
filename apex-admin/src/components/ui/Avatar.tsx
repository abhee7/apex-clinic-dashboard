import { cn, hashString, initials } from "@/lib/utils";

const palettes = [
  "bg-brand-100 text-brand-800",
  "bg-champagne-100 text-champagne-700",
  "bg-sage-100 text-sage-700",
  "bg-indigo-100/80 text-navy-700",
  "bg-rose-100/80 text-rose-700",
  "bg-sky-100 text-sky-800",
  "bg-violet-100/80 text-violet-700",
  "bg-amber-100/80 text-amber-800",
];

const sizes = {
  xs: "h-6 w-6 text-[10px]",
  sm: "h-8 w-8 text-[11.5px]",
  md: "h-9 w-9 text-[12.5px]",
  lg: "h-12 w-12 text-[15px]",
  xl: "h-16 w-16 text-[20px]",
};

export function Avatar({ name, size = "md", className }: { name: string; size?: keyof typeof sizes; className?: string }) {
  const p = palettes[hashString(name) % palettes.length];
  return (
    <span
      aria-hidden
      className={cn(
        "inline-grid shrink-0 select-none place-items-center rounded-full font-semibold tracking-wide ring-2 ring-white",
        sizes[size],
        p,
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}

export function AvatarStack({ names, max = 4, size = "xs" }: { names: string[]; max?: number; size?: keyof typeof sizes }) {
  const shown = names.slice(0, max);
  const rest = names.length - shown.length;
  return (
    <div className="flex -space-x-1.5">
      {shown.map((n) => (
        <Avatar key={n} name={n} size={size} />
      ))}
      {rest > 0 && (
        <span className={cn("inline-grid place-items-center rounded-full bg-muted font-semibold text-ink-500 ring-2 ring-white", sizes[size])}>
          +{rest}
        </span>
      )}
    </div>
  );
}
