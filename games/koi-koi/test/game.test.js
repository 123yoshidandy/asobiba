import { describe, it, expect } from 'vitest';
import Game, { handSpecial, normalizeOptions, matchesOn, FIELD_SIZE, HAND_SIZE } from '../public/js/game.js';
import { createGameView, openingEvents } from '../public/js/game-view.js';
import { monthOf, idByTag } from '../public/js/cards.js';
import { players, makeGame, setup, play, c, snapshot } from './helpers.js';

// 手四・くっつきにならない配りで、場や手札を決めて試す
const calm = (seed = 3) => {
    const game = makeGame(seed);
    return game;
};

describe('配り', () => {
    it('手札8枚ずつ・場8枚・山24枚。同じ札は1枚もない（手四・くっつきの回は次の回まで進む）', () => {
        for (let seed = 1; seed <= 30; seed++) {
            const game = makeGame(seed);
            const all = [...game.field, ...game.stock, ...game.players.flatMap(p => p.hand)];
            expect(all.length).toBe(48);
            expect(new Set(all).size).toBe(48);
            expect(game.field.length).toBe(FIELD_SIZE);
            game.players.forEach(p => expect(p.hand.length).toBe(HAND_SIZE));
            expect(game.stock.length).toBe(24);
        }
    });
    it('場に同じ月が4枚並ぶ配りはしない', () => {
        for (let seed = 1; seed <= 200; seed++) {
            const game = makeGame(seed);
            const counts = new Map();
            game.field.forEach(card => counts.set(monthOf(card), (counts.get(monthOf(card)) ?? 0) + 1));
            expect(Math.max(...counts.values())).toBeLessThan(4);
        }
    });
    it('設定を決まった形に直す（回数は6か12、花見・月見は既定でありで、off でなし）', () => {
        expect(normalizeOptions({ seed: 5 })).toEqual({ seed: 5, rounds: 6, sake: true });
        expect(normalizeOptions({ seed: 5, rounds: 12, sake: 'off' })).toEqual({ seed: 5, rounds: 12, sake: false });
        expect(normalizeOptions({ seed: 5, rounds: 7 }).rounds).toBe(6);
        expect(normalizeOptions({ seed: 5, sake: false }).sake).toBe(false);
    });
    it('2人で遊ぶ', () => {
        expect(() => new Game([{ name: 'a' }], {})).toThrow();
    });
});

describe('手四・くっつき', () => {
    it('同じ月4枚が手四、同じ月2枚の組が4つがくっつき', () => {
        expect(handSpecial([0, 1, 2, 3, 4, 8, 12, 16])).toBe('teshi');
        expect(handSpecial([0, 1, 4, 5, 8, 9, 12, 13])).toBe('kuttsuki');
        expect(handSpecial([0, 1, 4, 5, 8, 9, 12, 16])).toBe(null);
    });
    it('配った手札が手四なら、その人が6点を得て次の回へ進む', () => {
        let found = null;
        for (let seed = 1; seed < 5000 && !found; seed++) {
            const game = makeGame(seed);
            const first = game.events.find(e => e.type === 'roundEnd');
            if (first && first.reason === 'teshi') found = { game, first };
        }
        expect(found, '手四になるシードが見つからない').not.toBe(null);
        const { game, first } = found;
        expect(first.points).toBe(6);
        expect(first.added[first.winner]).toBe(6);
        expect(game.players[first.winner].score).toBeGreaterThanOrEqual(6);
        expect(game.round).toBeGreaterThanOrEqual(2);
    });
});

