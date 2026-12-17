import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { MoreHorizontal, Pencil, Plus, Sparkles, Trash2, ToggleLeft, ToggleRight } from "lucide-react";
import {
  SERVICES_PAGE_SIZE,
  useDeleteService,
  useSaveService,
  useServicesList,
  useSetServiceActive,
  type ServiceFilters,
  type ServiceRow,
} from "@/data/api/settings";
import type { ServiceCategory } from "@/data/db";
import { errorMessage } from "@/lib/supabase";
import { useDebounced } from "@/lib/hooks";
import { cn, formatINR } from "@/lib/utils";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  Menu,
  Modal,
  Pagination,
  SearchInput,
  Segmented,
  Select,
  SkeletonTable,
  Switch,
  Table,
  Td,
  Textarea,
  Th,
  Tr,
  useToast,
} from "@/components/ui";
import type { Tone } from "@/pages/staff/staffUtils";

const CATEGORIES: ServiceCategory[] = ["skin", "hair", "cosmetic", "laser"];
const CATEGORY_LABEL: Record<ServiceCategory, string> = { skin: "Skin", hair: "Hair", cosmetic: "Cosmetic", laser: "Laser" };
const CATEGORY_TONE: Record<ServiceCategory, Tone> = { skin: "teal", hair: "champagne", cosmetic: "rose", laser: "violet" };

