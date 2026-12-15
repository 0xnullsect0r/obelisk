import "server-only";
import { openDb } from "@obelisk/backends";
import type { SQLInputValue } from "node:sqlite";

/** Thin helpers over the shared SQLite (packages/backends/src/db.ts owns the schema). */
export const db = () => openDb();
export const one = <T>(sql: string, ...p: SQLInputValue[]): T | undefined => db().prepare(sql).get(...p) as T | undefined;
export const all = <T>(sql: string, ...p: SQLInputValue[]): T[] => db().prepare(sql).all(...p) as T[];
export const run = (sql: string, ...p: SQLInputValue[]) => db().prepare(sql).run(...p);
