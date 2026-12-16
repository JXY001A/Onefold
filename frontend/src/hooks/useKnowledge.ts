/** 知识库首页数据：页面列表、分类树、专题集、标签与刷新动作。 */

import { useCallback, useEffect, useState } from "react";
import { useToast } from "../context/ToastContext";
import {
  fetchCategories,
  fetchCollections,
  fetchKnowledgePages,
  fetchTags,
  type KnowledgeCategory,
  type KnowledgeCollection,
  type KnowledgePageSummary,
  type KnowledgeTag,
  type PageQuery,
} from "../lib/knowledge";

export function useKnowledgeHome(query: PageQuery) {
  const toast = useToast();
  const [items, setItems] = useState<KnowledgePageSummary[]>([]);
  const [allPages, setAllPages] = useState<KnowledgePageSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [categories, setCategories] = useState<KnowledgeCategory[]>([]);
  const [collections, setCollections] = useState<KnowledgeCollection[]>([]);
  const [tags, setTags] = useState<KnowledgeTag[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setError(null);
      const [pages, cats, colls, tagRows, all] = await Promise.all([
        fetchKnowledgePages(query),
        fetchCategories(true),
        fetchCollections(),
        fetchTags(),
        fetchKnowledgePages({ limit: 200 }),
      ]);
      setItems(pages.items);
      setAllPages(all.items);
      setTotal(pages.total);
      setCategories(cats);
      setCollections(colls);
      setTags(tagRows);
    } catch (exc) {
      const message = (exc as Error).message;
      setError(message);
      toast.push("error", message);
    } finally {
      setLoading(false);
    }
  }, [query, toast]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const refreshPages = useCallback(async () => {
    try {
      const [pages, all] = await Promise.all([
        fetchKnowledgePages(query),
        fetchKnowledgePages({ limit: 200 }),
      ]);
      setItems(pages.items);
      setAllPages(all.items);
      setTotal(pages.total);
    } catch {
      // 后台索引轮询失败时静默跳过，下一次轮询或手动刷新重试
    }
  }, [query]);

  const hasPendingIndex = [...items, ...allPages].some((page) => page.index_status === "pending");
  useEffect(() => {
    if (!hasPendingIndex) return;
    const timer = window.setInterval(() => {
      void refreshPages();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [hasPendingIndex, refreshPages]);

  return { items, allPages, total, categories, collections, tags, loading, error, reload };
}
