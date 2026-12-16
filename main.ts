// Twin Lanterns v2 — dossier builder entrypoint.
// v2: fixed four unreachable/misplaced differences, animated found rings,
// particle bursts, combo scoring, escalating hint costs, anti-spam lock.
// Copies game/ and screenshots/ into the output directory, validates the
// entry's own files, and writes dossier.json using the vendored helper.
// Run locally:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DOSSIER_MAX_BYTES, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

interface FileFact {
  path: string;
  bytes: number;
}

function listFiles(root: string, prefix: string): FileFact[] {
  const facts: FileFact[] = [];
  if (!existsSync(root)) return facts;
  for (const name of readdirSync(root).sort()) {
    const full = join(root, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    const st = statSync(full);
    if (st.isDirectory()) facts.push(...listFiles(full, rel));
    else facts.push({ path: rel, bytes: st.size });
  }
  return facts;
}

function requireFile(rel: string): FileFact {
  const full = join(here, rel);
  if (!existsSync(full)) throw new Error(`missing required entry file: ${rel}`);
  return { path: rel, bytes: statSync(full).size };
}

function checkGameHtml(): void {
  const html = readFileSync(join(here, 'game', 'index.html'), 'utf8');
  const mustHave: Array<[string, string]> = [
    ['Twin Lanterns', 'game title'],
    ['id="a"', 'left picture canvas'],
    ['id="b"', 'right picture canvas'],
    ['Remaining', 'remaining counter'],
    ['LEVELS', 'level definitions'],
    ['useHint', 'hint mechanic'],
    ['levelDone', 'win flow'],
    ['transitioning', 'input lock between levels'],
    ['bestDist', 'nearest-difference hit test'],
  ];
  for (const [needle, what] of mustHave) {
    if (!html.includes(needle)) throw new Error(`game/index.html is missing ${what} (${needle})`);
  }
  if (/https?:\/\//.test(html)) {
    throw new Error('game/index.html must not reference the network');
  }
  const levelCount = (html.match(/name:'[^']+',diffs:/g) ?? []).length;
  if (levelCount < 3) throw new Error(`expected at least 3 levels, found ${levelCount}`);
  const diffCount = (html.match(/label:'/g) ?? []).length;
  if (diffCount < levelCount * 5) {
    throw new Error(`expected at least 5 differences per level, found ${diffCount} total`);
  }
}

function checkScreenshots(): FileFact[] {
  const shots = listFiles(join(here, 'screenshots'), 'screenshots');
  if (shots.length < 3 || shots.length > 4) {
    throw new Error(`expected 3 or 4 screenshots, found ${shots.length}`);
  }
  for (const shot of shots) {
    if (shot.bytes > 262144) throw new Error(`screenshot over 256 KiB: ${shot.path}`);
    if (!/\.(png|jpe?g|webp)$/i.test(shot.path)) {
      throw new Error(`screenshot is not an image file: ${shot.path}`);
    }
  }
  return shots;
}

function copyTree(rel: string): void {
  const src = join(here, rel);
  if (!existsSync(src)) return;
  cpSync(src, join(out, rel), { recursive: true });
}

function main(): void {
  requireFile('main.ts');
  requireFile('vendor/makefun-game.ts');
  requireFile('game/index.html');
  requireFile('LICENSE');
  checkGameHtml();
  const shots = checkScreenshots();
  const gameFiles = listFiles(join(here, 'game'), 'game');
  const gameBytes = gameFiles.reduce((sum, f) => sum + f.bytes, 0);
  if (gameFiles.length > 993) throw new Error(`too many game files: ${gameFiles.length}`);
  if (gameBytes > 50331648) throw new Error(`game files too large: ${gameBytes} bytes`);

  mkdirSync(out, { recursive: true });
  copyTree('game');
  copyTree('screenshots');

  const caps: DossierCaps = {
    text_max_bytes: 163840,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 993,
    game_max_bytes: 50331648,
    game_path_max_bytes: 1000,
  };
  let dossier: string;
  try {
    dossier = buildDossier(out, caps);
  } catch (err) {
    if (err instanceof DossierError) {
      console.error(`dossier refused: ${err.message}`);
      process.exit(1);
    }
    throw err;
  }
  if (Buffer.byteLength(dossier) > DOSSIER_MAX_BYTES) {
    console.error('dossier exceeds the scorer byte cap');
    process.exit(1);
  }
  writeFileSync(join(out, 'dossier.json'), dossier);
  console.log(
    JSON.stringify(
      {
        game: 'Twin Lanterns',
        levels: 3,
        differencesPerLevel: 7,
        gameFiles: gameFiles.length,
        gameBytes,
        screenshots: shots.map((s) => s.path),
        dossierBytes: Buffer.byteLength(dossier),
      },
      null,
      2,
    ),
  );
}

main();
