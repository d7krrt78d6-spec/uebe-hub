import type { UebeHubDB } from "./db";
import type { Program } from "./types";
import { nowIso, uuid } from "../lib/id";

/** The program currently shown in the preview / used by practice mode. */
export const DRAFT_ID = "current";

export async function loadDraft(db: UebeHubDB): Promise<Program | undefined> {
  return db.programs.get(DRAFT_ID);
}

export async function saveDraft(db: UebeHubDB, program: Program): Promise<Program> {
  const next: Program = { ...program, id: DRAFT_ID, updatedAt: nowIso() };
  await db.programs.put(next);
  return next;
}

/** Stores a copy as named template; the draft keeps its identity. */
export async function saveAsTemplate(db: UebeHubDB, program: Program, name: string): Promise<Program> {
  const t = nowIso();
  const tpl: Program = { ...structuredClone(program), id: uuid(), name: name.trim(), saved: true, createdAt: t, updatedAt: t };
  await db.programs.add(tpl);
  return tpl;
}

export async function listTemplates(db: UebeHubDB): Promise<Program[]> {
  const all = await db.programs.filter((p) => p.saved).toArray();
  return all.sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "", "de"));
}

/** Opens a template for editing/practising: the draft becomes a copy (the template stays untouched). */
export async function openTemplateAsDraft(db: UebeHubDB, templateId: string): Promise<Program | undefined> {
  const tpl = await db.programs.get(templateId);
  if (!tpl) return undefined;
  return saveDraft(db, { ...structuredClone(tpl), saved: false, name: tpl.name });
}

export async function deleteTemplate(db: UebeHubDB, id: string): Promise<void> {
  await db.programs.delete(id);
}
