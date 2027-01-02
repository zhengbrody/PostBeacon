import Link from "next/link";
import { ButtonLink } from "@/components/ui/Button";
import { bufferPublishingDisclosed } from "@/lib/privacy";
import { PRIMARY_CTA } from "./copy";

export function Footer() {
  return (
    <footer className="border-t border-line/60">
      <div className="mx-auto max-w-5xl px-5 py-16 text-center">
        <h2 className="text-2xl font-bold tracking-tight">Start with your product link.</h2>
        <p className="mx-auto mt-3 max-w-md text-base leading-relaxed text-neutral-400">
          One suggestion and one checked draft first. You decide whether to post it.
        </p>
        <ButtonLink href={PRIMARY_CTA.href} className="mt-6 min-h-11">
          {PRIMARY_CTA.label}
        </ButtonLink>
        <div className="mt-10 flex justify-center gap-2 text-sm text-neutral-400">
          <Link
            href="/privacy"
            className="inline-flex min-h-11 items-center px-2 hover:text-neutral-200"
          >
            Privacy
          </Link>
          <Link
            href="/terms"
            className="inline-flex min-h-11 items-center px-2 hover:text-neutral-200"
          >
            Terms
          </Link>
          <Link
            href="/subprocessors"
            className="inline-flex min-h-11 items-center px-2 hover:text-neutral-200"
          >
            Data vendors
          </Link>
        </div>
        <p className="mt-4 text-xs text-neutral-500">
          © {new Date().getFullYear()} PostBeacon · postbeacon.app ·{" "}
          {bufferPublishingDisclosed() ? "No unapproved posting." : "No auto-posting."}{" "}
          PostBeacon does not train on your content; your selected AI provider’s policy
          applies.
        </p>
      </div>
    </footer>
  );
}
