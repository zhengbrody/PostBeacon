import Link from "next/link";
import { bufferPublishingDisclosed, providerFallbackNotice } from "@/lib/privacy";

/** What the product does not do or promise, stated where a visitor can see it. */
export function Boundaries() {
  const lines = [
    {
      title: bufferPublishingDisclosed()
        ? "Nothing is posted without your approval"
        : "Nothing is posted automatically",
      body: bufferPublishingDisclosed()
        ? "You post and send from your own accounts, or approve one exact text, account and time for scheduling. PostBeacon contacts nobody on its own."
        : "You post and send from your own accounts. PostBeacon contacts nobody.",
    },
    {
      title: "No promise of customers or income",
      body: "PostBeacon helps you run one honest test at a time. Whether people try your product, or buy it, is not something it can promise.",
    },
    {
      title: "Results are what you record",
      body: "PostBeacon does not read your analytics and never fills in a number for you. If you record nothing, it says it does not know.",
    },
    {
      title: "Your page goes to the model you select",
      body: `PostBeacon fetches your page server-side and sends its text to the selected AI model. ${providerFallbackNotice()}`,
    },
  ];
  return (
    <section id="limits" className="border-y border-line/60 bg-surface/30">
      <div className="mx-auto max-w-3xl px-5 py-16">
        <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
          What PostBeacon does not do
        </h2>
        <dl className="mt-8 space-y-6">
          {lines.map((l) => (
            <div key={l.title}>
              <dt className="font-semibold">{l.title}</dt>
              <dd className="mt-1.5 text-base leading-relaxed text-neutral-400">
                {l.body}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-6 text-sm text-neutral-400">
          What is stored, where and for how long is on the{" "}
          <Link
            href="/privacy"
            className="inline-flex min-h-11 items-center underline hover:text-accent-300"
          >
            Privacy page
          </Link>
          .
        </p>
      </div>
    </section>
  );
}
