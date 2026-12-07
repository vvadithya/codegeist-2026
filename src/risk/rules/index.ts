export { detectOrphanedDependency } from './R01_orphanedDependency';
export type { R01Context } from './R01_orphanedDependency';

export { detectStaleSpec } from './R02_staleSpec';
export type { R02Context } from './R02_staleSpec';

export { detectDeploymentDrift, normalizeVersion, versionsDiffer } from './R03_deploymentDrift';
export type { R03Context } from './R03_deploymentDrift';

export { detectMissingRunbook } from './R04_missingRunbook';
export type { R04Context } from './R04_missingRunbook';

export { detectSinglePointOfFailure } from './R05_singlePointOfFailure';
export type { CommitOwnershipSignal, R05Context } from './R05_singlePointOfFailure';

export { detectBlockedCriticalPath } from './R06_blockedCriticalPath';
export type { R06Context } from './R06_blockedCriticalPath';

export { detectScopeCreep } from './R07_scopeCreep';
export type { R07Context } from './R07_scopeCreep';

export { detectUntestedIntegration } from './R08_untestedIntegration';
export type { IntegrationTestSignals, R08Context } from './R08_untestedIntegration';

export { detectTeamOwnershipGap } from './R09_teamOwnershipGap';
export type { R09Context } from './R09_teamOwnershipGap';

export { detectCrossTeamBottleneck } from './R10_crossTeamBottleneck';
export type { R10Context } from './R10_crossTeamBottleneck';
