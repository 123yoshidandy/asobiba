// 標準の判定（scripts/standards.mjs）のテスト
// 使い方: node --test scripts/standards.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { ITEMS, LEVELS, OK, NG, NA, readDeclarations, evaluateGame, requiredProblems, checkRequired, renderStatus, hasHintButton, exportsSuggest } from './standards.mjs';
import { unescapedNameLines } from './standards/escape-names.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('docs/standards.md の項目の表が、ITEMS と同じ順・id・名前・分類・段階になっている', () => {
    const doc = readFileSync(join(root, 'docs', 'standards.md'), 'utf8');
    const rows = doc.split('\n')
        .filter((line) => /^\| \d+ \| /.test(line))
        .map((line) => line.split('|').slice(1, 6).map((cell) => cell.trim()));
    assert.deepEqual(rows, ITEMS.map((item, i) => [String(i + 1), item.id, item.name, item.category, item.level]));
    for (const item of ITEMS) {
        assert.ok(LEVELS.includes(item.level), `${item.id} の段階`);
        if (item.requires) assert.ok(ITEMS.findIndex((i) => i.id === item.requires) < ITEMS.indexOf(item), `${item.id} の requires は前にある`);
    }
});

test('宣言は理由付きの skip と orientation: "any" だけを受け付け、ほかは誤りにする', () => {
    assert.deepEqual(readDeclarations({}), { skip: {}, orientation: null, errors: [] });
    assert.deepEqual(readDeclarations({ standards: { skip: { cpu: ' 1人用 ' }, orientation: 'any' } }),
        { skip: { cpu: '1人用' }, orientation: 'any', errors: [] });
    const bad = readDeclarations({ standards: { skip: { cpu: '', nothing: '理由', resume: 1 }, orientation: 'portrait', extra: true } });
    assert.deepEqual(bad.skip, {});
    assert.equal(bad.orientation, null);
    assert.equal(bad.errors.length, 5, bad.errors.join('\n'));
    assert.equal(readDeclarations({ standards: [] }).errors.length, 1);
    assert.equal(readDeclarations({ standards: { skip: ['cpu'] } }).errors.length, 1);
});

