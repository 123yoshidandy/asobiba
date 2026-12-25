import { describe, it, expect } from 'vitest';
import {
    stepLimit, handLimit, tollOf, buildOptions, hireOptions, auxOptions, localActions, scoreOf, ranking
} from '../public/js/rules.js';
import { CITIES, TRADE_SPOTS, HAZARD_SPOTS } from '../public/js/data.js';
import { makeGame, setTurn, standAt, setHand, apply, snapshot } from './helpers.js';

const noCities = () => Object.fromEntries(CITIES.map(c => [c.id, 0]));
// 配達の手前（手札は breeds の牛だけ）
function atDelivery(breeds, engine = 0) {
    const game = makeGame(2, 8);
    setHand(game, 0, breeds);
    setTurn(game, 0, 'kc');
    game.state.turn.queue = [{ p: 'deliver', optional: false }];
    Object.assign(game.state.players[0], { money: 10, engine });
    return game;
}
// 断られて、状態が変わらないことを確かめる
function refused(game, seat, command) {
    const before = snapshot(game);
    expect(game.applyCommand(seat, command)).toBe(false);
    expect(snapshot(game)).toBe(before);
}

describe('人数と円盤で変わる上限', () => {
    it('歩数の円盤を2つ外すと、2人は5歩・3人は6歩・4人は7歩', () => {
        const limits = [2, 3, 4].map((n) => {
            const game = makeGame(n);
            const p = game.state.players[0];
            p.discs.step1 = 0;
            p.discs.step2 = 0;
            return stepLimit(game.state, p);
        });
        expect(limits).toEqual([5, 6, 7]);
    });

    it('手札の上限は4枚で、手札の円盤を外すたびに1枚増える', () => {
        const p = makeGame(2).state.players[0];
        expect(handLimit(p)).toBe(4);
        p.discs.hand = 1;
        expect(handLimit(p)).toBe(5);
        p.discs.hand = 0;
        expect(handLimit(p)).toBe(6);
    });

    it('手番の終わりに、手札の上限まで引き足す', () => {
        const game = makeGame(2);
        standAt(game, 0, 'A');
        setHand(game, 0, ['angus']);
        game.state.players[0].discs.hand = 0;
        apply(game, 0, { type: 'end' });
        expect(game.state.players[0].hand).toHaveLength(6);
    });
});

describe('通行料と場所', () => {
    it('自分の建物は通行料なし。緑と黒の手がある建物は、両方の分を持ち主へ', () => {
        const game = makeGame(3);
        game.state.spots.A1 = { t: 'building', owner: 1, n: 7 };
        expect(tollOf(game.state, 1, 'A1')).toBe(null);
        expect(tollOf(game.state, 0, 'A1')).toEqual({ amount: 3, to: 1 });
    });

    it('ほかの人の建物では、建物のアクションは使えず、補助アクションは1つだけ', () => {
        const game = makeGame(2);
        standAt(game, 0, 'A1');
        game.state.spots.A1 = { t: 'building', owner: 1, n: 1 };
        expect(localActions(game.state, 0)).toHaveLength(0);
        refused(game, 0, { type: 'local', index: 0 });
        apply(game, 0, { type: 'aux', kind: 'money' });
        refused(game, 0, { type: 'aux', kind: 'money' });
    });

    it('建物のアクションは、同じものを2回使えない', () => {
        const game = makeGame(2);
        standAt(game, 0, 'A1');
        game.state.spots.A1 = { t: 'building', owner: 0, n: 1 };
        game.state.players[0].money = 0;
        apply(game, 0, { type: 'local', index: 0 });
        refused(game, 0, { type: 'local', index: 0 });
    });

    it('森のアクションは、森に接する自分の建物1つにつき$2', () => {
        const game = makeGame(2);
        standAt(game, 0, 'A1');
        game.state.spots.A1 = { t: 'building', owner: 0, n: 1 };
        game.state.spots.B1 = { t: 'building', owner: 0, n: 2 };
        game.state.spots.E1 = { t: 'building', owner: 0, n: 3 };
        game.state.spots.E2 = { t: 'building', owner: 1, n: 4 };
        game.state.players[0].money = 0;
        apply(game, 0, { type: 'local', index: 0 });
        expect(game.state.players[0].money).toBe(4);
    });
});

