import type { AppData } from '../domain/types';
/** Sessions that exist only on this phone. The reminder counts these, not days. */
export const unsaved = (d: AppData) => d.sessions.filter((s) => !d.meta.lastBackup || s.startedAt > d.meta.lastBackup).length;
export const REMIND = 8;
