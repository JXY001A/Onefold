import { useLayoutEffect, useRef, useState } from "react";
import { Toggle } from "@radix-ui/react-toggle";
import type { ContextMode } from "../../../lib/contextTimeline";

type Props = {
  mode: ContextMode;
  onMode: (mode: ContextMode) => void;
};

const TOGGLE_CLASS =
  "relative z-10 rounded-sm px-3 py-1 font-label text-label-sm text-light-on-surface-variant transition-colors duration-fade ease-material focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-light-primary data-[state=on]:text-light-on-surface dark:text-dark-on-surface-variant dark:focus-visible:outline-dark-primary dark:data-[state=on]:text-dark-on-surface";

/** 累计/增量分段切换：测量选中项位置驱动滑动指示器，切换时平滑过渡。 */
export default function TimelineModeSwitch({ mode, onMode }: Props) {
  const groupRef = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState({ left: 0, width: 0, ready: false });

  useLayoutEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    const update = () => {
      const active = group.querySelector<HTMLElement>('[data-state="on"]');
      if (!active) return;
      setIndicator({ left: active.offsetLeft, width: active.offsetWidth, ready: true });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(group);
    const active = group.querySelector<HTMLElement>('[data-state="on"]');
    if (active) observer.observe(active);
    return () => observer.disconnect();
  }, [mode]);

  return (
    <div
      ref={groupRef}
      role="group"
      aria-label="纵轴口径"
      className="relative inline-flex items-center gap-0.5 rounded-sm bg-light-surface-container-high p-0.5 font-label text-label-sm text-light-on-surface-variant dark:bg-dark-outline-variant dark:text-dark-on-surface-variant"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0.5 rounded-sm bg-light-surface-container-highest shadow-sm transition-[left,width,opacity] duration-tab-pill ease-material dark:bg-dark-surface-container-highest"
        style={{
          left: indicator.left,
          width: indicator.width,
          opacity: indicator.ready ? 1 : 0,
        }}
      />
      <Toggle
        pressed={mode === "total"}
        onPressedChange={() => onMode("total")}
        aria-label="累计口径"
        className={TOGGLE_CLASS}
      >
        累计
      </Toggle>
      <Toggle
        pressed={mode === "delta"}
        onPressedChange={() => onMode("delta")}
        aria-label="增量口径"
        className={TOGGLE_CLASS}
      >
        增量
      </Toggle>
    </div>
  );
}