describe('補助アクション', () => {
    it('お金と引き直しは円盤を外すと2倍まで、ほかの3つは円盤を外すまで使えない', () => {
        const game = makeGame(2);
        standAt(game, 0, 'A');
        const p = game.state.players[0];
        expect(auxOptions(game.state, 0, true).map(o => o.kind)).toEqual(['money', 'draw']);
        p.discs.auxMoney = 0;
        expect(auxOptions(game.state, 0, true).filter(o => o.kind === 'money')).toEqual([{ kind: 'money', double: false }, { kind: 'money', double: true }]);
    });

    it('証明書の補助アクションは、$1払い機関車を1つ戻して証明書+1', () => {
        const game = makeGame(2);
        standAt(game, 0, 'A');
        Object.assign(game.state.players[0], { money: 5, engine: 3 });
        game.state.players[0].discs.auxCert = 1;
        apply(game, 0, { type: 'aux', kind: 'cert' });
        refused(game, 0, { type: 'choose', to: 1 });
        apply(game, 0, { type: 'choose', to: 2 });
        const p = game.state.players[0];
        expect([p.money, p.engine, p.cert]).toEqual([4, 2, 1]);
    });

    it('除くの補助アクションで除いたカードは、デッキから抜ける', () => {
        const game = makeGame(2);
        standAt(game, 0, 'A');
        const p = game.state.players[0];
        p.engine = 3;
        p.discs.auxRemove = 1;
        const [id] = p.hand;
        const owned = p.deck.length + p.hand.length + p.discard.length;
        apply(game, 0, { type: 'aux', kind: 'remove' });
        apply(game, 0, { type: 'choose', to: 2, cards: [id] });
        const after = game.state.players[0];
        expect(after.removed).toEqual([id]);
        expect(after.deck.length + after.hand.length + after.discard.length).toBe(owned - 1);
    });

    it('引き直しは、引いた数だけちょうど捨てる', () => {
        const game = makeGame(2);
        standAt(game, 0, 'A');
        apply(game, 0, { type: 'aux', kind: 'draw' });
        expect(game.state.players[0].hand).toHaveLength(5);
        const hand = game.state.players[0].hand;
        refused(game, 0, { type: 'choose', cards: hand.slice(0, 2) });
        refused(game, 0, { type: 'skip' });
        apply(game, 0, { type: 'choose', cards: [hand[0]] });
        expect(game.state.players[0].hand).toHaveLength(4);
    });
});

describe('雇用・建物・災害・交易の条件', () => {
    it('同じ種類の労働者は6人まで', () => {
        const game = makeGame(2);
        const p = game.state.players[0];
        p.money = 100;
        p.workers = { cowboy: 6, craftsman: 6, engineer: 6 };
        expect(hireOptions(game.state, 0, 0)).toHaveLength(0);
        p.workers.cowboy = 5;
        expect(hireOptions(game.state, 0, 0).every(h => h.w === 'cowboy')).toBe(true);
    });

    it('建て替えは自分の番号の小さい建物だけ。ほかの人の建物には建てられない', () => {
        const game = makeGame(2);
        const p = game.state.players[0];
        p.money = 100;
        p.workers.craftsman = 6;
        p.buildings = [3];
        game.state.spots.A1 = { t: 'building', owner: 1, n: 1 };
        game.state.spots.A2 = { t: 'building', owner: 0, n: 5 };
        game.state.spots.A3 = { t: 'building', owner: 0, n: 1 };
        const spots = buildOptions(game.state, 0, 2).map(o => o.spot);
        expect(spots.filter(s => ['A1', 'A2', 'A3'].includes(s))).toEqual(['A3']);
    });

    it('中立の建物Fの災害除去は$7。$6では始められない', () => {
        const game = makeGame(2);
        standAt(game, 0, 'F');
        game.state.spots.flood1 = { t: 'hazard', type: 'flood', hand: 'g', vp: 4 };
        game.state.players[0].money = 6;
        refused(game, 0, { type: 'local', index: 1 });
        game.state.players[0].money = 7;
        apply(game, 0, { type: 'local', index: 1 });
        apply(game, 0, { type: 'choose', hazard: 'flood1' });
        expect(game.state.players[0].money).toBe(0);
        expect(game.state.spots.flood1).toBe(null);
        expect(game.state.players[0].hazards).toEqual([{ type: 'flood', vp: 4 }]);
    });

    it('払うお金が足りないティーピーとは交易できない', () => {
        const game = makeGame(2);
        standAt(game, 0, 'D');
        TRADE_SPOTS.forEach(id => { game.state.spots[id] = null; });
        game.state.spots.Tm3 = { t: 'teepee', color: 'blue' };
        game.state.players[0].money = 2;
        apply(game, 0, { type: 'local', index: 0 });
        refused(game, 0, { type: 'choose', option: 'trade', teepee: 'Tm3' });
        game.state.players[0].money = 3;
        apply(game, 0, { type: 'choose', option: 'trade', teepee: 'Tm3' });
        expect(game.state.players[0].money).toBe(0);
        expect(game.state.players[0].teepees).toEqual(['blue']);
    });
});

