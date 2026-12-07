import { kvs } from '@forge/kvs';
import type { GatePolicy, GlobalSettings, RuleConfig } from '../types';

const CONFIG_KEY = 'risk-config';
const GLOBAL_SETTINGS_KEY = 'global-settings';
const PROJECT_MAPPINGS_KEY = 'config:project-mappings';
const CONFIGURED_PROJECTS_KEY = 'config:projects';
const GATE_POLICY_PREFIX = 'gate-policy';

export const DEFAULT_GATE_POLICY: GatePolicy = {
  enabled: true,
  blockOnHold: true,
  blockOnCaution: false,
  minScore: 50,
  overrideLabel: 'risk-radar-override',
};

export interface ProjectMapping {
  projectKey: string;
  spaceKeys?: string[];
  repository?: string;
}

export const DEFAULT_CONFIGURED_PROJECTS = ['PLAT', 'MOBL', 'MPLAT', 'SECOPS'];

const DEFAULT_GLOBAL_SETTINGS: GlobalSettings = {
  defaultStaleDays: 30,
  defaultScopeCreepThreshold: 0.5,
  defaultCommitOwnershipThreshold: 0.8,
};

function normalizeProjectKey(projectKey: string): string {
  return projectKey.trim().toUpperCase();
}

export async function getProjectRuleConfig(projectKey: string): Promise<RuleConfig[]> {
  try {
    const key = `${CONFIG_KEY}:${normalizeProjectKey(projectKey)}`;
    const result = (await kvs.get(key)) as RuleConfig[] | undefined;
    return Array.isArray(result) ? result : [];
  } catch (error) {
    console.error(`Failed to get rule config for ${projectKey}:`, error);
    return [];
  }
}

export async function setProjectRuleConfig(projectKey: string, configs: RuleConfig[]): Promise<void> {
  try {
    const key = `${CONFIG_KEY}:${normalizeProjectKey(projectKey)}`;
    await kvs.set(key, configs);
  } catch (error) {
    console.error(`Failed to set rule config for ${projectKey}:`, error);
    throw error;
  }
}

export async function getGlobalSettings(): Promise<GlobalSettings> {
  try {
    const result = (await kvs.get(GLOBAL_SETTINGS_KEY)) as Partial<GlobalSettings> | undefined;
    if (!result || typeof result !== 'object') {
      return { ...DEFAULT_GLOBAL_SETTINGS };
    }
    return {
      defaultStaleDays: result.defaultStaleDays ?? DEFAULT_GLOBAL_SETTINGS.defaultStaleDays,
      defaultScopeCreepThreshold:
        result.defaultScopeCreepThreshold ?? DEFAULT_GLOBAL_SETTINGS.defaultScopeCreepThreshold,
      defaultCommitOwnershipThreshold:
        result.defaultCommitOwnershipThreshold ?? DEFAULT_GLOBAL_SETTINGS.defaultCommitOwnershipThreshold,
    };
  } catch (error) {
    console.error('Failed to get global settings:', error);
    return { ...DEFAULT_GLOBAL_SETTINGS };
  }
}

export async function setGlobalSettings(settings: GlobalSettings): Promise<void> {
  try {
    await kvs.set(GLOBAL_SETTINGS_KEY, settings);
  } catch (error) {
    console.error('Failed to set global settings:', error);
    throw error;
  }
}

export async function getProjectMappings(): Promise<ProjectMapping[]> {
  try {
    const result = (await kvs.get(PROJECT_MAPPINGS_KEY)) as ProjectMapping[] | undefined;
    return Array.isArray(result) ? result : [];
  } catch (error) {
    console.error('Failed to get project mappings:', error);
    return [];
  }
}

