/** 能力区插图：长期记忆卡片与用户背景的关联结构。 */
export default function MemoryIllustration() {
  return (
    <svg viewBox="0 0 360 180" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <radialGradient id="landingMemoryGlow" cx="50%" cy="50%" r="55%">
          <stop offset="0%" stopColor="#9875FF" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#9875FF" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="360" height="180" fill="url(#landingMemoryGlow)" />
      {/* 中心用户节点 */}
      <circle cx="84" cy="90" r="24" fill="#0B1020" stroke="#9875FF" strokeWidth="1.5" />
      <circle cx="84" cy="82" r="7" fill="#9875FF" />
      <path d="M68 106 C72 96 96 96 100 106" stroke="#F1F5FF" strokeWidth="3" strokeLinecap="round" />
      {/* 关联线 */}
      <path d="M108 78 C140 62 164 50 196 46" stroke="#9875FF" strokeOpacity="0.45" strokeWidth="1.2" />
      <path d="M110 90 H196" stroke="#62D6E8" strokeOpacity="0.45" strokeWidth="1.2" />
      <path d="M108 104 C140 120 164 132 196 136" stroke="#668FFF" strokeOpacity="0.45" strokeWidth="1.2" />
      {/* 记忆卡片 */}
      <rect x="196" y="30" width="132" height="34" rx="8" fill="#111A2B" stroke="#668FFF" strokeOpacity="0.45" />
      <circle cx="212" cy="47" r="3.5" fill="#668FFF" />
      <line x1="224" y1="43" x2="306" y2="43" stroke="#F1F5FF" strokeOpacity="0.65" strokeWidth="2" strokeLinecap="round" />
      <line x1="224" y1="53" x2="282" y2="53" stroke="#6E7E99" strokeOpacity="0.65" strokeWidth="2" strokeLinecap="round" />
      <rect x="196" y="73" width="146" height="34" rx="8" fill="#111A2B" stroke="#62D6E8" strokeOpacity="0.45" />
      <circle cx="212" cy="90" r="3.5" fill="#62D6E8" />
      <line x1="224" y1="86" x2="318" y2="86" stroke="#F1F5FF" strokeOpacity="0.65" strokeWidth="2" strokeLinecap="round" />
      <line x1="224" y1="96" x2="292" y2="96" stroke="#6E7E99" strokeOpacity="0.65" strokeWidth="2" strokeLinecap="round" />
      <rect x="196" y="116" width="124" height="34" rx="8" fill="#111A2B" stroke="#9875FF" strokeOpacity="0.45" />
      <circle cx="212" cy="133" r="3.5" fill="#9875FF" />
      <line x1="224" y1="129" x2="302" y2="129" stroke="#F1F5FF" strokeOpacity="0.65" strokeWidth="2" strokeLinecap="round" />
      <line x1="224" y1="139" x2="276" y2="139" stroke="#6E7E99" strokeOpacity="0.65" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