describe('配達とカンザスシティ', () => {
    it('手札の繁殖値で届かない都市は断る。恒久の証明書は使っても減らず足せる', () => {
        const game = atDelivery(['jersey', 'dutch']);
        refused(game, 0, { type: 'choose', certs: 0, city: 'wichita', disc: 'auxMoney' });
        game.state.players[0].masters = ['m3'];
        apply(game, 0, { type: 'choose', certs: 0, city: 'wichita', disc: 'auxMoney' });
        expect(game.state.players[0].masters).toEqual(['m3']);
        expect(game.state.players[0].cities.wichita).toBe(1);
    });

    it('サンフランシスコだけは、何度でも配達できる', () => {
        const game = atDelivery(['holstein', 'swiss', 'ayrshire', 'highland', 'longhorn'], 39);
        game.state.players[0].cities.sf = 1;
        apply(game, 0, { type: 'choose', certs: 0, city: 'sf', disc: 'auxMoney' });
        expect(game.state.players[0].cities.sf).toBe(2);
    });

    it('運賃は、収入を受け取ったあとのお金から払う', () => {
        const game = atDelivery(['holstein', 'swiss', 'ayrshire', 'highland']);
        game.state.players[0].money = 0;
        // 所持金$0でも、収入$13からサンタフェまでの×4か所分を払える
        apply(game, 0, { type: 'choose', certs: 0, city: 'santafe', disc: 'auxMoney' });
        expect(game.state.players[0].money).toBe(13 - 4);
    });

    it('カンザスシティの手番のあとは出発点に戻り、先読みを補充する', () => {
        const game = atDelivery(['jersey']);
        game.state.foresight[0] = [null, game.state.foresight[0][1]];
        apply(game, 0, { type: 'choose', certs: 0, city: 'topeka', disc: 'auxMoney' });
        expect(game.state.players[0].loc).toBe('start');
        expect(game.state.foresight[0].every(Boolean)).toBe(true);
        expect(game.state.turn.seat).toBe(1);
    });

    it('カンザスシティでは目標カードを出せない', () => {
        const game = atDelivery(['jersey']);
        game.state.players[0].hand.push('o1');
        refused(game, 0, { type: 'objective', card: 'o1' });
    });
});

describe('終了時の得点と順位', () => {
    it('駅の得点は円盤を置いた駅の合計、災害と牛はその得点の合計', () => {
        const game = makeGame(2);
        const p = game.state.players[0];
        Object.assign(p, { money: 0, deck: ['mholstein1-0'], hand: ['mhighland5-0'], discard: [], objectives: [], cities: noCities() });
        game.state.stations[0].discs = [0];
        game.state.stations[9].discs = [1, 0];
        p.hazards = [{ type: 'flood', vp: 4 }, { type: 'rockfall', vp: 3 }];
        HAZARD_SPOTS.flood.forEach(id => { game.state.spots[id] = null; });
        const s = scoreOf(game.state, 0);
        expect([s.stations, s.hazards, s.cattle]).toEqual([10, 7, 6]);
        expect(s.total).toBe(23);
    });

    it('同点は同じ順位になる', () => {
        const game = makeGame(3);
        game.state.players.forEach((p) => {
            Object.assign(p, { money: p.seat === 2 ? 0 : 50, deck: [], hand: [], discard: [], objectives: [] });
        });
        expect(ranking(game.state).map(r => r.rank)).toEqual([1, 1, 3]);
    });
});
