import Icon from "../../ui/Icon";

type Property = {
  type?: string;
  description?: string;
  enum?: unknown[];
};

type Schema = {
  function?: {
    description?: string;
    parameters?: {
      properties?: Record<string, Property>;
      required?: string[];
    };
  };
};

/** 工具定义按“描述 + 参数”渲染，不再直接铺原始 JSON。 */
export default function ToolSchemaView({ text }: { text: string }) {
  let schema: Schema;
  try {
    schema = JSON.parse(text) as Schema;
  } catch {
    return <pre className="whitespace-pre-wrap break-words font-mono text-mono-sm">{text}</pre>;
  }
  const fn = schema.function ?? {};
  const parameters = fn.parameters ?? {};
  const entries = Object.entries(parameters.properties ?? {});
  const required = new Set(parameters.required ?? []);
  return (
    <div className="flex flex-col gap-gutter-sm">
      <section>
        <div className="mb-1 font-label text-label-sm text-light-outline dark:text-dark-outline">描述</div>
        <p className="font-body text-label-sm text-light-on-surface dark:text-dark-on-surface">
          {fn.description || "未提供描述。"}
        </p>
      </section>
      <section>
        <div className="mb-1 flex items-center justify-between gap-gutter-sm">
          <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">参数</span>
          <span className="font-mono text-mono-sm text-light-outline dark:text-dark-outline">{entries.length}</span>
        </div>
        {entries.length === 0 ? (
          <p className="font-label text-label-sm text-light-outline dark:text-dark-outline">无参数</p>
        ) : (
          entries.map(([name, property]) => (
            <div key={name} className="border-t border-light-outline-variant py-2 dark:border-dark-outline-variant">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface">{name}</span>
                <span className="font-mono text-mono-sm text-light-outline dark:text-dark-outline">
                  {property.type || "any"}
                  {property.enum?.length ? ` (${property.enum.join(" | ")})` : ""}
                </span>
                {required.has(name) && (
                  <Icon name="check" size={14} className="text-light-primary dark:text-dark-primary" />
                )}
              </div>
              {property.description && (
                <p className="mt-1 font-body text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {property.description}
                </p>
              )}
            </div>
          ))
        )}
      </section>
      <details className="font-label text-label-sm text-light-outline dark:text-dark-outline">
        <summary className="cursor-pointer select-none">查看原始 JSON</summary>
        <pre className="mt-2 max-h-[240px] overflow-auto whitespace-pre-wrap break-words rounded-sm border border-light-outline-variant bg-light-surface p-gutter-sm font-mono text-mono-sm dark:border-dark-outline-variant dark:bg-dark-surface">
          {text}
        </pre>
      </details>
    </div>
  );
}
