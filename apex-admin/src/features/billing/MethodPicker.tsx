import type { PaymentMethod } from "@/data/db";
import { cn } from "@/lib/utils";
import { METHODS, METHOD_ICON, METHOD_LABEL } from "./format";

/** Radio-style pill group for payment methods (type="button", safe inside forms). */
export function MethodPicker({ value, onChange, labelledBy }: { value: PaymentMethod; onChange: (m: PaymentMethod) => void; labelledBy?: string }) {
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
      {METHODS.map((m) => {
        const Icon = METHOD_ICON[m];
        const active = value === m;
        return (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(m)}
            className={cn(
              "inline-flex h-9 items-center justify-center gap-1.5 rounded-[10px] px-2 text-[12.5px] font-medium ring-1 ring-inset transition-[background,box-shadow,color] duration-150",
              active
                ? "bg-brand-50 text-brand-800 ring-brand-500 shadow-[0_0_0_3px_rgb(20_184_166/0.10)]"
                : "bg-white text-ink-600 ring-line-strong hover:text-ink-900 hover:ring-ink-300",
            )}
          >
            <Icon size={14} className={active ? "text-brand-700" : "text-ink-400"} />
            {METHOD_LABEL[m]}
          </button>
        );
      })}
    </div>
  );
}