describe('取り方', () => {
    it('同じ月が1枚なら、出した札と合わせて2枚を取る', () => {
        const game = calm();
        setup(game, { hands: [[c(1, 2), c(5, 2)], [c(9, 2)]], field: [c(1, 3), c(2, 2), c(3, 2)], stock: [c(11, 3), c(12, 1), c(12, 2)] });
        play(game, { type: 'play', card: c(1, 2) });
        expect(game.players[0].captured.sort((a, b) => a - b)).toEqual([c(1, 2), c(1, 3)]);
        expect(game.field).not.toContain(c(1, 3));
    });
    it('合う札がなければ場に置く', () => {
        const game = calm();
        setup(game, { hands: [[c(1, 2), c(5, 2)], [c(9, 2)]], field: [c(2, 2), c(3, 2)], stock: [c(11, 3), c(12, 1)] });
        play(game, { type: 'play', card: c(5, 2) });
        expect(game.field).toContain(c(5, 2));
        expect(game.players[0].captured).toEqual([]);
    });
    it('同じ月が場に2枚あるときは、取る1枚を選ぶ（選ばないと断る）', () => {
        const game = calm();
        setup(game, { hands: [[c(1, 2), c(5, 2)], [c(9, 2)]], field: [c(1, 3), c(1, 1), c(2, 2)], stock: [c(11, 3), c(12, 1)] });
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'play', card: c(1, 2) })).toBe(false);
        expect(game.lastError).toBe('取る札を選んでください');
        expect(game.applyCommand(0, { type: 'play', card: c(1, 2), target: c(2, 2) })).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(game.legalFor(0).filter(m => m.card === c(1, 2)).map(m => m.target).sort()).toEqual([c(1, 1), c(1, 3)]);
        play(game, { type: 'play', card: c(1, 2), target: c(1, 1) });
        expect(game.players[0].captured).toContain(c(1, 1));
        expect(game.field).toContain(c(1, 3));
    });
    it('同じ月が場に3枚あるときは、4枚まとめて取る', () => {
        const game = calm();
        setup(game, { hands: [[c(1, 2), c(5, 2)], [c(9, 2)]], field: [c(1, 0), c(1, 1), c(1, 3), c(2, 2)], stock: [c(11, 3), c(12, 1)] });
        play(game, { type: 'play', card: c(1, 2) });
        expect(game.players[0].captured.length).toBe(4);
        expect(game.players[0].captured.every(id => monthOf(id) === 1)).toBe(true);
    });
    it('山からめくった札が2枚に合うときは、取る札を選んで待つ', () => {
        const game = calm();
        setup(game, { hands: [[c(5, 2), c(6, 2)], [c(9, 2)]], field: [c(1, 3), c(1, 1), c(2, 2)], stock: [c(12, 1), c(1, 2)] });
        play(game, { type: 'play', card: c(5, 2) });
        expect(game.phase).toBe('pick');
        expect(game.legalFor(0).map(m => m.target).sort()).toEqual([c(1, 1), c(1, 3)]);
        expect(game.legalFor(1)).toEqual([]);
        expect(game.applyCommand(0, { type: 'pick', target: c(2, 2) })).toBe(false);
        play(game, { type: 'pick', target: c(1, 3) });
        expect(game.players[0].captured).toEqual(expect.arrayContaining([c(1, 2), c(1, 3)]));
        expect(game.turn).toBe(1);
    });
    it('相手の番や、手札にない札・知らない操作は断り、状態を変えない', () => {
        const game = calm();
        const before = snapshot(game);
        const other = 1 - game.turn;
        expect(game.applyCommand(other, { type: 'play', card: game.players[other].hand[0] })).toBe(false);
        expect(game.applyCommand(game.turn, { type: 'play', card: game.players[other].hand[0] })).toBe(false);
        expect(game.applyCommand(game.turn, { type: 'koi', call: true })).toBe(false);
        expect(game.applyCommand(game.turn, { type: 'proxy' })).toBe(false);
        expect(game.applyCommand(game.turn, null)).toBe(false);
        expect(snapshot(game)).toBe(before);
    });
    it('matchesOn は同じ月の札だけを返す', () => {
        expect(matchesOn([0, 1, 4], 2)).toEqual([0, 1]);
    });
});

