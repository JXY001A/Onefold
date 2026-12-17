import * as Dialog from "@radix-ui/react-dialog";
import LoginForm from "./LoginForm";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { useWorkspace } from "../../store/workspace";
import Button from "../ui/button";
import Icon from "../ui/Icon";

/** 登录态失效时的当前页弹窗：留在原页面，重新登录后继续当前操作。 */
export default function AuthExpiredDialog() {
  const { sessionExpired, clearSessionExpired, setMe } = useAuth();
  const toast = useToast();

  const onDone = (user: Parameters<typeof setMe>[0]) => {
    setMe(user);
    toast.push("success", "已重新登录");
    // 会话列表与工作区在失效期间可能拉取失败，重新登录后补一次刷新
    void useWorkspace.getState().refresh();
  };

  return (
    <Dialog.Root open={sessionExpired} onOpenChange={(open) => !open && clearSessionExpired()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/45 data-[state=open]:animate-overlay-in" />
        <Dialog.Content
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[88vh] w-[calc(100%-32px)] max-w-[420px] -translate-x-1/2 -translate-y-1/2 flex-col rounded-md border border-light-outline-variant bg-light-surface shadow-2xl focus:outline-none data-[state=open]:animate-modal-in dark:border-dark-outline-variant dark:bg-dark-surface"
        >
          <header className="flex items-start justify-between gap-gutter-md border-b border-light-outline-variant px-gutter-lg py-gutter-md dark:border-dark-outline-variant">
            <div className="min-w-0">
              <Dialog.Title className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                登录状态已失效
              </Dialog.Title>
              <Dialog.Description className="mt-1 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                请重新登录后继续当前操作；已输入的内容会保留在当前页面。
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="关闭">
                <Icon name="close" size={16} />
              </Button>
            </Dialog.Close>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-gutter-lg py-gutter-md">
            <LoginForm onDone={onDone} />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
