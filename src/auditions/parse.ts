import type { Exercise } from "../db/types";
import { normalizeText } from "../lib/exerciseQuery";

/**
 * Splits an audition list (copied from an invitation) into its lines and breaks every line into composer, work,
 * passage, voice and instrument. The parser is heuristic on purpose: it does not have to be perfect, because the
 * preview in the app lets the user correct everything before anything is created.
 */

export interface ParsedLine {
  raw: string;
  composer?: string;
  work?: string;
  passage?: string;
  /** "2. Trp" */
  voice?: string;
  /** "B", "C", "Es", "D", "Piccolo", "Deutsche B" */
  instrument?: string;
  kind: "required" | "excerpt";
}

const KNOWN_COMPOSERS = new Set([
  "strauss", "mahler", "beethoven", "brahms", "bruckner", "tschaikowsky", "tschaikowski", "tchaikovsky", "mussorgsky", "mussorgski", "mussorgskij",
  "ravel", "strawinsky", "strawinski", "stravinsky", "schostakowitsch", "shostakovich", "prokofjew", "prokofiev", "rimsky-korsakow", "rimsky-korsakov",
  "wagner", "haydn", "hummel", "mozart", "berlioz", "bizet", "dvorak", "dvořák", "respighi", "bartok", "bartók", "smetana", "schumann", "mendelssohn",
  "rossini", "verdi", "puccini", "britten", "copland", "gershwin", "bernstein", "sibelius", "nielsen", "janacek", "janáček", "debussy", "saint-saëns",
  "franck", "elgar", "holst", "walton", "hindemith", "weill", "orff", "schönberg", "schoenberg", "berg", "webern", "arutjunjan", "tomasi", "jolivet",
  "enescu", "françaix", "kodály", "kodaly", "martinů", "schubert", "liszt", "borodin", "glinka", "grieg", "korngold", "stravinski", "schreker", "zemlinsky",
]);

const GIVEN_NAMES = new Set([
  "richard", "gustav", "johannes", "ludwig", "wolfgang", "franz", "pjotr", "peter", "dmitri", "dmitrij", "sergei", "sergej", "igor", "maurice", "hector",
  "antonín", "antonin", "giuseppe", "anton", "béla", "bela", "joseph", "johann", "felix", "robert", "claude", "leonard", "aaron", "benjamin", "jean",
  "carl", "paul", "nikolai", "nikolaj", "modest", "georges", "camille", "edward", "ralph", "leoš", "leos", "zoltán", "zoltan", "alexander", "michael",
]);

const WORD_NUM = "(?:\\d+|[IVX]+)";
/** Where the passage ("Abschnitt") of a line starts: bar numbers, rehearsal marks, movements. */
const PASSAGE_STARTS: RegExp[] = [
  /\d+\s*(?:T\.|Takte?)\s*(?:vor|nach)\b/i,
  /\bT\.(?=\s*\d)/i,
  /\b(?:Takte?|Ziffern?|Buchstabe|Probe|Reh\.|Rehearsal|mvt\.?|movement|Kadenz|Einleitung|Introduktion|Coda|Beginn|Anfang)\b/i,
  /\bZ\.(?=\s*[\dA-Z])/,
  new RegExp(`\\b${WORD_NUM}\\.?\\s*(?:Satz|Akt|Szene)\\b`, "i"),
  new RegExp(`\\b(?:Satz|Akt|Szene)\\s*${WORD_NUM}\\b`, "i"),
  /\b(?:ab|bis)\s+(?=Ziffer|Takt|T\.|Z\.|Buchstabe|\d)/i,
  /\bletzte[nr]?\b/i,
];

const normDash = (s: string) => s.replace(/[–—]/g, "–");

function stripListMarker(s: string): string {
  return s.replace(/^\s*(?:[-•*·▪]+|\(?\d{1,3}[.)]\s+|\d{1,3}\s*[:]\s+)\s*/u, "").trim();
}

/** One entry per line or per semicolon; empty lines and list markers are dropped. */
export function splitLines(text: string): string[] {
  return text
    .split(/\r?\n|;/)
    .map((l) => stripListMarker(l.replace(/\s+/g, " ").trim()))
    .filter((l) => l.length > 1);
}

function normInstrument(v: string): string {
  const t = v.trim();
  if (/^(eb|es)$/i.test(t)) return "Es";
  if (/^bb$/i.test(t)) return "B";
  if (/^(deutsche\s+b|b\s*\(deutsch\))$/i.test(t)) return "Deutsche B";
  if (/^piccolo/i.test(t)) return "Piccolo";
  return t.length <= 3 ? t[0].toUpperCase() + t.slice(1) : t;
}

