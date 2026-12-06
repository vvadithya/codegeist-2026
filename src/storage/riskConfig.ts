import { storage } from '@forge/api';
import type { GlobalSettings, RuleConfig } from '../types';

const CONFIG_KEY = 'risk-config';
const GLOBAL_SETTINGS_KEY = 'global-settings';
const PROJECT_MAPPINGS_KEY = 'config:project-mappings';
const CONFIGURED_PROJECTS_KEY = 'config:projects';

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
    const result = (await storage.get(key)) as RuleConfig[] | undefined;
    return Array.isArray(result) ? result : [];
  } catch (error) {
    console.error(`Failed to get rule config for ${projectKey}:`, error);
    return [];
  }
}

export async function setProjectRuleConfig(projectKey: string, configs: RuleConfig[]): Promise<void> {
  try {
    const key = `${CONFIG_KEY}:${normalizeProjectKey(projectKey)}`;
    await storage.set(key, configs);
  } catch (error) {
    console.error(`Failed to set rule config for ${projectKey}:`, error);
    throw error;
  }
}

export async function getGlobalSettings(): Promise<GlobalSettings> {
  try {
    const result = (await storage.get(GLOBAL_SETTINGS_KEY)) as Partial<GlobalSettings> | undefined;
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
    await storage.set(GLOBAL_SETTINGS_KEY, settings);
  } catch (error) {
    console.error('Failed to set global settings:', error);
    throw error;
  }
}

export async function getProjectMappings(): Promise<ProjectMapping[]> {
  try {
    const result = (await storage.get(PROJECT_MAPPINGS_KEY)) as ProjectMapping[] | undefined;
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
    await storage.set(PROJECT_MAPPINGS_KEY, normalized);
  } catch (error) {
    console.error('Failed to set project mappings:', error);
    throw error;
  }
}

export async function getConfiguredProjects(): Promise<string[]> {
  try {
    const result = (await storage.get(CONFIGURED_PROJECTS_KEY)) as string[] | undefined;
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
    await storage.set(CONFIGURED_PROJECTS_KEY, unique);
  } catch (error) {
    console.error('Failed to set configured projects:', error);
    throw error;
  }
}
