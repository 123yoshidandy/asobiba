// 一覧の検索から遊び方を選んで開く仕組み（variant-choices.mjs と variant-open.js）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VARIANT_OVERRIDES, variantChoices, injectVariantOpener } from './variant-choices.mjs';
import { requestedVariant, openVariant, choose } from './variant-open.js';
import { variantHref } from './filter.js';

const gamesDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'games');
const HTML = `<body><div id="rule"><button role="radio" data-value="a">ふつう</button><button role="radio" data-value="b">霧（見える升だけ）</button></div>
<div id="blind"><button role="radio" data-value="off">目隠しなし</button></div><button id="open" role="switch" aria-label="札を全部見せる"><span></span></button>
<label><input type="checkbox" id="salvo"><span>一斉射撃</span></label><dialog><div id="x"><button role="radio" data-value="1">風</button></div></dialog></body>`;

test('index.html の選択肢と、遊び方の名前を突き合わせる', () => {
    assert.deepEqual(variantChoices('g', ['霧', '札を全部見せる', '一斉射撃', '目隠し', '風'], HTML),
        { '霧': '#rule [data-value="b"]', '札を全部見せる': '#open', '一斉射撃': '#salvo' }, '「なし」の側とダイアログの中は選ばない');
});

test('手で決めた対応は、いまの portal.variants と、ゲームにある欄を指している', () => {
    for (const [game, map] of Object.entries(VARIANT_OVERRIDES)) {
        const names = JSON.parse(readFileSync(join(gamesDir, game, 'package.json'), 'utf8')).portal.variants;
        const publicDir = join(gamesDir, game, 'public');
        const text = ['index.html', ...readdirSync(join(publicDir, 'js')).filter((f) => f.endsWith('.js')).map((f) => join('js', f))]
            .map((f) => readFileSync(join(publicDir, f), 'utf8')).join('\n');
        for (const [name, selector] of Object.entries(map)) {
            assert.ok(names.includes(name), `${game}: ${name} が portal.variants にない`);
            for (const id of [selector].flat().map((one) => one.match(/^#([\w-]+)/)[1])) assert.ok(text.includes(id), `${game}: #${id} がない`);
        }
    }
});

test('部品は </body> の前に足す', () => {
    const page = injectVariantOpener(HTML, 'g', ['霧']);
    assert.match(page, /id="asobi-choices">\{"霧":[^<]*<\/script>\s*<script type="module" src="\.\.\/portal\/variant-open\.js"><\/script>\s*<\/body>/);
});

test('URL の # から遊び方を読む。招待の URL では読まない', () => {
    const hash = variantHref('chess/', '霧').slice('chess/'.length);
    assert.equal(requestedVariant({ search: '', hash }), '霧');
    assert.equal(requestedVariant({ search: '?room=ABCD', hash }), null);
    assert.equal(requestedVariant({ search: '', hash: '' }), null);
});

const element = (attrs = {}, classes = []) => ({
    clicks: 0, getAttribute: (key) => attrs[key] ?? null, classList: { contains: (name) => classes.includes(name) }, click() { this.clicks++; }
});

test('選ばれていないものだけを押し、知らない名前は何もしない', () => {
    const off = element({ 'aria-checked': 'false' });
    const chosen = [element({ 'aria-checked': 'true' }), element({ 'aria-pressed': 'true' }), element({}, ['on'])];
    for (const el of [off, ...chosen]) choose(el);
    assert.deepEqual([off.clicks, ...chosen.map((el) => el.clicks)], [1, 0, 0, 0]);
    const asked = [];
    const doc = { querySelector: (selector) => { asked.push(selector); return off; } };
    openVariant(doc, 'ない名前', { '霧': '#fog' });
    assert.deepEqual(asked, []);
    openVariant(doc, '霧', { '霧': ['#mode', '#fog'] });
    assert.deepEqual(asked, ['#mode', '#fog']);
});
