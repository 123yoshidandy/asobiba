import { describe, it, expect } from 'vitest';
import Game, { scoreRoll, outcomesOf, VARIANTS, normalizeVariant, COMMAND_FIELDS } from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { players, makeGame, snapshot, bustSeed, rigDice } from './helpers.js';

describe('振った目の判定', () => {
    it('1個：1はバスト、2〜6はその目が点', () => {
        expect(scoreRoll([1])).toEqual({ kind: 'bust', points: 0 });
        [2, 3, 4, 5, 6].forEach(d => expect(scoreRoll([d])).toEqual({ kind: 'score', points: d }));
    });

    it('2個：合計・ゾロ目は2倍・1が1個はバスト・2個とも1はスネークアイ', () => {
        expect(scoreRoll([4, 6])).toEqual({ kind: 'score', points: 10 });
        expect(scoreRoll([3, 3])).toEqual({ kind: 'double', points: 12 });
        expect(scoreRoll([6, 6])).toEqual({ kind: 'double', points: 24 });
        expect(scoreRoll([1, 5])).toEqual({ kind: 'bust', points: 0 });
        expect(scoreRoll([6, 1])).toEqual({ kind: 'bust', points: 0 });
        expect(scoreRoll([1, 1])).toEqual({ kind: 'snake', points: 0 });
    });

    it('出目の確率の合計は1。ピッグは1/6がバスト、ビッグピッグは10/36がバスト・1/36がスネークアイ', () => {
        ['intro', 'classic', 'big'].forEach(id => {
            const o = outcomesOf(id);
            expect(o.bust + o.snake + o.scores.reduce((s, x) => s + x.prob, 0)).toBeCloseTo(1, 10);
        });
        expect(outcomesOf('classic')).toMatchObject({ snake: 0 });
        expect(outcomesOf('classic').bust).toBeCloseTo(1 / 6, 10);
        expect(outcomesOf('big').bust).toBeCloseTo(10 / 36, 10);
        expect(outcomesOf('big').snake).toBeCloseTo(1 / 36, 10);
    });
});

