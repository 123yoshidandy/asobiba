import { describe, it, expect } from 'vitest';
import { makeGame, addCity, setup, answer, act, snapshot } from './helpers.js';

// 手番の人（a）と相手（b）を決めて、資源と手札を空にする
function table(n = 2, seed = 2) {
    const game = makeGame(n, seed);
    const a = game.turn;
    const b = (a + 1) % n;
    game.players.forEach(p => setup(game, { res: { [p.id]: {} }, hand: { [p.id]: [] } }));
    return { game, a, b, pa: () => game.players[a], pb: () => game.players[b] };
}
// 断られて、状態が変わらないことを確かめる
function refused(game, seat, command) {
    const before = snapshot(game);
    expect(game.applyCommand(seat, command)).toBe(false);
    expect(snapshot(game)).toBe(before);
}
const playFirst = { type: 'play', source: 'hand', index: 0, method: 'pay' };

describe('上限', () => {
    it('手札は8枚まで。引く効果もそこで止まる', () => {
        const { game, a, pa } = table();
        setup(game, { hand: { [a]: Array(7).fill('farm') } });
        act(game, a, { type: 'place', loc: 'b-cards' });
        expect(pa().hand).toHaveLength(8);
        expect(pa().points).toBe(1);
    });

    it('資源が1つでも足りなければ出せない', () => {
        const { game, a } = table();
        setup(game, { res: { [a]: { twig: 2 } }, hand: { [a]: ['farm'] } });
        refused(game, a, playFirst);
    });

    it('4人の森の場所は、ちがう2人まで。同じ人は2つ置けない', () => {
        const { game, a, b } = table(4);
        const loc = game.forest[0];
        const c = (a + 2) % 4;
        game.players[a].placed = [loc];
        game.turn = a;
        expect(game.checkPlace(game.players[a], loc) === null).toBe(false);
        expect(game.checkPlace(game.players[b], loc)).toBe(null);
        game.players[b].placed = [loc];
        expect(game.checkPlace(game.players[c], loc) === null).toBe(false);
    });

    it('2人の森の場所は1人だけ。港は何人でも置ける', () => {
        const { game, a, b } = table(2);
        game.players[a].placed = [game.forest[0], 'haven'];
        expect(game.checkPlace(game.players[b], game.forest[0]) === null).toBe(false);
        expect(game.checkPlace(game.players[b], 'haven')).toBe(null);
    });

    it('旅の5・4・3は1人だけ、2は何人でも。手札が足りなければ置けない', () => {
        const { game, a, b } = table();
        game.players[a].placed = ['journey-3', 'journey-2'];
        game.players[b].season = 3;
        setup(game, { hand: { [b]: ['farm', 'mine'] } });
        expect(game.checkPlace(game.players[b], 'journey-3') === null).toBe(false);
        expect(game.checkPlace(game.players[b], 'journey-2')).toBe(null);
        expect(game.checkPlace(game.players[b], 'journey-4') === null).toBe(false);
    });

    it('修道院の2つ目の場所は、修道士がいるときだけ開く', () => {
        const { game, a, pa } = table();
        const [m] = addCity(game, a, 'monastery');
        setup(game, { res: { [a]: { twig: 4 } } });
        pa().placed = [`card-${m.uid}`];
        refused(game, a, { type: 'place', loc: `card-${m.uid}` });
        addCity(game, a, 'monk');
        expect(game.checkPlace(pa(), `card-${m.uid}`)).toBe(null);
    });
});

describe('払って得る効果', () => {
    it('木彫り師は小枝を3つまで', () => {
        const { game, a, pa } = table();
        setup(game, { res: { [a]: { berry: 2, twig: 5 } }, hand: { [a]: ['woodcarver'] } });
        act(game, a, playFirst);
        expect(game.prompt.options.map(o => o.value)).toEqual(['0', '1', '2', '3']);
        answer(game, ['3']);
        expect([pa().res.twig, pa().points]).toEqual([2, 3]);
    });

    it('医者はベリーを3つまで', () => {
        const { game, a, pa } = table();
        setup(game, { res: { [a]: { berry: 9 } }, hand: { [a]: ['doctor'] } });
        act(game, a, playFirst);
        refused(game, a, { type: 'answer', id: game.prompt.id, values: ['4'] });
        answer(game, ['3']);
        expect([pa().res.berry, pa().points]).toEqual([2, 3]);
    });

    it('行商人は2つまで払って、同じ数を得る', () => {
        const { game, a, pa } = table();
        setup(game, { res: { [a]: { berry: 2, twig: 3 } }, hand: { [a]: ['peddler'] } });
        act(game, a, playFirst);
        answer(game, ['2']);
        answer(game, ['twig']);
        answer(game, ['twig']);
        answer(game, ['pebble']);
        answer(game, ['pebble']);
        expect(pa().res).toEqual({ twig: 1, resin: 0, pebble: 2, berry: 0 });
    });

    it('港は、3枚捨てても資源は1つ', () => {
        const { game, a, pa } = table();
        setup(game, { hand: { [a]: ['farm', 'mine', 'inn'] } });
        act(game, a, { type: 'place', loc: 'haven' });
        answer(game, ['h0', 'h1', 'h2']);
        answer(game, ['resin']);
        expect(game.prompt).toBe(null);
        expect([pa().hand.length, pa().res.resin]).toEqual([0, 1]);
    });

    it('羊飼いはベリー3つと、礼拝堂のトークンの数の点', () => {
        const { game, a, pa } = table();
        const [chapel] = addCity(game, a, 'chapel');
        chapel.tokens = 2;
        setup(game, { res: { [a]: { berry: 3 } }, hand: { [a]: ['shepherd'] } });
        act(game, a, playFirst);
        expect([pa().res.berry, pa().points]).toEqual([3, 2]);
    });

    it('倉庫は置いた資源をためて、ワーカーを置くと全部もらう', () => {
        const { game, a, pa } = table();
        const [s] = addCity(game, a, 'storehouse');
        refused(game, a, { type: 'place', loc: `card-${s.uid}` });
        game.produce(pa(), s, pa());
        answer(game, ['twig']);
        game.produce(pa(), s, pa());
        answer(game, ['berry']);
        act(game, a, { type: 'place', loc: `card-${s.uid}` });
        expect([pa().res.twig, pa().res.berry]).toEqual([3, 2]);
        expect(s.res).toEqual({ twig: 0, resin: 0, pebble: 0, berry: 0 });
    });
});

