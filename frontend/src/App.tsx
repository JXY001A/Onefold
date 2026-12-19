import { useEffect } from "react";
import { Outlet, Route, Routes, useLocation } from "react-router-dom";
import AuthExpiredDialog from "./components/auth/AuthExpiredDialog";
import ErrorBoundary from "./components/common/ErrorBoundary";
import SideNav from "./components/layout/SideNav";
import { useAuth } from "./context/AuthContext";
import { useVisitTracker } from "./hooks/useVisitTracker";
import { ChatStreamProvider } from "./context/ChatStreamContext";
import { useWorkspace } from "./store/workspace";
import InboxProvider from "./context/InboxProvider";
import Inbox from "./pages/Inbox";
import Landing from "./pages/Landing";
import Chat from "./pages/Chat";
import Documents from "./pages/Documents";
import Knowledge from "./pages/Knowledge";
import KnowledgeReader from "./pages/KnowledgeReader";
import KnowledgePreview from "./pages/KnowledgePreview";
import KnowledgeImport from "./pages/KnowledgeImport";
import Share from "./pages/Share";
import Lab from "./pages/Lab";
import Memory from "./pages/Memory";
import Skills from "./pages/Skills";
import Admin from "./pages/Admin";
import Login from "./pages/Login";

const shell = "bg-light-background font-body text-light-on-background antialiased dark:bg-dark-background dark:text-dark-on-background";

/** 应用外壳：侧栏 + 主内容区；品牌落地页 / 不经过这里。 */
function AppShell() {
  return (
    <InboxProvider>
      <div className={`${shell} flex min-h-screen flex-col lg:h-screen lg:flex-row lg:overflow-hidden`}>
        <SideNav />
        <main className="flex min-w-0 flex-1 flex-col lg:overflow-hidden">
          <Outlet />
        </main>
      </div>
    </InboxProvider>
  );
}

export default function App() {
  // 应用级访问记录（进入 / 心跳 / 离开）
  useVisitTracker();
  const location = useLocation();
  const { me, loading } = useAuth();
  const init = useWorkspace((s) => s.init);
  const identity = me ? `${me.kind}:${me.id}` : "anonymous";

  // 身份就绪或登录/注册切换身份后重新初始化：确保身份 → 拉会话 → 打开最近一个
  useEffect(() => {
    if (loading) return;
    void init(identity);
  }, [identity, init, loading]);

  return (
    <ChatStreamProvider>
      <AuthExpiredDialog />
      <ErrorBoundary resetKey={location.pathname} title="页面渲染失败">
        <Routes>
          {/* 品牌落地页：独立整页，不套应用外壳 */}
          <Route path="/" element={<Landing />} />
          <Route path="/knowledge/preview/:versionId" element={<KnowledgePreview />} />
          <Route path="/share/:token" element={<Share />} />
          <Route element={<AppShell />}>
            <Route path="/chat" element={<Chat />} />
            <Route path="/lab" element={<Lab />} />
            <Route path="/knowledge" element={<Knowledge />} />
            <Route path="/knowledge/pages/:pageId" element={<KnowledgeReader />} />
            <Route path="/knowledge/import" element={<KnowledgeImport />} />
            <Route path="/documents" element={<Documents />} />
            <Route path="/memory" element={<Memory />} />
            <Route path="/inbox" element={<Inbox />} />
            <Route path="/skills" element={<Skills />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="/login" element={<Login />} />
            {/* 未匹配路径维持原行为：外壳 + 空白主区 */}
            <Route path="*" element={null} />
          </Route>
        </Routes>
      </ErrorBoundary>
    </ChatStreamProvider>
  );
}
