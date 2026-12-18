import { FullscreenButton } from "../../ui/fullscreen";

type Props = {
  fullscreen: boolean;
  onToggle: () => void;
};

/** 上下文洞察标题栏：全屏切换，宽度足够时浏览器自然变成两列。 */
export default function ContextToolbar({ fullscreen, onToggle }: Props) {
  return (
    <div className="flex items-center justify-between gap-gutter-sm">
      <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
        上下文洞察
      </span>
      <FullscreenButton fullscreen={fullscreen} onToggle={onToggle} />
    </div>
  );
}
