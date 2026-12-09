import { describe, it, expect } from 'vitest';
import Game, { DECK, MAX_ROUNDS, strengthOf } from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { makeGame, setup, play, snapshot, players } from './helpers.js';

const playOut = (game, profile = PROFILES.normal, limit = 5000) => {
    for (let i = 0; i < limit && !game.isOver(); i++) runCpuStep(game, cpuActors(game)[0] ?? game.actors()[0], profile);
    return game;
};

describe('配り方と強さ', () => {
    it('52枚を26枚ずつ配り、重なりがない（ジョーカーなし）', () => {
        const game = makeGame(3);
        expect(game.players.map(p => p.hand.length)).toEqual([26, 26]);
        const all = game.players.flatMap(p => p.hand);
        expect(new Set(all).size).toBe(52);
        expect([...all].sort()).toEqual([...DECK].sort());
        expect(all).not.toContain('JK');
    });

    it('強さは 2 が最弱、A が最強（スートは関係ない）', () => {
        expect(strengthOf('2S')).toBeLessThan(strengthOf('3S'));
        expect(strengthOf('KH')).toBeLessThan(strengthOf('AC'));
        expect(strengthOf('TD')).toBeLessThan(strengthOf('JD'));
        expect(strengthOf('7S')).toBe(strengthOf('7H'));
    });

    it('同じシードなら同じ配り、違うシードなら違う配り', () => {
        expect(makeGame(5).players[0].hand).toEqual(makeGame(5).players[0].hand);
        expect(makeGame(5).players[0].hand).not.toEqual(makeGame(6).players[0].hand);
    });

    it('人数は2人', () => {
        expect(() => new Game([{ name: 'A' }], {})).toThrow();
        expect(() => new Game([{ name: 'A' }, { name: 'B' }, { name: 'C' }], {})).toThrow();
    });
});

describe('めくる', () => {
    it('強いほうが両方の札を取り、山の下に積む', () => {
        const game = makeGame();
        setup(game, { hands: [['KH', '2S', '3S'], ['7D', '4S', '5S']] });
        expect(play(game)).toBe(true);
        expect(game.players[0].hand.length).toBe(4);
        expect(game.players[1].hand.length).toBe(2);
        expect(game.players[0].hand.slice(0, 2)).toEqual(['2S', '3S']);
        expect(game.players[0].hand.slice(2).sort()).toEqual(['7D', 'KH']);
        expect(game.last).toMatchObject({ cards: ['KH', '7D'], outcome: 0, gained: 2 });
        expect(game.rounds).toBe(1);
    });

    it('2人がそろうまで開かない。先に出した人は、出し直せない', () => {
        const game = makeGame();
        setup(game, { hands: [['KH', '2S'], ['7D', '4S']] });
        expect(game.applyCommand(0, { type: 'play', index: 0 })).toBe(true);
        expect(game.rounds).toBe(0);
        expect(game.actors()).toEqual([1]);
        expect(game.applyCommand(0, { type: 'play', index: 0 })).toBe(false);
        expect(game.lastError).toMatch(/もう出して/);
        expect(game.applyCommand(1, { type: 'play', index: 0 })).toBe(true);
        expect(game.rounds).toBe(1);
        expect(game.chosen).toEqual([null, null]);
    });

    it('スートは関係なく、数字だけで決まる', () => {
        const game = makeGame();
        setup(game, { hands: [['3H', 'AS'], ['3S', 'AH']] });
        play(game);
        expect(game.last.outcome).toBe(-1);
    });

    it('取った札の順は、シードから決まる', () => {
        const a = makeGame(9);
        const b = makeGame(9);
        for (const game of [a, b]) {
            setup(game, { hands: [['AH', '2S', '3S'], ['7D', '4S', '5S']] });
            play(game);
        }
        expect(a.players[0].hand).toEqual(b.players[0].hand);
    });
});

