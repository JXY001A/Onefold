import { Link } from "react-router-dom";
import { useSwiper } from "swiper/react";
import type { Me } from "../../lib/auth";
import BrandLockup from "../layout/BrandLockup";

/** 落地页页脚（设计稿第 5 屏）；登录后隐藏「登录」入口。 */
export default function LandingFooter({ user }: { user: Me | null }) {
  const swiper = useSwiper();
  return (
    <footer className="w-full border-t border-white/[0.06] bg-cosmic-bg">
      <div className="mx-auto flex max-w-[1320px] flex-col items-start justify-between gap-6 px-6 py-8 sm:flex-row sm:items-center lg:px-12">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-3">
            <BrandLockup compact tone="cosmic" />
            <span className="text-[12px] text-cosmic-muted">© 2026</span>
          </div>
          <p className="text-[13px] text-cosmic-muted">个人 AI 研究工作台：检索、知识、记忆与工具。</p>
        </div>

        <div className="flex items-center gap-8">
          <button
            type="button"
            onClick={() => swiper.slideTo(1)}
            className="text-[13px] text-cosmic-secondary transition-colors hover:text-cosmic-text"
          >
            核心能力
          </button>
          <button
            type="button"
            onClick={() => swiper.slideTo(4)}
            className="text-[13px] text-cosmic-secondary transition-colors hover:text-cosmic-text"
          >
            工作方式
          </button>
          {!user && (
            <Link
              to="/login"
              className="text-[13px] text-cosmic-secondary transition-colors hover:text-cosmic-text"
            >
              登录
            </Link>
          )}
        </div>
      </div>
    </footer>
  );
}