describe('ゲームの進行', () => {
    it('遊び方ごとの目標とサイコロの数。知らない遊び方はピッグ', () => {
        expect(makeGame(2, 1, { variant: 'intro' }).target).toBe(50);
        expect(makeGame(2, 1, { variant: 'classic' }).target).toBe(100);
        const big = makeGame(2, 1, { variant: 'big' });
        expect(big.target).toBe(100);
        expect(big.diceCount).toBe(2);
        expect(makeGame(2, 1, { variant: 'zzz' }).options.variant).toBe('classic');
        expect(normalizeVariant(undefined)).toBe('classic');
        expect(Object.keys(VARIANTS)).toEqual(['intro', 'classic', 'big']);
    });

    it('人数は2〜4人', () => {
        expect(() => new Game(players(1), {})).toThrow();
        expect(() => new Game(players(5), {})).toThrow();
        expect(() => new Game(players(4), {})).not.toThrow();
    });

    it('振った目の点が積み上がり、止めると持ち点に入って手番が移る', () => {
        const game = makeGame(2, 1);
        rigDice(game, [3, 5]);
        expect(game.applyCommand(0, { type: 'roll' })).toBe(true);
        expect(game.applyCommand(0, { type: 'roll' })).toBe(true);
        expect(game.turnPoints).toBe(8);
        expect(game.chips).toEqual([3, 5]);
        expect(game.applyCommand(0, { type: 'hold' })).toBe(true);
        expect(game.players[0].score).toBe(8);
        expect(game.turn).toBe(1);
        expect(game.turnPoints).toBe(0);
        expect(game.chips).toEqual([]);
    });

    it('1が出たら、ターンの点がなくなり、持ち点はそのまま。手番が移る', () => {
        const game = makeGame(2, 1);
        game.players[0].score = 30;
        rigDice(game, [4, 1]);
        game.applyCommand(0, { type: 'roll' });
        game.applyCommand(0, { type: 'roll' });
        expect(game.lastRoll).toMatchObject({ seat: 0, kind: 'bust', dice: [1] });
        expect(game.players[0].score).toBe(30);
        expect(game.turnPoints).toBe(0);
        expect(game.turn).toBe(1);
        const roll = game.events.find(e => e.type === 'roll' && e.kind === 'bust');
        expect(roll).toMatchObject({ lost: 4, lostTotal: 0 });
    });

    it('ビッグピッグ：スネークアイは持ち点も全部なくなる。1が1個なら持ち点は残る', () => {
        const one = makeGame(2, 1, { variant: 'big' });
        one.players[0].score = 45;
        rigDice(one, [1, 5]);
        one.applyCommand(0, { type: 'roll' }); // 1と5：バスト
        expect(one.players[0].score).toBe(45);
        expect(one.turn).toBe(1);

        const game = makeGame(2, 1, { variant: 'big' });
        game.players[0].score = 45;
        rigDice(game, [1, 1]);
        game.applyCommand(0, { type: 'roll' }); // 1と1：スネークアイ
        expect(game.players[0].score).toBe(0);
        expect(game.turn).toBe(1);
        expect(game.events.find(e => e.kind === 'snake')).toMatchObject({ seat: 0, lostTotal: 45, lost: 0 });
    });

    it('ビッグピッグ：ゾロ目は合計の2倍がターンの点に入る', () => {
        const game = makeGame(2, 1, { variant: 'big' });
        rigDice(game, [3, 3, 2, 5]);
        game.applyCommand(0, { type: 'roll' });
        expect(game.turnPoints).toBe(12);
        game.applyCommand(0, { type: 'roll' });
        expect(game.turnPoints).toBe(19);
        expect(game.chips).toEqual([12, 7]);
    });

    it('点がないうちは止められない', () => {
        const game = makeGame(2, 1);
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'hold' })).toBe(false);
        expect(game.lastError).toMatch(/点/);
        expect(snapshot(game)).toBe(before);
    });

    it('目標に届く点を止めたら、その場で勝ち。そのあとの操作は断る', () => {
        const game = makeGame(3, 1, { variant: 'intro' });
        game.players[0].score = 46;
        rigDice(game, [4]);
        game.applyCommand(0, { type: 'roll' });
        expect(game.isOver()).toBe(false); // 振っただけでは勝ちではない
        game.applyCommand(0, { type: 'hold' });
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.results().find(r => r.seat === 0).total).toBe(50);
        expect(game.applyCommand(1, { type: 'roll' })).toBe(false);
        expect(game.actors()).toEqual([]);
        expect(game.events.at(-1)).toMatchObject({ type: 'end', winners: [0] });
    });

    it('目標を変えられる（options.target）', () => {
        const game = makeGame(2, 1, { target: 10 });
        rigDice(game, [6, 5]);
        game.applyCommand(0, { type: 'roll' });
        game.applyCommand(0, { type: 'roll' });
        game.applyCommand(0, { type: 'hold' });
        expect(game.winners).toEqual([0]);
    });

    it('手番は席の順に回り、1周するたびに巡が増える', () => {
        const game = makeGame(3, 2);
        expect(game.round).toBe(1);
        const seats = [];
        for (let i = 0; i < 6; i++) {
            seats.push(game.turn);
            // 1が出るまで振る（バストで手番が移る）
            let guard = 0;
            while (game.turn === seats.at(-1) && !game.isOver() && guard++ < 100) game.applyCommand(game.turn, { type: 'roll' });
            if (game.isOver()) break;
        }
        expect(seats.slice(0, 3)).toEqual([0, 1, 2]);
        expect(game.round).toBeGreaterThanOrEqual(2);
    });

    it('不正な操作は、理由を返して状態を変えない', () => {
        const game = makeGame(2, 1);
        const before = snapshot(game);
        [[1, { type: 'roll' }], [0, { type: 'proxy' }], [0, null], [0, 'roll'], [5, { type: 'roll' }], [0, { type: 'take' }]].forEach(([seat, command]) => {
            expect(game.applyCommand(seat, command)).toBe(false);
            expect(game.lastError).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
        expect(Object.keys(COMMAND_FIELDS)).toEqual(['roll', 'hold']);
    });

    it('同じシードからは、同じ出目になる', () => {
        const a = makeGame(2, 77);
        const b = makeGame(2, 77);
        for (let i = 0; i < 20; i++) {
            a.applyCommand(a.turn, { type: 'roll' });
            b.applyCommand(b.turn, { type: 'roll' });
        }
        expect(snapshot(a)).toBe(snapshot(b));
    });

    it('バストするシードがあり、そのとき手番が移る', () => {
        const seed = bustSeed();
        const game = makeGame(2, seed);
        game.applyCommand(0, { type: 'roll' });
        expect(game.turn).toBe(1);
    });
});

describe('記録からの再現', () => {
    ['intro', 'classic', 'big'].forEach(variant => {
        it(`CPU が最後まで打った記録から、同じゲームを作り直せる（${variant}）`, () => {
            const game = new Game(players(3, true), { seed: 21, variant });
            let steps = 0;
            while (!game.isOver() && steps++ < 20000) runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
            expect(game.isOver()).toBe(true);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const again = Game.replay(saved.players, saved.options, saved.commands);
            expect(snapshot(again)).toBe(snapshot(game));
            expect(again.winners).toEqual(game.winners);
        });
    });

    it('途中までの記録からも再現でき、続きを同じように打てる', () => {
        const game = new Game(players(2, true), { seed: 5 });
        for (let i = 0; i < 15; i++) runCpuStep(game, cpuActors(game)[0], PROFILES.random);
        const again = Game.replay(game.persist().players, game.persist().options, game.persist().commands);
        expect(snapshot(again)).toBe(snapshot(game));
        runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
        runCpuStep(again, cpuActors(again)[0], PROFILES.normal);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('通らない操作が混じった記録は、再現できず例外になる', () => {
        expect(() => Game.replay(players(2), { seed: 1 }, [{ playerId: 0, command: { type: 'hold' } }])).toThrow();
    });

    it('どの席のゲームも、何度やっても最後に勝者が1人決まる', () => {
        for (let seed = 1; seed <= 30; seed++) {
            const game = new Game(players(2 + (seed % 3), true), { seed, variant: ['intro', 'classic', 'big'][seed % 3] });
            let steps = 0;
            while (!game.isOver() && steps++ < 20000) runCpuStep(game, cpuActors(game)[0], PROFILES.easy);
            expect(game.isOver()).toBe(true);
            expect(game.winners).toHaveLength(1);
            expect(game.players[game.winners[0]].score).toBeGreaterThanOrEqual(game.target);
        }
    });
});
