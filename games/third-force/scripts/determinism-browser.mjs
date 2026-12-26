// ブラウザ（ヘッドレス Chrome）でも、決めた組の対戦が node と同じになるかを確かめる
// test/golden.json の組を、ブラウザの中で battle.js から流し、最後の状態のハッシュと勝者を比べる
// 画面を配るサーバーと Chrome は、空いているポートで立てて、終わったら止める（8080 は使わない）
// 使い方: npm run check:browser -w games/third-force
import net from 'node:net';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome } from 'netplay-kit/tools/chrome.mjs';
import { fileIn, startStaticServer } from '../../../scripts/lib/static-server.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = join(root, 'public');
const golden = JSON.parse(readFileSync(join(root, 'test', 'golden.json'), 'utf8'));
const freePort = () => new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        server.close(() => (port === 8080 ? freePort().then(resolve) : resolve(port)));
    });
});

const webPort = await freePort();
const web = await startStaticServer((pathname) => fileIn(publicDir, pathname), { port: webPort });

let chrome;
let failed = 0;
try {
    chrome = await launchChrome({ port: 0 });
    const page = await chrome.openPage(`http://127.0.0.1:${webPort}/`, { ready: '!!window.__app' });
    const results = JSON.parse(await page.eval(`(async () => {
        const { runBattle, hashBattle } = await import('./js/battle.js');
        const { BUILTIN } = await import('./js/cpu-tactics.js');
        const engines = ${JSON.stringify(golden.engines)};
        return JSON.stringify(Object.fromEntries(Object.entries(engines).map(([engine, cases]) => [engine, cases.map(({ seed, a, b }) => {
            const battle = runBattle({ seed, tactics: [BUILTIN[a], BUILTIN[b]], engine: Number(engine) });
            return { hash: hashBattle(battle), winner: battle.winner };
        })])));
    })()`));
    for (const [engine, cases] of Object.entries(golden.engines)) {
        cases.forEach((c, i) => {
            const r = results[engine][i];
            const ok = r.hash === c.hash && r.winner === c.winner;
            if (!ok) failed++;
            console.log(`${ok ? 'OK' : 'NG'} 版${engine} ${c.a} 対 ${c.b}（シード ${c.seed}）：ブラウザ ${r.hash}・node ${c.hash}`);
        });
    }
} catch (error) {
    console.log(`NG ブラウザで流せない：${error.message}`);
    failed++;
} finally {
    await chrome?.close();
    await new Promise((resolve) => web.close(resolve));
}
process.exit(failed > 0 ? 1 : 0);
