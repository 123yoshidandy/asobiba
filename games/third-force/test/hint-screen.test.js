// ヒントの窓の、続けて探したときに出す文
import { describe, it, expect } from 'vitest';
import { changeHtml, doneHtml, recordHtml } from '../public/js/hint-screen.js';

const t = (wins, losses, draws = 0) => ({ wins, losses, draws });

describe('続けて探すヒント', () => {
    it('入れた直しを、入れた順に並べる。なければ何も出さない', () => {
        expect(doneHtml([])).toBe('');
        expect(doneHtml(['1行目を消す', '<b>'])).toContain('<li>1行目を消す</li><li>&lt;b&gt;</li>');
    });

    it('1回目は直す前と後、続けたあとは最初・今・直した後を並べる', () => {
        expect(recordHtml(10, null, t(2, 8), t(5, 5))).toContain('直す前：2勝8敗<br>直した後：5勝5敗');
        expect(recordHtml(10, t(2, 8), t(5, 5), t(7, 2, 1))).toContain('最初：2勝8敗<br>今：5勝5敗<br>直した後：7勝2敗1分');
    });
});

describe('勧めの中身', () => {
    it('1か所は1つ、2か所の組は順に2つ並べる', () => {
        expect(changeHtml({ text: '行を足す', detail: 'くわしく' })).toContain('<li><b>行を足す</b><small>くわしく</small></li>');
        expect(changeHtml({ changes: [{ text: 'あ' }, { text: 'い' }] })).toContain('<li><b>1. あ</b></li><li><b>2. い</b></li>');
    });
});
