import { Field } from "@/components/ui/Field";
import type { ProductProfile } from "@/lib/types";

function DiagRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[10rem_1fr] sm:gap-3">
      <dt className="text-xs text-neutral-500">{label}</dt>
      <dd className="text-neutral-100">{value}</dd>
    </div>
  );
}

/**
 * The content of Diagnose's "Edit the diagnosis" row: how PostBeacon read the
 * page (an interpretation, said as one) and the profile fields the founder can
 * correct. It has no buttons of its own; the page's one action sits above it.
 */
export function ProfileForm({
  profile,
  setProfile,
}: {
  profile: ProductProfile;
  setProfile: (p: ProductProfile) => void;
}) {
  const set = (patch: Partial<ProductProfile>) => setProfile({ ...profile, ...patch });
  const diagnosis = profile.whatItIs || profile.whyCare || profile.useCase;

  return (
    <div className="space-y-5">
      {diagnosis && (
        <div>
          <p className="mb-3 text-xs text-neutral-400">
            This is PostBeacon&apos;s interpretation of the page, not a quoted claim. The
            verified facts and your corrections remain the source of truth.
          </p>
          <dl className="space-y-3 text-sm">
            {profile.whatItIs && (
              <DiagRow label="What it really is" value={profile.whatItIs} />
            )}
            {profile.whyCare && (
              <DiagRow label="Why anyone cares" value={profile.whyCare} />
            )}
            {profile.useCase && (
              <DiagRow label="The moment it's used" value={profile.useCase} />
            )}
          </dl>
          {profile.confidence !== "high" && profile.confidenceNote && (
            <p className="mt-3 text-xs text-neutral-400">
              ⚠ Inferred: {profile.confidenceNote}
            </p>
          )}
        </div>
      )}

      <div className={diagnosis ? "border-t border-line pt-5" : undefined}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" value={profile.name} onChange={(v) => set({ name: v })} />
          <Field
            label="Tagline"
            value={profile.tagline}
            onChange={(v) => set({ tagline: v })}
          />
          <Field
            label="Audience"
            value={profile.audience}
            onChange={(v) => set({ audience: v })}
          />
          <Field
            label="Category"
            value={profile.category}
            onChange={(v) => set({ category: v })}
          />
        </div>
        <Field
          className="mt-4"
          label="Value proposition"
          textarea
          value={profile.valueProp}
          onChange={(v) => set({ valueProp: v })}
        />
        <Field
          className="mt-4"
          label="Differentiators (comma-separated)"
          value={profile.differentiators?.join(", ") ?? ""}
          onChange={(v) =>
            set({
              differentiators: v
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
            })
          }
        />
      </div>
    </div>
  );
}
