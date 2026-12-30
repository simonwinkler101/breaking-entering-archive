#!/usr/bin/env node
// fill-transcript.mjs — add a prepared public transcript to an
// EXISTING archive entry, without touching any of its other fields.
//
// This is the "Stage 2" publish step: the website record already holds the
// metadata (title, date, sources, …); all this does is fill the two gaps a
// new interview leaves behind — `transcript` and `pullQuote`. It is the
// codified version of the in-place edit used for the Lael Neale and Mark
// Ronson entries.
//
// Usage:
//   node scripts/fill-transcript.mjs <slug> [options]
//   npm run fill:transcript -- <slug> [options]
//
// Options:
//   --md <path>        Public-only transcript markdown. Defaults to
//                      <BNE_MEDIA_ROOT>/transcripts/ready-to-publish/<slug>.md
//   --quote "<text>"   Pull-quote text. Overrides the options in the markdown.
//   --quote-index <n>  Pick the n-th (1-based) quote from the markdown's
//                      "## Pull quote options" list. Quotes are used only
//                      when --quote or --quote-index is explicitly supplied.
//   --speaker "<name>" Pull-quote speaker. Defaults to the entry's artist.
//   --no-quote         Do not add a pull quote at all.
//   --dry-run          Show what would change; write nothing.
//
// It refuses bracketed annotations ([Unclear audio …], [Music], …) and
// Host:/Guest: labels: the public copy edits around what stays unclear and
// names every turn (docs/transcription-workflow.md sections 4, 6 and 7).
//
// It deliberately REFUSES to run when content/archive/<slug>.json does not
// already exist, so it can never overwrite metadata or drop a source. To
// create a brand-new entry, add the JSON first, then run this.
//
// It does not commit, push or deploy. After it runs: `npm run build`, then
// branch / PR / merge as usual (or use the /publish-transcript command).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { publicTranscriptMarkdown, findAnnotations } from "./transcript-status.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mediaRoot =
  process.env.BNE_MEDIA_ROOT ||
  path.join(os.homedir(), "Documents-Local", "breaking-entering-archive-media");

const fail = (message) => {
  console.error(`\n  ✗ ${message}\n`);
  process.exit(1);
};

// --- parse args ---
const argv = process.argv.slice(2);
const opts = {};
let slug;
for (let i = 0; i < argv.length; i += 1) {
  const a = argv[i];
  if (a === "--dry-run") opts.dryRun = true;
  else if (a === "--no-quote") opts.noQuote = true;
  else if (a === "--md") opts.md = argv[++i];
  else if (a === "--quote") opts.quote = argv[++i];
  else if (a === "--quote-index") opts.quoteIndex = Number(argv[++i]);
  else if (a === "--speaker") opts.speaker = argv[++i];
  else if (a.startsWith("--")) fail(`Unknown option "${a}".`);
  else if (!slug) slug = a;
  else fail(`Unexpected extra argument "${a}".`);
}

if (!slug) {
  fail("Give the entry's slug, e.g.  npm run fill:transcript -- mark-ronson");
}
// Source IDs, unlike public URLs, can include capitals and underscores.
if (!/^[A-Za-z0-9._-]+$/.test(slug) || slug === "." || slug === "..") {
  fail(`"${slug}" is not a safe archive ID.`);
}

const entryPath = path.join(repoRoot, "content", "archive", `${slug}.json`);
if (!fs.existsSync(entryPath)) {
  fail(
    `No existing entry at content/archive/${slug}.json.\n` +
      `  This tool fills an existing record; create the entry JSON first.`,
  );
}

const mdPath = opts.md
  ? path.resolve(opts.md)
  : path.join(mediaRoot, "transcripts", "ready-to-publish", `${slug}.md`);
if (!fs.existsSync(mdPath)) {
  fail(
    `Can't find the transcript:\n    ${mdPath}\n` +
      `  Save it there, or pass --md <path>.`,
  );
}

