import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { CARDS, LEADERS } from '../public/js/data.js';
import { makeGame, players, finishSetup, clearMap, setTurn, fixDice, snapshot } from './helpers.js';

const cardId = (key) => CARDS.find(c => c.key === key).id;
const ofSuit = (suit, n) => CARDS.filter(c => c.suit === suit && c.kind !== 'dominance').slice(0, n).map(c => c.id);
const item = (type, extra = {}) => ({ type, exhausted: false, damaged: false, ...extra });

// 準備を済ませてから、地図・手札・点を空にした盤
function board(factions, seed) {
    const game = finishSetup(makeGame(factions, seed));
    clearMap(game);
    game.players.forEach(p => { p.score = 0; p.hand = []; p.effects = []; });
    return game;
}
const types = (game, seat, type) => game.legalActions(seat).filter(a => a.type === type);

describe('侯爵家の上限', () => {
    it('徴兵は、手番に1回だけ。徴兵所1つにつき兵1体', () => {
        const game = board(['marquise', 'eyrie']);
        const seat = game.seatOf.marquise;
        game.map[4].buildings = [{ faction: 'marquise', kind: 'recruiter' }];
        game.map[5].buildings = [{ faction: 'marquise', kind: 'recruiter' }];
        setTurn(game, 'marquise', 'daylight');
        expect(game.applyCommand(seat, { type: 'recruit', clearing: null })).toBe(true);
        expect(game.warriorsOnMap('marquise')).toBe(2);
        const before = snapshot(game);
        expect(game.applyCommand(seat, { type: 'recruit', clearing: null })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('徴兵は、在庫の兵の数まで（25体のうち24体が地図にあれば1体）', () => {
        const game = board(['marquise', 'eyrie']);
        const seat = game.seatOf.marquise;
        game.map[4].buildings = [{ faction: 'marquise', kind: 'recruiter' }];
        game.map[5].buildings = [{ faction: 'marquise', kind: 'recruiter' }];
        game.map[0].warriors = { marquise: 24 };
        setTurn(game, 'marquise', 'daylight');
        game.applyCommand(seat, { type: 'recruit', clearing: null });
        expect(game.warriorsOnMap('marquise')).toBe(25);
    });

    it('鳥の歌の製材所の木材は、8個が上限', () => {
        const game = board(['marquise', 'eyrie']);
        game.map[4].buildings = [{ faction: 'marquise', kind: 'sawmill' }, { faction: 'marquise', kind: 'sawmill' }];
        game.map[5].tokens = Array.from({ length: 7 }, () => ({ faction: 'marquise', kind: 'wood' }));
        game.startTurn(game.seatOf.marquise);
        expect(game.tokenCount('marquise', 'wood')).toBe(8);
    });

    it('行動は3回まで。鳥のカードを使うと1回増える', () => {
        const game = board(['marquise', 'eyrie']);
        const seat = game.seatOf.marquise;
        setTurn(game, 'marquise', 'daylight');
        game.tt.actions = 0;
        game.map[4].warriors = { marquise: 1, eyrie: 1 };
        game.players[seat].hand = [cardId('ambush-bird')];
        expect(types(game, seat, 'battle')).toHaveLength(0);
        expect(game.applyCommand(seat, { type: 'hawks', card: cardId('ambush-bird') })).toBe(true);
        expect(game.tt.actions).toBe(1);
        expect(types(game, seat, 'battle')).toHaveLength(1);
    });
});

describe('鷲の王朝の布告と混乱', () => {
    const eyrie = () => {
        const game = board(['eyrie', 'alliance']);
        const seat = game.seatOf.eyrie;
        game.fs.eyrie.decree = { recruit: [], move: [], battle: [], build: [] };
        game.map[4].buildings = [{ faction: 'eyrie', kind: 'roost' }];
        setTurn(game, 'eyrie', 'birdsong', 'decree');
        return { game, seat };
    };

    it('布告に足せるのは1〜2枚で、鳥は1枚まで', () => {
        const { game, seat } = eyrie();
        const [bird1, bird2] = ofSuit('bird', 2);
        const [fox] = ofSuit('fox', 1);
        game.players[seat].hand = [bird1, bird2, fox];
        expect(types(game, seat, 'next')).toHaveLength(0);
        game.applyCommand(seat, { type: 'decree', card: bird1, column: 'move' });
        const before = snapshot(game);
        expect(game.applyCommand(seat, { type: 'decree', card: bird2, column: 'move' })).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(types(game, seat, 'next')).toHaveLength(1);
        expect(game.applyCommand(seat, { type: 'decree', card: fox, column: 'build' })).toBe(true);
        expect(game.phase).toBe('daylight');
    });

    it('退いた指導者は選べない。4人とも退いたら、いま退いた人も含めて全員から選べる', () => {
        const game = board(['marquise', 'eyrie']);
        const names = Object.keys(LEADERS);
        setTurn(game, 'eyrie', 'daylight');
        names.forEach((leader, i) => {
            game.fs.eyrie.leader = leader;
            game.turmoil();
            expect(game.availableLeaders()).toEqual(i < names.length - 1 ? names.slice(i + 1) : names);
        });
    });

    it('混乱の失点で、得点は0より下がらない', () => {
        const { game, seat } = eyrie();
        game.players[seat].score = 1;
        game.fs.eyrie.decree.build = ofSuit('bird', 3).map(card => ({ card, suit: 'bird', vizier: false }));
        game.turmoil();
        expect(game.players[seat].score).toBe(0);
    });

    it('混乱の記録には、実際に失った点を書く', () => {
        const { game, seat } = eyrie();
        game.players[seat].score = 1;
        game.fs.eyrie.decree.build = ofSuit('bird', 3).map(card => ({ card, suit: 'bird', vizier: false }));
        game.turmoil();
        expect(JSON.stringify(game.logs)).toContain('混乱に陥りました（1点を失う）');
    });

    it('混乱では、宰相は布告に残り、足したカードは捨て札になる', () => {
        const { game } = eyrie();
        const [fox] = ofSuit('fox', 1);
        const vizier = { card: null, suit: 'bird', vizier: true };
        game.fs.eyrie.decree.move = [vizier, { card: fox, suit: 'fox', vizier: false }];
        game.turmoil();
        expect(game.fs.eyrie.decree.move).toEqual([vizier]);
        expect(game.discardPile).toContain(fox);
    });

    it('止まり木がないと、鳥の歌で兵の少ない空き地に止まり木と兵3体を置く', () => {
        const game = board(['eyrie', 'alliance']);
        const seat = game.seatOf.eyrie;
        game.players[seat].hand = ofSuit('fox', 1);
        setTurn(game, 'eyrie', 'birdsong', 'decree');
        game.applyCommand(seat, { type: 'decree', card: game.players[seat].hand[0], column: 'move' });
        if (game.step === 'decree') game.applyCommand(seat, { type: 'next' });
        expect(game.step).toBe('newRoost');
        game.applyCommand(seat, { type: 'newRoost', clearing: 4 });
        expect(game.hasBuilding(4, 'eyrie', 'roost')).toBe(true);
        expect(game.warriors(4, 'eyrie')).toBe(3);
    });

    it('司令官は、攻撃側で打撃が1つ増える', () => {
        const hits = (leader) => {
            const game = board(['eyrie', 'alliance']);
            game.fs.eyrie.leader = leader;
            game.map[4].warriors = { eyrie: 3, alliance: 5 };
            setTurn(game, 'eyrie', 'daylight', 'resolve');
            fixDice(game, [1, 0]);
            game.startBattle('eyrie', 4, 'alliance');
            return 5 - game.warriors(4, 'alliance');
        };
        // 森林連合が守るので、攻撃側は小さい目（0）を使う
        expect(hits('commander') - hits('builder')).toBe(1);
    });
});

describe('森林連合', () => {
    it('拠点がないうちは、支持者は5枚まで。6枚目は捨て札になる', () => {
        const game = board(['marquise', 'alliance']);
        const [a, b, c, d, e, f] = ofSuit('fox', 6);
        game.fs.alliance.supporters = [a, b, c, d, e];
        game.addSupporter(f);
        expect(game.fs.alliance.supporters).toEqual([a, b, c, d, e]);
        expect(game.discardPile).toContain(f);
        game.map[4].buildings = [{ faction: 'alliance', kind: 'base', suit: 'rabbit' }];
        game.addSupporter(f);
        expect(game.fs.alliance.supporters).toHaveLength(6);
    });

    it('暴動は、同じ印の支持者が2枚要る。同じ印の拠点がすでにあると起こせない', () => {
        const game = board(['marquise', 'alliance']);
        const seat = game.seatOf.alliance;
        game.map[4].tokens = [{ faction: 'alliance', kind: 'sympathy' }];
        setTurn(game, 'alliance', 'birdsong');
        game.fs.alliance.supporters = ofSuit('rabbit', 1);
        expect(types(game, seat, 'revolt')).toHaveLength(0);
        game.fs.alliance.supporters = ofSuit('rabbit', 2);
        expect(types(game, seat, 'revolt')).toHaveLength(1);
        game.map[3].buildings = [{ faction: 'alliance', kind: 'base', suit: 'rabbit' }];
        expect(types(game, seat, 'revolt')).toHaveLength(0);
    });

    it('同調は、同調している空き地の隣にだけ広げられる', () => {
        const game = board(['marquise', 'alliance']);
        game.map[0].tokens = [{ faction: 'alliance', kind: 'sympathy' }];
        game.fs.alliance.supporters = ofSuit('bird', 5);
        setTurn(game, 'alliance', 'birdsong');
        expect(game.spreadOptions().map(a => a.clearing)).toEqual([4, 8, 9]);
    });

    it('本拠のある空き地には、同調を広げられない', () => {
        const game = board(['marquise', 'alliance']);
        game.map[4].tokens = [{ faction: 'marquise', kind: 'keep' }];
        game.map[0].tokens = [{ faction: 'alliance', kind: 'sympathy' }];
        game.fs.alliance.supporters = ofSuit('bird', 5);
        setTurn(game, 'alliance', 'birdsong');
        expect(game.spreadOptions().map(a => a.clearing)).toEqual([8, 9]);
    });

    it('同調を広げるたびに支持者を払い、置いた数で点が入る（1・2つ目は0点と1点、5つ目は2点）', () => {
        const place = (placed) => {
            const game = board(['marquise', 'alliance']);
            const seat = game.seatOf.alliance;
            for (let c = 0; c < placed; c++) game.map[c].tokens = [{ faction: 'alliance', kind: 'sympathy' }];
            game.fs.alliance.supporters = ofSuit('bird', 5);
            setTurn(game, 'alliance', 'birdsong');
            const target = game.spreadOptions()[0].clearing;
            game.applyCommand(seat, { type: 'spread', clearing: target });
            return [game.players[seat].score, 5 - game.fs.alliance.supporters.length];
        };
        expect(place(0)).toEqual([0, 1]);
        expect(place(1)).toEqual([1, 1]);
        expect(place(4)).toEqual([2, 2]);
    });
});

describe('憤激', () => {
    it('合う印のカードがないと、山札から支持者が1枚増える', () => {
        const game = board(['marquise', 'alliance']);
        game.map[0].warriors = { marquise: 2 };
        game.map[4].tokens = [{ faction: 'alliance', kind: 'sympathy' }];
        game.players[game.seatOf.marquise].hand = ofSuit('fox', 1);
        game.fs.alliance.supporters = [];
        const deck = game.deck.length;
        setTurn(game, 'marquise', 'daylight');
        game.applyCommand(game.turn, { type: 'move', from: 0, to: 4, count: 1 });
        expect(game.fs.alliance.supporters).toHaveLength(1);
        expect(game.deck).toHaveLength(deck - 1);
        expect(game.players[game.seatOf.marquise].hand).toHaveLength(1);
    });
});

describe('放浪者', () => {
    const vagabond = (items, factions = ['marquise', 'vagabond']) => {
        const game = board(factions);
        const vb = game.fs.vagabond;
        vb.forest = null;
        vb.clearing = 4;
        vb.items = items;
        setTurn(game, 'vagabond', 'daylight');
        return { game, vb, seat: game.seatOf.vagabond };
    };

    it('鳥の歌で戻るアイテムは、お茶がなければ3つ', () => {
        const game = board(['marquise', 'vagabond']);
        game.fs.vagabond.items = Array.from({ length: 6 }, () => item('boot', { exhausted: true }));
        game.vbRefresh();
        expect(game.fs.vagabond.items.filter(i => !i.exhausted)).toHaveLength(3);
    });

    it('敵対する陣営の兵がいる空き地へは、ブーツが2つ要る', () => {
        const { game, vb, seat } = vagabond([item('boot')]);
        vb.relations.marquise = 'hostile';
        game.map[0].warriors = { marquise: 1 };
        expect(types(game, seat, 'move').map(a => a.to)).toEqual([1]);
        vb.items = [item('boot'), item('boot')];
        game.applyCommand(seat, { type: 'move', to: 0 });
        expect(vb.items.filter(i => i.exhausted)).toHaveLength(2);
    });

    it('クエストの点は、果たした同じ印の数。引くを選ぶと2枚', () => {
        const run = (reward) => {
            const { game, vb, seat } = vagabond([item('torch'), item('tea'), item('boot')]);
            // 空き地5（番号4）はウサギ。クエスト7は「演説」（たいまつ＋お茶）
            vb.quests = [7];
            vb.questDeck = [];
            vb.completed = [6];
            game.applyCommand(seat, { type: 'quest', quest: 7, reward });
            return [game.players[seat].score, game.players[seat].hand.length];
        };
        expect(run('score')).toEqual([2, 0]);
        expect(run('draw')).toEqual([0, 2]);
    });

    it('森で夕方を迎えると、傷んだアイテムがすべて直る', () => {
        const game = board(['marquise', 'vagabond']);
        setTurn(game, 'vagabond', 'daylight');
        game.fs.vagabond.clearing = null;
        game.fs.vagabond.forest = 0;
        game.fs.vagabond.items = [item('boot', { damaged: true }), item('sword', { damaged: true })];
        game.startEvening();
        expect(game.fs.vagabond.items.some(i => i.damaged)).toBe(false);
    });

    it('クロスボウは、建物より先に兵を撃つ', () => {
        const { game, seat } = vagabond([item('crossbow')]);
        game.map[4].warriors = { marquise: 1 };
        game.map[4].buildings = [{ faction: 'marquise', kind: 'sawmill' }];
        expect(game.applyCommand(seat, { type: 'strike', target: 'marquise' })).toBe(true);
        expect(game.warriors(4, 'marquise')).toBe(0);
        expect(game.hasBuilding(4, 'marquise', 'sawmill')).toBe(true);
    });
});

describe('手番の終わりと支配', () => {
    it('夕方に手札が5枚を超えると、超えた数ちょうどを捨てて次の番になる', () => {
        const game = board(['marquise', 'eyrie']);
        const seat = game.seatOf.marquise;
        game.players[seat].hand = ofSuit('fox', 7);
        setTurn(game, 'marquise', 'evening');
        game.next();
        expect(game.step).toBe('discard');
        const hand = game.players[seat].hand;
        const before = snapshot(game);
        expect(game.applyCommand(seat, { type: 'discard', cards: hand.slice(0, 2) })).toBe(false);
        expect(game.applyCommand(seat, { type: 'discard', cards: [hand[0], hand[0], hand[1]] })).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(game.applyCommand(seat, { type: 'discard', cards: hand.slice(0, 3) })).toBe(true);
        expect(game.players[seat].hand).toHaveLength(5);
        expect(game.turn).toBe(game.seatOf.eyrie);
    });

    it('支配のカードは、9点では出せず10点で出せる', () => {
        const game = board(['marquise', 'eyrie']);
        const seat = game.seatOf.marquise;
        setTurn(game, 'marquise', 'daylight');
        game.players[seat].hand = [cardId('dominance-fox')];
        game.players[seat].score = 9;
        expect(types(game, seat, 'dominance')).toHaveLength(0);
        game.players[seat].score = 10;
        expect(types(game, seat, 'dominance')).toHaveLength(1);
    });

    it('鳥の支配は、対角の隅を2つ支配して勝つ。隣り合う隅では勝てない', () => {
        const run = (corners) => {
            const game = board(['marquise', 'eyrie']);
            const seat = game.seatOf.marquise;
            game.players[seat].dominance = cardId('dominance-bird');
            corners.forEach(c => { game.map[c].warriors = { marquise: 1 }; });
            game.startTurn(seat);
            return game.isOver();
        };
        expect(run([0, 1])).toBe(false);
        expect(run([1, 3])).toBe(true);
    });

    it('捨てられた支配のカードは、同じ印のカードを払うと手札に取れる', () => {
        const game = board(['marquise', 'eyrie']);
        const seat = game.seatOf.marquise;
        const dom = cardId('dominance-fox');
        game.discardToPile(dom);
        expect(game.discardPile).not.toContain(dom);
        const [mouse] = ofSuit('mouse', 1);
        const [fox] = ofSuit('fox', 1);
        game.players[seat].hand = [mouse, fox];
        game.map[4].warriors = { marquise: 1 };
        setTurn(game, 'marquise', 'daylight');
        expect(types(game, seat, 'takeDominance').map(a => a.pay)).toEqual([fox]);
        game.applyCommand(seat, { type: 'takeDominance', card: dom, pay: fox });
        expect(game.players[seat].hand).toEqual([mouse, dom]);
    });

    it('40巡を過ぎたら得点の一番多い人の勝ち。同点は両方', () => {
        const game = new Game(players(['marquise', 'eyrie']), { seed: 5 });
        finishSetup(game);
        game.players.forEach(p => { p.score = 7; });
        game.round = 40;
        game.turn = (game.firstSeat + 1) % 2;
        game.endTurn();
        expect(game.isOver()).toBe(true);
        expect([...game.winners].sort()).toEqual([0, 1]);
    });
});
