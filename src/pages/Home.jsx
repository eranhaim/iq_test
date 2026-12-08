import { useEffect } from "react";
import SiteHeader from "../components/SiteHeader";
import SiteFooter from "../components/SiteFooter";
import Hero from "../components/home/Hero";
import HowItWorks from "../components/home/HowItWorks";
import Insights from "../components/home/Insights";
import Blueprint from "../components/home/Blueprint";
import Certificate from "../components/home/Certificate";
import Training from "../components/home/Training";
import Pricing from "../components/home/Pricing";
import Faq from "../components/home/Faq";
import Cta from "../components/home/Cta";

export default function Home() {
  useEffect(() => {
    document.title = "yourIQ";
  }, []);

  return (
    <>
      <SiteHeader />
      <main>
        <Hero />
        <HowItWorks />
        <Insights />
        <Blueprint />
        <Certificate />
        <Training />
        <Pricing />
        <Faq />
        <Cta />
      </main>
      <SiteFooter />
    </>
  );
}
