import {
  accountsConfigured,
  guestPreviewConfigured,
  providerFallbackNotice,
} from "@/lib/privacy";
import { PLATFORMS } from "@/lib/platforms";

const dataLocationAnswer = guestPreviewConfigured()
  ? "Before sign-in, the one-channel preview is processed by the server and AI provider but is not written to the project database. Its result stays in this browser for up to one hour for an explicit sign-in handoff. You can edit and copy the draft there; your edits stay in the browser and are not sent to PostBeacon. Signed-in projects use owner-only Supabase rows. You can export or delete your account data in the app."
  : accountsConfigured()
    ? "The fictional walkthrough is never saved. Your own plans are saved only after sign-in, in owner-only Supabase rows. You can export or delete your account data in the app."
    : "In local-only mode, the current draft stays in your browser's localStorage. Clear it from the start step or clear browser data.";

const FAQS = [
  {
    q: "Does PostBeacon post for me automatically?",
    a: "No — and that's deliberate. PostBeacon prepares and truth-checks the draft, but you review every change and publish it yourself. Confirming the publish starts the 24h/72h result loop.",
  },
  {
    q: "How does it know which platforms are right for my product?",
    a: `It builds a fact ledger from your URL, then scores ${PLATFORMS.length} platforms for audience, intent, native-content fit, founder access, and risk. You get one suggestion first; the full ranking stays available in the workspace.`,
  },
  {
    q: "Will it get me customers?",
    a: "Nobody can promise that, and PostBeacon does not. It helps you put one honest, specific post or message in front of people who might care, and then shows you what came back. The only results it reports are the ones you record.",
  },
  {
    q: "Is this another marketing report I use once?",
    a: "No. The initial analysis opens into a workspace: prepare one experiment, publish manually, record the 24h and 72h signals, receive an explainable verdict, then act on the next experiment. The product becomes more useful as your project accumulates real evidence.",
  },
  {
    q: "I shipped an update. Do I need a full plan to tell people?",
    a: "No. After you sign in and PostBeacon has read your product page, you can skip the channel ranking. Tell it what you shipped, who should try it and what you want to hear back. It drafts one invitation from the facts it verified, or you write it yourself. A change that is not public yet gets a personal message only, no public post. The wording has to pass the truth check before you confirm it, and you post and send it by hand: PostBeacon sends nothing.",
  },
  {
    q: "Which AI model does it use?",
    a: `OpenAI or DeepSeek in the current beta — you choose the primary from whatever the deployment has configured. ${providerFallbackNotice()} The picker and Privacy page explain what data is sent.`,
  },
  {
    q: "Where does my data live?",
    a: dataLocationAnswer,
  },
  {
    q: "Who is it for?",
    a: "Independent founders who build with AI coding tools and have a live product that needs its first users. It is not a content machine, and not another plan you still have to translate into action.",
  },
];

export function FAQ() {
  return (
    <section id="faq" className="mx-auto max-w-3xl px-5 py-16">
      <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Questions</h2>
      <div className="mt-8 divide-y divide-line">
        {FAQS.map((f) => (
          <details key={f.q} className="group py-2">
            <summary className="cursor-pointer list-none font-medium text-neutral-100 marker:content-none">
              <span className="flex min-h-11 items-center justify-between gap-4">
                {f.q}
                <span
                  aria-hidden
                  className="text-neutral-500 transition-transform group-open:rotate-45 motion-reduce:transition-none"
                >
                  +
                </span>
              </span>
            </summary>
            <p className="pb-3 text-base leading-relaxed text-neutral-400">{f.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
