// scripts/standards/lexer.mjs（stripComments）のテスト
// 使い方: node --test scripts/standards/lexer.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripComments } from './lexer.mjs';

test('行コメントとブロックコメントを取り除く', () => {
    assert.equal(stripComments('a(); // 説明\nb(); /* x\ny */ c();'), 'a(); \nb();  c();');
});

test('文字列の中の // と /* は残す（URL など）', () => {
    assert.equal(stripComments("const u = 'https://example.com/a'; // 後ろ"), "const u = 'https://example.com/a'; ");
    assert.equal(stripComments('const s = "a // b"; x();'), 'const s = "a // b"; x();');
    assert.equal(stripComments("const s = 'a /* b */ c'; x();"), "const s = 'a /* b */ c'; x();");
    assert.equal(stripComments("const s = 'it\\'s // here'; y();"), "const s = 'it\\'s // here'; y();");
});

test('テンプレートの中の // は残し、${ } の中のコードのコメントは取り除く', () => {
    assert.equal(stripComments('const u = `http://x/${a}//y`; // c'), 'const u = `http://x/${a}//y`; ');
    assert.equal(stripComments('const u = `a${ b /* c */ }d // e`;'), 'const u = `a${ b  }d // e`;');
    assert.equal(stripComments('const u = `${ `x // ${y}` }`; z();'), 'const u = `${ `x // ${y}` }`; z();');
});

test('正規表現リテラルの中の // と引用符は、コメントや文字列の始まりとして扱わない', () => {
    assert.equal(stripComments("const r = /https?:\\/\\/[^']+/g; // 説明"), "const r = /https?:\\/\\/[^']+/g; ");
    assert.equal(stripComments('const r = /[/]\\/*/; x(); // c'), 'const r = /[/]\\/*/; x(); ');
    assert.equal(stripComments("if (/'/.test(s)) a(); // c\nb();"), "if (/'/.test(s)) a(); \nb();");
    assert.equal(stripComments('return /a/.test(s) ? 1 : 2; // c'), 'return /a/.test(s) ? 1 : 2; ');
});

test('割り算の / は正規表現の始まりにしない', () => {
    assert.equal(stripComments('const x = a / b; // c\nconst y = (a + 1) / 2 / c;'), 'const x = a / b; \nconst y = (a + 1) / 2 / c;');
    assert.equal(stripComments("const z = arr[0] / 2; const s = 'q'; // c"), "const z = arr[0] / 2; const s = 'q'; ");
});

test('コメントの中の引用符は、文字列の始まりにしない', () => {
    assert.equal(stripComments("// it's a comment\nconst a = 1;"), '\nconst a = 1;');
    assert.equal(stripComments("/* don't */ const a = 1;"), ' const a = 1;');
});
