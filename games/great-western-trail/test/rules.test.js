import { describe, it, expect } from 'vitest';
import { scoreOf, citiesScore, tollOf, buildOptions, localActions, canStart } from '../public/js/rules.js';
import { HAZARD_SPOTS, TRADE_SPOTS, CITIES, MARKET_IDS, card } from '../public/js/data.js';
import { makeGame, setTurn, standAt, setHand, apply } from './helpers.js';

const noCities = () => Object.fromEntries(CITIES.map(c => [c.id, 0]));
// 得点の元になるものを空にする
function emptyPlayer(game, seat) {
    const p = game.state.players[seat];
    Object.assign(p, { money: 0, deck: [], hand: [], discard: [], objectives: [], masters: [], hazards: [], teepees: [], cert: 0 });
    return p;
}

describe('得点', () => {
    it('$5ごとに1点、5人目と6人目の労働者は4点ずつ、歩数の円盤3点、求人市場のトークン2点', () => {
        const game = makeGame(2);
        const p = emptyPlayer(game, 0);
        p.money = 14;
        p.workers = { cowboy: 6, craftsman: 5, engineer: 4 };
        p.discs.step2 = 0;
        p.token = true;
        const s = scoreOf(game.state, 0);
        expect([s.money, s.workers, s.step, s.token]).toEqual([2, 12, 3, 2]);
        expect(s.total).toBe(19);
    });

    it('都市：隣どうしの両方に置くと矢印の点。カンザスシティは-6、サンフランシスコは置くたびに9', () => {
        const at = (cities) => citiesScore({ cities: { ...noCities(), ...cities } });
        expect(at({ albuquerque: 1 })).toBe(0);
        expect(at({ albuquerque: 1, elpaso: 1 })).toBe(6);
        expect(at({ topeka: 1, wichita: 1 })).toBe(-3);
        expect(at({ sacramento: 1, sandiego: 1 })).toBe(10);
        expect(at({ sf: 2, kc: 3 })).toBe(0);
    });

    it('駅長の得点：労働者・災害2枚ごと・ティーピーの組・証明書2つごと', () => {
        const game = makeGame(2);
        const p = emptyPlayer(game, 0);
        p.workers = { cowboy: 3, craftsman: 2, engineer: 1 };
        p.hazards = [1, 2, 3, 4, 5].map(() => ({ type: 'flood', vp: 2 }));
        p.teepees = ['green', 'green', 'blue'];
        p.cert = 4;
        const masters = (list) => {
            p.masters = list;
            return scoreOf(game.state, 0).masters;
        };
        expect(masters(['m1'])).toBe(6);
        expect(masters(['m3'])).toBe(6);
        expect(masters(['m4'])).toBe(3);
        // 恒久の証明書（m5 の上段）を足して 4+1 → 2組
        expect(masters(['m5'])).toBe(6);
    });

    it('場の目標カードは、満たせなければ引かれる', () => {
        const game = makeGame(2);
        const p = emptyPlayer(game, 0);
        p.objectives = ['o1'];
        expect(scoreOf(game.state, 0).objectives).toBe(-2);
        p.teepees = ['blue', 'blue'];
        game.state.spots.A1 = { t: 'building', owner: 0, n: 1 };
        expect(scoreOf(game.state, 0).objectives).toBe(3);
    });
});

describe('カンザスシティの先読み', () => {
    const foresight = (game, tile) => {
        setTurn(game, 0, 'kc');
        game.state.foresight[0] = [tile, null];
        game.state.turn.queue = [{ p: 'foresight', col: 0, optional: false }, { p: 'deliver', optional: false }];
        apply(game, 0, { type: 'choose', index: 0 });
    };

    it('災害は空いた番号の小さいマスへ。同じ種類が埋まっていれば箱へ戻る', () => {
        const game = makeGame(2);
        HAZARD_SPOTS.flood.forEach(id => { game.state.spots[id] = null; });
        foresight(game, { t: 'hazard', type: 'flood', hand: 'g', vp: 4 });
        expect(game.state.spots.flood1.vp).toBe(4);
        HAZARD_SPOTS.flood.forEach(id => { game.state.spots[id] = { t: 'hazard', type: 'flood', hand: 'b', vp: 2 }; });
        foresight(game, { t: 'hazard', type: 'flood', hand: 'g', vp: 3 });
        expect(HAZARD_SPOTS.flood.map(id => game.state.spots[id].vp)).toEqual([2, 2, 2, 2]);
    });

    it('ティーピーは、空いた中でいちばん金額の小さい場所に置く', () => {
        const game = makeGame(2);
        TRADE_SPOTS.forEach(id => { game.state.spots[id] = null; });
        game.state.spots.Tm3 = { t: 'teepee', color: 'blue' };
        foresight(game, { t: 'teepee', color: 'green' });
        expect(game.state.spots.Tm2).toEqual({ t: 'teepee', color: 'green' });
    });
});

