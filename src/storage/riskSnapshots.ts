import { storage } from '@forge/api';
import { RiskSnapshot } from '../types';

const ENTITY_KEY = 'risk-snapshots';

export async function getRiskSnapshot(projectKey: string): Promise<RiskSnapshot | null> {
  try {
    const entity = storage.entity<RiskSnapshot>(ENTITY_KEY);
    const result = await entity.get(projectKey);
    return result || null;
  } catch (error) {
    console.error(`Failed to get risk snapshot for ${projectKey}:`, error);
    return null;
  }
}

export async function setRiskSnapshot(snapshot: RiskSnapshot): Promise<void> {
  try {
    const entity = storage.entity<RiskSnapshot>(ENTITY_KEY);
    await entity.set(snapshot.projectKey, snapshot);
  } catch (error) {
    console.error(`Failed to set risk snapshot for ${snapshot.projectKey}:`, error);
    throw error;
  }
}

export async function deleteRiskSnapshot(projectKey: string): Promise<void> {
  try {
    const entity = storage.entity<RiskSnapshot>(ENTITY_KEY);
    await entity.delete(projectKey);
  } catch (error) {
    console.error(`Failed to delete risk snapshot for ${projectKey}:`, error);
    throw error;
  }
}

export async function getAllRiskSnapshots(): Promise<RiskSnapshot[]> {
  try {
    const entity = storage.entity<RiskSnapshot>(ENTITY_KEY);
    const results = await entity.query().getMany();
    return results.map((r) => r.value);
  } catch (error) {
    console.error('Failed to get all risk snapshots:', error);
    return [];
  }
}