// --- turn public markdown into the plain-text transcript the site stores ---
const toTranscript = (markdown) => {
  let text = publicTranscriptMarkdown(markdown).replace(/<!--[\s\S]*?-->/g, "");
  const pq = text.search(/^\s*#{1,6}\s*Pull quote options/im);
  if (pq !== -1) text = text.slice(0, pq); // drop the pull-quote-options section
  const lines = text
    .split("\n")
    .filter((line) => !/^\s*#\s+/.test(line)) // drop the H1 title line
    .filter((line) => !/^\s*-{3,}\s*$/.test(line)); // drop --- dividers
  return lines
    .join("\n")
    .replace(/\*\*/g, "") // drop bold markers
    .replace(/\*/g, "") // drop italic markers
    .replace(/\n{3,}/g, "\n\n") // collapse extra blank lines
    .trim();
};

// --- pull the "## Pull quote options" list, if present ---
const readQuoteOptions = (markdown) => {
  const lines = markdown.split("\n");
  const headingIdx = lines.findIndex((line) =>
    /^\s*#{1,6}\s*Pull quote options/i.test(line),
  );
  if (headingIdx === -1) return [];
  const quotes = [];
  for (let i = headingIdx + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*#{1,6}\s/.test(line)) break; // next heading ends the list
    const m = line.match(/^\s*[-*]\s+["“](.+)["”]\s*$/);
    if (m) quotes.push(m[1].trim());
  }
  return quotes;
};

const markdown = fs.readFileSync(mdPath, "utf8");
let transcript;
try { transcript = toTranscript(markdown); }
catch (error) { fail(error.message); }
if (!transcript) fail("The transcript file has no readable text after cleanup.");

// --- public copy: no uncertainty or music annotations (workflow sections 4, 6) ---
const annotations = findAnnotations(transcript);
if (annotations.length) {
  fail(
    `${annotations.length} bracketed annotation(s) in the public copy, e.g. ${annotations[0].text}.\n` +
      `  Edit around each (cut the fragment or end the sentence) and keep the marker in the\n` +
      `  private draft; check its listening list first: npm run transcripts:gaps -- --from <draft>.`,
  );
}

const entry = JSON.parse(fs.readFileSync(entryPath, "utf8"));
// Case-insensitive filesystems can resolve an incorrectly cased ID.
if (entry.id !== slug) fail(`Use the exact archive ID "${entry.id}".`);

// --- speakers: no Host:/Guest: placeholders (workflow section 7) ---
const roles = (transcript.match(/^(?:Host|Guest):/gm) || []).length;
if (roles) {
  fail(
    `${roles} Host:/Guest: label(s). Name every turn: from the recording where it settles it,\n` +
      `  otherwise the best-supported guess, listed in the report (workflow section 7).`,
  );
}

// --- decide the pull quote ---
let pullQuote;
if (!opts.noQuote && (opts.quote || opts.quoteIndex !== undefined)) {
  let text = opts.quote;
  if (!text) {
    const options = readQuoteOptions(markdown);
    if (options.length) {
      const idx = opts.quoteIndex - 1;
      if (idx < 0 || idx >= options.length) {
        fail(`--quote-index ${opts.quoteIndex} is out of range (1..${options.length}).`);
      }
      text = options[idx];
    }
  }
  if (text) {
    pullQuote = { text, speaker: opts.speaker || entry.artist };
  } else {
    console.warn(
      `  ! No pull quote found (no "## Pull quote options" and no --quote). ` +
        `Continuing without one.`,
    );
  }
}

// --- rebuild preserving key order: transcript + pullQuote sit after summary ---
const rebuilt = {};
let placed = false;
for (const [k, v] of Object.entries(entry)) {
  if (k === "transcript" || k === "transcriptStatus" || k === "pullQuote") continue;
  rebuilt[k] = v;
  if (k === "summary") {
    rebuilt.transcript = transcript;
    if (pullQuote) rebuilt.pullQuote = pullQuote;
    placed = true;
  }
}
if (!placed) {
  // No "summary" key to anchor on: append at the end instead.
  rebuilt.transcript = transcript;
  if (pullQuote) rebuilt.pullQuote = pullQuote;
}

const hadTranscript = typeof entry.transcript === "string" && entry.transcript.length > 0;
const preview = transcript.slice(0, 200).replace(/\n+/g, " ");

console.log(`\n  Entry:       ${entry.artist} — ${entry.title}`);
console.log(`  File:        content/archive/${slug}.json${hadTranscript ? "  (replaces existing transcript)" : ""}`);
console.log(`  Source md:   ${mdPath}`);
console.log(`  Transcript:  ${transcript.length} characters`);
console.log(`  Starts:      "${preview}…"`);
console.log(`  Pull quote:  ${pullQuote ? `"${pullQuote.text}" — ${pullQuote.speaker}` : "(none)"}`);

if (opts.dryRun) {
  console.log(`\n  Dry run — nothing was written. Remove --dry-run to apply.\n`);
  process.exit(0);
}

fs.writeFileSync(entryPath, `${JSON.stringify(rebuilt, null, 2)}\n`);
console.log(`\n  ✓ Updated content/archive/${slug}.json`);
console.log(`\n  Next: npm run build, then branch / commit / PR / merge`);
console.log(`        (or run the whole flow with the /publish-transcript command).\n`);
