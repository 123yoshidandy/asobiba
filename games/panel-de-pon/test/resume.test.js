import { describe, it, expect } from 'vitest';
import { gameState, resetGame, updateGame, receiveGarbage, serializeGame, restoreGame, loadRows } from '../public/js/game.js';
import { saveResume, loadResume, clearResume } from '../public/js/resume.js';
import { WIDTH } from '../public/js/constants.js';

const SETTINGS = { difficulty: 'normal', sound: 'off', bgm: 'off' };
const match = { room: '1234', matchId: 2, seed: 99, playerId: 'a' };

function memoryStorage() {
    const data = new Map();
    return {
        getItem: (key) => data.get(key) ?? null,
        setItem: (key, value) => data.set(key, value),
        removeItem: (key) => data.delete(key)
    };
}

// せり上げ・平滑化・つかんで動かす操作を混ぜる（frame だけで決まる）
function input(frame) {
    const actions = [];
    if (frame % 40 === 0) actions.push({ type: 'touch', px: (frame / 40 % WIDTH) * 40 + 5, py: 420 });
    if (frame % 40 === 5) actions.push({ type: 'drag', px: ((frame / 40 + 2) % WIDTH) * 40 + 5, py: 420 });
    if (frame % 40 === 30) actions.push({ type: 'release' });
    return { raise: frame % 300 < 60, flatten: frame % 170 === 0, actions };
}

function run(from, to) {
    for (let frame = from; frame < to; ++frame) {
        if (frame % 200 === 50) receiveGarbage([{ width: WIDTH, height: 2 }]);
        if (updateGame(input(frame))) return frame;
    }
    return to;
}

describe('対戦の控え', () => {
    it('控えから戻すと、そのあとの進み方が同じになる', () => {
        for (let seed = 1; seed <= 8; ++seed) {
            resetGame(SETTINGS, { mode: 'versus', seed });
            const stop = 200 + seed * 37;
            if (run(0, stop) < stop) continue;
            gameState.touched = null; // つかんでいる指は控えない
            const saved = JSON.parse(JSON.stringify(serializeGame()));
            const end = run(stop, stop + 600);
            const expected = serializeGame();

            resetGame(SETTINGS, { mode: 'versus', seed: seed + 100 });
            expect(restoreGame(saved)).toBe(true);
            expect(run(stop, stop + 600)).toBe(end);
            expect(serializeGame()).toEqual(expected);
        }
    });

    it('壊れた控えは戻さず、今の盤面を変えない', () => {
        resetGame(SETTINGS, { mode: 'versus', seed: 1 });
        const before = serializeGame();
        for (const broken of [null, {}, { ...before, grid: [] }, { ...before, randomState: null }]) {
            expect(restoreGame(broken)).toBe(false);
        }
        expect(serializeGame()).toEqual(before);
    });

    it('同じ対戦の控えだけを読む。別の対戦・壊れた控え・消したあとは読まない', () => {
        const storage = memoryStorage();
        saveResume(storage, match, { a: 1 });
        expect(loadResume(storage, match)).toEqual({ state: { a: 1 }, lost: false });
        for (const other of [{ room: '9999' }, { matchId: 3 }, { seed: 1 }, { playerId: 'b' }]) {
            expect(loadResume(storage, { ...match, ...other })).toBe(null);
        }
        clearResume(storage);
        expect(loadResume(storage, match)).toBe(null);
        storage.setItem('panel-de-pon.versus', '{');
        expect(loadResume(storage, match)).toBe(null);
    });
});

describe('消えている途中の控え', () => {
    it('消えるかたまりと、お邪魔ブロックがあっても、同じ進み方になる', () => {
        const idle = { raise: false, flatten: false, actions: [] };
        const advance = (frames) => { for (let i = 0; i < frames; ++i) updateGame(idle); };
        for (const stop of [5, 40, 70, 100]) {
            resetGame(SETTINGS, { mode: 'versus', seed: 3 });
            loadRows(['000...', '111222', '334455']);
            receiveGarbage([{ width: WIDTH, height: 2 }]);
            gameState.raiseTime = 1e9;
            advance(stop);
            const saved = JSON.parse(JSON.stringify(serializeGame()));
            advance(200);
            const expected = serializeGame();
            expect(restoreGame(saved)).toBe(true);
            advance(200);
            expect(serializeGame()).toEqual(expected);
        }
    });
});
