import { Link } from "react-router-dom";
import { ROLE_LABEL } from "../../lib/roles";
import type { Me } from "../../lib/auth";
import BrandLockup from "../layout/BrandLockup";
import NeuralCanvas from "./NeuralCanvas";

type Props = {
  /** 已登录用户；null 表示游客/未登录 */
  user: Me | null;
  /** 首次身份加载中：CTA 区先占位，避免闪现游客按钮 */
  authLoading: boolean;
};

const displayName = (user: Me) => user.username || user.email || "研究员";

/** Hero 区块：左文案 + CTA / 右侧三维神经网络宇宙。 */
export default function HeroSection({ user, authLoading }: Props) {
  return (
    <section
      data-landing-section
      className="relative flex min-h-full w-full flex-col justify-center overflow-hidden pb-10 pt-8 lg:pb-12 lg:pt-10"
    >
      <div className="mx-auto w-full max-w-[1320px] px-6 lg:px-12">
        <div className="mb-6 flex items-center lg:mb-8">
          <BrandLockup tone="cosmic" />
        </div>
        <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-[1.15fr_0.85fr] lg:gap-10">
          <div className="relative z-20 flex min-w-0 flex-col items-start gap-5">
            <div className="inline-flex items-center gap-2.5 rounded-full border border-cosmic-primary/25 bg-cosmic-card/80 px-3 py-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-cosmic-cyan animate-pulse" />
              <span className="font-mono text-[11px] uppercase tracking-widest text-cosmic-secondary">
                PERSONAL AI RESEARCH WORKSPACE
              </span>
            </div>

            <h1 className="text-[34px] font-semibold leading-[1.16] tracking-[-0.03em] text-cosmic-text sm:text-[42px] lg:whitespace-nowrap lg:text-[clamp(32px,3.7vw,48px)]">
              把问题
              <span className="bg-gradient-to-r from-cosmic-text via-cosmic-primary to-cosmic-purple bg-clip-text text-transparent">
                查清楚
              </span>
              ，把知识留下来。
            </h1>

            <p className="text-[15px] leading-[1.7] text-cosmic-secondary sm:text-[16px] lg:whitespace-nowrap lg:text-[clamp(14px,1.35vw,16px)]">
              联网检索、个人知识库、长期记忆与代码沙箱，在一个会话里协作。
            </p>

            <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap">
              {["联网检索", "个人知识库", "长期记忆", "Skill 沙箱", "上下文洞察"].map((item) => (
                <span
                  key={item}
                  className="whitespace-nowrap rounded-full border border-white/[0.06] bg-white/[0.02] px-2.5 py-1 text-[11px] leading-none text-cosmic-muted/90"
                >
                  {item}
                </span>
              ))}
            </div>

            {authLoading ? (
              <div className="min-h-[88px] w-full pt-1" aria-hidden="true" />
            ) : user ? (
              <div className="flex w-full flex-col items-start gap-3 pt-1">
                <p className="text-[15px] leading-[1.6] text-cosmic-secondary">
                  欢迎回来，<span className="font-medium text-cosmic-text">{displayName(user)}</span>
                  <span className="text-cosmic-muted"> · {ROLE_LABEL[user.role]}</span>
                </p>
                <Link
                  to="/chat"
                  className="btn-cosmic-primary inline-flex h-12 min-w-[184px] items-center justify-center gap-2 rounded-lg px-6 text-[15px] font-medium text-white"
                >
                  <span>进入工作台</span>
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    arrow_forward
                  </span>
                </Link>
              </div>
            ) : (
              <div className="flex w-full flex-col gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-3">
                  <Link
                    to="/chat"
                    className="btn-cosmic-primary inline-flex h-12 min-w-[184px] items-center justify-center gap-2 rounded-lg px-6 text-[15px] font-medium text-white"
                  >
                    <span>以游客身份开始</span>
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      arrow_forward
                    </span>
                  </Link>
                  <Link
                    to="/login"
                    className="btn-cosmic-secondary inline-flex h-12 min-w-[140px] items-center justify-center rounded-lg px-6 text-[15px] font-medium text-cosmic-text"
                  >
                    <span>注册 / 登录</span>
                  </Link>
                </div>
                <p className="text-[12px] leading-relaxed text-cosmic-muted">
                  无需注册即可体验完整研究流程；登录后可保存历史、个人知识库与长期记忆。
                </p>
              </div>
            )}
          </div>

          <div className="relative flex items-center justify-center">
            <div
              className="landing-pulse-slow pointer-events-none absolute h-[280px] w-[280px] rounded-full bg-gradient-to-tr from-cosmic-electric/20 via-cosmic-purple/15 to-cosmic-cyan/10 blur-[72px] sm:h-[380px] sm:w-[380px]"
              aria-hidden="true"
            />
            <div className="relative flex h-[280px] w-full max-w-[600px] items-center justify-center sm:h-[380px] lg:h-[430px]">
              <NeuralCanvas />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
