import { Button } from "@/components/ui/Button";

/** Asks before an offered sentence replaces what the founder typed. */
export function PrefillChoice({
  text,
  field,
  onReplace,
  onKeep,
}: {
  text: string;
  /** The field's label, as the form shows it. */
  field: string;
  onReplace: () => void;
  onKeep: () => void;
}) {
  return (
    <div
      role="group"
      aria-label={`Replace “${field}”?`}
      className="mt-2 rounded-md border border-line bg-surface-2/60 p-3"
    >
      <p className="text-[13px] text-neutral-300">
        You already typed something under “{field}”. Replace it with “{text}”?
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" touch onClick={onReplace}>
          Replace with this
        </Button>
        <Button size="sm" variant="ghost" touch onClick={onKeep}>
          Keep what I typed
        </Button>
      </div>
    </div>
  );
}
