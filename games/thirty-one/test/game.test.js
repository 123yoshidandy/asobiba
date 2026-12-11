import { describe, it, expect } from 'vitest';
import Game, { DECK, LIVES, cardValue, handScore, sortHand } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { makeGame, players, setup, cmd, snapshot } from './helpers.js';

describe('札と点', () => {
    it('32枚（7〜A の4マーク）で、重ならない', () => {
        expect(DECK.length).toBe(32);
        expect(new Set(DECK).size).toBe(32);
    });

    it('札の点：A は11、10・J・Q・K は10、7〜9 はその数', () => {
        expect(cardValue('AS')).toBe(11);
        ['TS', 'JS', 'QS', 'KS'].forEach(c => expect(cardValue(c)).toBe(10));
        expect(cardValue('7H')).toBe(7);
        expect(cardValue('9C')).toBe(9);
    });

    it('手札の点は、同じマークの合計の最大', () => {
        expect(handScore(['AS', 'KS', 'QS'])).toBe(31);
        expect(handScore(['AS', 'KS', 'QH'])).toBe(21);
        expect(handScore(['7S', '8H', '9D'])).toBe(9);
        expect(handScore(['AS', 'AH', '7S'])).toBe(18);
        expect(handScore(['7D', '8D', 'KC'])).toBe(15);
    });

    it('同じ数字の3枚は 30.5 点（31点にはならない）', () => {
        expect(handScore(['7S', '7H', '7D'])).toBe(30.5);
        expect(handScore(['AS', 'AH', 'AD'])).toBe(30.5);
        expect(handScore(['KS', 'KH', 'QD'])).toBe(10);
    });
});

describe('配り方', () => {
    it('各自3枚と場の3枚が配られ、札は重ならない。ライフは3つ', () => {
        const game = makeGame(4, 4);
        const all = [...game.players.flatMap(p => p.hand), ...game.table];
        expect(all.length).toBe(15);
        expect(new Set(all).size).toBe(15);
        game.players.forEach(p => {
            expect(p.hand.length).toBe(3);
            expect(p.lives).toBe(LIVES);
        });
        expect(game.table.length).toBe(3);
    });

    it('同じシードなら同じ配り方、人数は2〜4人', () => {
        expect(snapshot(makeGame(7))).toBe(snapshot(makeGame(7)));
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(5))).toThrow();
    });
});

describe('操作', () => {
    it('交換：手札の1枚と場の1枚が入れ替わり、取った札はわかっている札になる', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7S', '8H', '9D'], ['KS', 'QH', 'JD'], ['7C', '8C', '9C']], table: ['AS', 'KC', '7D'] });
        expect(cmd(game, { type: 'swap', hand: '9D', table: 'AS' })).toBe(true);
        expect(game.players[0].hand).toContain('AS');
        expect(game.players[0].hand).not.toContain('9D');
        expect(game.table).toContain('9D');
        expect(game.table).not.toContain('AS');
        expect(game.known[0]).toEqual(['AS']);
        expect(game.turn).toBe(1);
        expect(game.lastAction).toMatchObject({ seat: 0, type: 'swap', out: ['9D'], in: ['AS'] });
    });

    it('全交換：手札3枚と場の3枚が入れ替わる', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7S', '8H', '9D'], ['KS', 'QH', 'JD'], ['7C', '8C', '9C']], table: ['AS', 'KC', '7D'] });
        expect(cmd(game, { type: 'swapAll' })).toBe(true);
        expect(game.players[0].hand.slice().sort()).toEqual(['7D', 'AS', 'KC']);
        expect(game.table.slice().sort()).toEqual(['7S', '8H', '9D']);
        expect(game.known[0].slice().sort()).toEqual(['7D', 'AS', 'KC']);
    });

    it('持っていない札・場にない札・順番でない人・知らない操作は断る（状態は変わらない）', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7S', '8H', '9D'], ['KS', 'QH', 'JD'], ['7C', '8C', '9C']], table: ['AS', 'KC', '7D'] });
        const before = snapshot(game);
        expect(cmd(game, { type: 'swap', hand: 'KS', table: 'AS' })).toBe(false);
        expect(cmd(game, { type: 'swap', hand: '7S', table: 'KS' })).toBe(false);
        expect(cmd(game, { type: 'swap', hand: '7S', table: 'AS' }, 1)).toBe(false);
        expect(cmd(game, { type: 'swap', hand: '7S' })).toBe(false);
        expect(cmd(game, { type: 'draw' })).toBe(false);
        expect(cmd(game, null)).toBe(false);
        expect(cmd(game, { type: 'swapAll' }, 9)).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('余計な項目は記録しない', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7S', '8H', '9D'], ['KS', 'QH', 'JD'], ['7C', '8C', '9C']], table: ['AS', 'KC', '7D'] });
        cmd(game, { type: 'swap', hand: '7S', table: 'KC', extra: 1 });
        expect(Object.keys(game.commands.at(-1).command)).toEqual(['type', 'hand', 'table']);
    });
});

