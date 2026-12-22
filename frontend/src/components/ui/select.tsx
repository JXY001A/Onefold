import * as Select from "@radix-ui/react-select";
import Icon from "./Icon";

export type SelectOption = { value: string; label: string };

type Props = {
  /** 无障碍标签 */
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  /** 只读/禁用形态：外观一致、不可展开（用于后端暂不支持编辑的字段） */
  disabled?: boolean;
  className?: string;
  /** 可选前置图标（Material Symbols 名称） */
  icon?: string;
};

/** 全站唯一下拉出口（Radix Select）：自绘弹层、主题色勾选，键盘/aria 由无头层保证。 */
export default function SelectField({ label, value, options, onChange, disabled, className, icon }: Props) {
  return (
    <Select.Root value={value} onValueChange={onChange} disabled={disabled}>
      <Select.Trigger
        aria-label={label}
        className={
          "inline-flex items-center gap-1.5 rounded border border-light-outline-variant bg-light-surface px-3 py-1.5 font-label text-label-sm text-light-on-surface transition-colors hover:bg-light-surface-container focus-visible:border-light-primary focus-visible:outline-none data-[state=open]:border-light-primary data-[disabled]:cursor-not-allowed data-[disabled]:opacity-60 data-[disabled]:hover:bg-light-surface dark:border-dark-outline-variant dark:bg-dark-surface dark:text-dark-on-surface dark:hover:bg-dark-surface-container dark:focus-visible:border-dark-primary dark:data-[state=open]:border-dark-primary dark:data-[disabled]:hover:bg-dark-surface " +
          (className ?? "")
        }
      >
        {icon && <Icon name={icon} size={14} className="shrink-0 text-light-outline dark:text-dark-outline" />}
        <Select.Value />
        <Select.Icon>
          <Icon name="expand_more" size={16} className="text-light-outline dark:text-dark-on-surface-variant" />
        </Select.Icon>
      </Select.Trigger>

      <Select.Portal>
        <Select.Content
          position="popper"
          sideOffset={4}
          align="start"
          className="z-[60] min-w-[var(--radix-select-trigger-width)] rounded border border-light-outline-variant bg-light-surface p-gutter-xs shadow-xl data-[state=open]:animate-menu-in dark:border-dark-outline-variant dark:bg-dark-surface-container"
        >
          <Select.Viewport>
            {options.map((option) => (
              <Select.Item
                key={option.value}
                value={option.value}
                className="flex cursor-pointer select-none items-center justify-between gap-gutter-sm rounded-sm px-gutter-sm py-1.5 font-label text-label-sm text-light-on-surface outline-none transition-colors data-[highlighted]:bg-light-surface-container-high data-[state=checked]:text-light-primary dark:text-dark-on-surface dark:data-[highlighted]:bg-dark-surface-container-high dark:data-[state=checked]:text-dark-primary"
              >
                <Select.ItemText>{option.label}</Select.ItemText>
                <Select.ItemIndicator>
                  <Icon name="check" size={16} className="text-light-primary dark:text-dark-primary" />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
