// Builds the static demo for GitHub Pages into site/: the page from public/, marked
// <html data-static> so it answers itself with made-up sessions (public/ui/static-demo.js),
// plus the two pure modules that answer with: lib/demo.js and lib/search.js, as demo/.
//   node scripts/build-pages.mjs    (npm run build:pages)

import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const root = new URL('..', import.meta.url);
const site = new URL('site/', root);

await rm(site, { recursive: true, force: true });
await cp(new URL('public/', root), site, { recursive: true });
await mkdir(new URL('demo/', site));
for (const name of ['demo.js', 'search.js']) await cp(new URL(`lib/${name}`, root), new URL(`demo/${name}`, site));

const index = new URL('index.html', site);
const html = await readFile(index, 'utf8');
if (!html.includes('<html lang="en">')) throw new Error('index.html: no <html lang="en"> to mark as static');
await writeFile(index, html.replace('<html lang="en">', '<html lang="en" data-static>'));
await writeFile(new URL('.nojekyll', site), ''); // serve the files as they are

console.log(`Built the static demo in ${site.pathname}`);