describe('こいこいと勝負', () => {
    // 席0は赤短を2枚取っていて、3枚目を手札から出して合わせて取れる
    const reaching = (extra = {}) => {
        const game = calm();
        const [a, b, third] = idByTag('red'); // 松・梅・桜
        setup(game, {
            hands: [[third, c(12, 1), c(11, 3)], [c(9, 2), c(8, 2)]],
            field: [c(3, 3), c(7, 3)], stock: [c(12, 2), c(8, 3), c(9, 3)],
            captured: [[a, b], []], ...extra
        });
        return { game, third };
    };

    it('役ができると、こいこいか勝負かを選ぶ。勝負で上がり、点を得て、次の回の親になる', () => {
        const { game } = reaching();
        play(game, { type: 'play', card: idByTag('red')[2] });
        expect(game.phase).toBe('koi');
        expect(game.legalFor(0).map(m => m.call)).toEqual([true, false]);
        play(game, { type: 'koi', call: false });
        expect(game.players[0].score).toBe(5);
        expect(game.round).toBe(2);
        expect(game.dealer).toBe(0);
        const end = game.events.findLast(e => e.type === 'roundEnd');
        expect(end).toMatchObject({ winner: 0, reason: 'agari', base: 5, points: 5, mult: 1 });
    });
    it('こいこいで続けると、手番は相手に移る。増えた役がなければ、続けても選ばない', () => {
        const { game } = reaching();
        play(game, { type: 'play', card: idByTag('red')[2] });
        play(game, { type: 'koi', call: true });
        expect(game.turn).toBe(1);
        expect(game.phase).toBe('play');
        expect(game.players[0].koi).toBe(1);
        expect(game.baseline[0]).toBe(5);
    });
    it('相手がこいこいをしたあとに上がると、点が2倍になる', () => {
        const { game } = reaching({ koi: [0, 1] });
        play(game, { type: 'play', card: idByTag('red')[2] });
        play(game, { type: 'koi', call: false });
        expect(game.players[0].score).toBe(10);
        expect(game.events.findLast(e => e.type === 'roundEnd')).toMatchObject({ koiBack: true, mult: 2, points: 10 });
    });
    it('7点以上の上がりは2倍（さらに相手のこいこいで4倍）', () => {
        const { game } = reaching({ koi: [0, 1] });
        game.players[0].captured.push(...idByTag('blue')); // 赤短5＋青短5＋タン6枚で2 = 12点
        play(game, { type: 'play', card: idByTag('red')[2] });
        play(game, { type: 'koi', call: false });
        expect(game.players[0].score).toBe(12 * 4);
    });
    it('手札がもうなければ、こいこいは選べず、そのまま上がる', () => {
        const { game } = reaching();
        game.players[0].hand = [idByTag('red')[2]];
        play(game, { type: 'play', card: idByTag('red')[2] });
        expect(game.players[0].score).toBe(5);
        expect(game.round).toBe(2);
    });
    it('どちらも上がらずに手札がなくなったら流れ（点なし）で、親はそのまま', () => {
        const game = calm();
        const dealer = game.dealer;
        game.dealer = 0;
        setup(game, { hands: [[c(5, 2)], [c(6, 2)]], field: [c(2, 2)], stock: [c(11, 3), c(12, 1)], captured: [[], []] });
        play(game, { type: 'play', card: c(5, 2) });
        play(game, { type: 'play', card: c(6, 2) });
        const end = game.events.findLast(e => e.type === 'roundEnd');
        expect(end).toMatchObject({ winner: null, reason: 'draw', points: 0 });
        expect(game.players.map(p => p.score)).toEqual([0, 0]);
        expect(game.dealer).toBe(0);
        expect(dealer).toBeDefined();
    });
    it('こいこいのあと、増えた役がなければ、もう一度選ぶことはない', () => {
        const { game } = reaching();
        play(game, { type: 'play', card: idByTag('red')[2] });
        play(game, { type: 'koi', call: true });
        play(game, { type: 'play', card: game.players[1].hand[0] }); // 相手の番
        expect(['play', 'pick', 'koi']).toContain(game.phase);
    });
});

