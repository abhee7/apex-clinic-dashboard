import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { ChevronDown, Search, X, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const control =
  "w-full rounded-[10px] bg-white text-[13.5px] text-ink-900 placeholder:text-ink-400 shadow-[0_1px_2px_rgb(15_23_42/0.04)] ring-1 ring-inset ring-line-strong transition-[box-shadow,background] duration-150 hover:ring-ink-300 focus:outline-none focus:ring-[1.5px] focus:ring-brand-500 focus:shadow-glow disabled:bg-muted disabled:text-ink-500 aria-[invalid=true]:ring-rose-400 aria-[invalid=true]:focus:shadow-[0_0_0_4px_rgb(244_63_94/0.12)]";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { icon?: LucideIcon; invalid?: boolean }>(
  function Input({ className, icon: Icon, invalid, ...rest }, ref) {
    return (
      <div className="relative">
        {Icon && <Icon size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />}
        <input ref={ref} aria-invalid={invalid || undefined} className={cn(control, "h-9 px-3", Icon && "pl-9", className)} {...rest} />
      </div>
    );
  },
);

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(
  function Textarea({ className, invalid, rows = 3, ...rest }, ref) {
    return <textarea ref={ref} rows={rows} aria-invalid={invalid || undefined} className={cn(control, "resize-y px-3 py-2 leading-relaxed", className)} {...rest} />;
  },
);

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }>(function Select(
  { className, invalid, children, ...rest },
  ref,
) {
  return (
    <div className="relative">
      <select ref={ref} aria-invalid={invalid || undefined} className={cn(control, "h-9 appearance-none pl-3 pr-9", className)} {...rest}>
        {children}
      </select>
      <ChevronDown size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-400" />
    </div>
  );
});

/** Label + control + hint/error. Pass the control as children; `htmlFor` auto-wires when you use the render-prop. */
export function Field({
  label,
  error,
  hint,
  required,
  optional,
  className,
  children,
}: {
  label: ReactNode;
  error?: string;
  hint?: ReactNode;
  required?: boolean;
  optional?: boolean;
  className?: string;
  children: ReactNode | ((id: string) => ReactNode);
}) {
  const id = useId();
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="flex items-center gap-1 text-[12.5px] font-medium text-ink-700">
        {label}
        {required && <span className="text-rose-500">*</span>}
        {optional && <span className="font-normal text-ink-400">(optional)</span>}
      </label>
      {typeof children === "function" ? children(id) : children}
      {error ? (
        <p role="alert" className="text-[12px] font-medium text-rose-600">{error}</p>
      ) : hint ? (
        <p className="text-[12px] text-ink-500">{hint}</p>
      ) : null}
    </div>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder = "Search…",
  className,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
}) {
  return (
    <div className={cn("relative", className)}>
      <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
      <input
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className={cn(control, "h-9 pl-9 pr-8")}
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onChange("")}
          className="absolute right-2 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded-full text-ink-400 hover:bg-muted hover:text-ink-700"
        >
          <X size={12} />
        </button>
      )}
    </div>
  );
}

export function Switch({ checked, onChange, label, description }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; description?: ReactNode }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      {(label || description) && (
        <label htmlFor={id} className="min-w-0 cursor-pointer">
          {label && <span className="block text-[13.5px] font-medium text-ink-900">{label}</span>}
          {description && <span className="mt-0.5 block text-[12.5px] text-ink-500">{description}</span>}
        </label>
      )}
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative mt-0.5 inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors duration-200",
          checked ? "bg-brand-600" : "bg-ink-300/70",
        )}
      >
        <span
          className={cn(
            "inline-block h-[18px] w-[18px] rounded-full bg-white shadow-[0_1px_3px_rgb(15_23_42/0.25)] transition-transform duration-200 ease-[cubic-bezier(.22,1,.36,1)]",
            checked ? "translate-x-[18px]" : "translate-x-[2px]",
          )}
        />
      </button>
    </div>
  );
}

export function Checkbox({ checked, onChange, label, className }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; className?: string }) {
  return (
    <label className={cn("inline-flex cursor-pointer items-center gap-2 text-[13px] text-ink-700", className)}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 cursor-pointer rounded-[5px] border-line-strong accent-brand-600"
      />
      {label}
    </label>
  );
}
