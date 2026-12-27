export function Skeleton({ className = "" }) {
  return (
    <div
      className={`animate-pulse rounded-md bg-elevated ${className}`}
      aria-hidden="true"
    />
  );
}

export function ScoreSkeleton() {
  return (
    <div className="space-y-4 border-b border-line pb-6">
      <div className="flex items-center gap-3">
        <Skeleton className="h-5 w-16" />
        <Skeleton className="h-4 w-36" />
      </div>
      <div className="flex items-baseline gap-4">
        <Skeleton className="h-14 w-44" />
        <Skeleton className="h-6 w-20" />
      </div>
      <div className="flex gap-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-8 w-8 rounded-full" />
        ))}
      </div>
    </div>
  );
}

export function RowSkeleton({ count = 4 }) {
  return (
    <div className="divide-y divide-line border-y border-line">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex items-center justify-between py-3.5">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-4 w-16" />
        </div>
      ))}
    </div>
  );
}

export default Skeleton;
