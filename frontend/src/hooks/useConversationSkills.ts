import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchConversationSkills,
  fetchSkills,
  updateConversationSkills,
  type Skill,
} from "../lib/skills";
import { ensureSession } from "../lib/session";

/** 会话级手动指定的 Skill；目录由服务端快照提供，新会话默认不强制选择。 */
export function useConversationSkills(conversationId: string | null, refreshKey = 0) {
  const [available, setAvailable] = useState<Skill[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const previousConversation = useRef<string | null | undefined>(undefined);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      await ensureSession();
      if (conversationId) {
        const state = await fetchConversationSkills(conversationId);
        setAvailable(state.available);
        setSelectedIds(
          state.initialized ? state.selected.map((skill) => skill.id) : state.default_ids,
        );
      } else {
        const skills = await fetchSkills();
        setAvailable(skills.filter((skill) => skill.enabled));
        setSelectedIds([]);
      }
    } catch {
      if (!silent) {
        setAvailable([]);
        setSelectedIds([]);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [conversationId]);

  useEffect(() => {
    const conversationChanged = previousConversation.current !== conversationId;
    previousConversation.current = conversationId;
    void load(!conversationChanged && refreshKey > 0);
  }, [conversationId, load, refreshKey]);

  const selected = useMemo(
    () => available.filter((skill) => selectedIds.includes(skill.id)),
    [available, selectedIds],
  );

  const toggle = useCallback(
    async (skill: Skill) => {
      if (saving) return;
      const next = selectedIds.includes(skill.id)
        ? selectedIds.filter((id) => id !== skill.id)
        : [...selectedIds, skill.id];
      setSaving(true);
      setSelectedIds(next);
      try {
        if (conversationId) {
          const result = await updateConversationSkills(conversationId, next);
          setSelectedIds(result.selected.map((item) => item.id));
        }
      } catch (exc) {
        setSelectedIds(selectedIds);
        throw exc;
      } finally {
        setSaving(false);
      }
    },
    [conversationId, saving, selectedIds],
  );

  return { available, selected, selectedIds, loading, saving, toggle, reload: () => load(false) };
}
