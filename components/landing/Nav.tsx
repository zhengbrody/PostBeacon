import Link from "next/link";
import { ButtonLink } from "@/components/ui/Button";
import { SignIn } from "@/components/app/SignIn";

const LINKS = [
  { href: "#how", label: "How it works" },
  { href: "#limits", label: "What it does not do" },
  { href: "#faq", label: "Questions" },
];

export function Nav() {
  return (
    <nav className="sticky top-0 z-50 border-b border-line/60 bg-ink/80 backdrop-blur">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-2">
        <Link
          href="/"
          className="inline-flex min-h-11 items-center text-lg font-bold tracking-tight"
        >
          Post<span className="text-accent-400">Beacon</span>
        </Link>
        <div className="flex items-center gap-1 text-sm">
          {LINKS.map((l) => (
            <a
              key={l.href}
              href={l.href}
              className="hidden min-h-11 items-center rounded-lg px-3 text-neutral-300 hover:text-white md:inline-flex"
            >
              {l.label}
            </a>
          ))}
          <div className="ml-1 hidden md:block">
            <SignIn />
          </div>
          {/* Outline: the page's one filled button is the hero's or the footer's. */}
          <ButtonLink href="/app" variant="outline" className="ml-2 min-h-11">
            Open app
          </ButtonLink>
        </div>
      </div>
    </nav>
  );
}
