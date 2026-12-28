// _site/ の JS・CSS からコメントと字下げを落とす部分の確かめ
// 使い方: node --test scripts/lib/strip-comments.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadEsbuild, noticesOf, stripSource } from './strip-comments.mjs';

const esbuild = await loadEsbuild();
const skip = esbuild ? false : 'esbuild がない';

test('出典のコメントは拾い、ほかのコメントは拾わない', () => {
    assert.deepEqual(noticesOf('// 説明\nconst a = 1;\n// データ：どこか\n'), ['データ：どこか']);
    assert.deepEqual(noticesOf('/*! © 残る */\n'), []);
});

test('コメントと字下げだけを落とし、名前・文字列・出典は変えない', { skip }, async () => {
    const source = '// 出典：どこか\n// 説明の行\nexport const longName = {\n    // 中の説明\n    text: `a\n    b`,\n};\n';
    const code = await stripSource(esbuild, source, 'js');
    assert.match(code, /出典：どこか/);
    assert.match(code, /longName/);
    assert.match(code, /a\n {4}b/);
    assert.doesNotMatch(code, /中の説明/);
});

test('CSS の calc の空白は残り、構文の誤りがあるファイルは元のまま', { skip }, async () => {
    assert.match(await stripSource(esbuild, '/* 説明 */\n.a {\n    width: calc(100% - 4px);\n}\n', 'css'), /calc\(100% - 4px\)/);
    assert.equal(await stripSource(esbuild, 'const = ;', 'js'), null);
});