/** Pulls voice and instrument out of the text; returns the rest. */
function takeVoiceAndInstrument(input: string): { rest: string; voice?: string; instrument?: string } {
  let s = input, voice: string | undefined, instrument: string | undefined;
  const eat = (re: RegExp, fn: (m: RegExpMatchArray) => void) => {
    const m = s.match(re);
    if (m && m.index !== undefined) { fn(m); s = (s.slice(0, m.index) + " " + s.slice(m.index + m[0].length)); }
  };

  eat(/\bDeutsche\s+B\b/i, () => { instrument = "Deutsche B"; });
  eat(/\b(?:Piccolo|Picc\.?)[- ]?(?:Trompete|Trp\.?)?(?:\s+in\s+(?:[A-G]#?|Es|Eb|B|Bb))?/i, (m) => {
    instrument = "Piccolo";
    const inKey = m[0].match(/\bin\s+(\S+)/i);
    if (inKey) instrument = `Piccolo in ${normInstrument(inKey[1])}`;
  });
  // "2. Trp", "2.Trompete", "3. Kornett", "Trp. 2", "Trompete 2"
  eat(/\b([1-4])\s*\.?\s*(Trp\.?|Trpt\.?|Trompete|Trumpet|Tromba|Tr\.)(?:\s+in\s+(Es|Eb|B|Bb|C|D|F|A|G)\b)?/i, (m) => {
    voice = `${m[1]}. Trp`;
    if (m[3]) instrument = normInstrument(m[3]);
  });
  eat(/\b([1-4])\s*\.?\s*(Kornett|Cornet|Kornette)\b/i, (m) => { voice = `${m[1]}. Kornett`; });
  if (!voice) eat(/\b(?:Trp\.?|Trpt\.?|Trompete|Trumpet)\s*([1-4])\b(?:\s+in\s+(Es|Eb|B|Bb|C|D|F|A|G)\b)?/i, (m) => {
    voice = `${m[1]}. Trp`;
    if (m[2]) instrument = normInstrument(m[2]);
  });
  if (!voice) eat(/\bSolo[- ]?(?:Trompete|Trp\.?)\b/i, () => { voice = "Solo"; });
  // "C-Trompete", "Es-Trompete", "Trompete in C", "in D"
  if (!instrument) eat(/\b(Es|Eb|B|Bb|C|D|F|A|G)[- ]Trompete\b/i, (m) => { instrument = normInstrument(m[1]); });
  if (!instrument) eat(/\bin\s+(Es|Eb|B|Bb|C|D|F|A)\b(?!-?\s*(?:Dur|Moll|dur|moll|major|minor))/, (m) => { instrument = normInstrument(m[1]); });
  return { rest: s, voice, instrument };
}

function cleanTail(s: string): string {
  return s.replace(/^[\s,.:;–-]+|[\s,.:;–-]+$/g, "").replace(/\s{2,}/g, " ").trim();
}

function splitComposer(head: string): { composer?: string; work?: string } {
  const h = cleanTail(head);
  if (!h) return {};
  const sep = h.match(/^(.+?)\s*(?::|\s–\s|\s-\s)\s*(.+)$/);
  if (sep) return { composer: tidyComposer(sep[1]), work: cleanTail(sep[2]) };
  const tokens = h.split(" ");
  if (tokens.length === 1) return KNOWN_COMPOSERS.has(tokens[0].toLowerCase()) ? { composer: tokens[0] } : { work: tokens[0] };
  // "R. Strauss Heldenleben", "Richard Strauss Heldenleben"
  let i = 0;
  while (i < tokens.length - 1 && (/^[A-ZÄÖÜ]\.?$/.test(tokens[i]) || GIVEN_NAMES.has(tokens[i].toLowerCase()))) i++;
  const lastName = tokens[i];
  const compositeVaughan = /^vaughan$/i.test(lastName) && /^williams$/i.test(tokens[i + 1] ?? "");
  const takes = compositeVaughan ? 2 : 1;
  if (i > 0 || KNOWN_COMPOSERS.has(lastName.toLowerCase().replace(/,$/, "")) || tokens.length >= 2) {
    const composer = tidyComposer(tokens.slice(0, i + takes).join(" "));
    const work = cleanTail(tokens.slice(i + takes).join(" "));
    return work ? { composer, work } : { work: composer };
  }
  return { work: h };
}

function tidyComposer(c: string): string {
  const m = c.trim().match(/^(\p{L}[\p{L}-]*),\s*((?:\p{Lu}\.\s*)+)[:,;\s]*$/u); // "Strauss, R." -> "R. Strauss"
  return m ? `${m[2].trim()} ${m[1]}` : cleanTail(c);
}

export function parseLine(raw: string): ParsedLine {
  const original = normDash(raw.replace(/\s+/g, " ").trim());
  const kind: ParsedLine["kind"] = /pflicht|konzert|concerto|sonate|sonata|vorgeschrieben|solostück/i.test(original) ? "required" : "excerpt";

  // parentheses that only carry meta information ("(Pflichtstück)", "(2. Trp)") are taken apart first
  let s = original.replace(/\(\s*(?:pflichtst[üu]ck|pflicht|vorgeschrieben)\s*\)/gi, " ");
  const vi = takeVoiceAndInstrument(s);
  s = vi.rest.replace(/\(\s*[,;]?\s*\)/g, " ").replace(/\s+/g, " ").trim();

  let at = -1;
  for (const re of PASSAGE_STARTS) {
    const m = re.exec(s);
    if (m && (at < 0 || m.index < at)) at = m.index;
  }
  const head = at >= 0 ? s.slice(0, at) : s;
  const passage = at >= 0 ? cleanTail(s.slice(at)) || undefined : undefined;
  const { composer, work } = splitComposer(head);

  return { raw, composer, work: work ?? (composer ? undefined : cleanTail(original)), passage, voice: vi.voice, instrument: vi.instrument, kind };
}

export const parseList = (text: string): ParsedLine[] => splitLines(text).map(parseLine);

/** Title for a newly created exercise: unique per work, passage, voice and instrument. */
export function makeTitle(p: Pick<ParsedLine, "composer" | "work" | "passage" | "voice" | "instrument" | "raw">): string {
  const head = [p.composer && p.work ? `${p.composer}: ${p.work}` : p.composer ?? p.work].filter(Boolean).join("");
  const who = [p.voice, p.instrument ? `in ${p.instrument}` : ""].filter(Boolean).join(" ");
  const title = [head, p.passage].filter(Boolean).join(", ") + (who ? ` (${who})` : "");
  return title || p.raw;
}

// ----- matching against the existing exercises ---------------------------------------------------------------------

export interface Match {
  exercise: Exercise;
  score: number;
  /** false if both name a voice or instrument and they differ: this would be an own exercise */
  sameVoice: boolean;
  sameInstrument: boolean;
}

const STOP = new Set(["der", "die", "das", "und", "in", "im", "fur", "für", "von", "op", "no", "nr", "t", "takt", "takte", "ziffer", "bis", "ab", "vor", "nach", "satz", "dur", "moll", "trp", "trompete"]);

function words(...parts: (string | undefined)[]): string[] {
  return normalizeText(parts.filter(Boolean).join(" "))
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !STOP.has(w));
}