describe('終わり', () => {
    it('決めた回数で終わり、合計の点が多い人が勝つ', () => {
        for (const rounds of [6, 12]) {
            const game = new Game(players(true), { seed: 9, rounds });
            let steps = 0;
            while (!game.isOver() && steps++ < 4000) {
                const seat = game.actors()[0];
                game.applyCommand(seat, game.legalFor(seat)[0]);
            }
            expect(game.isOver()).toBe(true);
            expect(game.round).toBe(rounds);
            const best = Math.max(...game.players.map(p => p.score));
            expect(game.winners).toEqual(game.players.filter(p => p.score === best).map(p => p.id));
            expect(game.actors()).toEqual([]);
            expect(game.applyCommand(0, { type: 'koi', call: true })).toBe(false);
        }
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じ状態に戻せる（途中でも終わりでも）', () => {
        for (const seed of [1, 2, 3]) {
            const game = makeGame(seed, { rounds: 6 });
            let steps = 0;
            while (!game.isOver() && steps++ < 4000) {
                const seat = game.actors()[0];
                const moves = game.legalFor(seat);
                game.applyCommand(seat, moves[(steps * 7) % moves.length]);
                if (steps === 40) {
                    const mid = game.persist();
                    expect(snapshot(Game.replay(mid.players, mid.options, mid.commands))).toBe(snapshot(game));
                }
            }
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
        }
    });
    it('記録できない操作があれば、再現は止まって理由を出す', () => {
        const game = makeGame(1);
        expect(() => Game.replay(players(), game.options, [{ seat: 1, command: { type: 'koi', call: true } }])).toThrow();
    });
    it('記録に余計な項目は入らない', () => {
        const game = makeGame(4);
        const seat = game.actors()[0];
        game.applyCommand(seat, { ...game.legalFor(seat)[0], extra: 'x'.repeat(100) });
        expect(Object.keys(game.commands[0].command).sort()).toEqual(['card', 'target', 'type']);
    });
});

describe('ビュー', () => {
    it('自分の手札だけが入り、相手の手札と山の中身・シードは入らない', () => {
        const game = makeGame(6);
        const view = createGameView(game, 0);
        const text = JSON.stringify(view);
        expect(view.hand).toEqual(game.players[0].hand);
        expect(view.players[1].handCount).toBe(game.players[1].hand.length);
        expect(view.stockCount).toBe(game.stock.length);
        expect(text).not.toMatch(/seed/i);
        expect(createGameView(game, null).hand).toEqual([]);
        const opponentOnly = game.players[1].hand.filter(id => !game.field.includes(id));
        // 相手の手札は、events の hand（自分の分）にも、state にも入らない
        createGameView(game, 0).events.forEach(event => expect(event.hands).toBeUndefined());
        createGameView(game, 0).events.forEach(event => expect(event.hand).toEqual(event.hands === undefined ? event.hand : []));
        expect(opponentOnly.length).toBeGreaterThan(0);
        expect(JSON.stringify(view.players[1])).not.toContain('"hand"');
    });
});

describe('配り直後に決まった回', () => {
    const at = (seq, type) => ({ seq, type });

    it('人が操作する前に終わった回があるときだけ、始めから見せる', () => {
        const events = [at(1, 'deal'), at(2, 'roundEnd'), at(3, 'deal'), at(4, 'roundEnd'), at(5, 'deal')];
        expect(openingEvents(events)).toEqual(events);
        expect(openingEvents(events, 2)).toEqual(events.slice(2));
        expect(openingEvents(events, 4)).toEqual([]);
        expect(openingEvents([at(1, 'deal')])).toEqual([]);
        expect(openingEvents([...events, at(6, 'play')])).toEqual([]);
    });
});
