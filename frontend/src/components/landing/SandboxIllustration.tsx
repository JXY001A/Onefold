/** 能力区插图：隔离沙箱中的代码执行与结果回传。 */
export default function SandboxIllustration() {
  return (
    <svg viewBox="0 0 620 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id="landingSandboxLine" x1="0" y1="80" x2="620" y2="80" gradientUnits="userSpaceOnUse">
          <stop stopColor="#568BFF" stopOpacity="0.15" />
          <stop offset="0.5" stopColor="#9875FF" stopOpacity="0.55" />
          <stop offset="1" stopColor="#62D6E8" stopOpacity="0.15" />
        </linearGradient>
      </defs>
      <path d="M20 80 H92 M224 80 H382 M514 80 H600" stroke="url(#landingSandboxLine)" strokeWidth="1.5" />
      {/* 输入请求 */}
      <rect x="20" y="48" width="72" height="64" rx="10" fill="#111A2B" stroke="#668FFF" strokeOpacity="0.45" />
      <circle cx="56" cy="70" r="8" fill="#668FFF" fillOpacity="0.7" />
      <path d="M42 96 H70" stroke="#A3AEC4" strokeWidth="2" strokeLinecap="round" />
      {/* 隔离沙箱容器 */}
      <rect x="112" y="30" width="102" height="100" rx="12" fill="#0B1020" stroke="#9875FF" strokeOpacity="0.55" strokeDasharray="4 4" />
      <text x="163" y="52" textAnchor="middle" fill="#9875FF" fontSize="10" fontFamily="monospace">SANDBOX</text>
      <text x="163" y="72" textAnchor="middle" fill="#A3AEC4" fontSize="11" fontFamily="monospace">python</text>
      <text x="163" y="88" textAnchor="middle" fill="#A3AEC4" fontSize="11" fontFamily="monospace">bash</text>
      <text x="163" y="104" textAnchor="middle" fill="#A3AEC4" fontSize="11" fontFamily="monospace">node</text>
      <circle cx="163" cy="118" r="3" fill="#62D6E8" />
      {/* 代码窗口 */}
      <rect x="270" y="38" width="112" height="84" rx="10" fill="#111A2B" stroke="#62D6E8" strokeOpacity="0.4" />
      <line x1="286" y1="58" x2="344" y2="58" stroke="#668FFF" strokeWidth="2" strokeLinecap="round" />
      <line x1="286" y1="72" x2="362" y2="72" stroke="#A3AEC4" strokeOpacity="0.6" strokeWidth="2" strokeLinecap="round" />
      <line x1="286" y1="86" x2="330" y2="86" stroke="#A3AEC4" strokeOpacity="0.45" strokeWidth="2" strokeLinecap="round" />
      <line x1="286" y1="100" x2="352" y2="100" stroke="#9875FF" strokeOpacity="0.65" strokeWidth="2" strokeLinecap="round" />
      {/* 输出产物 */}
      <rect x="414" y="42" width="100" height="76" rx="10" fill="#111A2B" stroke="#668FFF" strokeOpacity="0.45" />
      <path d="M434 62 L446 74 L434 86" stroke="#62D6E8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <line x1="456" y1="64" x2="494" y2="64" stroke="#F1F5FF" strokeOpacity="0.65" strokeWidth="2" strokeLinecap="round" />
      <line x1="456" y1="78" x2="486" y2="78" stroke="#6E7E99" strokeOpacity="0.65" strokeWidth="2" strokeLinecap="round" />
      <circle cx="448" cy="100" r="4" fill="#62D6E8" />
      <line x1="460" y1="100" x2="494" y2="100" stroke="#62D6E8" strokeOpacity="0.55" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