export async function setProjectMappings(mappings: ProjectMapping[]): Promise<void> {
  try {
    const normalized = mappings.map((mapping) => ({
      projectKey: normalizeProjectKey(mapping.projectKey),
      spaceKeys: mapping.spaceKeys?.map((s) => s.trim()).filter(Boolean),
      repository: mapping.repository?.trim() || undefined,
    }));
    await kvs.set(PROJECT_MAPPINGS_KEY, normalized);
  } catch (error) {
    console.error('Failed to set project mappings:', error);
    throw error;
  }
}

export async function getConfiguredProjects(): Promise<string[]> {
  try {
    const result = (await kvs.get(CONFIGURED_PROJECTS_KEY)) as string[] | undefined;
    if (Array.isArray(result) && result.length > 0) {
      return result.map(normalizeProjectKey).filter(Boolean);
    }
    return [...DEFAULT_CONFIGURED_PROJECTS];
  } catch (error) {
    console.error('Failed to get configured projects:', error);
    return [...DEFAULT_CONFIGURED_PROJECTS];
  }
}

export async function setConfiguredProjects(projectKeys: string[]): Promise<void> {
  try {
    const unique = Array.from(new Set(projectKeys.map(normalizeProjectKey).filter(Boolean)));
    await kvs.set(CONFIGURED_PROJECTS_KEY, unique);
  } catch (error) {
    console.error('Failed to set configured projects:', error);
    throw error;
  }
}

export async function getProjectGatePolicy(projectKey: string): Promise<GatePolicy> {
  try {
    const key = `${GATE_POLICY_PREFIX}:${normalizeProjectKey(projectKey)}`;
    const stored = (await kvs.get(key)) as Partial<GatePolicy> | undefined;
    if (!stored || typeof stored !== 'object') {
      return { ...DEFAULT_GATE_POLICY };
    }
    return {
      enabled: typeof stored.enabled === 'boolean' ? stored.enabled : DEFAULT_GATE_POLICY.enabled,
      blockOnHold:
        typeof stored.blockOnHold === 'boolean'
          ? stored.blockOnHold
          : DEFAULT_GATE_POLICY.blockOnHold,
      blockOnCaution:
        typeof stored.blockOnCaution === 'boolean'
          ? stored.blockOnCaution
          : DEFAULT_GATE_POLICY.blockOnCaution,
      minScore:
        typeof stored.minScore === 'number' && Number.isFinite(stored.minScore)
          ? Math.max(0, Math.min(100, Math.round(stored.minScore)))
          : DEFAULT_GATE_POLICY.minScore,
      overrideLabel:
        typeof stored.overrideLabel === 'string' && stored.overrideLabel.trim().length > 0
          ? stored.overrideLabel.trim()
          : DEFAULT_GATE_POLICY.overrideLabel,
    };
  } catch (error) {
    console.error(`Failed to get gate policy for ${projectKey}:`, error);
    return { ...DEFAULT_GATE_POLICY };
  }
}

export async function setProjectGatePolicy(
  projectKey: string,
  policy: Partial<GatePolicy>,
): Promise<GatePolicy> {
  const current = await getProjectGatePolicy(projectKey);
  const next: GatePolicy = {
    enabled: typeof policy.enabled === 'boolean' ? policy.enabled : current.enabled,
    blockOnHold:
      typeof policy.blockOnHold === 'boolean' ? policy.blockOnHold : current.blockOnHold,
    blockOnCaution:
      typeof policy.blockOnCaution === 'boolean'
        ? policy.blockOnCaution
        : current.blockOnCaution,
    minScore:
      typeof policy.minScore === 'number' && Number.isFinite(policy.minScore)
        ? Math.max(0, Math.min(100, Math.round(policy.minScore)))
        : current.minScore,
    overrideLabel:
      typeof policy.overrideLabel === 'string' && policy.overrideLabel.trim().length > 0
        ? policy.overrideLabel.trim()
        : current.overrideLabel,
  };
  const key = `${GATE_POLICY_PREFIX}:${normalizeProjectKey(projectKey)}`;
  await kvs.set(key, next);
  return next;
}
