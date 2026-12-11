import dynamic from "next/dynamic";
import { Hero } from "@/components/sections/Hero";

const About = dynamic(() => import("@/components/sections/About").then((m) => m.About));
const Projects = dynamic(() => import("@/components/sections/Projects").then((m) => m.Projects));
const Toolkit = dynamic(() => import("@/components/sections/Toolkit").then((m) => m.Toolkit));
const Journey = dynamic(() => import("@/components/sections/Journey").then((m) => m.Journey));
const Beyond = dynamic(() => import("@/components/sections/Beyond").then((m) => m.Beyond));
const Aspirations = dynamic(() => import("@/components/sections/Aspirations").then((m) => m.Aspirations));
const Contact = dynamic(() => import("@/components/sections/Contact").then((m) => m.Contact));

export default function HomePage() {
  return (
    <main id="main-content">
      <Hero />
      <About />
      <Projects />
      <Toolkit />
      <Journey />
      <Beyond />
      <Aspirations />
      <Contact />
    </main>
  );
}
