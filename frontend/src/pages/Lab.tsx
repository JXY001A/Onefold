import { useCallback, useEffect, useState } from "react";
import DiffView from "../components/lab/DiffView";
import RunDetail from "../components/lab/RunDetail";
import RunList from "../components/lab/RunList";
import PageWorkspace from "../components/pages/PageWorkspace";
import ListSkeleton from "../components/ui/list-skeleton";
import { PageHeader, EmptyText } from "../components/ui/kit";
import { useAuth } from "../context/AuthContext";
import { fetchDiff, fetchRun, fetchRuns, type LabDetail, type LabDiff, type LabRun } from "../lib/lab";
import Button from "../components/ui/button";

/** Lab：只看已落库的 Run；选择两条同任务 Run 后生成 Diff。 */
export default function Lab() {
  const { me, loading } = useAuth();
  const [runs, setRuns] = useState<LabRun[]>([]);
  const [focus, setFocus] = useState<string | null>(null);
  const [detail, setDetail] = useState<LabDetail | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [diff, setDiff] = useState<LabDiff | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadingRuns, setLoadingRuns] = useState(false);

  const allowed = Boolean(me?.capabilities?.includes("lab_view_own"));

  const loadRuns = useCallback(async () => {
    setLoadingRuns(true);
    try {
      setRuns(await fetchRuns());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingRuns(false);
    }
  }, []);

  useEffect(() => {
    if (allowed) void loadRuns();
  }, [allowed, loadRuns]);

  useEffect(() => {
    if (!focus) {
      setDetail(null);
      return;
    }
    let alive = true;
    void fetchRun(focus)
      .then((value) => {
        if (alive) setDetail(value);
      })
      .catch((e) => {
        if (alive) setError((e as Error).message);
      });
    return () => {
      alive = false;
    };
  }, [focus]);

  const toggle = (id: string) => {
    setDiff(null);
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : prev.length >= 2 ? prev : [...prev, id],
    );
  };

  const compare = async () => {
    if (selected.length !== 2) return;
    setBusy(true);
    setError(null);
    try {
      setDiff(await fetchDiff(selected[0], selected[1]));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <PageWorkspace><EmptyText>加载身份…</EmptyText></PageWorkspace>;
  if (!allowed) return <PageWorkspace><EmptyText>当前身份不能查看 Lab。登录成员后使用。</EmptyText></PageWorkspace>;

  return (
    <PageWorkspace
      width="wide"
      aside={
        focus && !detail ? (
          <div className="p-gutter-md"><ListSkeleton rows={3} /></div>
        ) : detail ? (
          <div className="p-gutter-md"><RunDetail detail={detail} /></div>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-gutter-lg">
        <PageHeader
          title="Lab"
          desc="观察每次 Run 的配置、上下文、检索、工具与引用证据。"
          actions={
            <Button
              variant="primary"
              size="sm"
              disabled={selected.length !== 2 || busy}
              onClick={() => void compare()}
            >
              {busy ? "对比中…" : `对比选中的两次（${selected.length}/2）`}
            </Button>
          }
        />
        {error && <p className="font-label text-label-sm text-light-error-strong dark:text-dark-error">{error}</p>}
        {loadingRuns && runs.length === 0 ? (
          <ListSkeleton rows={5} />
        ) : (
          <RunList runs={runs} selected={selected} onToggle={toggle} onFocus={setFocus} />
        )}
        {diff && <DiffView diff={diff} />}
        {!diff && selected.length === 2 && (
          <p className="font-label text-label-sm text-light-outline dark:text-dark-outline">
            点击右上角“对比选中的两次”生成 Diff。
          </p>
        )}
      </div>
    </PageWorkspace>
  );
}
