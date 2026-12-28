// _site/ の index.html に modulepreload を足す部分の確かめ
// 使い方: node --test scripts/lib/module-preload.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addModulePreloads, staticImportsOf } from './module-preload.mjs';

test('静的な import だけを拾う（動的な import と文字列の中は拾わない）', () => {
    const source = "import { a } from './a.js';\nexport * from './b.js';\nimport './c.js';\nconst d = () => import('./d.js');\n// import './e.js';\nconst f = \"import './f.js'\";\n";
    assert.deepEqual(staticImportsOf(source), ['./a.js', './b.js', './c.js']);
    assert.deepEqual(staticImportsOf('import{a}from"./a.js";export{b}from"./b.js";a();'), ['./a.js', './b.js']);
});

test('</head> の直前に足し、もうあるものは足さない', () => {
    const html = '<head><link rel="modulepreload" href="js/a.js"></head><body></body>';
    const next = addModulePreloads(html, ['js/a.js', 'js/b.js']);
    assert.equal(next.match(/js\/a\.js/g).length, 1);
    assert.ok(next.indexOf('js/b.js') < next.indexOf('</head>'));
});
