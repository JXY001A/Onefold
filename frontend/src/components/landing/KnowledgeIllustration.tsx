/** 能力区插图：知识页版本、分类树与 RAG 检索的抽象结构。 */
export default function KnowledgeIllustration() {
  return (
    <svg viewBox="0 0 360 180" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <radialGradient id="landingKnowledgeGlow" cx="50%" cy="45%" r="55%">
          <stop offset="0%" stopColor="#62D6E8" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#62D6E8" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="360" height="180" fill="url(#landingKnowledgeGlow)" />
      {/* 分类树枝干 */}
      <path d="M58 44 H124 Q136 44 136 56 V84 Q136 94 148 94 H190" stroke="#668FFF" strokeOpacity="0.45" strokeWidth="1.3" />
      <path d="M106 130 H148 Q160 130 160 118 V104 Q160 94 172 94 H190" stroke="#9875FF" strokeOpacity="0.4" strokeWidth="1.3" />
      <path d="M58 154 H120 Q132 154 132 142 V114" stroke="#62D6E8" strokeOpacity="0.3" strokeWidth="1.1" strokeDasharray="3 3" />
      {/* 分类节点 */}
      <rect x="28" y="32" width="58" height="24" rx="6" fill="#111A2B" stroke="#668FFF" strokeOpacity="0.45" />
      <circle cx="42" cy="44" r="3" fill="#668FFF" />
      <line x1="50" y1="44" x2="74" y2="44" stroke="#A3AEC4" strokeWidth="2" strokeLinecap="round" />
      <rect x="28" y="118" width="78" height="24" rx="6" fill="#111A2B" stroke="#9875FF" strokeOpacity="0.45" />
      <circle cx="42" cy="130" r="3" fill="#9875FF" />
      <line x1="50" y1="130" x2="94" y2="130" stroke="#A3AEC4" strokeWidth="2" strokeLinecap="round" />
      <rect x="28" y="142" width="66" height="24" rx="6" fill="#111A2B" stroke="#62D6E8" strokeOpacity="0.35" />
      <circle cx="42" cy="154" r="3" fill="#62D6E8" />
      <line x1="50" y1="154" x2="82" y2="154" stroke="#A3AEC4" strokeWidth="2" strokeLinecap="round" />
      {/* 知识页版本卡片 */}
      <rect x="190" y="38" width="138" height="112" rx="10" fill="#111A2B" stroke="#62D6E8" strokeOpacity="0.45" />
      <rect x="204" y="54" width="58" height="8" rx="4" fill="#F1F5FF" fillOpacity="0.75" />
      <rect x="204" y="72" width="104" height="5" rx="2.5" fill="#668FFF" fillOpacity="0.55" />
      <rect x="204" y="84" width="88" height="5" rx="2.5" fill="#6E7E99" fillOpacity="0.55" />
      <rect x="204" y="96" width="96" height="5" rx="2.5" fill="#6E7E99" fillOpacity="0.4" />
      <rect x="204" y="118" width="36" height="18" rx="5" fill="#0B1020" stroke="#9875FF" strokeOpacity="0.5" />
      <rect x="246" y="118" width="46" height="18" rx="5" fill="#0B1020" stroke="#62D6E8" strokeOpacity="0.45" />
      <circle cx="330" cy="34" r="4" fill="#62D6E8" />
    </svg>
  );
}
