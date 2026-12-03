import { useState, useEffect, useCallback } from 'react';
import { invoke } from '@forge/bridge';
import { DashboardData, RiskFilters, DashboardRisk } from '../resolvers/dashboardResolver';

export function useRiskSnapshot(projectKey: string) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const result = await invoke('getRiskSnapshot', { projectKey });
      setData(result);
    } catch (err) {
      setError(err as Error);
    } finally {
      setLoading(false);
    }
  }, [projectKey]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  return { data, loading, error, refetch: fetchData };
}

export function useDismissRisk() {
  const [dismissing, setDismissing] = useState<Set<string>>(new Set());

  const dismiss = useCallback(async (riskId: string) => {
    setDismissing((prev) => new Set(prev).add(riskId));
    try {
      await invoke('dismissRisk', { riskId });
      return true;
    } catch (error) {
      console.error('Failed to dismiss risk:', error);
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

  return { dismiss, isDismissing };
}

export function useRiskFilters() {
  const [filters, setFilters] = useState<RiskFilters>({
    severities: [],
    categories: [],
    statuses: [],
  });

  const updateFilters = useCallback((newFilters: Partial<RiskFilters>) => {
    setFilters((prev) => ({ ...prev, ...newFilters }));
  }, []);

  const resetFilters = useCallback(() => {
    setFilters({ severities: [], categories: [], statuses: [] });
  }, []);

  return { filters, updateFilters, resetFilters };
}