describe('通行料とアクション', () => {
    it('手の通行料は人数で変わる（緑・黒）', () => {
        const toll = (n, hand) => {
            const game = makeGame(n);
            game.state.spots.flood1 = { t: 'hazard', type: 'flood', hand, vp: 2 };
            return tollOf(game.state, 0, 'flood1').amount;
        };
        expect([2, 3, 4].map(n => toll(n, 'g'))).toEqual([2, 2, 1]);
        expect([2, 3, 4].map(n => toll(n, 'b'))).toEqual([2, 1, 2]);
    });

    it('同じ品種2枚を捨てるときは、得点の低いものから', () => {
        const game = makeGame(2);
        standAt(game, 0, 'F');
        const p = game.state.players[0];
        const highlands = MARKET_IDS.filter(id => card(id).breed === 'highland');
        const low = highlands.filter(id => card(id).vp === 3).slice(0, 2);
        const high = highlands.find(id => card(id).vp === 5);
        p.hand = [high, ...low];
        p.money = 0;
        apply(game, 0, { type: 'local', index: 0 });
        apply(game, 0, { type: 'choose', breed: 'highland' });
        expect(game.state.players[0].hand).toEqual([high]);
        expect(game.state.players[0].money).toBe(4);
    });

    it('自分がいる建物を建て替えても、新しい建物のアクションはその場で使えない', () => {
        const game = makeGame(2);
        standAt(game, 0, 'A1');
        game.state.spots.A1 = { t: 'building', owner: 0, n: 1 };
        const p = game.state.players[0];
        p.buildings = [5];
        p.workers.craftsman = 3;
        p.money = 10;
        game.state.turn.queue = [{ p: 'workerBonus', bonus: 'cheapBuild', optional: true }];
        expect(buildOptions(game.state, 0, 1).some(o => o.spot === 'A1' && o.tile === 5 && o.cost === 2)).toBe(true);
        apply(game, 0, { type: 'choose', tile: 5, spot: 'A1' });
        expect(localActions(game.state, 0)).toHaveLength(2);
        expect(canStart(game.state, 0, localActions(game.state, 0)[1])).toBe(true);
        expect(game.applyCommand(0, { type: 'local', index: 1 })).toBe(false);
    });

    it('終点に着いたら後ろへ戻して$3', () => {
        const game = makeGame(2);
        setTurn(game, 0, 'act');
        game.state.players[0].money = 0;
        game.state.turn.queue = [{ p: 'back39', optional: false }];
        game.state.players[0].engine = 39;
        apply(game, 0, { type: 'choose', to: 20 });
        expect([game.state.players[0].engine, game.state.players[0].money]).toEqual([20, 3]);
    });
});

describe('円盤と終わり', () => {
    it('残りが手札の上限の円盤だけで $5 がなければ、駅の円盤を使える', () => {
        const game = makeGame(2);
        setTurn(game, 0, 'act');
        const p = game.state.players[0];
        Object.keys(p.discs).forEach(k => { p.discs[k] = k === 'hand' ? 1 : 0; });
        game.state.stations[0].discs = [0];
        p.money = 2;
        game.state.turn.queue = [{ p: 'upgrade', station: 1, optional: true }];
        apply(game, 0, { type: 'choose', disc: 'station', master: null });
        expect(game.state.stations[0].discs).toEqual([]);
        expect(game.state.stations[1].discs).toEqual([0]);
        expect(game.state.players[0].discs.hand).toBe(1);
        expect(game.state.players[0].money).toBe(0);
    });

    it('外せる円盤があるうちは、駅の円盤は使えない', () => {
        const game = makeGame(2);
        setTurn(game, 0, 'act');
        game.state.players[0].money = 20;
        game.state.stations[0].discs = [0];
        game.state.turn.queue = [{ p: 'upgrade', station: 1, optional: true }];
        expect(game.applyCommand(0, { type: 'choose', disc: 'station', master: null })).toBe(false);
    });

    it('求人市場を埋めた人のあと、ほかの2人が1回ずつで終わる。同点は分け合う', () => {
        const game = makeGame(3);
        setTurn(game, 0, 'act');
        game.state.end = { by: 0, left: null };
        game.state.players.forEach((p) => { emptyPlayer(game, p.seat); p.loc = 'A'; });
        for (const seat of [0, 1, 2]) {
            expect(game.isOver()).toBe(false);
            setTurn(game, seat, 'act');
            apply(game, seat, { type: 'end' });
        }
        expect(game.isOver()).toBe(true);
        const totals = [0, 1, 2].map(i => scoreOf(game.state, i).total);
        expect(game.winners).toEqual(totals.flatMap((v, i) => (v === Math.max(...totals) ? [i] : [])));
    });

    it('市場の牛は、カウボーイ1人で2枚足せる', () => {
        const game = makeGame(2);
        standAt(game, 0, 'E');
        setHand(game, 0, ['angus']);
        const before = game.state.market.length;
        apply(game, 0, { type: 'local', index: 1 });
        apply(game, 0, { type: 'choose', option: 'refill' });
        expect(game.state.market).toHaveLength(before + 2);
        expect(game.state.turn.queue).toHaveLength(0);
    });
});

describe('版のない記録（前の決まり）', () => {
    it('手札の上限の円盤が残っていれば、$5 がなくても駅の円盤は使えない', () => {
        const game = makeGame(2);
        delete game.state.rules;
        setTurn(game, 0, 'act');
        const p = game.state.players[0];
        Object.keys(p.discs).forEach(k => { p.discs[k] = k === 'hand' ? 1 : 0; });
        game.state.stations[0].discs = [0];
        p.money = 2;
        game.state.turn.queue = [{ p: 'upgrade', station: 1, optional: true }];
        expect(game.applyCommand(0, { type: 'choose', disc: 'station', master: null })).toBe(false);
    });
});
