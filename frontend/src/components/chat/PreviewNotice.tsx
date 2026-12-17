import { Link } from "react-router-dom";
import Icon from "../ui/Icon";

export function PreviewLoading() {
  return (
    <div className="p-gutter-md">
      <p className="font-label text-label-sm text-light-outline dark:text-dark-outline">加载中…</p>
    </div>
  );
}

export function PreviewError({ message, authExpired }: { message: string | null; authExpired: boolean }) {
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-gutter-sm p-gutter-lg text-center">
      <Icon name="error" size={32} className="text-light-warning-strong dark:text-dark-warning" />
      <p className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
        {message || "预览失败"}
      </p>
      {authExpired && (
        <Link
          to="/login"
          state={{ from: "/chat" }}
          className="font-label text-label-sm text-light-primary underline underline-offset-2 dark:text-dark-primary"
        >
          重新登录
        </Link>
      )}
    </div>
  );
}
