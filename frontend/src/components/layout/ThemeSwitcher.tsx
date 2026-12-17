import { useTheme, type ThemeMode } from "../../context/ThemeContext";
import Button from "../ui/button";
import Icon from "../ui/Icon";

/** 主题偏好选项：默认跟随系统，也支持手动固定亮/暗。 */
const THEME_OPTIONS: { value: ThemeMode; label: string; icon: string }[] = [
  { value: "system", label: "跟随系统", icon: "desktop_windows" },
  { value: "light", label: "亮色主题", icon: "light_mode" },
  { value: "dark", label: "暗色主题", icon: "dark_mode" },
];

const ACTIVE_TONE =
  "bg-light-primary-container text-light-on-primary-container dark:bg-dark-surface-container-high dark:text-dark-primary";
const IDLE_TONE =
  "text-light-on-surface-variant hover:bg-light-surface-container-high hover:text-light-on-surface dark:text-dark-on-surface-variant dark:hover:bg-dark-surface-container-high dark:hover:text-dark-on-surface";

type Props = {
  /** 收起态导航栏：纵向排列 */
  rail?: boolean;
};

/** 主题切换工具栏：贴底全宽三等分，无外框无胶囊底，选中用浅靛蓝底。 */
export default function ThemeSwitcher({ rail = false }: Props) {
  const { mode, setMode } = useTheme();

  return (
    <div
      role="group"
      aria-label="主题切换"
      className={
        rail
          ? "flex w-full flex-col items-center gap-1 border-t border-light-outline-variant pt-2 dark:border-dark-outline-variant"
          : "grid grid-cols-3 gap-1 border-t border-light-outline-variant p-1.5 dark:border-dark-outline-variant"
      }
    >
      {THEME_OPTIONS.map((option) => {
        const active = mode === option.value;
        return (
          <Button
            key={option.value}
            variant="ghost"
            size="icon"
            aria-label={option.label}
            aria-pressed={active}
            title={option.label}
            onClick={() => setMode(option.value)}
            className={`!h-8 !rounded-sm !p-0 ${rail ? "!w-8" : "!w-full"} ${active ? ACTIVE_TONE : IDLE_TONE}`}
          >
            <Icon name={option.icon} size={16} />
          </Button>
        );
      })}
    </div>
  );
}
