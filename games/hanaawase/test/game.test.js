import { describe, it, expect } from 'vitest';
import Game, { handSpecial, normalizeOptions, matchesOn, FIELD_SIZE, HAND_SIZE, PLAYERS } from '../public/js/game.js';
import { createGameView, openingEvents } from '../public/js/game-view.js';
import { monthOf, idByTag } from '../public/js/cards.js';
import { players, makeGame, setup, play, c, snapshot } from './helpers.js';

describe('配り', () => {
    it('手札7枚ずつ・場6枚・山21枚。同じ札は1枚もない', () => {
        for (let seed = 1; seed <= 30; seed++) {
            const game = makeGame(seed);
            const all = [...game.field, ...game.stock, ...game.players.flatMap(p => p.hand)];
            expect(all.length).toBe(48);
            expect(new Set(all).size).toBe(48);
            expect(game.field.length).toBe(FIELD_SIZE);
            game.players.forEach(p => expect(p.hand.length).toBe(HAND_SIZE));
            expect(game.stock.length).toBe(21);
        }
        expect(PLAYERS).toBe(3);
    });
    it('場に同じ月が4枚並ぶ配りはしない', () => {
        for (let seed = 1; seed <= 200; seed++) {
            const counts = new Map();
            makeGame(seed).field.forEach(card => counts.set(monthOf(card), (counts.get(monthOf(card)) ?? 0) + 1));
            expect(Math.max(...counts.values())).toBeLessThan(4);
        }
    });
    it('設定を決まった形に直す（回数は1・3・5回。既定は3回）', () => {
        expect(normalizeOptions({ seed: 5 })).toEqual({ seed: 5, rounds: 3 });
        expect(normalizeOptions({ seed: 5, rounds: '5' }).rounds).toBe(5);
        expect(normalizeOptions({ seed: 5, rounds: 1 }).rounds).toBe(1);
        expect(normalizeOptions({ seed: 5, rounds: 6 }).rounds).toBe(3);
    });
    it('3人で遊ぶ', () => {
        expect(() => new Game([{ name: 'a' }, { name: 'b' }], {})).toThrow();
        expect(() => new Game(players().slice(0, 3), {})).not.toThrow();
    });
    it('最初の親は、3席のどれにもなる', () => {
        const dealers = new Set(Array.from({ length: 60 }, (_, i) => makeGame(i + 1).dealer));
        expect(dealers.size).toBe(3);
    });
});

