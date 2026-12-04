// Package already built, anonymous Next pages for the independent Supdance Go public host.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { access, cp, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const [origin, frontend, parent, release] = process.argv.slice(2);
assert.ok(origin && frontend && parent && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(release || ''),
  'Usage: node scripts/supdance-public-release.mjs <loopback-origin> <built-frontend> <output-parent> <release>');
const url = new URL(origin);
assert.ok(url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname) &&
  !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash, 'Expected local production Next origin');
const next = path.join(frontend,'.next');
const prefix = '/go-public/'+release;
const {config} = JSON.parse(await readFile(path.join(next,'required-server-files.json'),'utf8'));
assert.equal(config.assetPrefix,prefix,'Release must match the versioned Next asset prefix');
const buildId = (await readFile(path.join(next,'BUILD_ID'),'utf8')).trim();
assert.ok(buildId && buildId !== 'development');
await mkdir(parent,{recursive:true});
const destination = path.join(parent,release);
assert.ok(!(await readdir(parent)).includes(release),'Choose a new release identifier');
const staging = await mkdtemp(path.join(parent,'.public-'));
try {
  const pages = {};
  for (const [route,name] of [['/home','home.html'],['/pricing','pricing.html'],['/pricing?period=YEARLY','pricing-yearly.html']]) {
    const res = await fetch(new URL(route,url),{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(30_000)});
    assert.ok(res.ok && res.headers.get('content-type')?.includes('text/html'),'Unable to render '+route);
    const html = await res.text();
    const assets = [...html.matchAll(/(?:src|href)="([^"]*\/_next\/static\/[^"?]+)(?:\?[^"]*)?"/g)].map(m=>m[1]);
    assert.ok(assets.length && assets.every(asset=>asset.startsWith(prefix+'/_next/static/')),'Unexpected assets on '+route);
    for (const asset of assets) {
      const file = path.resolve(next,asset.slice((prefix+'/_next/').length));
      assert.ok(file.startsWith(path.resolve(next,'static')+path.sep));
      await access(file);
    }
    assert.ok(!html.includes('href="/billing?plan='),'A static page must start closed');
    await writeFile(path.join(staging,name),html);
    pages[name] = createHash('sha256').update(html).digest('hex');
  }
  await cp(path.join(next,'static'),path.join(staging,'_next','static'),{
    recursive:true, filter: file => !file.endsWith('.map'),
  });
  const publicDir = path.join(frontend,'public');
  for (const name of (await readdir(publicDir)).filter(name=>/^supdance-[a-z-]+\.svg$/.test(name))) {
    await cp(path.join(publicDir,name),path.join(staging,name));
  }
  await cp(path.join(publicDir,'icons','platforms'),path.join(staging,'icons','platforms'),{recursive:true});
  await writeFile(path.join(staging,'release.json'), JSON.stringify({release,buildId,pages},null,2)+'\n');
  await rename(staging,destination);
  console.log('Public release created at',path.resolve(destination));
} finally { await rm(staging,{recursive:true,force:true}); }
