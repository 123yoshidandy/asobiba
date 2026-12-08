import { describe, it, expect } from 'vitest';
import Game, { findSets, isSet, RACE_TARGET, PUZZLE_SETS, BOARD_SIZE } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuUntil, suggest } from '../public/js/cpu-player.js';
import LocalGameController from '../public/js/game-controller.js';
import definition from '../server/src/game-definition.js';
import { nonSet, snapshot } from './helpers.js';

const soloOf = (variant, seed = 1) => new Game([{ name: 'あなた' }], { seed, mode: 'solo', variant });
const replayOf = (game, variant) => Game.replay(game.players.map(p => ({ name: p.name, isCPU: p.isCPU })), { seed: game.seed, mode: game.mode, level: game.level, variant }, game.commands);

describe('遊び方：ふつう', () => {
    it('遊び方を渡さなければふつう。知らない遊び方もふつうとして読む', () => {
        expect(new Game([{ name: 'a' }], { seed: 3 }).variant).toBe('standard');
        expect(soloOf('x').variant).toBe('standard');
        expect(snapshot(soloOf('standard', 5))).toBe(snapshot(new Game([{ name: 'あなた' }], { seed: 5, mode: 'solo' })));
    });
});

describe('遊び方：先取', () => {
    it(`${RACE_TARGET}点に届いたら終わり。取った3枚は場から外れ、記録から同じ展開になる`, () => {
        const game = soloOf('race', 7);
        let t = 0;
        while (!game.isOver) {
            t += 1000;
            const [cards] = findSets(game.board);
            expect(game.applyCommand(0, { type: 'claim', cards, t })).toBe(true);
            if (!game.isOver) expect(game.board.every(card => !cards.includes(card))).toBe(true);
        }
        expect(game.players[0].score).toBe(RACE_TARGET);
        expect(game.result).toMatchObject({ reason: 'race', time: RACE_TARGET * 1000, winners: [0] });
        expect(snapshot(replayOf(game, 'race'))).toBe(snapshot(game));
    });

    it('まちがいで減った点は、取り返すまで届かない', () => {
        const game = soloOf('race', 2);
        expect(game.applyCommand(0, { type: 'claim', cards: findSets(game.board)[0], t: 100 })).toBe(true);
        expect(game.applyCommand(0, { type: 'claim', cards: nonSet(game.board), t: 200 })).toBe(true);
        expect(game.players[0].score).toBe(0);
    });

    it('CPU 対戦でも、先に届いた CPU の勝ち', () => {
        const game = new Game([{ name: 'あなた' }, { name: 'C', isCPU: true }], { seed: 4, mode: 'cpu', level: 'strong', variant: 'race' });
        runCpuUntil(game, 10 ** 7, 500);
        expect(game.isOver).toBe(true);
        expect(game.result.winners).toEqual([1]);
        expect(game.players[1].score).toBe(RACE_TARGET);
    });
});

describe('遊び方：全部見つけろ', () => {
    it(`場は12枚で、セットはちょうど${PUZZLE_SETS}組。山札はない。同じシードなら同じ場`, () => {
        for (let seed = 1; seed <= 30; seed++) {
            const game = soloOf('puzzle', seed);
            expect(game.board).toHaveLength(BOARD_SIZE);
            expect(findSets(game.board)).toHaveLength(PUZZLE_SETS);
            expect(game.deck).toEqual([]);
            expect(soloOf('puzzle', seed).board).toEqual(game.board);
        }
    });

    it('見つけた組は場に残り、同じ組はもう取れない（点も減らない）。全部見つけたら終わり', () => {
        const game = soloOf('puzzle', 9);
        const board = [...game.board];
        const sets = findSets(board);
        expect(game.applyCommand(0, { type: 'claim', cards: sets[0], t: 1000 })).toBe(true);
        expect(game.board).toEqual(board);
        expect(game.applyCommand(0, { type: 'claim', cards: [...sets[0]].reverse(), t: 1500 })).toBe(false);
        expect(game.lastError).toMatch('もう見つかって');
        expect(game.players[0]).toMatchObject({ score: 1, wrong: 0 });
        // ヒントは、まだの組から出る
        expect(game.applyCommand(0, { type: 'hint', t: 1600 })).toBe(true);
        expect(game.availableSets().some(set => set.includes(game.hintFor(0)))).toBe(true);
        sets.slice(1).forEach((cards, i) => expect(game.applyCommand(0, { type: 'claim', cards, t: 2000 + i * 1000 })).toBe(true));
        expect(game.isOver).toBe(true);
        expect(game.result.reason).toBe('puzzle');
        expect(createGameView(game, 0).found).toHaveLength(PUZZLE_SETS);
        expect(game.availableSets()).toEqual([]);
        expect(snapshot(replayOf(game, 'puzzle'))).toBe(snapshot(game));
    });

    it('CPU は見つかった組を選ばず、全部見つけるまで進められる', () => {
        const game = new Game([{ name: 'あなた' }, { name: 'C1', isCPU: true }, { name: 'C2', isCPU: true }], { seed: 11, mode: 'cpu', level: 'normal', variant: 'puzzle' });
        const first = findSets(game.board)[0];
        game.applyCommand(0, { type: 'claim', cards: first, t: 10 });
        expect(suggest(game, 0).cards).not.toEqual(first);
        runCpuUntil(game, 10 ** 7, 50);
        expect(game.isOver).toBe(true);
        expect(game.found).toHaveLength(PUZZLE_SETS);
        expect(game.players.reduce((n, p) => n + p.sets, 0)).toBe(PUZZLE_SETS);
        expect(game.found.every(entry => isSet(...entry.cards))).toBe(true);
    });
});

describe('遊び方：保存と部屋', () => {
    it('ローカルの保存に遊び方が入り、続きから同じ遊び方で戻る。ふつうは入れない', () => {
        let now = 0;
        const make = (setup) => new LocalGameController(setup, {}, { clock: () => now, autoStart: false });
        const players = [{ name: 'あなた', isCPU: false }];
        expect(make({ mode: 'solo', players, seed: 3 }).setup.variant).toBeUndefined();
        const controller = make({ mode: 'solo', players, seed: 3, variant: 'puzzle' });
        expect(controller.setup.variant).toBe('puzzle');
        expect(controller.game.variant).toBe('puzzle');
    });

    it('ロビーで遊び方を選べ、記録から戻る', () => {
        expect(definition.settings.defaults()).toEqual({ level: 'normal', variant: 'standard' });
        expect(definition.settings.validate({ variant: 'puzzle' }, { level: 'easy', variant: 'standard' })).toEqual({ level: 'easy', variant: 'puzzle' });
        expect(definition.settings.validate({ variant: 'x' }, { level: 'easy', variant: 'race' })).toEqual({ level: 'easy', variant: 'standard' });
        const players = [{ name: 'A', isCPU: false }, { name: 'B', isCPU: false }];
        const game = definition.create({ players, random: () => 0.25, settings: { level: 'normal', variant: 'puzzle' }, now: 0 });
        expect(game.variant).toBe('puzzle');
        game.applyCommand(0, { type: 'claim', cards: findSets(game.board)[0], t: 5 });
        const restored = definition.restore(JSON.parse(JSON.stringify(definition.persist(game))));
        expect(restored.variant).toBe('puzzle');
        expect(restored.found).toEqual(game.found);
        expect(definition.persist(definition.create({ players, random: () => 0.25, settings: {}, now: 0 })).options.variant).toBeUndefined();
    });
});
