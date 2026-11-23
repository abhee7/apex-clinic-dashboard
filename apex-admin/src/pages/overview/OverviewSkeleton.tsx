import { Skeleton, SkeletonCard } from "@/components/ui";

function KpiSkeleton() {
  return (
    <div className="rounded-2xl bg-surface p-5 shadow-card">
      <div className="flex items-center justify-between">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-7 w-7 rounded-lg" />
      </div>
      <div className="mt-4 flex items-end justify-between gap-3">
        <div className="space-y-2.5">
          <Skeleton className="h-7 w-24" />
          <Skeleton className="h-3 w-20" />
        </div>
        <Skeleton className="h-9 w-[92px] rounded-md" />
      </div>
    </div>
  );
}

export function OverviewSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading overview" className="space-y-4 lg:space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:gap-5 xl:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <KpiSkeleton key={i} />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12 lg:gap-5">
        <SkeletonCard chart className="md:col-span-12 xl:col-span-8" />
        <SkeletonCard lines={6} className="md:col-span-12 xl:col-span-4" />
        <SkeletonCard chart className="md:col-span-6 xl:col-span-4" />
        <SkeletonCard chart className="md:col-span-6 xl:col-span-4" />
        <SkeletonCard chart className="md:col-span-12 xl:col-span-4" />
      </div>
    </div>
  );
}
