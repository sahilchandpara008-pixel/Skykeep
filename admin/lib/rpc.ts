type PgError = { code?: string; message: string } | null | undefined;

/**
 * True when the database does not have the function / column yet (the backend for a new admin feature is not
 * deployed). Pages show an amber note instead of failing.
 */
export const isMissing = (e: PgError) =>
  !!e && (['PGRST202', 'PGRST204', '42883', '42703', '42P01', 'PGRST200'].includes(e.code ?? '')
    || /could not find the function|schema cache|does not exist/i.test(e.message));

export const MISSING_NOTE = 'This needs the latest database update — it appears once the backend is deployed.';
