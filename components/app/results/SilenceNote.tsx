import type { SilenceReadout } from "@/lib/silenceReadout";

/**
 * What a result with no response does and does not show. It sits under the
 * step that already follows a result: it explains, and names the one smallest
 * thing to do inside that step. It never offers a second recommendation.
 */
export function SilenceNote({ readout }: { readout: SilenceReadout }) {
  const open = readout.causes.filter((cause) => cause.state === "cannot-rule-out");
  const closed = readout.causes.filter((cause) => cause.state === "less-likely");
  return (
    <div
      role="note"
      aria-label="What no response does and does not show"
      className="mt-3 rounded-lg border border-line p-3 text-xs leading-relaxed text-neutral-300"
    >
      <p className="font-medium text-neutral-100">{readout.headline}</p>
      <p className="mt-1">
        {readout.recorded} {readout.reachNote}
      </p>
      <p className="mt-2 text-neutral-400">What this cannot rule out yet:</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        {open.map((cause) => (
          <li key={cause.cause} className="break-words">
            <span className="text-neutral-200">{cause.label}.</span> {cause.why}
          </li>
        ))}
      </ul>
      {closed.length > 0 && (
        <details className="mt-2">
          <summary className="min-h-11 cursor-pointer py-1 text-neutral-400 sm:min-h-0">
            Less likely from what you recorded ({closed.length})
          </summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {closed.map((cause) => (
              <li key={cause.cause} className="break-words">
                <span className="text-neutral-200">{cause.label}.</span> {cause.why}
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="mt-2">
        <span className="text-neutral-500">Smallest thing to do first: </span>
        {readout.adjustment.text}
      </p>
    </div>
  );
}
