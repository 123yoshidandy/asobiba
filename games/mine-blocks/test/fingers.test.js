// <script> で読む作りなので、画面の代わりを渡して、まとめて読み込む
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const code = ['game-state', 'interaction'].map(name => readFileSync(new URL(`../public/js/${name}.js`, import.meta.url), 'utf8')).join('\n');

function load() {
    const stubs = {
        document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], elementFromPoint: () => cell, body: { addEventListener() {}, removeEventListener() {} } },
        window: { addEventListener() {} },
        selectBlock: (i) => { state.gameState.selectedBlockIndex = i; }, removeBlock: vi.fn(), canPlaceBlock: () => true, placeBlock: vi.fn(), checkBoardCompletion() {},
        getBlockOrigin: (row, col) => ({ row, col }), showBlockPreview() {}, clearHoverPreview() {}, showPlaceProblem() {}
    };
    const cell = { dataset: { row: '0', col: '0' }, closest: () => cell };
    const state = new Function(...Object.keys(stubs), `${code}
return { gameState, touchState, handleTouchStart, handleBodyTouchMove, handleBodyTouchEnd };`)(...Object.values(stubs));
    state.gameState.blocks = [{}, {}];
    return { ...state, ...stubs };
}

const finger = (identifier, clientX, clientY) => ({ identifier, clientX, clientY });
const block = (index) => ({ classList: { contains: () => false }, dataset: { index: String(index) } });
const event = (touches, changedTouches, target) => ({ touches, changedTouches, target: { closest: () => target }, preventDefault() {} });

describe('2本目の指', () => {
    it('引っぱっている間に2本目の指を離しても、置かない', () => {
        const game = load();
        const a = finger(1, 0, 0);
        const b = finger(2, 200, 200);
        game.handleTouchStart(event([a], [a], block(0)));
        const moved = finger(1, 0, 100);
        game.handleBodyTouchMove(event([moved], [moved]));
        game.handleTouchStart(event([moved, b], [b], block(1)));
        game.handleBodyTouchEnd(event([moved], [b]));
        expect(game.placeBlock).not.toHaveBeenCalled();
        expect(game.gameState.selectedBlockIndex).toBe(0);
        game.handleBodyTouchEnd(event([], [moved]));
        expect(game.placeBlock).toHaveBeenCalledTimes(1);
    });
});
