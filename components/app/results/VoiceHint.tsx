import { lintVoice } from "@/lib/voice";

const MAX_SHOWN = 6;

/**
 * Non-blocking style hint beside a draft: the exact words that read as
 * marketing copy. It never gates Copy or publish; the truth check does that.
 */
export function VoiceHint({ text }: { text: string }) {
  const seen = new Set<string>();
  const matches = lintVoice(text)
    .map((hit) => hit.match)
    .filter((match) => {
      const key = match.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  if (!matches.length) return null;
  const shown = matches.slice(0, MAX_SHOWN);

  return (
    <p
      role="note"
      className="rounded-lg border border-line px-3 py-2 text-xs leading-relaxed text-neutral-400"
    >
      <span className="font-medium text-neutral-200">Sounds like marketing copy: </span>
      {shown.map((match) => `“${match}”`).join(", ")}
      {matches.length > shown.length && ` and ${matches.length - shown.length} more`}. Say
      the concrete thing instead: what it does, the step, or a real number. Style hint only;
      it does not block copying or publishing.
    </p>
  );
}
