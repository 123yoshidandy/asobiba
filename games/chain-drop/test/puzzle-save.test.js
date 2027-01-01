import { describe, it, expect, vi } from 'vitest';
import PuzzleView, { normalizeProgress } from '../public/js/puzzle-ui.js';
import { load } from '../public/js/storage.js';

// 音は画面（document）がないと用意できないので、置き換える
vi.mock('../public/js/music.js', () => ({ music: { play() {} }, playSong() {} }));

describe('問題の記録', () => {
    it('2つのタブで解いても、解いた印ともう一方の解きかけが残る', () => {
        const map = new Map();
        vi.stubGlobal('localStorage', { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)) });
        const tab = () => Object.assign(Object.create(PuzzleView.prototype), { progress: normalizeProgress(load('puzzle')) });
        const a = tab();
        const b = tab();
        a.progress.solved.push('easy-1');
        a.progress.moves['easy-2'] = [[1, 0]];
        a.persist({ key: 'easy-2' });
        b.progress.solved.push('easy-3');
        b.progress.moves['easy-4'] = [[2, 1]];
        b.persist({ key: 'easy-4' });
        expect([...load('puzzle').solved].sort()).toEqual(['easy-1', 'easy-3']);
        expect(load('puzzle').moves).toEqual({ 'easy-2': [[1, 0]], 'easy-4': [[2, 1]] });
        delete a.progress.moves['easy-2'];
        a.persist({ key: 'easy-2' });
        expect(load('puzzle').moves).toEqual({ 'easy-4': [[2, 1]] });
        vi.unstubAllGlobals();
    });
});
