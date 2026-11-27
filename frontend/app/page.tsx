import { Hero } from "./hero";
import { LandingFooter, ProductStory } from "./product-story";

export default function Home() {
  return (
    <>
      <main>
        <Hero />
        <ProductStory />
      </main>
      <LandingFooter />
    </>
  );
}
