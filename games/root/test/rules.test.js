import { describe, it, expect } from 'vitest';
import { CLEARINGS, CARDS } from '../public/js/data.js';
import { makeGame, finishSetup, clearMap, setTurn, fixDice } from './helpers.js';

const cardId = (key) => CARDS.find(c => c.key === key).id;
const ofSuit = (suit, n) => CARDS.filter(c => c.suit === suit && c.kind !== 'dominance').slice(0, n).map(c => c.id);
const item = (type, extra = {}) => ({ type, exhausted: false, damaged: false, ...extra });

function board(factions, seed) {
    const game = finishSetup(makeGame(factions, seed));
    clearMap(game);
    game.players.forEach(p => { p.score = 0; p.hand = []; p.effects = []; });
    return game;
}

describe('放浪者', () => {
    it('同調している空き地へ入るだけでは、憤激は起きない（駒は兵ではない）', () => {
        const game = board();
        game.map[4].tokens = [{ faction: 'alliance', kind: 'sympathy' }];
        setTurn(game, 'vagabond', 'birdsong');
        game.fs.vagabond.clearing = 0;
        game.fs.vagabond.forest = null;
        const seat = game.seatOf.vagabond;
        game.players[seat].hand = ofSuit('rabbit', 2);
        const supporters = game.fs.alliance.supporters.length;
        expect(game.applyCommand(seat, { type: 'slip', clearing: 4, forest: null })).toBe(true);
        expect(game.players[seat].hand).toHaveLength(2);
        expect(game.fs.alliance.supporters).toHaveLength(supporters);
    });

    it('使用済みのお茶は、戻る数を増やさない。表向きのお茶は1つにつき2つ', () => {
        const game = board();
        const vb = game.fs.vagabond;
        const boots = () => Array.from({ length: 8 }, () => item('boot', { exhausted: true }));
        vb.items = [item('tea', { exhausted: true }), ...boots()];
        game.vbRefresh();
        expect(vb.items.filter(i => !i.exhausted)).toHaveLength(3);
        vb.items = [item('tea'), ...boots()];
        game.vbRefresh();
        expect(vb.items.filter(i => i.type === 'boot' && !i.exhausted)).toHaveLength(5);
    });

    it('夕方に引く枚数は、表向きの金貨だけ増える（3つまで）', () => {
        const drawn = (items) => {
            const game = board();
            const seat = game.seatOf.vagabond;
            setTurn(game, 'vagabond', 'evening');
            game.fs.vagabond.items = items;
            game.next();
            return game.players[seat].hand.length;
        };
        expect(drawn([item('coins', { exhausted: true })])).toBe(1);
        expect(drawn([item('coins'), item('coins'), item('coins'), item('coins')])).toBe(4);
    });

    it('持てる数は、置き場の外（使用済み・傷んだ袋なども）を数えて 6＋置き場の袋×2', () => {
        const game = board();
        const vb = game.fs.vagabond;
        vb.items = [...Array.from({ length: 7 }, () => item('boot')), item('bag', { exhausted: true })];
        game.vbCheckCapacity();
        expect(vb.items).toHaveLength(6);
        vb.items = [...Array.from({ length: 8 }, () => item('boot')), item('bag')];
        game.vbCheckCapacity();
        expect(vb.items).toHaveLength(9);
    });

    it('暴動に巻き込まれると、アイテムが3つ傷む', () => {
        const game = board();
        game.fs.vagabond.clearing = 4;
        game.fs.vagabond.items = ['boot', 'torch', 'tea', 'sword'].map(t => item(t));
        game.removeAllEnemies(4, 'alliance');
        expect(game.fs.vagabond.items.filter(i => i.damaged)).toHaveLength(3);
    });

    it('連合（支配のカード）は4人の対局だけ', () => {
        const can = (factions) => {
            const game = board(factions);
            const seat = game.seatOf.vagabond;
            setTurn(game, 'vagabond', 'daylight');
            game.players[seat].score = 12;
            game.players[seat].hand = [cardId('dominance-fox')];
            return game.legalActions(seat).some(a => a.type === 'dominance');
        };
        expect(can(['marquise', 'eyrie', 'alliance', 'vagabond'])).toBe(true);
        expect(can(['marquise', 'eyrie', 'vagabond'])).toBe(false);
    });

    it('敵対していない陣営の兵2体を除くと、敵対させた1体を除いた1点が悪名で入る', () => {
        const game = board();
        const seat = game.seatOf.vagabond;
        setTurn(game, 'vagabond', 'daylight');
        game.fs.vagabond.clearing = 4;
        game.fs.vagabond.forest = null;
        game.fs.vagabond.items = [item('sword'), item('sword')];
        game.map[4].warriors = { marquise: 2 };
        fixDice(game, [3, 0]);
        expect(game.applyCommand(seat, { type: 'battle', clearing: 4, defender: 'marquise' })).toBe(true);
        expect(game.warriors(4, 'marquise')).toBe(0);
        expect(game.fs.vagabond.relations.marquise).toBe('hostile');
        expect(game.players[seat].score).toBe(1);
    });
});

