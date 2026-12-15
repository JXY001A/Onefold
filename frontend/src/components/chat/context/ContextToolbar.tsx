import Button from "../../ui/button";
import Icon from "../../ui/Icon";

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
      <Button
        variant="ghost"
        size="sm"
        onClick={onToggle}
        aria-label={fullscreen ? "退出全屏" : "全屏查看上下文"}
        className="text-light-outline dark:text-dark-outline"
      >
        <Icon name={fullscreen ? "fullscreen_exit" : "fullscreen"} size={15} />
        {fullscreen ? "退出全屏" : "窗口全屏"}
      </Button>
    </div>
  );
}
