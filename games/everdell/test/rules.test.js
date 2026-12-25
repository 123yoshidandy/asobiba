import { describe, it, expect } from 'vitest';
import { CARDS, buildDeck } from '../public/js/cards.js';
import { makeGame, addCity, setup, answer, act } from './helpers.js';
import { readFileSync } from 'node:fs';
import Game from '../public/js/game.js';

// 手番の人（a）と相手（b）を決めて、資源と手札を空にする
function table(seed = 2) {
    const game = makeGame(2, seed);
    const a = game.turn;
    const b = 1 - a;
    setup(game, { res: { [a]: {}, [b]: {} }, hand: { [a]: [], [b]: [] } });
    return { game, a, b, pa: () => game.players[a], pb: () => game.players[b] };
}

describe('カードの構成', () => {
    it('山札は128枚。医者は2枚、クレーンと宿の主人はユニーク', () => {
        expect(buildDeck()).toHaveLength(128);
        expect(CARDS.doctor.count).toBe(2);
        expect([CARDS.crane.unique, CARDS.innkeeper.unique, CARDS.farm.unique]).toEqual([true, true, false]);
    });

    it('クレーンは街に2枚置けない', () => {
        const { game, a, pa } = table();
        addCity(game, a, 'crane');
        expect(game.cityAccepts(pa(), 'crane')).toBe(false);
    });
});

describe('墓地と伝書バト', () => {
    const put = (game, a) => {
        const [c] = addCity(game, a, 'cemetery');
        game.discard = [];
        game.deck.push('castle', 'palace', 'everTree', 'king');
        act(game, a, { type: 'place', loc: `card-${c.uid}` });
    };

    it('墓地は点数の大きいカードも無料で出せる', () => {
        const { game, a, pa } = table();
        put(game, a);
        expect(game.prompt.options.map(o => o.card).sort()).toEqual(['castle', 'everTree', 'king', 'palace']);
        answer(game, [game.prompt.options.find(o => o.card === 'everTree').value]);
        expect(pa().city.map(c => c.id)).toEqual(['cemetery', 'everTree']);
    });

    it('伝書バトは3点以下のカードだけ', () => {
        const { game, a, pa } = table();
        setup(game, { res: { [a]: { berry: 2 } }, hand: { [a]: ['postalPigeon'] } });
        game.deck.push('castle', 'mine');
        act(game, a, { type: 'play', source: 'hand', index: 0, method: 'pay' });
        expect(game.prompt.options.map(o => o.card)).toEqual(['mine']);
        expect(pa().city.map(c => c.id)).toEqual(['postalPigeon']);
    });
});

describe('終えた人には渡せない', () => {
    it('修道院：相手が終えていれば、資源は捨てて4点', () => {
        const { game, a, pa, pb } = table();
        pb().passed = true;
        const [c] = addCity(game, a, 'monastery');
        setup(game, { res: { [a]: { twig: 2 } } });
        act(game, a, { type: 'place', loc: `card-${c.uid}` });
        answer(game, ['twig']);
        answer(game, ['twig']);
        expect([pa().points, pa().res.twig, pb().res.twig]).toEqual([4, 0, 0]);
    });

    it('先生：渡すはずのカードは捨て札になる', () => {
        const { game, a, pa, pb } = table();
        pb().passed = true;
        setup(game, { res: { [a]: { berry: 2 } }, hand: { [a]: ['teacher'] } });
        game.discard = [];
        game.deck.push('farm', 'mine');
        act(game, a, { type: 'play', source: 'hand', index: 0, method: 'pay' });
        answer(game, ['d0']);
        expect(pa().hand).toHaveLength(1);
        expect(pb().hand).toHaveLength(0);
        expect(game.discard).toHaveLength(1);
    });

    it('郵便局：2枚を捨ててから、8枚まで引く', () => {
        const { game, a, pa, pb } = table();
        pb().passed = true;
        const [c] = addCity(game, a, 'postOffice');
        setup(game, { hand: { [a]: ['farm', 'mine', 'inn'] } });
        act(game, a, { type: 'place', loc: `card-${c.uid}` });
        answer(game, ['h0', 'h1']);
        answer(game, []);
        expect(pb().hand).toHaveLength(0);
        expect(pa().hand).toHaveLength(8);
    });

    it('終えていない相手には渡る', () => {
        const { game, a, pa, pb } = table();
        setup(game, { res: { [a]: { berry: 2 } } });
        game.produceEffect(pa(), 'monk', null);
        game.inAction = false;
        answer(game, ['2']);
        expect([pa().points, pb().res.berry]).toEqual([4, 2]);
    });
});

