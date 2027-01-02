import { ButtonLink } from "@/components/ui/Button";
import { bufferPublishingDisclosed } from "@/lib/privacy";
import { AUDIENCE, HEADLINE, PRIMARY_CTA, SECONDARY_CTA, SUBLINE } from "./copy";

export function Hero() {
  return (
    <section className="mx-auto max-w-3xl px-5 pb-16 pt-16 text-center sm:pt-24">
      <p className="text-sm font-medium text-accent-300">{AUDIENCE}</p>
      <h1 className="mt-4 text-4xl font-bold leading-tight tracking-tight sm:text-6xl">
        {HEADLINE[0]}
        <br />
        {HEADLINE[1]}
      </h1>
      <p className="mx-auto mt-6 max-w-xl text-base leading-relaxed text-neutral-300 sm:text-lg">
        {SUBLINE}
      </p>
      <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
        <ButtonLink href={PRIMARY_CTA.href} className="min-h-11">
          {PRIMARY_CTA.label}
        </ButtonLink>
        <ButtonLink href={SECONDARY_CTA.href} variant="outline" className="min-h-11">
          {SECONDARY_CTA.label}
        </ButtonLink>
      </div>
      <p className="mx-auto mt-5 max-w-md text-sm leading-relaxed text-neutral-400">
        Free during the beta.{" "}
        {bufferPublishingDisclosed()
          ? "Nothing is posted without your approval of the exact text."
          : "Nothing is posted automatically."}{" "}
        Every draft is checked against what your page says.
      </p>
    </section>
  );
}
