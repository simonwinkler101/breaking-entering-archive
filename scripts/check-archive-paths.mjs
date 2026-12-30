import assert from "node:assert/strict";
import fs from "node:fs";

// Check the actual files Netlify will receive, including on a case-insensitive Mac.
const read = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const { entries, preservedPaths } = JSON.parse(read("data/archive-index.json"));
const { entries: allEntries } = JSON.parse(read("data/archive-data.json"));
const transcripts = JSON.parse(read("data/archive-transcripts.json"));
const { metadata } = JSON.parse(read("data/site-settings.json"));
const origin = new URL(metadata.siteUrl).origin;
const home = read("dist/index.html");
const sitemap = [...read("dist/sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const directories = new Set(fs.readdirSync(new URL("../dist/archive/", import.meta.url)));
const expected = [`${origin}/`, `${origin}/about/`];

assert.equal(directories.size, allEntries.length, "Every entry must keep its permanent page");
assert.ok(entries.length && allEntries.every((entry) => entry.kind !== "Broadcast"));
assert.deepEqual(entries.map((entry) => entry.id), allEntries.filter((entry) => !entry.display.unlisted).map((entry) => entry.id));
assert.deepEqual(preservedPaths, allEntries.filter((entry) => entry.display.unlisted).map((entry) => entry.archivePath));
const publicPaths = new Set(entries.map((entry) => entry.archivePath));
for (const { id, archivePath, display, href, audio, dateKey, transcript, access } of allEntries) {
  const slug = id.toLowerCase();
  assert.equal(archivePath, `/archive/${slug}/`);
  assert.ok(directories.has(slug), `Missing lowercase directory for ${id}`);
  const listed = !display.unlisted;
  assert.equal(home.includes(`href="${archivePath}"`), listed, `Wrong homepage visibility for ${archivePath}`);
  const url = origin + archivePath;
  if (listed) expected.push(url);
  const page = read(`dist${archivePath}index.html`);
  assert.equal(page.includes('name="robots" content="noindex,follow"'), !listed, `Wrong index status for ${id}`);
  assert.equal(page.includes('property="article:published_time"'), Boolean(dateKey), `Wrong date precision for ${id}`);
  assert.equal(transcripts[id], transcript?.trim() ? transcript : undefined);
  if (display.edition) {
    const other = allEntries.find((entry) => entry.archivePath === display.edition.href);
    assert.equal(other?.display.edition?.href, archivePath);
    assert.notEqual(publicPaths.has(other.archivePath), listed);
    assert.ok(page.includes(`href="${other.archivePath}"`));
  } else if (!listed) {
    assert.ok(display.episodeLink && !audio && !display.youtubeId && !transcript?.trim());
  }
  if (audio) assert.ok(page.includes(`src="${audio.url}"`) && page.includes('href="#listen"'));
  if (!audio && access === "RRR subscriber") assert.ok(page.includes("Listen as a subscriber"));
  for (const item of display.otherEntries ?? []) {
    assert.ok(item.href !== archivePath && publicPaths.has(item.href), `Invalid guest link on ${id}`);
    assert.ok(page.includes(`href="${item.href}"`), `Missing guest link on ${id}`);
  }
  assert.ok(page.includes(`rel="canonical" href="${url}"`), `Wrong canonical for ${id}`);
  assert.ok(page.includes(`property="og:url" content="${url}"`), `Wrong share URL for ${id}`);
  if (display.youtubeId) {
    assert.ok(page.includes(`/embed/${display.youtubeId}?`), `Wrong video for ${id}`);
    assert.ok(page.includes('href="#watch"'));
  }
  if (!audio && href.includes("/explore/programs/breaking-and-entering/episodes/")) {
    assert.equal(display.episodeLink?.label, "Episode details", `Unexpected episode action for ${id}`);
    assert.ok(page.includes(`href="${href}" target="_blank" rel="noopener noreferrer">Episode details</a>`));
    assert.ok(page.includes(display.episodeLink.note));
    assert.ok(!page.includes(">Listen</a>"), `Episode listing presented as a recording for ${id}`);
    const entity = JSON.parse(page.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]).mainEntity;
    assert.equal(entity.citation, href);
    assert.equal(entity.contentUrl, undefined);
  }
}

assert.deepEqual(sitemap.sort(), expected.sort(), "Sitemap must list each public page once");
console.log(`Verified ${sitemap.length} sitemap URLs and ${allEntries.length} archive paths (${entries.length} in the catalogue).`);
