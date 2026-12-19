import { Link } from "react-router-dom";
import type { Me } from "../../lib/auth";
import { ROLE_LABEL } from "../../lib/roles";

const displayName = (user: Me) => user.username || user.email || "研究员";

/** 入口区块：游客态为双卡（游客体验 / 注册登录）；登录态合并为单张「继续研究」卡。 */
export default function EntrySection({ user }: { user: Me | null }) {
  return (
    <section
      id="entry"
      className="relative flex w-full flex-1 flex-col justify-center border-t border-white/[0.06] bg-cosmic-surface/50 py-10 lg:py-14"
    >
      <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-8 px-6 lg:px-12">
        <div className="mx-auto flex max-w-[780px] flex-col gap-3 text-center">
          <h2 className="text-[30px] font-semibold tracking-tight text-cosmic-text lg:text-[40px]">
            从一个具体问题开始。
          </h2>
          <p className="text-[16px] text-cosmic-secondary">
            检索资料、使用工具、沉淀知识，让每一次研究都留下可复用的结果。
          </p>
        </div>

        {user ? (
          <div className="mx-auto w-full max-w-[520px]">
            <div className="cosmic-card flex flex-col justify-between gap-8 rounded-2xl p-6 lg:p-7">
              <div className="flex flex-col gap-2">
                <span className="font-mono text-[11px] uppercase tracking-wider text-cosmic-cyan">
                  WELCOME BACK
                </span>
                <h3 className="text-[22px] font-semibold text-cosmic-text">继续你的研究</h3>
                <p className="text-[14px] leading-[1.7] text-cosmic-secondary">
                  {displayName(user)} · {ROLE_LABEL[user.role]}，历史会话、知识库与长期记忆已就绪。
                </p>
              </div>
              <div>
                <Link
                  to="/chat"
                  className="btn-cosmic-primary inline-flex h-12 w-full min-w-[184px] items-center justify-center gap-2 rounded-lg px-6 text-[15px] font-medium text-white sm:w-auto"
                >
                  <span>进入工作台</span>
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    arrow_forward
                  </span>
                </Link>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <div className="cosmic-card flex flex-col justify-between gap-8 rounded-2xl p-6 lg:p-7">
              <div className="flex flex-col gap-2">
                <span className="font-mono text-[11px] uppercase tracking-wider text-cosmic-cyan">
                  GUEST ACCESS
                </span>
                <h3 className="text-[22px] font-semibold text-cosmic-text">游客体验</h3>
                <p className="text-[14px] leading-[1.7] text-cosmic-secondary">
                  无需注册，直接体验研究对话、联网检索、知识库检索与基础工具；当前访客会话内保留研究历史。
                </p>
              </div>
              <div>
                <Link
                  to="/chat"
                  className="btn-cosmic-primary inline-flex h-12 w-full min-w-[184px] items-center justify-center gap-2 rounded-lg px-6 text-[15px] font-medium text-white sm:w-auto"
                >
                  <span>以游客身份开始</span>
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    arrow_forward
                  </span>
                </Link>
              </div>
            </div>

            <div className="cosmic-card flex flex-col justify-between gap-8 rounded-2xl p-6 lg:p-7">
              <div className="flex flex-col gap-2">
                <span className="font-mono text-[11px] uppercase tracking-wider text-cosmic-purple">
                  PERSONAL WORKSPACE
                </span>
                <h3 className="text-[22px] font-semibold text-cosmic-text">注册 / 登录</h3>
                <p className="text-[14px] leading-[1.7] text-cosmic-secondary">
                  保存会话与文件，拥有个人知识库、长期记忆与 Skill；支持发布知识页、分享与复用工作流。
                </p>
              </div>
              <div>
                <Link
                  to="/login"
                  className="btn-cosmic-secondary inline-flex h-12 w-full min-w-[164px] items-center justify-center rounded-lg px-6 text-[15px] font-medium text-cosmic-text sm:w-auto"
                >
                  <span>注册 / 登录</span>
                </Link>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
