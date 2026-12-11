import { describe, it, expect } from 'vitest';
import { renderHelpPictures } from '../public/js/help-pictures.js';
import { POINTS } from '../public/js/game.js';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const SCENES = ['start', 'match', 'miss', 'jack', 'pishti', 'jackpishti', 'points', 'score'];
const html = (name) => {
    const el = { dataset: { pic: name }, innerHTML: '' };
    renderHelpPictures({ querySelectorAll: () => [el] });
    return el.innerHTML;
};

describe('遊び方の図', () => {
    it('どの場面も、画面と同じカードと、説明の行を持つ', () => {
        SCENES.forEach(name => {
            expect(html(name), name).toContain('class="pic"');
            expect(html(name), name).toContain('class="card ');
            expect(html(name), name).toContain('pic-cap');
        });
    });

    it('index.html の [data-pic] は、すべて描ける場面', () => {
        const page = readFileSync(path.join(import.meta.dirname, '..', 'public', 'index.html'), 'utf8');
        const used = [...page.matchAll(/data-pic="(\w+)"/g)].map(m => m[1]);
        expect(used.length).toBeGreaterThanOrEqual(4);
        used.forEach(name => expect(SCENES, name).toContain(name));
    });

    it('ピシュティの図は、ルールの点（10点・20点）を出す', () => {
        expect(html('pishti')).toContain(`${POINTS.pishti}点`);
        expect(html('jackpishti')).toContain(`${POINTS.jackPishti}点`);
    });

    it('得点の図は、例のラウンドの点を数える', () => {
        expect(html('score')).toMatch(/あなた \d+点・相手 \d+点/);
    });
});