describe('戦争', () => {
    it('同じ強さなら、伏せ札3枚ずつと表の1枚で決め、場の札をすべて取る', () => {
        const game = makeGame();
        setup(game, { hands: [['9H', '2S', '3S', '4S', 'QD', 'AS'], ['9S', '5S', '6S', '7S', '4C', 'KS']] });
        play(game);
        expect(game.last).toMatchObject({ outcome: -1, down: [3, 3] });
        expect(game.pot.up).toEqual([['9H', '9S']]);
        expect(game.pot.down.map(l => l.length)).toEqual([3, 3]);
        expect(game.players.map(p => p.hand)).toEqual([['QD', 'AS'], ['4C', 'KS']]);
        expect(game.phase).toBe('play');
        play(game);
        // Q が 4 に勝ち、場の 2 + 6 + 2 = 10 枚を取る
        expect(game.last).toMatchObject({ outcome: 0, gained: 10, war: true });
        expect(game.players[0].hand.length).toBe(11);
        expect(game.players[1].hand).toEqual(['KS']);
        expect(game.pot).toEqual({ up: [], down: [[], []] });
    });

    it('また同じ強さなら、戦争が続く', () => {
        const game = makeGame();
        setup(game, { hands: [['9H', '2S', '3S', '4S', '8D', '5H', '6H', '7H', 'AD', 'KH'], ['9S', '2D', '3D', '4D', '8C', '5D', '6D', '7D', '2C', '3C']] });
        play(game);
        play(game);
        expect(game.last.outcome).toBe(-1);
        expect(game.pot.up.length).toBe(2);
        play(game);
        expect(game.last).toMatchObject({ outcome: 0, gained: 2 + 2 + 2 + 12 });
        expect(game.players[1].hand).toEqual(['3C']);
        expect(game.players[0].hand.length).toBe(1 + 18);
    });

    it('札が足りない人は、最後の1枚を表にして、残りを伏せる', () => {
        const game = makeGame();
        setup(game, { hands: [['9H', '2S', '4S'], ['9S', '5S', '6S', '7S', 'KS', '3C']] });
        play(game);
        expect(game.last.down).toEqual([1, 3]);
        expect(game.players[0].hand).toEqual(['4S']);
        play(game);
        expect(game.last.outcome).toBe(1);
        expect(game.players[0].hand).toEqual([]);
        expect(game.winners).toEqual([1]);
    });

    it('戦争で出す札がなくなった人は負け（場の札は残った人のもの）', () => {
        const game = makeGame();
        setup(game, { hands: [['9H'], ['9S', '2S', '3S', '4S', '5S']] });
        play(game);
        expect(game.isOver()).toBe(true);
        expect(game.reason).toBe('out');
        expect(game.winners).toEqual([1]);
        expect(game.players[1].hand.length).toBe(6);
    });

    it('同時に出す札がなくなったら引き分け', () => {
        const game = makeGame();
        setup(game, { hands: [['9H'], ['9S']] });
        play(game);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0, 1]);
    });
});

describe('終わり', () => {
    it('手札がなくなった人の負け', () => {
        const game = makeGame();
        setup(game, { hands: [['AH'], ['2S']] });
        play(game);
        expect(game.isOver()).toBe(true);
        expect(game.reason).toBe('out');
        expect(game.winners).toEqual([0]);
        expect(game.applyCommand(0, { type: 'play', index: 0 })).toBe(false);
    });

    it('回数の上限に達したら、札の多いほうの勝ち', () => {
        const game = makeGame();
        setup(game, { hands: [['AH', 'AS', '2S', '3S', '3H', '4H'], ['KH', 'KS', '5S', '6S', '6H', '7H']] });
        game.rounds = MAX_ROUNDS - 1;
        play(game);
        expect(game.isOver()).toBe(true);
        expect(game.reason).toBe('limit');
        expect(game.winners).toEqual([0]);
    });

    it('上限で同じ枚数なら引き分け', () => {
        const game = makeGame();
        setup(game, { hands: [['AH', '2S', '3S'], ['KH', '4S', '5S', '6S', '7S']] });
        game.rounds = MAX_ROUNDS - 1;
        play(game);
        expect(game.players.map(p => p.hand.length)).toEqual([4, 4]);
        expect(game.isOver()).toBe(true);
        expect(game.reason).toBe('limit');
        expect(game.winners).toEqual([0, 1]);
    });

    it('上限に達しても、戦争の途中なら続く', () => {
        const game = makeGame();
        setup(game, { hands: [['9H', '2S', '3S', '4S', 'AD', 'KH'], ['9S', '2D', '3D', '4D', '5C', '6C']] });
        game.rounds = MAX_ROUNDS - 1;
        play(game);
        expect(game.isOver()).toBe(false);
        play(game);
        expect(game.isOver()).toBe(true);
        expect(game.rounds).toBe(MAX_ROUNDS + 1);
    });

    it('どの強さの CPU 同士でも、必ず終わる', () => {
        for (const mode of ['basic', 'strategy']) {
            for (let seed = 1; seed <= 6; seed++) {
                const game = playOut(new Game(players(true), { seed, mode }), seed % 2 ? PROFILES.normal : PROFILES.strong);
                expect(game.isOver(), `${mode} ${seed}`).toBe(true);
                expect(game.rounds).toBeLessThanOrEqual(MAX_ROUNDS + 40);
                // 札は増えも減りもしない
                expect(game.players.reduce((s, p) => s + p.hand.length, 0)).toBe(52);
            }
        }
    });
});