/** Fuzzy search over composer, work and passage; returns the best candidates (best first). */
export function matchExercises(p: ParsedLine, exercises: readonly Exercise[], limit = 3): Match[] {
  const want = new Set(words(p.composer, p.work));
  if (!want.size) return [];
  const wantNums = new Set(words(p.passage).filter((w) => /\d/.test(w)));
  const out: Match[] = [];
  for (const e of exercises) {
    const have = new Set(words(e.composer, e.work, e.title));
    if (!have.size) continue;
    let hit = 0;
    for (const w of want) if (have.has(w) || [...have].some((h) => h.length > 3 && w.length > 3 && (h.startsWith(w) || w.startsWith(h)))) hit++;
    let score = hit / want.size;
    if (score < 0.4) continue;
    const exNums = new Set(words(e.passage, e.title).filter((w) => /\d/.test(w)));
    if (wantNums.size && exNums.size) {
      const common = [...wantNums].filter((n) => exNums.has(n)).length;
      score = common ? Math.min(1, score + 0.2 * (common / wantNums.size)) : score * 0.6;
    } else if (wantNums.size !== exNums.size) score *= 0.85;
    const exVoice = e.defaultVoice, exInst = e.defaultInstrument;
    out.push({
      exercise: e, score,
      sameVoice: !(p.voice && exVoice && normalizeText(p.voice) !== normalizeText(exVoice)),
      sameInstrument: !(p.instrument && exInst && normalizeText(p.instrument) !== normalizeText(exInst)),
    });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** The match that is safe to pre-select: a close hit with the same voice and instrument. */
export function bestAutoMatch(matches: readonly Match[]): Match | undefined {
  const m = matches[0];
  return m && m.score >= 0.75 && m.sameVoice && m.sameInstrument ? m : undefined;
}
