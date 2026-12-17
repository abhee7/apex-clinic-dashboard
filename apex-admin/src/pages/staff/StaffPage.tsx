import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { ChevronRight, Info, Stethoscope, UserPlus, UsersRound, UserX } from "lucide-react";
import { useAuth } from "@/auth";
import {
  STAFF_PAGE_SIZE,
  staffErrorMessage,
  useStaffAuthStatus,
  useStaffList,
  useStaffSummary,
  type StaffAuthStatus,
  type StaffFilters,
  type StaffRow,
} from "@/data/api/staff";
import type { StaffRole } from "@/data/db";
import { useDebounced, useDeepLink } from "@/lib/hooks";
import { cn, formatDate, formatPhone, timeAgo } from "@/lib/utils";
import { Avatar, Badge, Button, Card, EmptyState, PageHeader, Pagination, SearchInput, Segmented, Select, SkeletonTable, Table, Td, Th, Tr } from "@/components/ui";
import { InviteStaffModal } from "./InviteStaffModal";
import { StaffDetailPanel } from "./StaffDetailPanel";
import { ROLES, ROLE_LABEL, ROLE_TONE, TONE_SWATCH, formatDateTimeIST, toneOf } from "./staffUtils";

/*
 * Staff management (owner/admin). Deep links: ?new=1 opens the invite form, ?id=<staff uuid>
 * opens that person's profile, availability, leave and access panel.
 */
export default function StaffPage() {
  const { staff: me } = useAuth();
  const { isNew, id, set, clear } = useDeepLink();
  const [search, setSearch] = useState("");
  const [role, setRole] = useState<StaffRole | "all">("all");
  const [status, setStatus] = useState<StaffFilters["status"]>("active");
  const [page, setPage] = useState(1);
  const debounced = useDebounced(search, 250);
  useEffect(() => setPage(1), [debounced, role, status]);

  const list = useStaffList({ search: debounced, role, status, page });
  const summary = useStaffSummary();
  /** Invite / last sign-in per staff id (staff_auth_status RPC); the column is hidden while it loads or if it fails. */
  const authStatus = useStaffAuthStatus().data ?? null;
  const rows = list.data?.rows ?? [];
  const total = list.data?.total ?? 0;
  const filtered = !!debounced || role !== "all" || status !== "active";

  const open = (staffId: string) => set("id", staffId);
  const [pendingOpen, setPendingOpen] = useState<string | null>(null);
  useEffect(() => {
    if (pendingOpen && !isNew) {
      set("id", pendingOpen);
      setPendingOpen(null);
    }
  }, [pendingOpen, isNew, set]);

  return (
    <>
      <PageHeader
        eyebrow="Admin"
        title="Staff management"
        description="Invite your team, set roles and dermatologist schedules. Every permission is enforced by the database, not just hidden in the app."
        actions={
          <Button variant="primary" icon={UserPlus} onClick={() => set("new", "1")}>
            Invite staff
          </Button>
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <SummaryTile icon={UsersRound} label="Active staff" value={summary.data?.active} onClick={() => (setStatus("active"), setRole("all"))} />
        <SummaryTile icon={Stethoscope} label="Active dermatologists" value={summary.data?.dermatologists} onClick={() => (setStatus("active"), setRole("dermatologist"))} />
        <SummaryTile icon={UserX} label="Deactivated" value={summary.data?.inactive} onClick={() => (setStatus("inactive"), setRole("all"))} />
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
          <SearchInput value={search} onChange={setSearch} placeholder="Search name, email, phone or registration no." className="w-full lg:max-w-[360px]" />
          <div className="flex flex-wrap items-center gap-2">
            <Select aria-label="Filter by role" value={role} onChange={(e) => setRole(e.target.value as StaffRole | "all")} className="w-[170px]">
              <option value="all">All roles</option>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </Select>
            <Segmented<StaffFilters["status"]>
              size="sm"
              ariaLabel="Filter by status"
              value={status}
              onChange={setStatus}
              options={[
                { value: "active", label: "Active" },
                { value: "inactive", label: "Deactivated" },
                { value: "all", label: "All" },
              ]}
            />
          </div>
        </div>

        {list.isLoading ? (
          <SkeletonTable rows={6} cols={6} />
        ) : list.isError ? (
          <EmptyState
            icon={UsersRound}
            title="Couldn't load staff"
            description={staffErrorMessage(list.error)}
            action={
              <Button variant="secondary" onClick={() => void list.refetch()}>
                Try again
              </Button>
            }
          />
        ) : rows.length === 0 ? (
          filtered ? (
            <EmptyState
              icon={UsersRound}
              title="No staff match these filters"
              description="Try a different search, role or status."
              action={
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSearch("");
                    setRole("all");
                    setStatus("active");
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={UsersRound}
              title="Invite your first team member"
              description="Add dermatologists, receptionists and staff. Each person gets an email to set their own password."
              action={
                <Button variant="primary" icon={UserPlus} onClick={() => set("new", "1")}>
                  Invite staff
                </Button>
              }
            />
          )
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden md:block">
              <Table>
                <thead>
                  <tr>
                    <Th>Name</Th>
                    <Th>Role</Th>
                    <Th>Contact</Th>
                    <Th>Registration no.</Th>
                    <Th>Calendar</Th>
                    <Th>Status</Th>
                    {authStatus && <Th>Sign-in</Th>}
                    <Th>Joined</Th>
                    <Th aria-label="Open" />
                  </tr>
                </thead>
                <tbody className={cn(list.isFetching && "opacity-70 transition-opacity")}>
                  {rows.map((s) => (
                    <Tr key={s.id} onClick={() => open(s.id)} selected={s.id === id}>
                      <Td>
                        <div className="flex items-center gap-3">
                          <Avatar name={s.full_name} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate font-medium text-ink-900">
                              {s.full_name}
                              {s.id === me?.id && <span className="ml-1.5 text-[11.5px] font-normal text-ink-400">(you)</span>}
                            </p>
                          </div>
                        </div>
                      </Td>
                      <Td>
                        <Badge tone={ROLE_TONE[s.role]} size="sm">
                          {ROLE_LABEL[s.role]}
                        </Badge>
                      </Td>
                      <Td>
                        <p className="max-w-[240px] truncate text-ink-700">{s.email}</p>
                        <p className="text-[12px] text-ink-500 tabular">{s.phone ? formatPhone(s.phone) : "—"}</p>
                      </Td>
                      <Td className="text-ink-600">{s.registration_no || <span className="text-ink-300">—</span>}</Td>
                      <Td>
                        <ToneDot tone={s.calendar_tone} />
                      </Td>
                      <Td>
                        <StatusBadge s={s} />
                      </Td>
                      {authStatus && (
                        <Td>
                          <SignInStatus st={authStatus.get(s.id)} />
                        </Td>
                      )}
                      <Td className="whitespace-nowrap text-ink-500">{formatDate(s.created_at)}</Td>
                      <Td className="w-8 text-ink-300">
                        <ChevronRight size={15} />
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </div>
            {/* Mobile cards */}
            <ul className="divide-y divide-line md:hidden">
              {rows.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => open(s.id)} className="flex w-full items-center gap-3 px-5 py-3.5 text-left hover:bg-canvas">
                    <Avatar name={s.full_name} size="md" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-medium text-ink-900">
                        {s.full_name}
                        {s.id === me?.id && <span className="ml-1 text-[11.5px] font-normal text-ink-400">(you)</span>}
                      </p>
                      <p className="truncate text-[12px] text-ink-500">{s.email}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <Badge tone={ROLE_TONE[s.role]} size="sm">
                          {ROLE_LABEL[s.role]}
                        </Badge>
                        <StatusBadge s={s} />
                        {authStatus && <SignInStatus st={authStatus.get(s.id)} compact />}
                        <ToneDot tone={s.calendar_tone} compact />
                      </div>
                    </div>
                    <ChevronRight size={15} className="shrink-0 text-ink-300" />
                  </button>
                </li>
              ))}
            </ul>
            <Pagination page={page} total={total} onChange={setPage} pageSize={STAFF_PAGE_SIZE} noun={total === 1 ? "person" : "people"} />
          </>
        )}
      </Card>

      <div className="mt-5 flex items-start gap-3 rounded-2xl bg-brand-50/50 px-5 py-4 ring-1 ring-inset ring-brand-100">
        <Info size={15} className="mt-0.5 shrink-0 text-brand-700" />
        <p className="text-[12.5px] leading-relaxed text-ink-600">
          Invitations are sent by email from Supabase Auth. If someone didn't receive theirs, ask them to use “Forgot password” on the sign-in page with the same
          email. Deactivating someone blocks sign-in immediately but keeps their name on past records. Nobody can change their own role, and only an owner can
          change another owner.
        </p>
      </div>

      <InviteStaffModal
        open={isNew}
        onClose={() => clear("new")}
        onInvited={(staffId, r) => {
          // Open new dermatologists straight away so their availability can be set.
          if (r === "dermatologist") setPendingOpen(staffId);
        }}
      />
      <StaffDetailPanel staffId={id} onClose={() => clear("id")} />
    </>
  );
}

function SummaryTile({ icon: Icon, label, value, onClick }: { icon: typeof UsersRound; label: string; value: number | undefined; onClick: () => void }) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      className="flex items-center gap-3 rounded-2xl bg-surface px-4 py-3.5 text-left shadow-card transition hover:-translate-y-px hover:shadow-card-hover"
    >
      <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-600/10">
        <Icon size={16} />
      </span>
      <span>
        <span className="block text-[12px] text-ink-500">{label}</span>
        <span className="block text-[20px] font-semibold leading-tight tracking-[-0.03em] text-ink-950 tabular">{value ?? "—"}</span>
      </span>
    </motion.button>
  );
}

