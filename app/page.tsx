import { Nav } from "@/components/landing/Nav";
import { Hero } from "@/components/landing/Hero";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { Boundaries } from "@/components/landing/Boundaries";
import { FAQ } from "@/components/landing/FAQ";
import { Footer } from "@/components/landing/Footer";

export default function LandingPage() {
  return (
    <>
      <Nav />
      <Hero />
      <HowItWorks />
      <Boundaries />
      {/* Pricing hidden during beta — everything is free/open. Re-add <Pricing /> to monetize. */}
      <FAQ />
      <Footer />
    </>
  );
}
