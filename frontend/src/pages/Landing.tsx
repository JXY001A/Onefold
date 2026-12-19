import "../components/landing/landing.css";
import "swiper/css";
import "swiper/css/pagination";
import { Keyboard, Mousewheel, Pagination } from "swiper/modules";
import { Swiper, SwiperSlide } from "swiper/react";
import {
  CapabilityContext,
  CapabilityMemoryTools,
  CapabilityResearchKnowledge,
} from "../components/landing/CapabilitiesSection";
import EntrySection from "../components/landing/EntrySection";
import HeroSection from "../components/landing/HeroSection";
import LandingFooter from "../components/landing/LandingFooter";
import WorkspaceSection from "../components/landing/WorkspaceSection";
import { useAuth } from "../context/AuthContext";

/** 品牌欢迎页：固定深色，独立于应用外壳与主题体系。
 * 使用 Swiper 纵向整屏分页，一屏一个主题；滚轮/键盘/触摸/分页点均可切换。 */
export default function Landing() {
  const { me, loading } = useAuth();
  const user = me?.kind === "user" ? me : null;
  const reducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  return (
    <div className="landing-root relative h-[100dvh] overflow-hidden bg-cosmic-bg text-cosmic-text antialiased selection:bg-cosmic-primary/30 selection:text-cosmic-text">
      <div className="landing-ambient pointer-events-none fixed inset-0 z-0" aria-hidden="true" />
      <main className="relative z-10 h-full w-full">
        <Swiper
          direction="vertical"
          slidesPerView={1}
          speed={reducedMotion ? 0 : 650}
          resistanceRatio={0.65}
          mousewheel={{ forceToAxis: true, releaseOnEdges: true, thresholdDelta: 25, thresholdTime: 300 }}
          keyboard={{ enabled: true, onlyInViewport: true }}
          pagination={{ clickable: true }}
          modules={[Mousewheel, Keyboard, Pagination]}
          className="landing-swiper h-full w-full"
        >
          <SwiperSlide className="!h-full overflow-y-auto">
            <HeroSection user={user} authLoading={loading} />
          </SwiperSlide>
          <SwiperSlide className="!h-full overflow-y-auto">
            <CapabilityResearchKnowledge />
          </SwiperSlide>
          <SwiperSlide className="!h-full overflow-y-auto">
            <CapabilityMemoryTools />
          </SwiperSlide>
          <SwiperSlide className="!h-full overflow-y-auto">
            <CapabilityContext />
          </SwiperSlide>
          <SwiperSlide className="!h-full overflow-y-auto">
            <WorkspaceSection />
          </SwiperSlide>
          <SwiperSlide className="!h-full overflow-y-auto">
            <div className="flex min-h-full flex-col">
              <EntrySection user={user} />
              <LandingFooter user={user} />
            </div>
          </SwiperSlide>
        </Swiper>
      </main>
    </div>
  );
}
