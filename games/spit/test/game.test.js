import { describe, it, expect } from 'vitest';
import Game, { adjacent, DECK, COLUMNS, COMMAND_FIELDS } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { players, makeGame, setup, play, pass, endTurn, snapshot } from './helpers.js';

describe('配る', () => {
    it('26枚ずつ。列は左から1〜5枚、山札は残りで、場の山に1枚ずつ置く', () => {
        const game = makeGame(1);
        game.players.forEach(p => {
            expect(p.cols.map(c => c.length)).toEqual([1, 2, 3, 4, 5]);
            expect(p.draw.length).toBe(10);
        });
        expect(game.centers.map(c => c.length)).toEqual([1, 1]);
        const all = [...game.players.flatMap(p => [...p.cols.flat(), ...p.draw]), ...game.centers.flat()];
        expect([...all].sort()).toEqual([...DECK].sort());
    });

    it('人数は2人。同じシードなら同じ配り方になる', () => {
        expect(() => new Game([{ name: 'a' }], { seed: 1 })).toThrow();
        expect(() => new Game([{ name: 'a' }, { name: 'b' }, { name: 'c' }], { seed: 1 })).toThrow();
        expect(snapshot(makeGame(7))).toBe(snapshot(makeGame(7)));
        expect(snapshot(makeGame(7))).not.toBe(snapshot(makeGame(8)));
    });
});

describe('数字が1つ違い', () => {
    it('A と K、10 と J はつながる。同じ数字・2つ違いは出せない', () => {
        expect(adjacent('AS', 'KD')).toBe(true);
        expect(adjacent('KS', 'AD')).toBe(true);
        expect(adjacent('TH', 'JC')).toBe(true);
        expect(adjacent('7H', '7S')).toBe(false);
        expect(adjacent('5H', '7S')).toBe(false);
        expect(adjacent('AS', 'QS')).toBe(false);
    });
});

describe('出す', () => {
    const base = () => {
        const game = makeGame(1);
        setup(game, { cols: [[['2C', '5H'], ['9S'], ['KD'], [], []], [['3D'], ['8S'], [], [], []]], piles: [['6C'], ['QH']], turn: 0 });
        return game;
    };

    it('場の山と数字が1つ違う、列の一番上の札を出せる。列の次の札が表になり、手番が移る（ほかに出せる札がないとき）', () => {
        const game = base();
        game.centers[1] = ['9H'];
        // 5H を 6C に出す → 次の列の 2C は 6 と合わない。ほかに 9S・KD も出せない → 自動で番が移る
        expect(play(game, 0, 0)).toBe(true);
        expect(game.pileTop(0)).toBe('5H');
        expect(game.players[0].cols[0]).toEqual(['2C']);
        expect(game.turn).toBe(1);
    });

    it('出せる札が残っていれば、続けて出せる。止めるときは「番を終える」', () => {
        const game = base();
        // KD は QH に出せる。5H も 6C に出せる
        expect(play(game, 2, 1)).toBe(true);
        expect(game.turn).toBe(0);
        expect(game.played).toBe(1);
        expect(endTurn(game)).toBe(true);
        expect(game.turn).toBe(1);
        expect(game.played).toBe(0);
    });

    it('続けて出して、出せる札がなくなると自動で番が移る', () => {
        const game = base();
        play(game, 2, 1);        // KD を QH へ。山の上は K
        expect(game.turn).toBe(0);
        play(game, 0, 0);        // 5H を 6C へ
        expect(game.turn).toBe(1);
    });

    it('出せない札・空の列・範囲外・番でない人は断り、状態を変えない', () => {
        const game = base();
        const before = snapshot(game);
        [[0, { type: 'play', col: 1, pile: 0 }], [0, { type: 'play', col: 3, pile: 0 }], [0, { type: 'play', col: 9, pile: 0 }],
            [0, { type: 'play', col: 0, pile: 2 }], [0, { type: 'play', col: '0', pile: 0 }], [1, { type: 'play', col: 0, pile: 0 }],
            [0, { type: 'nop' }], [0, null], [7, { type: 'pass' }]].forEach(([seat, command]) => {
            expect(game.applyCommand(seat, command), JSON.stringify(command)).toBe(false);
        });
        expect(snapshot(game)).toBe(before);
    });

    it('番を終えるのは、1枚以上出したあとだけ', () => {
        const game = base();
        expect(endTurn(game)).toBe(false);
        expect(game.lastError).toBeTruthy();
    });
});

