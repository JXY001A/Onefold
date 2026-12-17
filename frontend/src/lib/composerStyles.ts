/** 输入底座工具按钮统一规格：32px 高、9px 圆角、13px 中等字重。 */
export const COMPOSER_TOOL_BTN =
  "inline-flex !h-8 items-center gap-1.5 !rounded-tool !px-[9px] font-label text-label-md font-medium transition-colors duration-state-change";

/** 工具按钮默认 / 悬停 / 菜单展开态配色，亮暗双主题各一套。 */
export const COMPOSER_TOOL_TONE =
  "!text-light-composer-tool hover:!bg-light-composer-hover hover:!text-light-composer-text data-[state=open]:!bg-light-composer-hover data-[state=open]:!text-light-composer-text disabled:opacity-50 dark:!text-dark-composer-tool dark:hover:!bg-dark-composer-hover dark:hover:!text-dark-composer-text dark:data-[state=open]:!bg-dark-composer-hover dark:data-[state=open]:!text-dark-composer-text";