describe('目的地と割引', () => {
    it('女王は3点以下のカードだけを無料で出せる', () => {
        const { game, a, pa } = table();
        const [q] = addCity(game, a, 'queen');
        game.meadow = ['castle', 'mine', null, null, null, null, null, null];
        setup(game, { hand: { [a]: ['king', 'farm'] } });
        act(game, a, { type: 'place', loc: `card-${q.uid}` });
        expect(game.prompt.options.map(o => o.card).sort()).toEqual(['farm', 'mine']);
    });

    it('大学は街のカードを捨て、費用の資源と好きな資源1つと1点', () => {
        const { game, a, pa } = table();
        const [u, mine] = addCity(game, a, 'university', 'mine');
        act(game, a, { type: 'place', loc: `card-${u.uid}` });
        answer(game, [String(mine.uid)]);
        answer(game, ['berry']);
        expect(pa().res).toEqual({ twig: 1, resin: 1, pebble: 1, berry: 1 });
        expect(pa().points).toBe(1);
        expect(pa().city.map(c => c.id)).toEqual(['university']);
    });

    it('地下牢は住民を下に入れて3つ安くする。森番がいなければ1人まで', () => {
        const { game, a, pa } = table();
        const [dungeon] = addCity(game, a, 'dungeon', 'teacher', 'bard');
        setup(game, { hand: { [a]: ['mine', 'farm'] } });
        act(game, a, { type: 'play', source: 'hand', index: 0, method: 'dungeon' });
        expect(dungeon.under).toHaveLength(1);
        expect(pa().city.filter(c => ['teacher', 'bard'].includes(c.id))).toHaveLength(1);
        game.turn = a;
        refused(game, a, { type: 'play', source: 'hand', index: 0, method: 'dungeon' });
    });

    it('裁判所は建造物のあとに小枝・樹脂・小石から1つ', () => {
        const { game, a } = table();
        addCity(game, a, 'courthouse');
        setup(game, { res: { [a]: { twig: 2, resin: 1 } }, hand: { [a]: ['farm'] } });
        act(game, a, playFirst);
        expect(game.prompt.options.map(o => o.value)).toEqual(['twig', 'resin', 'pebble']);
    });
});

describe('行事と季節と勝敗', () => {
    it('基本の行事は3枚では足りず4枚で達成でき、同じ行事は2人目が取れない', () => {
        const { game, a, b, pa } = table();
        addCity(game, a, 'farm', 'farm', 'mine');
        refused(game, a, { type: 'place', loc: 'e-prod' });
        addCity(game, a, 'mine');
        act(game, a, { type: 'place', loc: 'e-prod' });
        expect(game.scoreOf(a).events).toBe(3);
        addCity(game, b, 'farm', 'farm', 'mine', 'mine');
        refused(game, b, { type: 'place', loc: 'e-prod' });
        expect(pa().events.map(e => e.id)).toEqual(['e-prod']);
    });

    it('ワーカーの総数は 2・3・4・6 人。秋のあとは準備できない', () => {
        const { game, a, pa } = table();
        const counts = [pa().workers];
        for (let i = 0; i < 3; i++) {
            pa().placed = Array(pa().workers).fill('haven');
            game.turn = a;
            act(game, a, { type: 'prepare' });
            while (game.prompt) answer(game, []);
            counts.push(pa().workers);
        }
        expect(counts).toEqual([2, 3, 4, 6]);
        pa().placed = Array(6).fill('haven');
        game.turn = a;
        refused(game, a, { type: 'prepare' });
    });

    it('秋より前は終えられない。終えた人の番は飛ばす', () => {
        const { game, a, pa } = table(3);
        refused(game, a, { type: 'pass' });
        const next = (a + 1) % 3;
        game.players[next].passed = true;
        act(game, a, { type: 'place', loc: 'b-berry' });
        expect(game.turn).toBe((a + 2) % 3);
        expect(pa().res.berry).toBe(1);
    });

    it('点・行事の数・残った資源がすべて同じなら、引き分け', () => {
        const { game } = table();
        game.players.forEach(p => { p.city = []; p.points = 4; p.res = { twig: 1, resin: 0, pebble: 0, berry: 0 }; });
        game.endGame();
        expect([...game.winners].sort()).toEqual([0, 1]);
    });
});
