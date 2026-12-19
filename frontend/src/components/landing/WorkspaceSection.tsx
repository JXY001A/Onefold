/** 工作方式区块：一次研究如何沉淀为结论、知识页与长期记忆。 */
export default function WorkspaceSection() {
  const steps = [
    {
      no: "01",
      color: "primary",
      title: "提问与规划",
      text: "Agent 拆解问题并按需调用联网搜索、网页阅读、知识库检索与附件解析，过程与引用逐步呈现。",
    },
    {
      no: "02",
      color: "purple",
      title: "验证与沉淀",
      text: "把值得保留的结论保存为知识页草稿，预览确认后发布；支持 Markdown、单文件 HTML、版本与分类。",
    },
    {
      no: "03",
      color: "cyan",
      title: "复用与延续",
      text: "长期记忆记住你的项目与偏好，Skill 复用固定工作流，代码沙箱负责计算与文件处理。",
    },
  ] as const;

  const stepStyle: Record<(typeof steps)[number]["color"], string> = {
    primary: "border-cosmic-primary/30 text-cosmic-primary",
    purple: "border-cosmic-purple/30 text-cosmic-purple",
    cyan: "border-cosmic-cyan/30 text-cosmic-cyan",
  };

  return (
    <section
      data-landing-section
      id="workspace"
      className="relative flex min-h-full w-full flex-col justify-center border-t border-white/[0.06] py-12 lg:py-16"
    >
      <div className="mx-auto w-full max-w-[1320px] px-6 lg:px-12">
        <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12">
          <div className="flex flex-col gap-6 lg:col-span-5">
            <span className="font-mono text-[11px] uppercase tracking-widest text-cosmic-cyan">
              HOW IT WORKS
            </span>
            <h2 className="text-[28px] font-semibold leading-[1.22] tracking-tight text-cosmic-text lg:text-[36px]">
              一次研究，留下三层资产：结论、知识、记忆。
            </h2>
            <p className="text-[15px] leading-[1.7] text-cosmic-secondary">
              从一个具体问题开始，在同一个连续会话里完成检索、验证与整理。过程透明、来源可查，留下的内容下次还能继续使用。
            </p>
            <ul className="flex flex-col gap-4 pt-2">
              {steps.map((s) => (
                <li key={s.no} className="flex items-start gap-3">
                  <span
                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border bg-cosmic-card font-mono text-[11px] ${stepStyle[s.color]}`}
                  >
                    {s.no}
                  </span>
                  <span className="flex flex-col gap-0.5">
                    <span className="text-[14px] font-medium text-cosmic-text">{s.title}</span>
                    <span className="text-[13px] leading-[1.65] text-cosmic-secondary">{s.text}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="relative lg:col-span-7">
            <div
              className="pointer-events-none absolute -inset-4 rounded-3xl bg-gradient-to-tr from-cosmic-electric/15 via-cosmic-purple/12 to-cosmic-cyan/10 blur-2xl"
              aria-hidden="true"
            />
            <div className="relative overflow-hidden rounded-2xl border border-cosmic-primary/25 bg-cosmic-card p-4 shadow-2xl lg:p-5">
              <div className="flex items-center gap-2 border-b border-white/[0.06] pb-3">
                <span className="h-2 w-2 rounded-full bg-cosmic-cyan" />
                <span className="font-mono text-[11px] tracking-wider text-cosmic-muted">
                  研究对话 · 过程可追溯
                </span>
                <span className="ml-auto rounded-full border border-cosmic-primary/30 bg-cosmic-primary/10 px-2 py-0.5 font-mono text-[10px] text-cosmic-primary">
                  运行完成
                </span>
              </div>

              <div className="mt-4 flex flex-col gap-3">
                <div className="ml-auto max-w-[82%] rounded-xl border border-cosmic-primary/25 bg-cosmic-primary/10 px-3.5 py-2.5 text-[13px] leading-[1.6] text-cosmic-text">
                  对比混合检索与纯向量检索的召回差异，并整理成一份可复用的知识页。
                </div>

                <div className="flex flex-wrap gap-2">
                  {[
                    { label: "联网搜索", meta: "3 条结果", tone: "text-cosmic-cyan" },
                    { label: "检索知识库", meta: "命中 4 段", tone: "text-cosmic-purple" },
                    { label: "执行代码", meta: "exit 0", tone: "text-cosmic-primary" },
                  ].map((tool) => (
                    <span
                      key={tool.label}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.07] bg-cosmic-bg/70 px-2.5 py-1.5 font-mono text-[11px]"
                    >
                      <span className={tool.tone}>{tool.label}</span>
                      <span className="text-cosmic-muted">{tool.meta}</span>
                    </span>
                  ))}
                </div>

                <div className="rounded-xl border border-white/[0.07] bg-cosmic-bg/60 p-4">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] uppercase tracking-wider text-cosmic-cyan">
                      研究报告
                    </span>
                    <span className="font-mono text-[10px] text-cosmic-muted">2 处可核验引用</span>
                  </div>
                  <div className="mt-3 flex flex-col gap-2">
                    <div className="h-2 w-[86%] rounded-full bg-cosmic-text/70" />
                    <div className="h-2 w-[94%] rounded-full bg-cosmic-secondary/45" />
                    <div className="h-2 w-[72%] rounded-full bg-cosmic-secondary/35" />
                    <div className="h-2 w-[88%] rounded-full bg-cosmic-secondary/30" />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <span className="rounded-full border border-cosmic-cyan/30 bg-cosmic-cyan/10 px-2 py-0.5 font-mono text-[10px] text-cosmic-cyan">
                      来源 1
                    </span>
                    <span className="rounded-full border border-cosmic-purple/30 bg-cosmic-purple/10 px-2 py-0.5 font-mono text-[10px] text-cosmic-purple">
                      来源 2
                    </span>
                    <span className="ml-auto font-mono text-[10px] text-cosmic-muted">
                      工具调用 4 次 · 用时 18.6s
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {[
                    { label: "知识页草稿", value: "v3 · 待确认", tone: "text-cosmic-primary" },
                    { label: "长期记忆", value: "已更新 2 条", tone: "text-cosmic-cyan" },
                    { label: "上下文占用", value: "62% · 可洞察", tone: "text-cosmic-purple" },
                  ].map((item) => (
                    <div key={item.label} className="rounded-lg border border-white/[0.06] bg-cosmic-bg/50 px-3 py-2">
                      <div className={`font-mono text-[10px] uppercase tracking-wider ${item.tone}`}>{item.label}</div>
                      <div className="mt-1 text-[12px] text-cosmic-secondary">{item.value}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
