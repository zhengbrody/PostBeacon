import type { AppNavId, AppNavItem } from "@/lib/appNav";

type OnSelect = (id: AppNavId) => void;

function Count({ value }: { value: number }) {
  return (
    <span className="min-w-5 rounded-full bg-accent-600/20 px-1.5 text-center text-[13px] font-semibold text-accent-200">
      <span className="sr-only">, </span>
      {value}
      <span className="sr-only"> waiting</span>
    </span>
  );
}

/** The workspace navigation from `lg` up; the page places it in its sticky column. */
export function AppSidebar({
  items,
  onSelect,
}: {
  items: AppNavItem[];
  onSelect: OnSelect;
}) {
  return (
    <nav aria-label="Workspace" className="mt-6">
      <ul className="space-y-1">
        {items.map((item) => (
          <li
            key={item.id}
            className={item.id === "setup" ? "mt-3 border-t border-line pt-3" : undefined}
          >
            <button
              type="button"
              disabled={!item.enabled}
              aria-current={item.active ? "page" : undefined}
              onClick={() => onSelect(item.id)}
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-[15px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                item.active
                  ? "bg-accent-600/15 text-accent-200"
                  : "text-neutral-400 hover:bg-white/5 hover:text-neutral-100"
              }`}
            >
              {item.label}
              {typeof item.count === "number" && <Count value={item.count} />}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * The same items below `lg`: a fixed bar of the four surfaces, each at least
 * 56 px tall; Product lives in the page header there.
 * The page renders it after the content, so focus reaches it last, and only
 * one of the two "Workspace" navs is displayed at any width.
 */
export function AppBottomBar({
  items,
  onSelect,
}: {
  items: AppNavItem[];
  onSelect: OnSelect;
}) {
  const surfaces = items.filter((item) => item.id !== "setup");
  return (
    <nav
      aria-label="Workspace"
      className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
    >
      <ul
        className="mx-auto grid max-w-xl"
        style={{ gridTemplateColumns: `repeat(${surfaces.length}, minmax(0, 1fr))` }}
      >
        {surfaces.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              disabled={!item.enabled}
              aria-current={item.active ? "page" : undefined}
              onClick={() => onSelect(item.id)}
              className={`flex min-h-14 w-full items-center justify-center gap-1 border-t-2 px-1 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                item.active
                  ? "border-accent-500 text-accent-300"
                  : "border-transparent text-neutral-400 hover:text-neutral-100"
              }`}
            >
              {item.label}
              {typeof item.count === "number" && <Count value={item.count} />}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Product (the setup steps) below `lg`, rendered in the page header row. */
export function ProductNavLink({
  item,
  onSelect,
}: {
  item: AppNavItem;
  onSelect: OnSelect;
}) {
  return (
    <nav aria-label="Product" className="no-print lg:hidden">
      <button
        type="button"
        disabled={!item.enabled}
        aria-current={item.active ? "page" : undefined}
        onClick={() => onSelect(item.id)}
        className={`inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
          item.active
            ? "bg-accent-600/15 text-accent-200"
            : "text-neutral-400 hover:bg-white/5 hover:text-neutral-100"
        }`}
      >
        {item.label}
      </button>
    </nav>
  );
}
