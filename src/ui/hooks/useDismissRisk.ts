import { useState, useCallback } from 'react';
import { invoke } from '@forge/bridge';

export function useDismissRisk() {
  const [dismissing, setDismissing] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});

  const dismiss = useCallback(async (riskId: string): Promise<boolean> => {
    setDismissing((prev) => new Set(prev).add(riskId));
    setErrors((prev) => ({ ...prev, [riskId]: '' }));

    try {
      await invoke('dismissRisk', { riskId });
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to dismiss risk';
      setErrors((prev) => ({ ...prev, [riskId]: message }));
      return false;
    } finally {
      setDismissing((prev) => {
        const next = new Set(prev);
        next.delete(riskId);
        return next;
      });
    }
  }, []);

  const isDismissing = useCallback((riskId: string) => dismissing.has(riskId), [dismissing]);
  const getError = useCallback((riskId: string) => errors[riskId], [errors]);

  return { dismiss, isDismissing, getError };
}