test('宣言した項目と、requires の項目が n/a になる前の判定も残し、必須の ✗ と宣言の誤りを --check の問題にする', () => {
    const dir = mkdtempSync(join(tmpdir(), 'standards-'));
    try {
        const make = (name, standards) => {
            const pub = join(dir, name, 'public');
            mkdirSync(join(pub, 'js'), { recursive: true });
            writeFileSync(join(dir, name, 'package.json'), JSON.stringify({
                scripts: { test: 'vitest run' },
                portal: { original: 'A', genres: ['協力'], players: [1] },
                standards
            }));
            writeFileSync(join(pub, 'index.html'), '<section id="screen-title"><a class="portal-link" href="../"><img src="js/asobiba-logo.svg" alt=""></a></section>');
            writeFileSync(join(pub, 'manifest.webmanifest'), JSON.stringify({ name: 'A' }));
            writeFileSync(join(pub, 'js', 'game.js'), 'export const roll = () => 1;\nconst seed = Math.random();\n// Math.random は使わない\n');
        };
        make('a', { skip: { cpu: 'CPU の相手がいない', resume: '1回が短い' }, orientation: 'any' });
        make('b', { skip: { replay: '' } });
        mkdirSync(join(dir, 'a', 'test'));
        writeFileSync(join(dir, 'a', 'test', 'pwa.test.js'), "describePwa(dir, { css: ['style.css'] });");
        mkdirSync(join(dir, 'b', 'test'));
        writeFileSync(join(dir, 'b', 'test', 'pwa.test.js'), "describePwa(dir, { pending: ['precache'] });");

        const a = evaluateGame(dir, 'a');
        writeFileSync(join(dir, 'b', 'public', 'index.html'), '<section id="screen-title"><a class="portal-link" href="../">← ゲーム一覧</a></section>');
        assert.equal(evaluateGame(dir, 'b').results['portal-link'], NG, 'ロゴを使わない文字のリンクは ✗');
        assert.equal(a.results.orientation, OK, 'standards.orientation: "any" で向きを宣言できる');
        assert.equal(a.results.title, OK);
        assert.equal(a.results['portal-link'], OK);
        assert.deepEqual([a.results.cpu, a.detected.cpu], [NA, NG], '宣言した項目は n/a、判定そのものは detected に残る');
        assert.deepEqual([a.results['cpu-level'], a.results['cpu-match']], [NA, NA], 'cpu が n/a なら CPU の項目も n/a');
        assert.equal(a.results.resume, NA);
        assert.equal(a.results['seeded-rng'], NG, 'シードを作る行でも、random.js の外の Math.random は認めない（コメントは除く）');
        assert.equal(a.results.rotate, NA, 'landscape でなければ n/a');
        assert.equal(a.results['pwa-test'], OK);
        assert.equal(evaluateGame(dir, 'b').results['pwa-test'], NG, 'pending が残っていれば ✗');

        const problems = requiredProblems([a]);
        assert.ok(problems.includes('a: 必須の「記録と再現」（replay）を満たしていない'));
        assert.ok(!problems.some((p) => /（(cpu|resume|orientation)）/.test(p)), '宣言した項目と満たした項目は出さない');
        assert.ok(!problems.some((p) => /（(hint|undo)）/.test(p)), '推奨とゲームによるは出さない');

        const b = checkRequired(dir, ['b']);
        assert.ok(b.includes('b: standards.skip の「replay」に理由がない（理由を文字列で書く）'));
        assert.ok(b.includes('b: 必須の「記録と再現」（replay）を満たしていない'), '理由のない宣言は効かない');

        const status = renderStatus([a, evaluateGame(dir, 'b')]);
        assert.match(status, /\| a \| cpu \| CPU の相手がいない \| ✗ \|/);
        assert.match(status, /縦横どちらでも遊べる（standards\.orientation: "any"）：a/);
        assert.equal(status, renderStatus([evaluateGame(dir, 'a'), evaluateGame(dir, 'b')]), '同じファイルなら同じ表');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('アシスト（hint）は、id="hint" のボタンと、suggest の export か test/hint.test.js の両方で ✓ にする', () => {
    assert.ok(hasHintButton('<button id="hint" class="icon">'));
    assert.ok(hasHintButton("el('button', { id: 'hint' })"));
    assert.ok(hasHintButton("button.id = 'hint';"));
    assert.ok(hasHintButton('<button class="small icon assist-toggle">'), 'katan の前からの書き方');
    assert.ok(!hasHintButton('<p class="hint">出す資源</p>'), 'CSS の .hint は数えない');
    assert.ok(!hasHintButton('<p>ヒント：おすすめの手</p>'), '文言は数えない');
    assert.ok(!hasHintButton('<div id="hint-text">'));
    assert.ok(exportsSuggest('export function suggest(game, seat) {}'));
    assert.ok(exportsSuggest('export const suggest = (state) => best(state);'));
    assert.ok(exportsSuggest('function suggest() {}\nexport { chooseMove, suggest };'));
    assert.ok(!exportsSuggest('function suggest() {}'));
    assert.ok(!exportsSuggest('// export function suggest() {}'));

    const dir = mkdtempSync(join(tmpdir(), 'standards-hint-'));
    try {
        const make = (name, { html, cpu, hintTest }) => {
            const pub = join(dir, name, 'public');
            mkdirSync(join(pub, 'js'), { recursive: true });
            writeFileSync(join(dir, name, 'package.json'), JSON.stringify({ scripts: { test: 'vitest run' } }));
            writeFileSync(join(pub, 'index.html'), html);
            if (cpu) writeFileSync(join(pub, 'js', 'cpu-player.js'), cpu);
            if (hintTest) {
                mkdirSync(join(dir, name, 'test'), { recursive: true });
                writeFileSync(join(dir, name, 'test', 'hint.test.js'), "import { suggest } from '../public/js/cpu-player.js';");
            }
        };
        make('button-and-suggest', { html: '<button id="hint">ヒント</button>', cpu: 'export function suggest() {}' });
        make('button-and-test', { html: '<button id="hint">ヒント</button>', hintTest: true });
        make('button-only', { html: '<button id="hint">ヒント</button>', cpu: 'export function chooseMove() {}' });
        make('css-class-only', { html: '<p class="hint">ヒント</p>', cpu: 'export function suggest() {}' });
        const hint = (name) => evaluateGame(dir, name).results.hint;
        assert.equal(hint('button-and-suggest'), OK);
        assert.equal(hint('button-and-test'), OK);
        assert.equal(hint('button-only'), NG);
        assert.equal(hint('css-class-only'), NG);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
    assert.equal(evaluateGame(join(root, 'games'), 'katan').results.hint, OK, 'katan の前からのアシストは ✓ のまま');
});

test('packages/pwa の形：sw.js が importScripts で読む本体も見て、写しだけでは登録・ズームの無効化を ✓ にしない', () => {
    const dir = mkdtempSync(join(tmpdir(), 'standards-pwa-'));
    try {
        const make = (name, main) => {
            const pub = join(dir, name, 'public');
            mkdirSync(join(pub, 'js'), { recursive: true });
            writeFileSync(join(dir, name, 'package.json'), JSON.stringify({ scripts: { test: 'vitest run' } }));
            writeFileSync(join(pub, 'index.html'), '<meta name="viewport" content="width=device-width, user-scalable=no"><link href="https://fonts.googleapis.com/css2">');
            writeFileSync(join(pub, 'sw.js'), "const CACHE = 'a-v1';\nconst PRECACHE = ['./', 'index.html', 'js/main.js', 'js/pwa.js', 'js/pwa.mjs', 'js/sw-core.js'];\nimportScripts('js/sw-core.js');\n");
            writeFileSync(join(pub, 'js', 'sw-core.js'), "const FONT_HOSTS = ['fonts.gstatic.com'];\nnavigator.serviceWorker.register('sw.js'); document.addEventListener('gesturestart', () => {});");
            writeFileSync(join(pub, 'js', 'pwa.js'), "navigator.serviceWorker.register('sw.js'); document.addEventListener('gesturestart', () => {});");
            writeFileSync(join(pub, 'js', 'pwa.mjs'), "import './pwa.js';");
            writeFileSync(join(pub, 'js', 'main.js'), main);
        };
        make('calls', "import { preventZoom, registerServiceWorker } from './pwa.mjs';\npreventZoom();\nregisterServiceWorker();");
        make('copy-only', "console.log('no pwa');");
        const results = (name) => evaluateGame(dir, name).results;
        assert.equal(results('calls').sw, OK);
        assert.equal(results('calls')['offline-font'], OK, '字体の扱いは本体（sw-core.js）にある');
        assert.equal(results('calls')['sw-register'], OK);
        assert.equal(results('calls')['no-zoom'], OK);
        assert.equal(results('copy-only')['sw-register'], NG);
        assert.equal(results('copy-only')['no-zoom'], NG);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('要望・不具合は、自分のフォルダ名を付けた要望・不具合のページへのリンクで ✓ にする（GitHub の Issue 作成ページは ✗）', () => {
    const dir = mkdtempSync(join(tmpdir(), 'standards-feedback-'));
    try {
        const make = (name, html, js = '') => {
            const pub = join(dir, name, 'public');
            mkdirSync(join(pub, 'js'), { recursive: true });
            writeFileSync(join(dir, name, 'package.json'), JSON.stringify({ scripts: { test: 'vitest run' } }));
            writeFileSync(join(pub, 'manifest.webmanifest'), JSON.stringify({ name: 'ゲーム' }));
            writeFileSync(join(pub, 'index.html'), html);
            writeFileSync(join(pub, 'js', 'main.js'), js);
        };
        make('link', '<a class="icon-btn feedback-link" href="../feedback/?game=link" target="_blank" rel="noopener">');
        make('script', '<button id="feedbackButton"></button>', "window.open('../feedback/?game=script', '_blank', 'noopener');");
        make('github', '<a class="feedback-link" href="https://github.com/123yoshidandy/asobiba/issues/new?title=%5B%E3%82%B2%E3%83%BC%E3%83%A0%5D+">');
        make('other', '<a class="feedback-link" href="../feedback/?game=link">');
        const portal = '<a class="icon-btn portal-link" href="../"></a>';
        const fb = (g) => `<a class="icon-btn feedback-link" href="../feedback/?game=${g}"></a>`;
        make('both', `<section id="screen-title">${portal}${fb('both')}</section><section id="screen-game">${fb('both')}</section>`);
        make('play-only', `<section id="screen-title">${portal}${'<p>説明</p>'.repeat(300)}</section><section id="screen-game">${fb('play-only')}</section>`);
        const feedback = (name) => evaluateGame(dir, name).results.feedback;
        assert.equal(feedback('link'), OK);
        assert.equal(feedback('script'), OK, 'JS から開く形（mine-blocks）も認める');
        assert.equal(feedback('github'), NG);
        assert.equal(feedback('other'), NG, 'ほかのゲームの名前では ✗');
        assert.equal(feedback('both'), OK, 'タイトルとプレイ中の両方にある');
        assert.equal(feedback('play-only'), NG, 'タイトルにない（プレイ中だけ）は ✗');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('名前と色の一致：index.html の文字参照（&amp; など）は戻して manifest と比べる', () => {
    const dir = mkdtempSync(join(tmpdir(), 'standards-names-'));
    try {
        const make = (name, title, appTitle) => {
            const pub = join(dir, name, 'public');
            mkdirSync(pub, { recursive: true });
            writeFileSync(join(dir, name, 'package.json'), JSON.stringify({ scripts: { test: 'vitest run' } }));
            writeFileSync(join(pub, 'index.html'), `<meta name="theme-color" content="#123456"><meta name="apple-mobile-web-app-title" content="${appTitle}"><title>${title}</title>`);
            writeFileSync(join(pub, 'manifest.webmanifest'), JSON.stringify({ name: 'A&B', short_name: 'A&B', theme_color: '#123456' }));
            return evaluateGame(dir, name).results['names-match'];
        };
        assert.equal(make('escaped', 'A&amp;B', 'A&amp;B'), OK);
        assert.equal(make('different', 'A&amp;B', 'A&amp;C'), NG);
        assert.equal(make('double', 'A&amp;amp;B', 'A&amp;B'), NG, '戻すのは1回だけ');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('名前のエスケープ：参加者の名前を素のまま HTML に入れる行を見つけ、エスケープした行・textContent は通す', () => {
    const bad = [
        "el.innerHTML = `<b>${players[seat].name}</b>`;",
        "return players.map((p) => `<li>${p.name}</li>`);",
        "el.innerHTML = '<b>' + player.name + '</b>';",
        "const names = winners.map((s) => players[s].name).join('・');\nconst title = `${names}の勝ち`;\nel.innerHTML = `<p>${title}</p>`;",
        "const name = (s) => d.players[s].name;\nel.innerHTML = `<b>${name(1)}</b>`;"
    ];
    const good = [
        "el.innerHTML = `<b>${escapeHtml(players[seat].name)}</b>`;",
        "el.textContent = `${players[seat].name}の番`;",
        "const names = players.map((p) => p.name).join('・');\nel.innerHTML = `<p>${escapeHtml(names)}</p>`;",
        "el.innerHTML = POWERS.map((p) => `<li>${p.name}</li>`).join('');",
        "el.innerHTML = `<li class=\"${player.name === me ? 'mine' : ''}\"></li>`;"
    ];
    for (const source of bad) assert.notDeepEqual(unescapedNameLines(source), [], source);
    for (const source of good) assert.deepEqual(unescapedNameLines(source), [], source);
});
