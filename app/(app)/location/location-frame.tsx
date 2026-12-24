/**
 * The full-height area above the bottom nav, shared by the page and its loading
 * state so nothing moves when the data arrives.
 *
 * `isolate` keeps Leaflet's layers, which use z-indexes up to 1000, underneath
 * the nav. The bottom offset is the nav's own height, a shade less than the 4rem
 * other pages reserve, which would leave a visible gap under the map.
 */
export function LocationFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="fixed inset-x-0 top-0 bottom-[calc(3.75rem+env(safe-area-inset-bottom))] isolate mx-auto flex max-w-md flex-col overflow-hidden">
      {children}
    </div>
  );
}
