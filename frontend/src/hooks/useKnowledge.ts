/** 知识库首页数据：页面列表、分类树、专题集、标签与刷新动作。 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "../context/ToastContext";
import {
  fetchCategories,
  fetchCollections,
  fetchKnowledgePages,
  fetchTags,
  type KnowledgeCategory,
  type KnowledgeCollection,
  type KnowledgePageSummary,
  type KnowledgeScope,
  type KnowledgeTag,
  type PageQuery,
} from "../lib/knowledge";

export function useKnowledgeHome(query: PageQuery, scope: KnowledgeScope = "personal") {
  const toast = useToast();
  const [items, setItems] = useState<KnowledgePageSummary[]>([]);
  const [allPages, setAllPages] = useState<KnowledgePageSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [categories, setCategories] = useState<KnowledgeCategory[]>([]);
  const [collections, setCollections] = useState<KnowledgeCollection[]>([]);
  const [tags, setTags] = useState<KnowledgeTag[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // 当前数据所属 scope：切换 scope 时在首帧就判定为过期，避免闪旧数据
  const [dataScope, setDataScope] = useState<KnowledgeScope | null>(null);
  const seq = useRef(0);
  const prevScope = useRef<KnowledgeScope | null>(null);

  const reload = useCallback(async () => {
    const requestId = ++seq.current;
    const scopeChanged = prevScope.current !== null && prevScope.current !== scope;
    prevScope.current = scope;
    if (scopeChanged) {
      setItems([]);
      setAllPages([]);
      setTotal(0);
      setCategories([]);
      setCollections([]);
      setTags([]);
    }
    setLoading(true);
    setError(null);
    try {
      const [pages, cats, colls, tagRows, all] = await Promise.all([
        fetchKnowledgePages(query, scope),
        fetchCategories(true, scope),
        fetchCollections(scope),
        fetchTags(scope),
        fetchKnowledgePages({ limit: 200 }, scope),
      ]);
      if (requestId !== seq.current) return;
      setItems(pages.items);
      setAllPages(all.items);
      setTotal(pages.total);
      setCategories(cats);
      setCollections(colls);
      setTags(tagRows);
      setDataScope(scope);
    } catch (exc) {
      if (requestId !== seq.current) return;
      const message = (exc as Error).message;
      setError(message);
      setDataScope(scope);
      toast.push("error", message);
    } finally {
      if (requestId === seq.current) setLoading(false);
    }
  }, [query, scope, toast]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const refreshPages = useCallback(async () => {
    try {
      const [pages, all] = await Promise.all([
        fetchKnowledgePages(query, scope),
        fetchKnowledgePages({ limit: 200 }, scope),
      ]);
      setItems(pages.items);
      setAllPages(all.items);
      setTotal(pages.total);
    } catch {
      // 后台索引轮询失败时静默跳过，下一次轮询或手动刷新重试
    }
  }, [query, scope]);

  const hasPendingIndex = [...items, ...allPages].some((page) => page.index_status === "pending");
  useEffect(() => {
    if (!hasPendingIndex) return;
    const timer = window.setInterval(() => {
      void refreshPages();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [hasPendingIndex, refreshPages]);

  return { items, allPages, total, categories, collections, tags, loading, error, dataScope, reload };
}
