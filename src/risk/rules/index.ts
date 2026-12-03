export { detectOrphanedDependency } from './R01_orphanedDependency';
export type { R01Context } from './R01_orphanedDependency';

export { detectStaleSpec } from './R02_staleSpec';
export type { R02Context } from './R02_staleSpec';

export { detectDeploymentDrift } from './R03_deploymentDrift';
export type { R03Context } from './R03_deploymentDrift';

export { detectMissingRunbook } from './R04_missingRunbook';
export type { R04Context } from './R04_missingRunbook';

export { detectSinglePointOfFailure } from './R05_singlePointOfFailure';
export type { R05Context } from './R05_singlePointOfFailure';

export { detectBlockedCriticalPath } from './R06_blockedCriticalPath';
export type { R06Context } from './R06_blockedCriticalPath';

export { detectScopeCreep } from './R07_scopeCreep';
export type { R07Context } from './R07_scopeCreep';

export { detectUntestedIntegration } from './R08_untestedIntegration';
export type { R08Context } from './R08_untestedIntegration';