describe('パスと行き詰まり', () => {
    const stuck = (extra = {}) => {
        const game = makeGame(1);
        setup(game, { cols: [[['9S'], ['9H'], [], [], []], [['9C'], ['9D'], [], [], []]], piles: [['3C'], ['3D']], draws: [['5H', '7S'], ['2D', '4C']], turn: 0, ...extra });
        return game;
    };

    it('出せる札があるときはパスできない。ないときはパスできて、番が移る', () => {
        const game = makeGame(1);
        setup(game, { cols: [[['4S'], [], [], [], []], [['9C'], [], [], [], []]], piles: [['3C'], ['9D']], turn: 0 });
        expect(pass(game)).toBe(false);
        play(game, 0, 0);
        const g2 = stuck();
        expect(pass(g2)).toBe(true);
        expect(g2.turn).toBe(1);
        expect(g2.passes).toBe(1);
    });

    it('1枚出したあとは、パスではなく「番を終える」を使う', () => {
        const game = makeGame(1);
        setup(game, { cols: [[['4S'], ['2H'], [], [], []], [['9C'], [], [], [], []]], piles: [['3C'], ['9D']], turn: 0, played: 1 });
        expect(pass(game)).toBe(false);
    });

    it('2人が続けてパスしたら、それぞれの山札の一番上が、自分の席の山に重なる', () => {
        const game = stuck();
        pass(game);
        pass(game);
        expect(game.flips).toBe(1);
        expect(game.centers.map(c => c.at(-1))).toEqual(['7S', '4C']);
        expect(game.players.map(p => p.draw.length)).toEqual([1, 1]);
        expect(game.passes).toBe(0);
        expect(game.turn).toBe(0);
    });

    it('出した番があれば、パスの回数は数え直す', () => {
        const game = makeGame(1);
        setup(game, { cols: [[['9S'], [], [], [], []], [['4C'], ['9D'], [], [], []]], piles: [['3C'], ['KD']], draws: [['5H'], ['2D']], turn: 0 });
        pass(game);
        expect(game.passes).toBe(1);
        play(game, 0, 0);  // 席1が 4C を 3C に出す
        expect(game.passes).toBe(0);
    });

    it('山札がなくなった側は、めくらない。両方なくなったら、残りの札で決まる', () => {
        const game = stuck({ draws: [[], ['2D']] });
        pass(game);
        pass(game);
        expect(game.centers.map(c => c.length)).toEqual([1, 2]);
        expect(game.players[0].draw.length).toBe(0);
        pass(game);
        pass(game);
        // どちらの山札もなくなって行き詰まり：残りは席0が2枚、席1が2枚で引き分け
        expect(game.isOver()).toBe(true);
        expect(game.reason).toBe('count');
        expect(game.winners).toEqual([0, 1]);
    });

    it('残りの札が少ない人が勝つ', () => {
        const game = makeGame(1);
        setup(game, { cols: [[['9S'], [], [], [], []], [['9C'], ['9D'], [], [], []]], piles: [['3C'], ['3D']], draws: [[], []], turn: 0 });
        pass(game);
        pass(game);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
    });
});

describe('勝ち', () => {
    it('列の札を先に全部出し切った人の勝ち', () => {
        const game = makeGame(1);
        setup(game, { cols: [[['4S'], [], [], [], []], [['9C'], ['9D'], [], [], []]], piles: [['3C'], ['KD']], turn: 0 });
        expect(play(game, 0, 0)).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.reason).toBe('empty');
        expect(game.actors()).toEqual([]);
        expect(game.applyCommand(1, { type: 'pass' })).toBe(false);
    });

    it('山札の札は、列が空かどうかに関係しない', () => {
        const game = makeGame(1);
        setup(game, { cols: [[['4S'], [], [], [], []], [['9C'], [], [], [], []]], piles: [['3C'], ['KD']], draws: [['2D', '3D'], []], turn: 0 });
        play(game, 0, 0);
        expect(game.winners).toEqual([0]);
    });
});