describe('戦略モード', () => {
    it('上から3枚の中から選べ、選ばなかった札は上に残る', () => {
        const game = makeGame(1, 'strategy');
        setup(game, { hands: [['2S', 'KH', '5C', '8D'], ['7D', '4S', '5S', '6S']] });
        expect(game.applyCommand(0, { type: 'play', index: 1 })).toBe(true);
        expect(game.applyCommand(1, { type: 'play', index: 0 })).toBe(true);
        expect(game.players[0].hand.slice(0, 3)).toEqual(['2S', '5C', '8D']);
        expect(game.last.cards).toEqual(['KH', '7D']);
    });

    it('4枚目以降は選べない。基本モードは一番上だけ', () => {
        const strategy = makeGame(1, 'strategy');
        setup(strategy, { hands: [['2S', '3S', '4S', '5S'], ['2D', '3D', '4D', '5D']] });
        expect(strategy.applyCommand(0, { type: 'play', index: 3 })).toBe(false);
        expect(strategy.applyCommand(0, { type: 'play', index: -1 })).toBe(false);
        expect(strategy.applyCommand(0, { type: 'play', index: 1.5 })).toBe(false);
        const basic = makeGame(1, 'basic');
        setup(basic, { hands: [['2S', '3S', '4S'], ['2D', '3D', '4D']] });
        expect(basic.applyCommand(0, { type: 'play', index: 1 })).toBe(false);
        expect(basic.applyCommand(0, { type: 'play', index: 0 })).toBe(true);
    });

    it('手札が少ないときは、ある札の中から選ぶ', () => {
        const game = makeGame(1, 'strategy');
        setup(game, { hands: [['2S', '3S'], ['2D', '3D', '4D']] });
        expect(game.applyCommand(0, { type: 'play', index: 2 })).toBe(false);
        expect(game.applyCommand(0, { type: 'play', index: 1 })).toBe(true);
    });
});

describe('断る操作は状態を変えない', () => {
    it('知らない操作・席・形を断る', () => {
        const game = makeGame();
        const before = snapshot(game);
        [[0, { type: 'draw' }], [2, { type: 'play', index: 0 }], [0, null], [0, 'play'], [0, { type: 'play', index: 'x' }], [1, { type: 'play' }]].forEach(([seat, command]) => {
            expect(game.applyCommand(seat, command), JSON.stringify(command)).toBe(false);
            expect(game.lastError).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });
});

describe('記録からの再現', () => {
    it.each([['basic', 1], ['strategy', 2], ['strategy', 3]])('記録から同じゲームになる（%s・シード %i）', (mode, seed) => {
        const game = playOut(new Game(players(true), { seed, mode }), PROFILES.strong);
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('途中までの記録も再現できる', () => {
        const game = makeGame(4, 'strategy');
        for (let i = 0; i < 30; i++) runCpuStep(game, game.actors()[0], PROFILES.normal);
        const again = Game.replay(game.persist().players, game.persist().options, game.persist().commands);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('再現できない記録は、理由つきで失敗する', () => {
        const game = makeGame(4);
        expect(() => Game.replay(game.persist().players, game.persist().options, [{ playerId: 0, command: { type: 'play', index: 5 } }])).toThrow(/再現できませんでした/);
    });
});
