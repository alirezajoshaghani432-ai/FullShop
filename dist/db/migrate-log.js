// Small shared logger for additive boot migrations (keeps server log greppable).
export const v4Log = [];
export function log4(msg) {
    v4Log.push(msg);
    console.log('[db] v4:', msg);
}

// V5 (2026-12-26): the same pattern for the general mission migration
export const v5Log = [];
export function log5(msg) {
    v5Log.push(msg);
    console.log('[db] v5:', msg);
}