describe('31点とノック', () => {
    it('交換して31点になったら、すぐ終わり、31点でない人がライフを1つ失う', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['AS', 'KS', '7H'], ['KD', 'QH', 'JC'], ['7C', '8C', '9D']], table: ['QS', '8D', '9H'] });
        expect(cmd(game, { type: 'swap', hand: '7H', table: 'QS' })).toBe(true);
        expect(game.lastRound).toMatchObject({ round: 1, kind: 'thirtyone', finishers: [0], losers: [1, 2] });
        expect(game.players.map(p => p.lives)).toEqual([3, 2, 2]);
        expect(game.round).toBe(2); // 次のラウンドが配られている
    });

    it('ノックしたら、ほかの人が1回ずつ打って終わり、いちばん低い人がライフを失う', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['AS', 'KS', '7H'], ['KD', 'QH', 'JC'], ['7C', '8C', '9D']], table: ['7S', '8H', '9H'] });
        expect(cmd(game, { type: 'knock' })).toBe(true);
        expect(game.knocker).toBe(0);
        expect(game.turn).toBe(1);
        expect(cmd(game, { type: 'knock' })).toBe(false); // 2回目のノックはできない
        expect(cmd(game, { type: 'swap', hand: 'JC', table: '7S' })).toBe(true);
        expect(game.round).toBe(1);
        expect(cmd(game, { type: 'swapAll' })).toBe(true);
        expect(game.lastRound).toMatchObject({ round: 1, kind: 'knock', knocker: 0 });
        // 手札：0 は 21、1 は 10 のまま（KD QH 7S → 10）、2 は全交換して 7S 8H 9H の合計（8H 9H で 17）
        expect(game.lastRound.scores).toEqual([21, 10, 17]);
        expect(game.lastRound.losers).toEqual([1]);
        expect(game.players.map(p => p.lives)).toEqual([3, 2, 3]);
    });

    it('同じ点が最下位なら、みんな失う。全員が同じ点ならだれも失わない', () => {
        const a = makeGame(1, 3);
        setup(a, { hands: [['AS', 'KS', '7H'], ['AD', 'KD', '7C'], ['7C', '8C', '9D']], table: ['7S', '8H', '9H'], turn: 0 });
        cmd(a, { type: 'knock' });
        cmd(a, { type: 'swap', hand: '7C', table: '8H' }); // 1：AD KD 8H → 21
        cmd(a, { type: 'swap', hand: '9D', table: '9H' }); // 2：7C 8C 9H → 15
        expect(a.lastRound.scores).toEqual([21, 21, 15]);
        expect(a.lastRound.losers).toEqual([2]);

        const b = makeGame(1, 2);
        setup(b, { hands: [['AS', 'KS', '7H'], ['AD', 'KD', '7C']], table: ['9S', '8H', '7D'] });
        cmd(b, { type: 'knock' });
        cmd(b, { type: 'swap', hand: '7C', table: '8H' });
        expect(b.lastRound.scores).toEqual([21, 21]);
        expect(b.lastRound.losers).toEqual([]);
        expect(b.players.map(p => p.lives)).toEqual([3, 3]);
    });

    it('配ったときに31点の人がいたら、すぐそのラウンドが終わる', () => {
        // 配りは乱数なので、31点で配られるシードを探す
        let game = null;
        for (let seed = 1; seed < 20000 && !game; seed++) {
            const g = new Game(players(4), { seed });
            if (g.lastRound?.kind === 'thirtyone' && g.lastRound.round === 1) game = g;
        }
        expect(game).not.toBe(null);
        expect(game.lastRound.finishers.length).toBeGreaterThan(0);
        game.lastRound.finishers.forEach(id => expect(game.lastRound.scores[id]).toBeGreaterThanOrEqual(31));
        expect(game.round).toBeGreaterThanOrEqual(2);
    });
});

