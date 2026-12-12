import { useState } from "react";
import { useToast } from "../../context/ToastContext";
import { copyText } from "../../lib/clipboard";
import Button from "../ui/button";
import Icon from "../ui/Icon";

type Props = { text: string; label?: string; className?: string };

/** 一键复制：成功短暂切换对勾并弹全局提示。 */
export default function CopyButton({ text, label = "复制", className = "" }: Props) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const handleCopy = async () => {
    try {
      await copyText(text);
      setCopied(true);
      toast.push("success", "已复制到剪贴板");
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.push("error", "复制失败，请手动选择文本");
    }
  };
  return (
    <Button
      variant="ghost"
      size="icon"
      disabled={!text}
      aria-label={label}
      title={label}
      onClick={() => void handleCopy()}
      className={`shrink-0 text-light-outline dark:text-dark-outline ${className}`}
    >
      <Icon name={copied ? "check" : "content_copy"} size={15} />
    </Button>
  );
}
