#!/usr/bin/env node
/**
 * sw.js の先読みの一覧（PRECACHE）を作り直す道具は、packages/pwa/tools/precache.mjs に移した。
 * ゲームの package.json の "sw"（`node ../../packages/puzzle-kit/tools/precache.mjs .`）と testing.js が今までのパスで呼べるよう、ここは呼び出しだけを残す
 */

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../../pwa/tools/precache.mjs';

export * from '../../pwa/tools/precache.mjs';

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    process.exitCode = main(process.argv.slice(2));
}