describe('ライフと勝ち負け', () => {
    it('ライフが0になった人は脱落し、残りが1人になったらゲームが終わる', () => {
        const game = makeGame(3, 2);
        game.players[1].lives = 1;
        setup(game, { hands: [['AS', 'KS', '7H'], ['KD', '7H', '8C']], table: ['QS', '8D', '9H'] });
        game.players[1].hand = ['KD', '7H', '8C'];
        game.players[0].hand = ['AS', 'KS', '7D'];
        expect(cmd(game, { type: 'swap', hand: '7D', table: 'QS' })).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.lastRound.out).toEqual([1]);
        expect(game.players[1].lives).toBe(0);
        expect(cmd(game, { type: 'knock' })).toBe(false); // 終わったあとは打てない
    });

    it('脱落した人は次のラウンドから配られず、番も回ってこない', () => {
        const game = makeGame(5, 3);
        game.players[1].lives = 1;
        setup(game, { hands: [['AS', 'KS', '7H'], ['KD', '7C', '8C'], ['7D', '8H', '9H']], table: ['QS', '8D', '9S'] });
        expect(cmd(game, { type: 'swap', hand: '7H', table: 'QS' })).toBe(true);
        expect(game.isOver()).toBe(false);
        expect(game.players[1].lives).toBe(0);
        expect(game.players[1].hand).toEqual([]);
        const seen = new Set();
        for (let i = 0; i < 40 && !game.isOver(); i++) {
            seen.add(game.turn);
            const seat = game.turn;
            runCpuStep(game, seat, PROFILES.normal);
        }
        expect(seen.has(1)).toBe(false);
    });
});

describe('ビュー', () => {
    it('自分の手札だけが入り、ほかの人の手札・シードは入らない', () => {
        const game = makeGame(2, 3);
        const view = createGameView(game, 1);
        expect(view.hand).toEqual(game.players[1].hand);
        const text = JSON.stringify(view);
        expect(text).not.toContain('seed');
        [...game.players[0].hand, ...game.players[2].hand].forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        expect(view.players[0].count).toBe(3);
    });

    it('観戦者には手札を出さない', () => {
        const game = makeGame(2, 3);
        const view = createGameView(game, null);
        expect(view.hand).toEqual([]);
        expect(view.you).toBe(null);
    });

    it('場から取った札は、ほかの人にもわかる', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7S', '8H', '9D'], ['KS', 'QH', 'JD'], ['7C', '8C', '9C']], table: ['AS', 'KC', '7D'] });
        cmd(game, { type: 'swap', hand: '9D', table: 'AS' });
        expect(createGameView(game, 2).players[0].known).toEqual(['AS']);
    });
});

describe('記録からの再現', () => {
    it('途中までの記録から、同じ状態を再現できる', () => {
        const game = makeGame(11, 4);
        for (let i = 0; i < 40 && !game.isOver(); i++) runCpuStep(game, game.turn, PROFILES.normal);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const replayed = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(replayed)).toBe(snapshot(game));
    });

    it('最後まで進めた記録も、同じ結果になる', () => {
        const game = makeGame(12, 3);
        while (!game.isOver() && game.commands.length < 2000) {
            runCpuStep(game, cpuActors({ ...game, actors: () => [game.turn], players: game.players })[0] ?? game.turn, PROFILES.normal);
        }
        expect(game.isOver()).toBe(true);
        const replayed = Game.replay(game.persist().players, game.persist().options, game.persist().commands);
        expect(replayed.winners).toEqual(game.winners);
        expect(snapshot(replayed)).toBe(snapshot(game));
    });

    it('続かない記録は、再現のとき例外にする', () => {
        const game = makeGame(1, 3);
        const saved = game.persist();
        expect(() => Game.replay(saved.players, saved.options, [{ playerId: 2, command: { type: 'knock' } }])).toThrow();
    });
});

describe('手札の並び', () => {
    it('マーク順、同じマークは大きい順', () => {
        expect(sortHand(['7S', 'AH', 'KS'])).toEqual(['KS', '7S', 'AH']);
    });
});
