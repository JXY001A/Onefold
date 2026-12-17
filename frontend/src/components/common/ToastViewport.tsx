/** 轻提示的渲染层（Radix Toast）：只负责语义/动画与关闭按钮，状态在 ToastContext。 */
import * as Toast from "@radix-ui/react-toast";
import Icon from "../ui/Icon";

export type ToastKind = "success" | "error";

export type ToastItem = { id: number; kind: ToastKind; message: string };

type Props = { items: ToastItem[]; onDismiss: (id: number) => void };

const STYLE: Record<ToastKind, string> = {
  success:
    "border-light-primary bg-light-primary-container text-light-on-primary-container dark:border-dark-primary dark:bg-dark-primary-container dark:text-dark-on-primary-container",
  error:
    "border-light-error bg-light-surface text-light-error-strong dark:border-dark-error dark:bg-dark-surface dark:text-dark-error",
};

/** Radix Toast：aria-live 播报、悬停暂停由无头层管理；自动消失仍由 ToastContext 的定时器驱动。 */
export default function ToastViewport({ items, onDismiss }: Props) {
  return (
    <Toast.Provider swipeDirection="right">
      {items.map((item) => (
        <Toast.Root
          key={item.id}
          open
          onOpenChange={(open) => {
            if (!open) onDismiss(item.id);
          }}
          duration={Infinity}
          className={`toast-in pointer-events-auto flex w-full max-w-md items-start gap-gutter-sm rounded-md border px-gutter-md py-gutter-sm font-body text-body-sm shadow-lg data-[state=open]:animate-menu-in ${STYLE[item.kind]}`}
        >
          <Icon name={item.kind === "error" ? "error" : "check_circle"} size={18} className="mt-0.5 shrink-0" />
          <Toast.Title className="flex-1 leading-relaxed">{item.message}</Toast.Title>
          <Toast.Close asChild>
            <button type="button" aria-label="关闭提示" className="shrink-0 rounded px-1 opacity-60 transition hover:opacity-100">
              <Icon name="close" size={16} />
            </button>
          </Toast.Close>
        </Toast.Root>
      ))}
      <Toast.Viewport className="pointer-events-none fixed inset-x-0 top-4 z-50 flex flex-col items-center gap-2 px-4 outline-none" />
    </Toast.Provider>
  );
}
