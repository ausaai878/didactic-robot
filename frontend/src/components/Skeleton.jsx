/**
 * Skeleton loader components.
 *
 * These replace blank screens while data is loading, giving users the
 * perception that the page is already rendering. Research consistently shows
 * skeleton screens feel faster than spinners even when load time is identical.
 *
 * Usage:
 *   <SkeletonLine />                    — single text line
 *   <SkeletonCard />                    — card-shaped block
 *   <SkeletonTable rows={5} cols={4} /> — table rows
 *   <SkeletonDashboard />               — full dashboard layout
 */

// Base pulse animation class — reused by all skeleton shapes
const pulse = 'animate-pulse bg-gray-200 rounded';

/** Single line of text */
export function SkeletonLine({ width = 'w-full', height = 'h-4', className = '' }) {
  return <div className={`${pulse} ${width} ${height} ${className}`} />;
}

/** Avatar / icon circle */
export function SkeletonCircle({ size = 'w-10 h-10' }) {
  return <div className={`${pulse} rounded-full ${size}`} />;
}

/** Generic card block */
export function SkeletonCard({ className = '' }) {
  return (
    <div className={`bg-white rounded-2xl p-5 shadow-sm border border-gray-100 ${className}`}>
      <div className="flex items-center gap-3 mb-4">
        <SkeletonCircle size="w-10 h-10" />
        <div className="flex-1 space-y-2">
          <SkeletonLine width="w-1/2" height="h-4" />
          <SkeletonLine width="w-1/3" height="h-3" />
        </div>
      </div>
      <div className="space-y-2">
        <SkeletonLine height="h-3" />
        <SkeletonLine width="w-4/5" height="h-3" />
        <SkeletonLine width="w-3/5" height="h-3" />
      </div>
    </div>
  );
}

/** Table rows skeleton */
export function SkeletonTable({ rows = 5, cols = 4 }) {
  return (
    <div className="space-y-2">
      {/* Header */}
      <div className={`grid gap-4`} style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
        {Array.from({ length: cols }).map((_, i) => (
          <SkeletonLine key={i} height="h-3" width="w-3/4" />
        ))}
      </div>
      {/* Rows */}
      {Array.from({ length: rows }).map((_, rowIdx) => (
        <div
          key={rowIdx}
          className={`grid gap-4 py-3 border-t border-gray-100`}
          style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}
        >
          {Array.from({ length: cols }).map((_, colIdx) => (
            <SkeletonLine
              key={colIdx}
              height="h-4"
              width={colIdx === 0 ? 'w-full' : 'w-2/3'}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Dashboard page skeleton — matches the general layout of student/teacher/admin dashboards */
export function SkeletonDashboard() {
  return (
    <div className="space-y-6 animate-pulse">
      {/* Page title */}
      <div className="space-y-2">
        <div className={`${pulse} h-7 w-48`} />
        <div className={`${pulse} h-4 w-72`} />
      </div>
      {/* Stat cards row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 space-y-3">
            <div className={`${pulse} h-8 w-8 rounded-xl`} />
            <div className={`${pulse} h-6 w-16`} />
            <div className={`${pulse} h-3 w-24`} />
          </div>
        ))}
      </div>
      {/* Content cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <SkeletonCard key={i} />
        ))}
      </div>
    </div>
  );
}

/** List page skeleton — for pages like AdminUsersPage, AdminBatchesPage */
export function SkeletonListPage({ rows = 6 }) {
  return (
    <div className="space-y-4 animate-pulse">
      {/* Header + search bar */}
      <div className="flex items-center justify-between">
        <div className={`${pulse} h-7 w-40`} />
        <div className={`${pulse} h-9 w-48 rounded-xl`} />
      </div>
      {/* Filter row */}
      <div className="flex gap-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className={`${pulse} h-9 w-28 rounded-xl`} />
        ))}
      </div>
      {/* Table */}
      <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
        <SkeletonTable rows={rows} cols={4} />
      </div>
    </div>
  );
}