export function ServicesTab() {
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<ServiceFilters["category"]>("all");
  const [status, setStatus] = useState<ServiceFilters["status"]>("all");
  const [page, setPage] = useState(1);
  const debounced = useDebounced(search, 250);
  useEffect(() => setPage(1), [debounced, category, status]);
  const list = useServicesList({ search: debounced, category, status, page });
  const setActive = useSetServiceActive();
  const del = useDeleteService();
  const [editing, setEditing] = useState<ServiceRow | "new" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ServiceRow | null>(null);
  const rows = list.data?.rows ?? [];
  const filtered = !!debounced || category !== "all" || status !== "all";

  const toggle = (s: ServiceRow) =>
    setActive.mutate(
      { id: s.id, active: !s.is_active },
      {
        onSuccess: () => toast({ title: `${s.name} ${s.is_active ? "hidden from booking" : "available for booking"}`, tone: s.is_active ? "info" : "success" }),
        onError: (e) => toast({ tone: "error", title: errorMessage(e) }),
      },
    );

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-line px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h3 className="text-[14.5px] font-semibold tracking-[-0.01em] text-ink-900">Services catalogue</h3>
          <p className="mt-0.5 text-[12.5px] text-ink-500">What patients can book. Duration sets the default slot length; price pre-fills invoices.</p>
        </div>
        <Button variant="primary" icon={Plus} onClick={() => setEditing("new")}>
          Add service
        </Button>
      </div>
      <div className="flex flex-col gap-3 border-b border-line px-5 py-3 md:flex-row md:items-center md:justify-between">
        <SearchInput value={search} onChange={setSearch} placeholder="Search services" className="w-full md:max-w-[300px]" />
        <div className="flex flex-wrap items-center gap-2">
          <Select aria-label="Filter by category" value={category} onChange={(e) => setCategory(e.target.value as ServiceFilters["category"])} className="w-[150px]">
            <option value="all">All categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </Select>
          <Segmented<ServiceFilters["status"]>
            size="sm"
            ariaLabel="Filter by status"
            value={status}
            onChange={setStatus}
            options={[
              { value: "all", label: "All" },
              { value: "active", label: "Active" },
              { value: "inactive", label: "Inactive" },
            ]}
          />
        </div>
      </div>

      {list.isLoading ? (
        <SkeletonTable rows={6} cols={5} />
      ) : list.isError ? (
        <EmptyState icon={Sparkles} title="Couldn't load services" description={errorMessage(list.error)} />
      ) : rows.length === 0 ? (
        filtered ? (
          <EmptyState icon={Sparkles} title="No services match" description="Try another search or filter." />
        ) : (
          <EmptyState
            icon={Sparkles}
            title="No services yet"
            description="Add the treatments and consultations your clinic offers. The setup script (seed-config.sql) can load the standard dermatology list."
            action={
              <Button variant="primary" icon={Plus} onClick={() => setEditing("new")}>
                Add service
              </Button>
            }
          />
        )
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <thead>
                <tr>
                  <Th>Service</Th>
                  <Th>Category</Th>
                  <Th className="text-right">Duration</Th>
                  <Th className="text-right">Default price</Th>
                  <Th>Bookable</Th>
                  <Th aria-label="Actions" />
                </tr>
              </thead>
              <tbody className={cn(list.isFetching && "opacity-70")}>
                {rows.map((s) => (
                  <Tr key={s.id} className={cn(!s.is_active && "text-ink-400")}>
                    <Td>
                      <button type="button" className="text-left font-medium text-ink-900 hover:underline" onClick={() => setEditing(s)}>
                        {s.name}
                      </button>
                      {s.description && <p className="max-w-[360px] truncate text-[12px] text-ink-500">{s.description}</p>}
                    </Td>
                    <Td>
                      <Badge tone={CATEGORY_TONE[s.category]} size="sm">
                        {CATEGORY_LABEL[s.category]}
                      </Badge>
                    </Td>
                    <Td className="text-right tabular">{s.default_duration_min} min</Td>
                    <Td className="text-right tabular">
                      {s.default_price == null ? (
                        <Button variant="subtle" size="xs" onClick={() => setEditing(s)}>
                          Set price
                        </Button>
                      ) : (
                        formatINR(s.default_price)
                      )}
                    </Td>
                    <Td>
                      <Switch checked={s.is_active} onChange={() => toggle(s)} />
                    </Td>
                    <Td className="w-10">
                      <RowMenu s={s} onEdit={() => setEditing(s)} onToggle={() => toggle(s)} onDelete={() => setConfirmDelete(s)} />
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
          <ul className="divide-y divide-line md:hidden">
            {rows.map((s) => (
              <li key={s.id} className="flex items-start gap-3 px-5 py-3.5">
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setEditing(s)}>
                  <p className={cn("text-[13.5px] font-medium", s.is_active ? "text-ink-900" : "text-ink-400")}>{s.name}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-ink-500">
                    <Badge tone={CATEGORY_TONE[s.category]} size="sm">
                      {CATEGORY_LABEL[s.category]}
                    </Badge>
                    <span className="tabular">{s.default_duration_min} min</span>·{s.default_price == null ? <span className="font-medium text-brand-700">Set price</span> : <span className="tabular">{formatINR(s.default_price)}</span>}
                    {!s.is_active && <Badge size="sm">Inactive</Badge>}
                  </div>
                </button>
                <RowMenu s={s} onEdit={() => setEditing(s)} onToggle={() => toggle(s)} onDelete={() => setConfirmDelete(s)} />
              </li>
            ))}
          </ul>
          <Pagination page={page} total={list.data?.total ?? 0} onChange={setPage} pageSize={SERVICES_PAGE_SIZE} noun="services" />
        </>
      )}

      <ServiceModal service={editing} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        danger
        title={`Delete ${confirmDelete?.name ?? "service"}?`}
        description="Only services never used by an appointment, enquiry or invoice can be deleted. Otherwise, switch it off so it can't be booked; past records keep it."
        confirmLabel="Delete service"
        onConfirm={() =>
          confirmDelete &&
          del.mutate(confirmDelete.id, {
            onSuccess: () => toast({ title: "Service deleted" }),
            onError: (e) => toast({ tone: "error", title: "Couldn't delete", description: errorMessage(e) }),
          })
        }
      />
    </Card>
  );
}

function RowMenu({ s, onEdit, onToggle, onDelete }: { s: ServiceRow; onEdit: () => void; onToggle: () => void; onDelete: () => void }) {
  return (
    <Menu
      trigger={(_o, t) => <Button variant="ghost" size="icon-sm" icon={MoreHorizontal} aria-label={`Actions for ${s.name}`} onClick={t} />}
      items={[
        { label: "Edit", icon: Pencil, onClick: onEdit },
        { label: s.is_active ? "Stop booking" : "Allow booking", icon: s.is_active ? ToggleLeft : ToggleRight, onClick: onToggle },
        { label: "Delete", icon: Trash2, danger: true, divider: true, onClick: onDelete },
      ]}
    />
  );
}

const schema = z.object({
  name: z.string().trim().min(2, "Enter the service name").max(120),
  category: z.enum(["skin", "hair", "cosmetic", "laser"]),
  default_duration_min: z
    .string()
    .trim()
    .refine((v) => /^\d+$/.test(v) && Number(v) >= 5 && Number(v) <= 480, "Between 5 and 480 minutes"),
  default_price: z
    .string()
    .trim()
    .refine((v) => v === "" || (/^\d+(\.\d{1,2})?$/.test(v) && Number(v) <= 10_000_000), "Enter a price in rupees, or leave blank"),
  description: z.string().trim().max(500, "Keep it under 500 characters"),
  is_active: z.boolean(),
});
type Values = z.infer<typeof schema>;

function ServiceModal({ service, onClose }: { service: ServiceRow | "new" | null; onClose: () => void }) {
  const toast = useToast();
  const save = useSaveService();
  const editing = service && service !== "new" ? service : null;
  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<Values>({ resolver: zodResolver(schema) });

  useEffect(() => {
    if (!service) return;
    reset(
      editing
        ? {
            name: editing.name,
            category: editing.category,
            default_duration_min: String(editing.default_duration_min),
            default_price: editing.default_price == null ? "" : String(editing.default_price),
            description: editing.description ?? "",
            is_active: editing.is_active,
          }
        : { name: "", category: "skin", default_duration_min: "30", default_price: "", description: "", is_active: true },
    );
  }, [service, editing, reset]);

  const submit = (v: Values) =>
    save.mutate(
      {
        id: editing?.id,
        values: {
          name: v.name,
          category: v.category,
          default_duration_min: Number(v.default_duration_min),
          default_price: v.default_price === "" ? null : Number(v.default_price),
          description: v.description || null,
          is_active: v.is_active,
        },
      },
      {
        onSuccess: () => {
          toast({ title: editing ? "Service updated" : "Service added", description: v.name });
          onClose();
        },
        onError: (e) => toast({ tone: "error", title: errorMessage(e) }),
      },
    );

  return (
    <Modal
      open={!!service}
      onClose={() => !save.isPending && onClose()}
      title={editing ? "Edit service" : "Add a service"}
      description="Changes apply to new bookings and invoices. Past appointments and issued invoices keep their original details."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button variant="primary" loading={save.isPending} onClick={handleSubmit(submit)}>
            {editing ? "Save changes" : "Add service"}
          </Button>
        </>
      }
    >
      <form onSubmit={handleSubmit(submit)} noValidate className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" required error={errors.name?.message} className="sm:col-span-2">
          {(id) => <Input id={id} invalid={!!errors.name} placeholder="e.g. Chemical Peel" {...register("name")} />}
        </Field>
        <Field label="Category" required>
          {(id) => (
            <Select id={id} {...register("category")}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABEL[c]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Default duration (minutes)" required error={errors.default_duration_min?.message}>
          {(id) => <Input id={id} type="number" inputMode="numeric" min={5} max={480} step={5} className="tabular" invalid={!!errors.default_duration_min} {...register("default_duration_min")} />}
        </Field>
        <Field label="Default price (₹)" optional error={errors.default_price?.message} hint="Leave blank to use the clinic's default consultation fee." className="sm:col-span-2">
          {(id) => <Input id={id} type="number" inputMode="decimal" min={0} step={50} className="tabular" invalid={!!errors.default_price} {...register("default_price")} />}
        </Field>
        <Field label="Description" optional error={errors.description?.message} className="sm:col-span-2">
          {(id) => <Textarea id={id} rows={2} invalid={!!errors.description} {...register("description")} />}
        </Field>
        <div className="sm:col-span-2">
          <Switch
            checked={watch("is_active") ?? true}
            onChange={(v) => setValue("is_active", v, { shouldDirty: true })}
            label="Available for booking"
            description="Switch off to hide it from booking forms without losing history."
          />
        </div>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
