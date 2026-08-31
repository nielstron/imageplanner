import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

test("builds a repository-subpath-safe static artifact", async () => {
  const html = await readFile(new URL("../dist-pages/index.html", import.meta.url), "utf8");
  assert.match(html, /<title>Wallspace — Poster Layout Studio<\/title>/);
  assert.match(html, /<div id="root"><\/div>/);
  assert.doesNotMatch(html, /(?:src|href)="\/(?!\/)/);

  const assets = [...html.matchAll(/(?:src|href)="\.\/(assets\/[^"?#]+)/g)].map((match) => match[1]);
  assert.ok(assets.some((asset) => asset.endsWith(".js")), "missing JavaScript bundle");
  assert.ok(assets.some((asset) => asset.endsWith(".css")), "missing stylesheet bundle");
  await Promise.all(assets.map((asset) => access(new URL(`../dist-pages/${asset}`, import.meta.url))));
  await access(new URL("../dist-pages/.nojekyll", import.meta.url));
});