describe('手四', () => {
    it('同じ月4枚が手四', () => {
        expect(handSpecial([0, 1, 2, 3, 4, 8, 12])).toBe('teshi');
        expect(handSpecial([0, 1, 4, 5, 8, 9, 12])).toBe(null);
    });
    it('配った手札が手四なら、その人が6点を得て次の回へ進む。2人以上なら流れ', () => {
        let found = null;
        for (let seed = 1; seed < 20000 && !found; seed++) {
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
        // 2人が手四：流れ
        let both = null;
        for (let seed = 1; seed < 400000 && !both; seed++) {
            const g = makeGame(seed);
            const e = g.events.find(ev => ev.type === 'roundEnd');
            if (e && e.reason === 'draw' && e.specials) both = e;
        }
        if (both) expect(both.added).toEqual([0, 0, 0]);
    });
});

describe('取り方', () => {
    const base = () => {
        const game = makeGame(3);
        return game;
    };
    it('同じ月が1枚なら、出した札と合わせて2枚を取る', () => {
        const game = base();
        setup(game, { hands: [[c(1, 2), c(5, 2)], [c(9, 2)], [c(8, 2)]], field: [c(1, 3), c(2, 2), c(3, 2)], stock: [c(11, 3), c(12, 1), c(12, 2)] });
        play(game, { type: 'play', card: c(1, 2) });
        expect(game.players[0].captured.sort((a, b) => a - b)).toEqual([c(1, 2), c(1, 3)]);
        expect(game.field).not.toContain(c(1, 3));
    });
    it('合う札がなければ場に置く', () => {
        const game = base();
        setup(game, { hands: [[c(1, 2), c(5, 2)], [c(9, 2)], [c(8, 2)]], field: [c(2, 2), c(3, 2)], stock: [c(11, 3), c(12, 1)] });
        play(game, { type: 'play', card: c(5, 2) });
        expect(game.field).toContain(c(5, 2));
        expect(game.players[0].captured).toEqual([]);
    });
    it('同じ月が場に2枚あるときは、取る1枚を選ぶ（選ばないと断る）', () => {
        const game = base();
        setup(game, { hands: [[c(1, 2), c(5, 2)], [c(9, 2)], [c(8, 2)]], field: [c(1, 3), c(1, 1), c(2, 2)], stock: [c(11, 3), c(12, 1)] });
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
        const game = base();
        setup(game, { hands: [[c(1, 2), c(5, 2)], [c(9, 2)], [c(8, 2)]], field: [c(1, 0), c(1, 1), c(1, 3), c(2, 2)], stock: [c(11, 3), c(12, 1)] });
        play(game, { type: 'play', card: c(1, 2) });
        expect(game.players[0].captured.length).toBe(4);
        expect(game.players[0].captured.every(id => monthOf(id) === 1)).toBe(true);
    });
    it('山からめくった札が2枚に合うときは、取る札を選んで待つ。次の席に進む', () => {
        const game = base();
        setup(game, { hands: [[c(5, 2), c(6, 2)], [c(9, 2)], [c(8, 2)]], field: [c(1, 3), c(1, 1), c(2, 2)], stock: [c(12, 1), c(1, 2)] });
        play(game, { type: 'play', card: c(5, 2) });
        expect(game.phase).toBe('pick');
        expect(game.legalFor(0).map(m => m.target).sort()).toEqual([c(1, 1), c(1, 3)]);
        expect(game.legalFor(1)).toEqual([]);
        expect(game.applyCommand(0, { type: 'pick', target: c(2, 2) })).toBe(false);
        play(game, { type: 'pick', target: c(1, 3) });
        expect(game.players[0].captured).toEqual(expect.arrayContaining([c(1, 2), c(1, 3)]));
        expect(game.turn).toBe(1);
    });
    it('手番は席の順に回る（0 → 1 → 2 → 0）', () => {
        const game = base();
        setup(game, { hands: [[c(5, 2), c(6, 2)], [c(9, 2), c(9, 3)], [c(8, 2), c(8, 3)]], field: [c(2, 2)], stock: [c(11, 3), c(12, 1), c(12, 2), c(12, 3), c(11, 2), c(10, 3)] });
        const turns = [];
        for (let i = 0; i < 4; i++) {
            turns.push(game.turn);
            play(game, { type: 'play', card: game.players[game.turn].hand[0] });
        }
        expect(turns).toEqual([0, 1, 2, 0]);
    });
    it('相手の番や、手札にない札・知らない操作は断り、状態を変えない', () => {
        const game = base();
        const before = snapshot(game);
        const other = (game.turn + 1) % 3;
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

describe('上がると続ける', () => {
    // 席0は赤短を2枚取っていて、3枚目を手札から出して合わせて取れる
    const reaching = (extra = {}) => {
        const game = makeGame(3);
        const [a, b, third] = idByTag('red'); // 松・梅・桜
        setup(game, {
            hands: [[third, c(12, 1), c(11, 3)], [c(9, 2), c(8, 2)], [c(7, 2), c(6, 2)]],
            field: [c(3, 3), c(7, 3)], stock: [c(12, 2), c(8, 3), c(9, 3)],
            captured: [[a, b], [], []], ...extra
        });
        return { game, third };
    };
    const lastEnd = (game) => game.events.findLast(e => e.type === 'roundEnd');

    it('役ができると、続けるか上がるかを選ぶ。上がると点を得て、次の回の親になる', () => {
        const { game } = reaching();
        play(game, { type: 'play', card: idByTag('red')[2] });
        expect(game.phase).toBe('koi');
        expect(game.legalFor(0).map(m => m.call)).toEqual([true, false]);
        play(game, { type: 'koi', call: false });
        expect(game.players[0].score).toBe(5);
        expect(game.round).toBe(2);
        expect(game.dealer).toBe(0);
        expect(lastEnd(game)).toMatchObject({ winner: 0, reason: 'agari', base: 5, points: 5, mult: 1, added: [5, 0, 0] });
    });
    it('続けると、手番は次の席に移る', () => {
        const { game } = reaching();
        play(game, { type: 'play', card: idByTag('red')[2] });
        play(game, { type: 'koi', call: true });
        expect(game.turn).toBe(1);
        expect(game.phase).toBe('play');
        expect(game.players[0].koi).toBe(1);
        expect(game.baseline[0]).toBe(5);
    });
    it('ほかのだれかが続けたあとに上がると、点が2倍になる（2人のどちらでも）', () => {
        for (const koi of [[0, 1, 0], [0, 0, 1]]) {
            const { game } = reaching({ koi });
            play(game, { type: 'play', card: idByTag('red')[2] });
            play(game, { type: 'koi', call: false });
            expect(game.players[0].score).toBe(10);
            expect(lastEnd(game)).toMatchObject({ koiBack: true, mult: 2, points: 10 });
        }
    });
    it('自分が続けたあとに自分で上がっても、2倍にはしない', () => {
        const { game } = reaching({ koi: [1, 0, 0] });
        play(game, { type: 'play', card: idByTag('red')[2] });
        play(game, { type: 'koi', call: false });
        expect(game.players[0].score).toBe(5);
    });
    it('7点以上の上がりは2倍（さらにほかの人の続けるで4倍）', () => {
        const { game } = reaching({ koi: [0, 0, 1] });
        game.players[0].captured.push(...idByTag('blue')); // 赤短5＋青短5＋タン6枚で2 = 12点
        play(game, { type: 'play', card: idByTag('red')[2] });
        play(game, { type: 'koi', call: false });
        expect(game.players[0].score).toBe(12 * 4);
    });
    it('手札がもうなければ、続けるは選べず、そのまま上がる', () => {
        const { game } = reaching();
        game.players[0].hand = [idByTag('red')[2]];
        play(game, { type: 'play', card: idByTag('red')[2] });
        expect(game.players[0].score).toBe(5);
        expect(game.round).toBe(2);
    });
    it('だれも上がらずに全員の手札がなくなったら流れ（点なし）で、親はそのまま', () => {
        const game = makeGame(3);
        game.dealer = 0;
        setup(game, { hands: [[c(5, 2)], [c(6, 2)], [c(4, 2)]], field: [c(2, 2)], stock: [c(11, 3), c(12, 1), c(12, 2), c(11, 2), c(10, 3), c(10, 2)], captured: [[], [], []] });
        play(game, { type: 'play', card: c(5, 2) });
        play(game, { type: 'play', card: c(6, 2) });
        expect(game.round).toBe(1);
        play(game, { type: 'play', card: c(4, 2) });
        expect(lastEnd(game)).toMatchObject({ winner: null, reason: 'draw', points: 0 });
        expect(game.players.map(p => p.score)).toEqual([0, 0, 0]);
        expect(game.dealer).toBe(0);
        expect(game.round).toBe(2);
    });
});

describe('終わり', () => {
    it.each([1, 3, 5])('%i回で終わり、合計の点が多い人が勝つ', (rounds) => {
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
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じ状態に戻せる（途中でも終わりでも）', () => {
        for (const seed of [1, 2, 3]) {
            const game = makeGame(seed, { rounds: 3 });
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
        expect(view.players[2].handCount).toBe(game.players[2].hand.length);
        expect(view.stockCount).toBe(game.stock.length);
        expect(text).not.toMatch(/seed/i);
        expect(createGameView(game, null).hand).toEqual([]);
        view.events.forEach(event => expect(event.hands).toBeUndefined());
        expect(JSON.stringify(view.players[1])).not.toContain('"hand"');
        expect(JSON.stringify(view.players[2])).not.toContain('"hand"');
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
