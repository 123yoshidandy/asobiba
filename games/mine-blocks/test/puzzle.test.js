// 問題づくり・置けるかの判定・想定解の表示・チャレンジの問題の切り替え
// <script> で読む作りなので、画面の代わりを渡して、まとめて読み込む
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';

const SCRIPTS = ['random', 'game-state', 'piece-shape', 'board', 'block', 'solution', 'surrender', 'challenge', 'pause'];
const code = SCRIPTS.map(name => readFileSync(new URL(`../public/js/${name}.js`, import.meta.url), 'utf8')).join('\n');

function element() {
    const node = {
        children: [], dataset: {}, className: '', textContent: '', hidden: false, disabled: false,
        style: { setProperty() {} },
        classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
        appendChild(child) { node.children.push(child); return child; },
        replaceChildren(...list) { node.children = list; },
        addEventListener() {}, setAttribute() {}, remove() {}
    };
    Object.defineProperty(node, 'innerHTML', { set() { node.children = []; }, get: () => '' });
    return node;
}

// 読み込むたびに、別の状態になる
function load() {
    const seeds = [];
    const results = [];
    const elements = new Map();
    const stubs = {
        document: {
            getElementById: id => elements.get(id) ?? elements.set(id, element()).get(id),
            createElement: element, createElementNS: element, addEventListener() {},
            querySelector: () => null, querySelectorAll: () => []
        },
        window: { addEventListener() {} },
        getComputedStyle: () => ({ getPropertyValue: () => '10px', paddingLeft: '0px' }),
        music: { play() {} },
        recordLocalResult: (...args) => results.push(args),
        generateGame: seed => seeds.push(seed),
        spawnConfetti() {}, clearHoverPreview() {}, selectBlock() {},
        attackState: { active: false }, ATTACK_MODES: {}
    };
    const names = 'gameState, elements, challengeState, setSeed, generateBlocks, generateSolutionAndNotPlaceableCells, getPlaceProblem, getMineInfoFromSolution, isNotPlaceableCell, renderSolutionBoard, startChallenge, stopChallenge, exitChallenge, onChallengePuzzleSolved, isChallengeRunning, getChallengeRemainingSeconds, finishChallenge';
    const game = new Function(...Object.keys(stubs), `${code}\nreturn { ${names} };`)(...Object.values(stubs));
    return { ...game, seeds, results };
}

// 画面の generateGame と同じ手順で、問題を1つ作る
function makePuzzle(game, seed) {
    const { gameState } = game;
    game.setSeed(seed);
    let made = false;
    for (let attempt = 0; attempt < 100 && !made; attempt++) {
        gameState.blocks = [];
        game.generateBlocks();
        made = game.generateSolutionAndNotPlaceableCells();
    }
    gameState.board = Array.from({ length: gameState.boardRows }, () => Array(gameState.boardCols).fill(null));
    return made;
}

const cellsOf = (block, row, col) => block.grid.flatMap((line, r) => line.flatMap((v, c) => (v ? [[row + r, col + c]] : [])));

describe('問題づくり', () => {
    const game = load();
    const { gameState } = game;

    it('想定解の6ピースは順に置けて、置けるマスをすべて埋める', () => {
        for (let seed = 1; seed <= 100; seed++) {
            expect(makePuzzle(game, seed), `seed ${seed}`).toBe(true);
            expect(gameState.blocks).toHaveLength(8);
            expect(new Set(gameState.blocks.map(b => JSON.stringify(b.grid))).size).toBe(8);
            expect(gameState.solution).toHaveLength(6);
            for (const { row, col, blockIndex } of gameState.solution) {
                const block = gameState.blocks[blockIndex];
                expect(game.getPlaceProblem(row, col, block), `seed ${seed}`).toBeNull();
                cellsOf(block, row, col).forEach(([r, c]) => { gameState.board[r][c] = { blockIndex }; });
            }
            gameState.board.forEach((line, r) => line.forEach((cell, c) => {
                expect(cell === null).toBe(game.isNotPlaceableCell(r, c));
            }));
        }
    });

    it('同じ seed なら同じ問題', () => {
        const other = load();
        makePuzzle(game, 7);
        makePuzzle(other, 7);
        expect(other.gameState.solution).toEqual(gameState.solution);
        expect(other.gameState.notPlaceableCells).toEqual(gameState.notPlaceableCells);
    });

    it('はみ出る・重なる・数字が合わないを見分ける', () => {
        makePuzzle(game, 3);
        const { row, col, blockIndex } = gameState.solution[0];
        const block = gameState.blocks[blockIndex];
        expect(game.getPlaceProblem(-1, col, block)).toBe('out');
        expect(game.getPlaceProblem(row, gameState.boardCols, block)).toBe('out');
        cellsOf(block, row, col).forEach(([r, c]) => { gameState.board[r][c] = { blockIndex }; });
        expect(game.getPlaceProblem(row, col, block)).toBe('overlap');
        // マインが1つもないマスだけを覆うと、数字（1以上）とマインの数（0）が合わない
        gameState.board = gameState.board.map(line => line.map(() => null));
        const safe = gameState.board.flatMap((line, r) => line.map((_, c) => [r, c]))
            .find(([r, c]) => !game.isNotPlaceableCell(r, c) && !game.getMineInfoFromSolution(r, c).hasMine);
        expect(game.getPlaceProblem(safe[0], safe[1], { grid: [[1]], rows: 1, cols: 1 })).toBe('number');
    });

    it('想定解の表示は、マスの数だけの下の層と、ピースの絵を重ねる', () => {
        makePuzzle(game, 5);
        const container = element();
        game.renderSolutionBoard(container);
        const cells = gameState.boardRows * gameState.boardCols;
        expect(container.children).toHaveLength(cells + 6);
        expect(container.children.filter(c => c.className === 'solution-cell not-placeable')).toHaveLength(gameState.notPlaceableCells.length);
        expect(container.children.filter(c => c.className === 'solution-piece')).toHaveLength(6);
    });
});

describe('チャレンジの問題の切り替え', () => {
    afterEach(() => vi.useRealTimers());

    it('解くたびに20秒足して次の問題へ進み、時間切れで1回だけ記録する', () => {
        vi.useFakeTimers();
        const game = load();
        game.gameState.solution = [];
        game.startChallenge();
        expect(game.seeds).toHaveLength(1);
        expect(game.getChallengeRemainingSeconds()).toBe(60);
        game.onChallengePuzzleSolved();
        expect(game.seeds).toHaveLength(2);
        expect(game.challengeState.solved).toBe(1);
        expect(game.getChallengeRemainingSeconds()).toBe(80);
        vi.advanceTimersByTime(81_000);
        expect(game.isChallengeRunning()).toBe(false);
        expect(game.results).toHaveLength(1);
        game.finishChallenge();
        expect(game.results).toHaveLength(1);
        game.exitChallenge();
        expect(game.challengeState.active).toBe(false);
        expect(game.seeds).toHaveLength(3);
    });
});
