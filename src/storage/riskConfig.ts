import { storage } from '@forge/api';
import { RuleConfig, GlobalSettings } from '../types';

const CONFIG_KEY = 'risk-config';
const GLOBAL_SETTINGS_KEY = 'global-settings';

export async function getProjectRuleConfig(projectKey: string): Promise<RuleConfig[]> {
  try {
    const key = `${CONFIG_KEY}:${projectKey}`;
    const result = await storage.get<RuleConfig[]>(key);
    return result || [];
  } catch (error) {
    console.error(`Failed to get rule config for ${projectKey}:`, error);
    return [];
  }
}

export async function setProjectRuleConfig(projectKey: string, configs: RuleConfig[]): Promise<void> {
  try {
    const key = `${CONFIG_KEY}:${projectKey}`;
    await storage.set(key, configs);
  } catch (error) {
    console.error(`Failed to set rule config for ${projectKey}:`, error);
    throw error;
  }
}

export async function getGlobalSettings(): Promise<GlobalSettings> {
  try {
    const result = await storage.get<GlobalSettings>(GLOBAL_SETTINGS_KEY);
    return result || {
      defaultStaleDays: 30,
      defaultScopeCreepThreshold: 0.5,
      defaultCommitOwnershipThreshold: 0.8,
    };
  } catch (error) {
    console.error('Failed to get global settings:', error);
    return {
      defaultStaleDays: 30,
      defaultScopeCreepThreshold: 0.5,
      defaultCommitOwnershipThreshold: 0.8,
    };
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