describe('得点', () => {
    it('城はふつうの建造物、宮殿はユニークな建造物の数だけ加点する', () => {
        const { game, a } = table();
        addCity(game, a, 'castle', 'palace', 'farm', 'mine', 'chapel');
        // 城：農場・鉱山の2点。宮殿：城・宮殿・礼拝堂の3点
        expect(game.scoreOf(a).bonus).toBe(5);
    });

    it('学校はふつうの住民、劇場はユニークな住民（宿の主人も）の数だけ加点する', () => {
        const { game, a } = table();
        addCity(game, a, 'school', 'theater', 'teacher', 'innkeeper', 'king');
        // 学校：先生の1点。劇場：宿の主人・王の2点
        expect(game.scoreOf(a).bonus).toBe(3);
    });

    it('建築家は残った樹脂と小石で6点まで', () => {
        const { game, a, pa } = table();
        addCity(game, a, 'architect');
        pa().res = { twig: 5, resin: 4, pebble: 5, berry: 5 };
        expect(game.scoreOf(a).bonus).toBe(6);
        pa().res = { twig: 5, resin: 1, pebble: 1, berry: 0 };
        expect(game.scoreOf(a).bonus).toBe(2);
    });

    it('王は基本の行事1点、特別な行事2点', () => {
        const { game, a, pa } = table();
        addCity(game, a, 'king');
        pa().events = [{ id: 'e-gov', points: 3 }, { id: 's-games', points: 9 }];
        const s = game.scoreOf(a);
        expect([s.bonus, s.events]).toEqual([3, 12]);
    });

    it('同点なら、行事の多い人、次に残った資源の多い人', () => {
        const { game, a, pa } = table();
        pa().res.twig = 1;
        game.endGame();
        expect(game.winners).toEqual([a]);
        const next = table(2);
        next.pa().points = 3;
        next.pb().events = [{ id: 'e-gov', points: 3 }];
        next.game.endGame();
        expect(next.game.winners).toEqual([next.b]);
    });
});

describe('割引と生産', () => {
    it('宿の主人は住民をベリー3つ安くする', () => {
        const { game, a, pa } = table();
        addCity(game, a, 'innkeeper');
        setup(game, { res: { [a]: { berry: 1 } }, hand: { [a]: ['architect'] } });
        const option = game.playOptions(a).find(o => o.method === 'innkeeper' && o.source === 'hand');
        expect(option.cost.berry).toBe(1);
        act(game, a, { type: 'play', source: 'hand', index: 0, method: 'innkeeper' });
        expect(pa().city.map(c => c.id)).toEqual(['architect']);
    });

    it('舟ガエルは農場1枚につき小枝2、雑貨屋は農場があればベリー2', () => {
        const { game, a, pa } = table();
        addCity(game, a, 'farm', 'farm');
        game.produceEffect(pa(), 'bargeToad', null);
        game.produceEffect(pa(), 'generalStore', null);
        expect([pa().res.twig, pa().res.berry]).toEqual([4, 2]);
    });
});

describe('版のない記録', () => {
    const { saved, expected } = JSON.parse(readFileSync(new URL('./fixtures/rules1-save.json', import.meta.url), 'utf8'));
    const summary = (game) => ({ turn: game.turn, deck: game.deck.length, meadow: game.meadow, points: game.players.map(p => p.points), hands: game.players.map(p => p.hand), city: game.players.map(p => p.city.map(c => c.id)) });

    it('公開中の版で作った記録は、前の決まりで同じ局面になる', () => {
        const game = Game.replay(saved.players, saved.options, saved.commands);
        expect(game.options.rules).toBeUndefined();
        expect(summary(game)).toEqual(expected);
    });

    it('新しい対局は版2で、記録にも版が残る', () => {
        const game = new Game(saved.players, { seed: saved.options.seed });
        expect(game.persist().options.rules).toBe(2);
        expect(Game.replay(saved.players, game.persist().options, []).options.rules).toBe(2);
    });

    it('得点も版に合わせる：前の決まりでは、クレーンと宿の主人をふつうのカードとして数える', () => {
        const bonus = (rules, ids) => {
            const { game, a } = table();
            game.rules = rules;
            const before = game.scoreOf(a).bonus;
            addCity(game, a, ...ids);
            return game.scoreOf(a).bonus - before;
        };
        expect([bonus(1, ['castle', 'crane']), bonus(2, ['castle', 'crane'])]).toEqual([1, 0]);
        expect([bonus(1, ['school', 'innkeeper']), bonus(2, ['school', 'innkeeper'])]).toEqual([1, 0]);
    });
});