describe('ビュー', () => {
    it('列の一番上と枚数だけが入り、列の下の札・山札の中身・シードは入らない', () => {
        const game = makeGame(3);
        const text = JSON.stringify(createGameView(game, 0));
        const open = new Set([...game.players.flatMap(p => p.cols.map(c => c.at(-1))), ...game.centers.flat()]);
        const hidden = [...game.players.flatMap(p => [...p.cols.flatMap(c => c.slice(0, -1)), ...p.draw])].filter(c => !open.has(c));
        expect(hidden.length).toBeGreaterThan(30);
        hidden.forEach(card => expect(text.includes(`"${card}"`)).toBe(false));
        expect(text).not.toContain('seed');
        const view = createGameView(game, 1);
        expect(view.you).toBe(1);
        expect(view.players[1].cols.map(c => c.count)).toEqual([1, 2, 3, 4, 5]);
        expect(view.players[0].drawCount).toBe(10);
    });

    it('出せる手は、自分の番にだけ入る。観戦者には入らない', () => {
        const game = makeGame(3);
        const other = 1 - game.turn;
        expect(createGameView(game, other).playable).toEqual([]);
        expect(createGameView(game, game.turn).playable).toEqual(game.playable(game.turn));
        expect(createGameView(game, null).playable).toEqual([]);
        expect(createGameView(game, null).you).toBe(null);
    });
});

describe('記録からの再現', () => {
    const playOut = (seed) => {
        const game = new Game(players(true), { seed });
        for (let i = 0; i < 3000 && !game.isOver(); i++) runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
        return game;
    };

    it('操作の記録から、同じ最終状態になる', () => {
        for (const seed of [1, 2, 3, 11]) {
            const game = playOut(seed);
            expect(game.isOver()).toBe(true);
            const copy = Game.replay(game.persist().players, game.persist().options, game.persist().commands);
            expect(snapshot(copy)).toBe(snapshot(game));
        }
    });

    it('途中までの記録からも再現でき、続きも同じになる', () => {
        const game = new Game(players(true), { seed: 5 });
        for (let i = 0; i < 12; i++) runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const copy = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(copy)).toBe(snapshot(game));
        for (let i = 0; i < 2000 && !game.isOver(); i++) {
            runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
            runCpuStep(copy, cpuActors(copy)[0], PROFILES.normal);
        }
        expect(snapshot(copy)).toBe(snapshot(game));
    });

    it('通らない操作を含む記録は、再現で例外にする', () => {
        const game = makeGame(1);
        const bad = [{ playerId: game.turn, command: { type: 'endTurn' } }];
        expect(() => Game.replay(players(), { seed: 1 }, bad)).toThrow();
    });

    it('記録する項目は決まったものだけ', () => {
        expect(COMMAND_FIELDS).toEqual({ play: ['col', 'pile'], pass: [], endTurn: [] });
        expect(COLUMNS).toBe(5);
    });

    it('どの強さの CPU 同士でも、いつも最後まで進む', () => {
        ['easy', 'normal', 'strong', 'random'].forEach(level => {
            // つよいは1手が重いので、打ってみる回数を減らす
            const profile = level === 'strong' ? { ...PROFILES.strong, rollouts: 100 } : PROFILES[level];
            for (let seed = 1; seed <= 30; seed++) {
                const game = new Game(players(true), { seed });
                let steps = 0;
                while (!game.isOver() && steps < 5000) {
                    expect(runCpuStep(game, cpuActors(game)[0], profile), game.lastError).toBe(true);
                    steps++;
                }
                expect(game.isOver(), `${level} ${seed}`).toBe(true);
                expect(game.winners.length).toBeGreaterThan(0);
            }
        });
    });
});
