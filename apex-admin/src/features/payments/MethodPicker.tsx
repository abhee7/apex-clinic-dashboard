import { Banknote, CreditCard, Landmark, Smartphone, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { PAYMENT_METHODS, type PaymentMethod } from "@/types";

export const METHOD_ICON: Record<PaymentMethod, LucideIcon> = {
  UPI: Smartphone,
  Cash: Banknote,
  Card: CreditCard,
  "Net Banking": Landmark,
};

/** Radio-style pill group for payment methods (type="button", safe inside forms). */
export function MethodPicker({
  value,
  onChange,
  invalid,
  labelledBy,
}: {
  value: PaymentMethod | "";
  onChange: (m: PaymentMethod) => void;
  invalid?: boolean;
  labelledBy?: string;
}) {
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
      {PAYMENT_METHODS.map((m) => {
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
                : cn("bg-white text-ink-600 hover:text-ink-900", invalid ? "ring-rose-300" : "ring-line-strong hover:ring-ink-300"),
            )}
          >
            <Icon size={14} className={active ? "text-brand-700" : "text-ink-400"} />
            {m}
          </button>
        );
      })}
    </div>
  );
}
