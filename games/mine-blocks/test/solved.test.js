// 解けた直後（クリアの演出の間）と、時間切れのあとの操作
// <script> で読む作りなので、画面の代わりを渡して、まとめて読み込む
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const code = ['random', 'game-state', 'board', 'challenge', 'pause'].map(name => readFileSync(new URL(`../public/js/${name}.js`, import.meta.url), 'utf8')).join('\n');

function element() {
    const node = {
        children: [], dataset: {}, textContent: '', hidden: false, style: { setProperty() {} },
        classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
        appendChild() {}, replaceChildren() {}, addEventListener() {}, setAttribute() {}, remove() {}
    };
    return node;
}

function load() {
    const cells = element();
    const stubs = {
        document: { getElementById: () => element(), createElement: element, addEventListener() {}, querySelector: () => cells, querySelectorAll: () => [] },
        window: { addEventListener() {} },
        music: { play() {} }, recordLocalResult() {}, generateGame: vi.fn(), spawnConfetti() {}, clearHoverPreview() {}, selectBlock() {},
        celebrateClear: vi.fn(), saveProgress: vi.fn(), clearSavedProgress: vi.fn(), isOnlineActive: () => false,
        renderSolutionBoard() {}, assistHint: null, isHintPress: () => false, clearAssist() {}, renderAssist() {}, attackState: { active: false }, ATTACK_MODES: {}
    };
    const game = new Function(...Object.keys(stubs), `${code}
elements.blocksContainer.children[0] = { classList: { remove() {} }, style: {} };
return { gameState, challengeState, handleCellClick, checkBoardCompletion, startChallenge, finishChallenge, stopChallenge, onChallengePuzzleSolved };`)(...Object.values(stubs));
    return { ...game, ...stubs };
}

describe('解けたあとの操作', () => {
    it('クリアの演出の間に押しても、ピースは外れず、途中の保存も戻らない', () => {
        const game = load();
        Object.assign(game.gameState, { boardRows: 1, boardCols: 1, board: [[{ blockIndex: 0 }]], solution: [], notPlaceableCells: [] });
        game.checkBoardCompletion();
        expect(game.clearSavedProgress).toHaveBeenCalledTimes(1);
        game.handleCellClick(0, 0);   // 二度押しの2回目
        expect(game.gameState.board[0][0]).not.toBeNull();
        expect(game.saveProgress).not.toHaveBeenCalled();
    });

    it('時間切れのあとに置き終えても、次の問題に進まない', () => {
        vi.useFakeTimers();
        const game = load();
        game.gameState.solution = [];
        game.startChallenge();
        game.finishChallenge();
        game.generateGame.mockClear();
        game.onChallengePuzzleSolved();
        expect(game.generateGame).not.toHaveBeenCalled();
        expect(game.challengeState.solved).toBe(0);
        game.stopChallenge();
        vi.useRealTimers();
    });
});
