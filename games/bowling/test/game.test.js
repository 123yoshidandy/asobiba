import { describe, it, expect } from 'vitest';
import Game, { eventText, noiseFor, COMMAND_FIELDS } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { progress } from '../public/js/scoring.js';
import { ALL_STANDING, countOf } from '../public/js/physics.js';
import { createRandom } from '../public/js/random.js';

const names = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i}` }));
const throwCmd = { type: 'throw', x: 0.2, angle: -0.0068, power: 0.62, hook: 0 };

// でたらめな投げ方で、最後まで進める（乱数は固定）
function playRandom(game, seed = 1, limit = 400) {
    const random = createRandom(seed);
    for (let i = 0; i < limit && !game.isOver(); i++) {
        const ok = game.applyCommand(game.current, {
            type: 'throw', x: (random() * 2 - 1) * 0.45, angle: (random() * 2 - 1) * 0.05, power: random(), hook: random() * 2 - 1
        });
        expect(ok, game.lastError).toBe(true);
    }
    return game;
}

describe('進行', () => {
    it('1〜4人で始められ、それ以外は断る', () => {
        for (const n of [1, 2, 3, 4]) expect(() => new Game(names(n))).not.toThrow();
        expect(() => new Game([])).toThrow();
        expect(() => new Game(names(5))).toThrow();
    });

    it('はじめは先頭の人が 1 フレーム目の 1 投目で、ピンは 10 本', () => {
        const g = new Game(names(3), { seed: 1 });
        expect(g.current).toBe(0);
        expect(g.standing).toBe(ALL_STANDING);
        expect(g.progressOf(0)).toMatchObject({ frame: 0, roll: 0 });
        expect(g.legalActions()).toEqual([{ type: 'throw' }]);
    });

    it('投げると、倒れた本数が記録され、立っているピンが減る。2 投目で同じフレームの残りを狙う', () => {
        const g = new Game(names(2), { seed: 5 });
        expect(g.applyCommand(0, throwCmd)).toBe(true);
        const e = g.events.find(x => x.type === 'throw');
        expect(e).toMatchObject({ seat: 0, frame: 0, roll: 0, count: g.rolls[0][0] });
        if (e.strike) {
            expect(g.current).toBe(1);
        } else {
            expect(g.current).toBe(0);
            expect(countOf(g.standing)).toBe(10 - e.count);
            expect(g.standing).toBe(ALL_STANDING & ~e.down);
        }
    });

    it('1 フレームずつ交代する：自分のフレームが終わったら次の人。最後の人のあとは先頭に戻る', () => {
        const g = new Game(names(3), { seed: 8 });
        const order = [];
        for (let i = 0; i < 60 && order.length < 9; i++) {
            const seat = g.current;
            const frame = g.progressOf(seat).frame;
            g.applyCommand(seat, throwCmd);
            if (g.progressOf(seat).frame !== frame || g.current !== seat) order.push(seat);
        }
        expect(order.slice(0, 6)).toEqual([0, 1, 2, 0, 1, 2]);
    });

    it('ピンを倒しきったら（ストライク・スペア）、次はピンを立て直す', () => {
        const g = new Game(names(1), { seed: 1 });
        playRandom(g, 3, 6);
        const spareGame = new Game(names(1), { seed: 1 });
        for (let i = 0; i < 40 && !spareGame.isOver(); i++) {
            spareGame.applyCommand(0, throwCmd);
            const p = spareGame.progressOf(0);
            if (!spareGame.isOver() && p.fresh) expect(spareGame.standing).toBe(ALL_STANDING);
            if (!spareGame.isOver() && !p.fresh) expect(countOf(spareGame.standing)).toBe(p.remaining);
        }
    });

    it('全員が 10 フレーム投げ終えたらゲームが終わり、合計が最も高い席が勝つ（同点は全員が勝者）', () => {
        const g = playRandom(new Game(names(3), { seed: 12 }), 4);
        expect(g.isOver()).toBe(true);
        expect(g.current).toBe(null);
        expect(g.phase).toBe('end');
        const { totals, winners } = g.state.result;
        expect(totals.length).toBe(3);
        expect(winners).toEqual(totals.flatMap((t, s) => (t === Math.max(...totals) ? [s] : [])));
        g.rolls.forEach((rolls) => {
            expect(progress(rolls).done).toBe(true);
            expect(rolls.length).toBeGreaterThanOrEqual(10);
            expect(rolls.length).toBeLessThanOrEqual(21);
            rolls.forEach(r => expect(r >= 0 && r <= 10).toBe(true));
        });
        expect(g.events.at(-1)).toMatchObject({ type: 'end', winners });
        expect(g.applyCommand(0, throwCmd)).toBe(false);
        expect(g.lastError).toBe('ゲームは終わっています');
    });

    it('1 人でも最後まで遊べる', () => {
        const g = playRandom(new Game(names(1), { seed: 2 }), 9);
        expect(g.isOver()).toBe(true);
        expect(g.winners).toEqual([0]);
    });

    it('10 フレーム目は、ストライクかスペアのとき 3 投まで（投げ足すかは、倒れ方で決まる）', () => {
        // 9 フレーム目までを全部ガターにして、10 フレーム目だけを投げる
        const g = new Game(names(1), { seed: 4 });
        g.rolls[0] = Array(18).fill(0);
        for (let k = 0; k < 30; k++) {
            const before = g.rolls[0].length;
            if (g.isOver()) break;
            g.applyCommand(0, throwCmd);
            expect(g.rolls[0].length).toBe(before + 1);
        }
        expect(g.isOver()).toBe(true);
        const tenth = g.rolls[0].slice(18);
        expect(tenth.length === 3 ? tenth[0] === 10 || tenth[0] + tenth[1] === 10 : tenth[0] !== 10 && tenth[0] + tenth[1] < 10).toBe(true);
    });
});

describe('操作の受け付け', () => {
    it('自分の番でない・席が違う・操作が違う・投げ方が数でないときは、断って状態を変えない', () => {
        const g = new Game(names(2), { seed: 3 });
        const before = JSON.stringify(g.persist());
        expect(g.applyCommand(1, throwCmd)).toBe(false);
        expect(g.lastError).toBe('あなたの番ではありません');
        expect(g.applyCommand(5, throwCmd)).toBe(false);
        expect(g.applyCommand(-1, throwCmd)).toBe(false);
        expect(g.applyCommand(0, { type: 'roll' })).toBe(false);
        expect(g.applyCommand(0, null)).toBe(false);
        expect(g.applyCommand(0, { type: 'throw', x: 'ひだり' })).toBe(false);
        expect(g.applyCommand(0, { type: 'throw', angle: Infinity })).toBe(false);
        expect(JSON.stringify(g.persist())).toBe(before);
        expect(g.events.length).toBe(0);
    });

    it('範囲を超えた投げ方は、範囲に収めて記録する（記録は整えた値）', () => {
        const g = new Game(names(1), { seed: 3 });
        expect(g.applyCommand(0, { type: 'throw', x: 9, angle: -9, power: 4, hook: 2 })).toBe(true);
        expect(g.commands[0].command).toEqual({ type: 'throw', x: 0.45, angle: -0.07, power: 1, hook: 1 });
        expect(Object.keys(g.commands[0].command).sort()).toEqual(['type', ...COMMAND_FIELDS.throw].sort());
    });

    it('投げ方を省いても投げられる（足りない項目は既定の値）', () => {
        const g = new Game(names(1), { seed: 3 });
        expect(g.applyCommand(0, { type: 'throw' })).toBe(true);
    });

    it('投球ごとの乱数の元は、シードと何投目かで決まる（違えば別の値）', () => {
        expect(noiseFor(1, 0)).toBe(noiseFor(1, 0));
        expect(noiseFor(1, 0)).not.toBe(noiseFor(1, 1));
        expect(noiseFor(1, 0)).not.toBe(noiseFor(2, 0));
    });
});

describe('記録からの再現', () => {
    it('記録（操作の並び）から、同じ得点・同じ局面を作り直せる', () => {
        const g = playRandom(new Game(names(3), { seed: 77 }), 5, 25);
        const saved = JSON.parse(JSON.stringify(g.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(again.rolls).toEqual(g.rolls);
        expect(again.standing).toBe(g.standing);
        expect(again.current).toBe(g.current);
        expect(again.events.map(e => [e.type, e.count, e.down])).toEqual(g.events.map(e => [e.type, e.count, e.down]));
        expect(again.persist()).toEqual(g.persist());
    });

    it('最後まで遊んだゲームも、記録から同じ結果になる', () => {
        const g = playRandom(new Game(names(2), { seed: 31 }), 8);
        const again = Game.replay(g.players, g.options, g.commands);
        expect(again.isOver()).toBe(true);
        expect(again.state.result).toEqual(g.state.result);
    });

    it('記録の中に、できない操作があれば、再現は失敗する', () => {
        const g = new Game(names(2), { seed: 1 });
        expect(() => Game.replay(g.players, g.options, [{ playerId: 1, command: throwCmd }])).toThrow();
    });

    it('同じシード・同じ投げ方なら、毎回同じ展開になり、シードが違えば倒れ方が変わりうる', () => {
        const run = (seed) => {
            const g = new Game(names(1), { seed });
            for (let i = 0; i < 12; i++) g.applyCommand(0, throwCmd);
            return g.rolls[0].join(',');
        };
        expect(run(5)).toBe(run(5));
        const variety = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(run));
        expect(variety.size).toBeGreaterThan(1);
    });
});

describe('ビューと履歴の文', () => {
    it('ビューには得点表（フレームごと）と、今の局面が入る。シードと記録は入らない', () => {
        const g = new Game(names(2), { seed: 6 });
        g.applyCommand(0, throwCmd);
        const v = createGameView(g, 1);
        expect(v.seat).toBe(1);
        expect(v.players.length).toBe(2);
        expect(v.players[0].frames.length).toBe(10);
        expect(v.players[0].frames[0].rolls[0]).toBe(g.rolls[0][0]);
        expect(v.standing).toBe(g.standing);
        expect(JSON.stringify(v)).not.toMatch(/seed|commands/);
        // 途中から見る人には、その後の出来事だけ
        expect(createGameView(g, 1, { since: g.eventSeq }).events).toEqual([]);
    });

    it('履歴の文：ストライク・スペア・ガター・本数', () => {
        const nameOf = (s) => `P${s}`;
        expect(eventText({ type: 'throw', seat: 0, frame: 0, roll: 0, strike: true, count: 10 }, nameOf)).toBe('P0　1フレーム1投目　ストライク');
        expect(eventText({ type: 'throw', seat: 1, frame: 2, roll: 1, spare: true, count: 3 }, nameOf)).toBe('P1　3フレーム2投目　スペア（3本）');
        expect(eventText({ type: 'throw', seat: 1, frame: 2, roll: 0, gutter: true, count: 0 }, nameOf)).toBe('P1　3フレーム1投目　ガター');
        expect(eventText({ type: 'throw', seat: 1, frame: 2, roll: 0, count: 7 }, nameOf)).toBe('P1　3フレーム1投目　7本');
        expect(eventText({ type: 'end', totals: [100, 90], winners: [0] }, nameOf)).toBe('P0の勝ち');
        expect(eventText({ type: 'end', totals: [100, 100], winners: [0, 1] }, nameOf)).toBe('引き分け（P0・P1）');
    });
});