describe('鷲の王朝', () => {
    it('人望家は兵の在庫が1体では徴兵できない（2体なら2体置く）', () => {
        const game = board();
        game.map[4].buildings = [{ faction: 'eyrie', kind: 'roost' }];
        game.map[0].warriors = { eyrie: 19 };
        setTurn(game, 'eyrie', 'daylight', 'resolve');
        game.fs.eyrie.leader = 'charismatic';
        game.fs.eyrie.decree = { recruit: [{ card: null, suit: 'bird', vizier: true }], move: [], battle: [], build: [] };
        expect(game.decreeOptions()).toEqual([]);
        game.map[0].warriors.eyrie = 18;
        expect(game.decreeOptions()).toEqual([{ type: 'recruit', clearing: 4 }]);
    });

    it('新しい止まり木は、建物や同調者ではなく兵の一番少ない空き地', () => {
        const game = board();
        CLEARINGS.forEach((c, id) => { game.map[id].warriors = { marquise: id === 4 || id === 6 ? 1 : 3 }; });
        game.map[4].tokens = [{ faction: 'marquise', kind: 'wood' }, { faction: 'marquise', kind: 'wood' }];
        game.map[6].warriors = { marquise: 1, alliance: 1 };
        expect(game.newRoostCandidates()).toEqual([4]);
    });

    it('暴君は、放浪者のアイテムを傷めても点を得ない', () => {
        const game = board();
        const seat = game.seatOf.eyrie;
        setTurn(game, 'eyrie', 'daylight', 'resolve');
        game.fs.eyrie.leader = 'despot';
        game.fs.vagabond.clearing = 4;
        game.fs.vagabond.forest = null;
        game.fs.vagabond.items = [item('boot'), item('torch')];
        game.map[4].warriors = { eyrie: 3 };
        fixDice(game, [3, 0]);
        game.startBattle('eyrie', 4, 'vagabond');
        expect(game.fs.vagabond.items.some(i => i.damaged)).toBe(true);
        expect(game.players[seat].score).toBe(0);
    });
});

describe('森林連合と建物', () => {
    it('最後の拠点を失うと、印の合う支持者（鳥を含む）を捨て、残りは5枚まで', () => {
        const game = board();
        game.map[4].buildings = [{ faction: 'alliance', kind: 'base', suit: CLEARINGS[4].suit }];
        game.fs.alliance.officers = 3;
        game.fs.alliance.supporters = [...ofSuit('bird', 2), ...ofSuit('fox', 6)];
        game.removeBuilding(4, 0, 'marquise');
        expect(game.fs.alliance.supporters).toHaveLength(5);
        expect(game.fs.alliance.supporters).toEqual(ofSuit('fox', 5));
        expect(game.fs.alliance.officers).toBe(1);
        expect(game.players[game.seatOf.marquise].score).toBe(1);
    });

    it('拠点が残っていれば、支持者は5枚より多くてよい', () => {
        const game = board();
        game.map[4].buildings = [{ faction: 'alliance', kind: 'base', suit: 'rabbit' }];
        game.map[0].buildings = [{ faction: 'alliance', kind: 'base', suit: 'fox' }];
        game.fs.alliance.supporters = ofSuit('mouse', 8);
        game.removeBuilding(4, 0, 'marquise');
        expect(game.fs.alliance.supporters).toHaveLength(8);
    });

    it('止まり木の点は数で決まる（6つと7つは4点と5点）', () => {
        const score = (n) => {
            const game = board();
            const seat = game.seatOf.eyrie;
            setTurn(game, 'eyrie', 'daylight', 'resolve');
            for (let c = 0; c < n; c++) game.map[c].buildings.push({ faction: 'eyrie', kind: 'roost' });
            game.startEvening();
            return game.players[seat].score;
        };
        expect([1, 3, 6, 7].map(score)).toEqual([0, 2, 4, 5]);
    });

    it('侯爵家の徴兵所が3つ・5つで、引く枚数が2枚・3枚になる', () => {
        const drawn = (n) => {
            const game = board();
            const seat = game.seatOf.marquise;
            setTurn(game, 'marquise', 'evening');
            for (let c = 0; c < n; c++) game.map[c].buildings.push({ faction: 'marquise', kind: 'recruiter' });
            game.next();
            return game.players[seat].hand.length;
        };
        expect([2, 3, 5].map(drawn)).toEqual([1, 2, 3]);
    });
});

describe('工兵', () => {
    it('攻撃側の兵が出目の打撃ちょうどでも、建物に届くなら使う', () => {
        const g = finishSetup(makeGame(['marquise', 'eyrie']));
        clearMap(g);
        g.map[0].warriors = { marquise: 1, eyrie: 2 };
        g.map[0].buildings = [{ faction: 'marquise', kind: 'sawmill' }];
        const defender = g.players[g.seatOf.eyrie];
        defender.hand = [];
        defender.effects = [CARDS.find(card => card.effect === 'sappers').id];
        setTurn(g, 'marquise', 'daylight');
        fixDice(g, [1, 1]);
        g.startBattle('marquise', 0, 'eyrie');
        expect(defender.effects).toEqual([]);
        expect(g.map[0].buildings).toEqual([]);
    });
});

describe('版のない記録（前の決まり）', () => {
    it('放浪者が同調している空き地に入ると憤激が起き、お茶は使用済みでも数える', () => {
        const game = board();
        game.rulesVersion = 1;
        game.map[4].tokens = [{ faction: 'alliance', kind: 'sympathy' }];
        game.players[game.seatOf.vagabond].hand = ofSuit('rabbit', 2);
        game.vbMoveTo(4, null);
        expect(game.players[game.seatOf.vagabond].hand).toHaveLength(1);
        game.fs.vagabond.items = [item('tea', { exhausted: true }), ...Array.from({ length: 8 }, () => item('boot', { exhausted: true }))];
        game.vbRefresh();
        expect(game.fs.vagabond.items.filter(i => !i.exhausted)).toHaveLength(5);
    });
});
