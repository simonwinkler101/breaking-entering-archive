import assert from "node:assert/strict";
import fs from "node:fs";

// Check the actual files Netlify will receive, including on a case-insensitive Mac.
const read = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const { entries } = JSON.parse(read("data/archive-index.json"));
const { metadata } = JSON.parse(read("data/site-settings.json"));
const origin = new URL(metadata.siteUrl).origin;
const home = read("dist/index.html");
const sitemap = [...read("dist/sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const directories = new Set(fs.readdirSync(new URL("../dist/archive/", import.meta.url)));
const expected = [`${origin}/`, `${origin}/about/`];

for (const { id, archivePath, display, href, audio } of entries) {
  const slug = id.toLowerCase();
  assert.equal(archivePath, `/archive/${slug}/`);
  assert.ok(directories.has(slug), `Missing lowercase directory for ${id}`);
  assert.ok(home.includes(`href="${archivePath}"`), `Missing link to ${archivePath}`);
  const url = origin + archivePath;
  expected.push(url);
  const page = read(`dist${archivePath}index.html`);
  assert.ok(page.includes(`rel="canonical" href="${url}"`), `Wrong canonical for ${id}`);
  assert.ok(page.includes(`property="og:url" content="${url}"`), `Wrong share URL for ${id}`);
  if (display.youtubeId) {
    assert.ok(page.includes(`/embed/${display.youtubeId}?`), `Wrong video for ${id}`);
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
console.log(`Verified ${sitemap.length} sitemap URLs and ${entries.length} archive paths.`);