function StatusBadge({ s }: { s: StaffRow }) {
  return s.is_active ? (
    <Badge tone="sage" size="sm" dot>
      Active
    </Badge>
  ) : (
    <Badge tone="neutral" size="sm" dot>
      Deactivated
    </Badge>
  );
}

/** From staff_auth_status(): invited but never signed in, or when they last signed in. */
function SignInStatus({ st, compact }: { st: StaffAuthStatus | undefined; compact?: boolean }) {
  if (!st) return compact ? null : <span className="text-[12px] text-ink-300">—</span>;
  if (!st.last_sign_in_at)
    return st.invited_at ? (
      <Badge tone="amber" size="sm" dot>
        Invited · not yet signed in
      </Badge>
    ) : (
      <span className="text-[12px] text-ink-400">Never signed in</span>
    );
  if (compact) return <span className="text-[11.5px] text-ink-400">Active {timeAgo(st.last_sign_in_at)}</span>;
  return (
    <span className="text-[12px] text-ink-500" title={formatDateTimeIST(st.last_sign_in_at)}>
      Last active {timeAgo(st.last_sign_in_at)}
    </span>
  );
}

function ToneDot({ tone, compact }: { tone: string | null; compact?: boolean }) {
  const t = toneOf(tone);
  if (!t) return compact ? null : <span className="text-[12px] text-ink-300">—</span>;
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] text-ink-500">
      <span className={cn("h-2.5 w-2.5 rounded-full", TONE_SWATCH[t].dot)} aria-hidden />
      {!compact && TONE_SWATCH[t].label}
    </span>
  );
}
