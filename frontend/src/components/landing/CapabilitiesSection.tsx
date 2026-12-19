import AgentIllustration from "./AgentIllustration";
import KnowledgeIllustration from "./KnowledgeIllustration";
import MemoryIllustration from "./MemoryIllustration";
import ResearchIllustration from "./ResearchIllustration";
import SandboxIllustration from "./SandboxIllustration";

const SECTION_CLASS =
  "relative flex min-h-full w-full flex-col justify-center border-t border-white/[0.06] bg-cosmic-surface/40 py-8 lg:py-11";

const CARD_CLASS =
  "cosmic-card relative flex h-full flex-col gap-4 overflow-hidden rounded-2xl p-6 lg:p-7";

const ART_CLASS =
  "flex h-[170px] w-full items-center justify-center overflow-hidden rounded-xl border border-white/[0.05] bg-cosmic-bg/70";

function SectionIntro({
  step,
  title,
  desc,
}: {
  step: string;
  title: string;
  desc: string;
}) {
  return (
    <div className="flex max-w-[780px] flex-col gap-3">
      <span className="font-mono text-[11px] uppercase tracking-widest text-cosmic-primary">
        CORE CAPABILITIES · {step}
      </span>
      <h2 className="text-[28px] font-semibold tracking-tight text-cosmic-text lg:text-[36px]">
        {title}
      </h2>
      <p className="text-[15px] leading-[1.65] text-cosmic-secondary lg:text-[16px]">{desc}</p>
    </div>
  );
}

/** 能力屏 1：研究对话 + 个人知识库。 */
export function CapabilityResearchKnowledge() {
  return (
    <section id="capabilities" data-landing-section className={SECTION_CLASS}>
      <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-7 px-6 lg:px-12">
        <SectionIntro
          step="01 / 02"
          title="会研究，也会把结果沉淀下来。"
          desc="从联网检索到知识库引用，再到知识页草稿与发布，形成完整的研究闭环。"
        />
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <article className={CARD_CLASS}>
            <div className="flex items-center justify-between">
              <span className="font-mono text-[12px] tracking-wider text-cosmic-cyan">AI Research</span>
              <span className="font-mono text-[11px] text-cosmic-muted">01 · RESEARCH</span>
            </div>
            <h3 className="text-[22px] font-semibold text-cosmic-text">会检索、会阅读、会使用工具的研究 Agent</h3>
            <p className="text-[14px] leading-[1.7] text-cosmic-secondary">
              多轮自主规划，按需组合联网搜索、网页阅读、知识库检索与附件解析。回答带可核验引用，工具步骤、调用明细与耗时随时展开查看。
            </p>
            <div className={`${ART_CLASS} mt-auto`}>
              <ResearchIllustration />
            </div>
          </article>

          <article className={CARD_CLASS}>
            <div className="flex items-center justify-between">
              <span className="font-mono text-[12px] tracking-wider text-cosmic-purple">Knowledge Base</span>
              <span className="font-mono text-[11px] text-cosmic-muted">02 · KNOWLEDGE</span>
            </div>
            <h3 className="text-[22px] font-semibold text-cosmic-text">把结论沉淀成自己的知识页</h3>
            <p className="text-[14px] leading-[1.7] text-cosmic-secondary">
              支持 Markdown 与单文件 HTML，分类、专题集、标签、版本、导入与分享齐全。草稿先预览确认再发布，发布后进入关键词 / 语义检索与 RAG。
            </p>
            <div className={`${ART_CLASS} mt-auto`}>
              <KnowledgeIllustration />
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}

/** 能力屏 2：长期记忆 + Skill 与代码沙箱。 */
export function CapabilityMemoryTools() {
  return (
    <section data-landing-section className={SECTION_CLASS}>
      <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-7 px-6 lg:px-12">
        <SectionIntro
          step="03 / 04"
          title="记住你的背景，也能动手完成工作。"
          desc="长期记忆延续个人背景，Skill 与隔离沙箱把重复工作和计算交给可复用的能力。"
        />
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <article className={CARD_CLASS}>
            <div className="flex items-center justify-between">
              <span className="font-mono text-[12px] tracking-wider text-cosmic-cyan">Long-term Memory</span>
              <span className="font-mono text-[11px] text-cosmic-muted">03 · MEMORY</span>
            </div>
            <h3 className="text-[22px] font-semibold text-cosmic-text">记住你的背景，而不是每次重来</h3>
            <p className="text-[14px] leading-[1.7] text-cosmic-secondary">
              自动提炼身份、项目、目标、技能与偏好，形成可查看、可编辑、可关闭的长期记忆；后续会话自动带入相关背景。
            </p>
            <div className={`${ART_CLASS} mt-auto`}>
              <MemoryIllustration />
            </div>
          </article>

          <article className={CARD_CLASS}>
            <div className="flex items-center justify-between">
              <span className="font-mono text-[12px] tracking-wider text-cosmic-purple">Skills &amp; Sandbox</span>
              <span className="font-mono text-[11px] text-cosmic-muted">04 · TOOLS</span>
            </div>
            <h3 className="text-[22px] font-semibold text-cosmic-text">把重复工作交给可复用能力</h3>
            <p className="text-[14px] leading-[1.7] text-cosmic-secondary">
              安装和管理个人 / 公共 Skill；Python、Bash、Node 在隔离 Docker 沙箱运行，预装 numpy、pandas 与常用文档处理库，生成的文件可直接回传会话。
            </p>
            <div className={`${ART_CLASS} mt-auto`}>
              <SandboxIllustration />
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}

/** 能力屏 3：上下文洞察与可控性。 */
export function CapabilityContext() {
  return (
    <section data-landing-section className={SECTION_CLASS}>
      <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-7 px-6 lg:px-12">
        <SectionIntro
          step="05"
          title="过程透明，结果可控。"
          desc="上下文使用情况、每一轮的执行过程和每次发布确认都可见，便于核对来源与回滚。"
        />
        <div className="cosmic-card rounded-2xl p-6 lg:p-8">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-center">
            <div className="flex flex-col gap-3 lg:col-span-4">
              <div className="flex items-center gap-4">
                <span className="font-mono text-[12px] tracking-wider text-cosmic-primary">Context Insights</span>
                <span className="font-mono text-[11px] text-cosmic-muted">05 · CONTEXT</span>
              </div>
              <h3 className="text-[22px] font-semibold text-cosmic-text">看得见的上下文，可确认的每一步</h3>
              <p className="text-[14px] leading-[1.7] text-cosmic-secondary">
                右侧上下文洞察实时展示窗口构成、轮次时间线与上下文浏览器；知识页草稿发布、公共知识库上架与高风险操作都需要确认，来源、版本与索引状态可追踪。
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:col-span-8">
              {[
                { label: "上下文窗口", value: "系统 / 记忆 / RAG / 工具 / 历史预算实时拆解" },
                { label: "轮次时间线", value: "每轮增量、工具耗时与完整内容消耗对比" },
                { label: "确认与版本", value: "草稿预览确认 · 历史版本 · 回滚与索引状态" },
                { label: "可核验来源", value: "回答引用、网页与知识页来源可展开核对" },
              ].map((item) => (
                <div
                  key={item.label}
                  className="flex min-h-[116px] flex-col justify-between rounded-xl border border-white/[0.06] bg-cosmic-bg/70 p-4"
                >
                  <span className="font-mono text-[11px] uppercase tracking-wider text-cosmic-cyan">
                    {item.label}
                  </span>
                  <span className="text-[13px] leading-[1.65] text-cosmic-secondary">{item.value}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
