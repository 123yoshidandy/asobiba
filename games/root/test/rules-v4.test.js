import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { CARDS } from '../public/js/data.js';
import { players, clearMap, setTurn } from './helpers.js';

const cardId = (key) => CARDS.find(c => c.key === key).id;

// 地図と手札を空にした盤。rules を渡すと前の版
function board(factions, rules) {
    const game = new Game(players(factions), { seed: 5, ...(rules ? { rules } : {}) });
    clearMap(game);
    game.players.forEach(p => { p.score = 0; p.hand = []; p.effects = []; });
    return game;
}

const dominanceLeft = (seed) => {
    const game = new Game(players(['marquise', 'eyrie']), { seed });
    return [...game.deck, ...game.players.flatMap(p => p.hand)].filter(id => CARDS[id].kind === 'dominance').length;
};

describe('準備', () => {
    it('はじめの手札は3枚（版のない記録は5枚）', () => {
        const factions = ['marquise', 'eyrie', 'alliance'];
        expect(new Game(players(factions), { seed: 1 }).players.map(p => p.hand.length)).toEqual([3, 3, 3]);
        expect(new Game(players(factions), { seed: 1, rules: 1 }).players.map(p => p.hand.length)).toEqual([5, 5, 5]);
    });

    it('2人の対局では、支配のカードを抜く', () => {
        expect([1, 2, 3, 4, 5].map(dominanceLeft)).toEqual([0, 0, 0, 0, 0]);
    });
});

describe('森林連合', () => {
    const spreadThen = (rules) => {
        const game = board(['marquise', 'alliance'], rules);
        setTurn(game, 'alliance', 'birdsong');
        game.fs.alliance.supporters = ['tea-fox', 'anvil', 'knapsack'].map(cardId);
        game.execute(game.seatOf.alliance, { type: 'spread', clearing: 0 });
        return game.revoltOptions();
    };

    it('同調を広めた番は、もう暴動できない', () => {
        expect(spreadThen()).toEqual([]);
        expect(spreadThen(3)).toHaveLength(1);
    });
});

describe('侯爵家', () => {
    it('司令の巣穴で戦ったあとも、工作できる', () => {
        const game = board(['marquise', 'eyrie']);
        setTurn(game, 'marquise', 'daylight');
        game.map[0].warriors = { marquise: 5, eyrie: 1 };
        game.map[0].buildings = [{ faction: 'marquise', kind: 'workshop' }];
        game.players[0].effects = [cardId('command-warren')];
        game.players[0].hand = [cardId('anvil')];
        const warren = game.legalActions(0).find(a => a.type === 'battle' && a.card !== null);
        expect(game.applyCommand(0, warren)).toBe(true);
        expect(game.legalActions(0).some(a => a.type === 'craft')).toBe(true);
    });

    const taxed = () => {
        const game = board(['marquise', 'eyrie']);
        setTurn(game, 'marquise', 'daylight');
        game.map[0].warriors = { marquise: 2 };
        game.map[0].tokens = [{ faction: 'marquise', kind: 'keep' }];
        game.map[4].warriors = { marquise: 1 };
        game.players[0].effects = [cardId('tax-collector')];
        game.players[0].hand = [cardId('ambush-bird')];
        game.applyCommand(0, { type: 'tax', card: cardId('tax-collector'), clearing: 4 });
        return game;
    };

    it('自分の徴税人で除いた兵も、野戦病院で戻せる（引いた札は払えない）', () => {
        const game = taxed();
        expect(game.prompts.map(p => p.kind)).toEqual(['hospital']);
        expect(game.legalActions(0).map(a => a.card)).toEqual([cardId('ambush-bird'), null]);
        expect(game.applyCommand(0, { type: 'hospital', card: cardId('ambush-bird') })).toBe(true);
        expect(game.warriors(0, 'marquise')).toBe(3);
    });

    const keepRevolt = (rules) => {
        const game = board(['marquise', 'alliance'], rules);
        setTurn(game, 'alliance', 'birdsong');
        game.map[0].warriors = { marquise: 2 };
        game.map[0].tokens = [{ faction: 'marquise', kind: 'keep' }, { faction: 'alliance', kind: 'sympathy' }];
        game.fs.alliance.supporters = ['tea-fox', 'anvil'].map(cardId);
        game.players[0].hand = [cardId('ambush-bird')];
        game.applyCommand(1, { type: 'revolt', clearing: 0 });
        return game.prompts.map(p => p.kind);
    };

    it('本拠が同じ効果で除かれたら、野戦病院は聞かない', () => {
        expect(keepRevolt()).toEqual([]);
        expect(keepRevolt(3)).toEqual(['hospital']);
    });
});

describe('放浪者', () => {
    it('森で直したアイテムは、未使用に戻る（傷んでいないものは変えない）', () => {
        const game = board(['marquise', 'vagabond', 'alliance', 'eyrie']);
        setTurn(game, 'vagabond', 'daylight');
        game.fs.vagabond.items = [{ type: 'boot', exhausted: true, damaged: true }, { type: 'sword', exhausted: true, damaged: false }];
        game.startEvening();
        expect(game.fs.vagabond.items.map(i => [i.exhausted, i.damaged])).toEqual([[false, false], [true, false]]);
    });

    it('敵対している陣営と連合したら、無関心に戻る', () => {
        const game = board(['marquise', 'vagabond', 'alliance', 'eyrie']);
        setTurn(game, 'vagabond', 'daylight');
        game.fs.vagabond.relations.marquise = 'hostile';
        const seat = game.seatOf.vagabond;
        game.players.forEach(p => { p.score = p.id === game.seatOf.marquise ? 0 : 10; });
        game.players[seat].hand = [cardId('dominance-fox')];
        expect(game.applyCommand(seat, { type: 'dominance', card: cardId('dominance-fox') })).toBe(true);
        expect(game.players[seat].coalition).toBe(game.seatOf.marquise);
        expect(game.fs.vagabond.relations.marquise).toBe('indifferent');
    });
});
