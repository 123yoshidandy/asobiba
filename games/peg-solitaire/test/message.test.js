import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

const source = readFileSync(new URL('../public/js/puzzles/peg-solitaire/render.js', import.meta.url), 'utf8');

describe('盤の下の知らせ', () => {
    it('狭い画面では折り返せて、2行分の高さを先に取る', () => {
        const rule = source.match(/\.peg-solitaire \.count \{ flex: none;[^}]*\}/)[0];
        expect(rule).not.toContain('nowrap');
        expect(source).toContain('@media (max-width: 359px) { .peg-solitaire .count { height: 40px; } }');
    });
});
