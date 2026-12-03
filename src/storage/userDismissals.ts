import { storage } from '@forge/api';
import { UserDismissal } from '../types';

const ENTITY_KEY = 'user-dismissals';

export function makeDismissalKey(userAccountId: string, riskId: string): string {
  return `${userAccountId}:${riskId}`;
}

export async function getUserDismissal(userAccountId: string, riskId: string): Promise<UserDismissal | null> {
  try {
    const entity = storage.entity<UserDismissal>(ENTITY_KEY);
    const key = makeDismissalKey(userAccountId, riskId);
    const result = await entity.get(key);
    return result || null;
  } catch (error) {
    console.error(`Failed to get dismissal for ${userAccountId}:${riskId}:`, error);
    return null;
  }
}

export async function setUserDismissal(dismissal: UserDismissal): Promise<void> {
  try {
    const entity = storage.entity<UserDismissal>(ENTITY_KEY);
    await entity.set(dismissal.id, dismissal);
  } catch (error) {
    console.error('Failed to set user dismissal:', error);
    throw error;
  }
}

export async function deleteUserDismissal(userAccountId: string, riskId: string): Promise<void> {
  try {
    const entity = storage.entity<UserDismissal>(ENTITY_KEY);
    const key = makeDismissalKey(userAccountId, riskId);
    await entity.delete(key);
  } catch (error) {
    console.error(`Failed to delete dismissal for ${userAccountId}:${riskId}:`, error);
    throw error;
  }
}

export async function getUserDismissals(userAccountId: string): Promise<UserDismissal[]> {
  try {
    const entity = storage.entity<UserDismissal>(ENTITY_KEY);
    const results = await entity.query().where('userAccountId', 'equals', userAccountId).getMany();
    return results.map((r) => r.value);
  } catch (error) {
    console.error(`Failed to get dismissals for user ${userAccountId}:`, error);
    return [];
  }
}

export async function getDismissedRiskIds(userAccountId: string): Promise<Set<string>> {
  const dismissals = await getUserDismissals(userAccountId);
  return new Set(dismissals.map((d) => d.riskId));
}