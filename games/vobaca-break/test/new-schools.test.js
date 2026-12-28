import { describe, it, expect } from 'vitest';
import { CARDS, DECKS, DECK_KEYS, codeOf, schoolOf } from '../public/js/cards.js';
import { applyMove, blockGroups, canPlayEvent, moveError } from '../public/js/match.js';
import { createGameView } from '../public/js/game-view.js';
import Game from '../public/js/game.js';
import { K, players, makeGame, ready } from './helpers.js';

const no = (set, n) => codeOf(`HV-D0${set}-${String(n).padStart(3, '0')}`);
const S = (n) => no(3, n);   // 稲荷崎
const J = (n) => no(4, n);   // 青葉城西

// 席0が、指定の段で登場かイベントを選ぶ所
function at(phase, { hand, court = {}, wait = 'enter', op = null, events = [], deck } = {}) {
    const m = ready({ hands: [hand, []], decks: ['inarizaki', 'seijoh'] });
    Object.assign(m, { turn: 0, phase, wait, op: op === null ? null : { value: op, from: 'attack' } });
    const side = m.sides[0];
    Object.entries(court).forEach(([area, cards]) => { side.court[area] = [...cards]; });
    side.events = [...events];
    if (deck) side.deck = [...deck];
    return m;
}

// 使えるイベントがなければ、その段の数はすぐ出て、ターンが終わる（増減は m.op で確かめる）
const said = [];
const act = (m, move) => {
    expect(moveError(m, move)).toBeNull();
    applyMove(m, move, { say: (kind, data) => said.push({ kind, ...data }) });
    return m;
};
const enter = (m, code) => act(m, { type: 'enter', cards: [code] });
const use = (m, card = null) => act(m, { type: 'skill', use: true, card });
const choose = (m, pick) => act(m, { type: 'choose', pick });
const play = (m, card) => act(m, { type: 'event', card });

describe('稲荷崎と青葉城西の札', () => {
    it('デッキは4つで、札は学校を持つ', () => {
        expect(DECK_KEYS).toEqual(['karasuno', 'nekoma', 'inarizaki', 'seijoh']);
        expect(DECKS.inarizaki.size).toBe(13);
        expect(DECKS.seijoh.size).toBe(13);
        expect(schoolOf(S(1), '稲荷崎')).toBe(true);
        expect(schoolOf(J(1), '青葉城西')).toBe(true);
        expect(schoolOf(K(1), '烏野')).toBe(true);
        expect(CARDS.every((c, i) => c.code === i && c.school.length > 0)).toBe(true);
    });

    it('宮侑（トス）は、ガッツを払い、イベントを手札に戻したら1枚を山札の下へ置く', () => {
        const m = at('toss', { hand: [S(1), S(7)], court: { receive: [S(6)], toss: [S(8), S(9)] }, events: [S(13)] });
        use(enter(m, S(1)));
        expect(m.mods.toss).toBe(1);
        expect(m.choice.options).toEqual([S(13), null]);
        choose(m, S(13));
        expect(m.choice.kind).toBe('bottom');
        choose(m, S(7));
        expect(m.sides[0].hand).toEqual([S(13)]);
        expect(m.sides[0].deck.at(-1)).toBe(S(7));
        expect(m.wait).toBe('free');
    });

    it('宮治は、トスが宮侑のときだけ、手札を下に置いてアタックを上げる', () => {
        const m = at('attack', { hand: [S(2), S(7)], court: { toss: [S(4)] } });
        use(enter(m, S(2)), S(7));
        expect(m.op.value).toBe(6);   // トス2 + アタック2 + 2
        expect(m.sides[0].deck.at(-1)).toBe(S(7));
        const other = at('attack', { hand: [S(2), S(7)], court: { toss: [S(6)] } });
        expect(enter(other, S(2)).wait).not.toBe('skill');
    });

    it('宮侑（サーブ）は、イベントを置いて、相手の次のトスを下げられる', () => {
        const m = at('serve', { hand: [S(3), S(12)] });
        use(enter(m, S(3)), S(12));
        expect(m.sides[0].events).toContain(S(12));
        expect(m.sides[0].hand).toHaveLength(1);
        choose(m, 'tossDown');
        expect(m.now.tossDown).toBe(2);   // 相手の番が始まっている
        const down = at('toss', { hand: [S(4)], court: { receive: [S(6)] } });
        down.now.tossDown = 2;
        expect(enter(down, S(4)).mods.toss).toBe(-2);
    });

    it('優勝候補は、レシーブ+1のあと、4ガッツを払って引くかを選ぶ', () => {
        const m = at('receive', { hand: [S(12)], wait: 'free', op: 3, court: { receive: [S(7), S(7), S(8), S(8), S(6)] } });
        play(m, S(12));
        expect(m.mods.receive).toBe(1);
        choose(m, true);
        expect(m.sides[0].court.receive).toEqual([S(6)]);
        expect(m.sides[0].hand).toHaveLength(2);
    });

    it('「今日 何をする？」は、トスが宮侑か宮治のときだけ使える', () => {
        const miya = at('toss', { hand: [S(13)], wait: 'free', court: { toss: [S(5)] } });
        expect(canPlayEvent(miya, S(13))).toBe(true);
        expect(play(miya, S(13)).mods.toss).toBe(1);
        expect(canPlayEvent(at('toss', { hand: [S(13)], court: { toss: [S(6)] } }), S(13))).toBe(false);
    });

    it('及川は、払った札がすべて青葉城西のときだけ、登場した段の数+2（青葉城西の札から払う）', () => {
        const m = at('serve', { hand: [J(1)], court: { serve: [K(1), J(3), J(4)] } });
        use(enter(m, J(1)));
        expect(m.op.value).toBe(6);
        expect(m.sides[0].court.serve).toEqual([K(1), J(1)]);
        const toss = at('toss', { hand: [J(1)], court: { receive: [J(8)], toss: [K(1), K(2)] } });
        use(enter(toss, J(1)));
        expect(toss.mods.toss).toBe(0);
        expect(toss.sides[0].court.toss).toEqual([J(1)]);
    });

    it('岩泉は、トスが及川なら+3、セットカードが相手より少なければ+4', () => {
        const court = { toss: [J(3)], attack: [J(6), J(7)] };
        const even = at('attack', { hand: [J(2)], court });
        expect(use(enter(even, J(2))).op.value).toBe(6);   // トス2 + アタック1 + 3
        const behind = at('attack', { hand: [J(2)], court });
        behind.sides[0].sets.pop();
        expect(use(enter(behind, J(2))).op.value).toBe(7);
    });

    it('金田一は、相手のオフェンスが2以下なら、聞かずにドシャット6', () => {
        said.length = 0;
        const low = enter(at('block', { hand: [J(5)], op: 2 }), J(5));
        expect(low.wait).not.toBe('skill');
        expect(said.filter(x => x.kind === 'shut').map(x => x.value)).toEqual([6]);
        said.length = 0;
        enter(at('block', { hand: [J(5)], op: 3 }), J(5));
        expect(said.filter(x => x.kind === 'skill')).toHaveLength(0);
    });

    it('渡は、4ガッツを払って1枚引き、レシーブ+2', () => {
        const m = at('receive', { hand: [J(8)], op: 3, court: { receive: [J(9), J(9), J(10), J(10)] } });
        use(enter(m, J(8)));
        expect(m.mods.receive).toBe(2);
        expect(m.sides[0].hand).toHaveLength(1);
    });

    it('「決める」は、同じ名前を1ターンに1度だけ使え、アタックのときだけ引く', () => {
        const m = at('attack', { hand: [J(12), J(12)], wait: 'free', court: { toss: [J(3)], attack: [J(4)] } });
        play(m, J(12));
        expect(m.op.value).toBe(6);   // トス2 + アタック3 + 1
        expect(m.sides[0].hand).toHaveLength(2);
        const sealed = at('attack', { hand: [J(12)], wait: 'free' });
        sealed.sealed = [CARDS[J(12)].name];
        expect(canPlayEvent(sealed, J(12))).toBe(false);
        const serve = at('serve', { hand: [J(12)], wait: 'free', court: { serve: [J(3)] } });
        play(serve, J(12));
        expect(serve.op.value).toBe(6);
        expect(serve.sides[0].hand).toHaveLength(0);
    });

    it.each([
        ['青葉城西の札は手札へ', [J(10), J(2)], [J(10)], J(2)],
        ['ほかの学校の札は下へ', [K(1), J(2)], [], K(1)],
        ['青葉城西のイベントは手札へ加えて1枚引く', [J(12), J(2)], [J(12), J(2)], undefined]
    ])('「主将悲しい」の公開：%s', (label, deck, hand, bottom) => {
        const m = at('receive', { hand: [J(13)], wait: 'free', op: 3, court: { receive: [J(8)] }, deck });
        play(m, J(13));
        expect(m.mods.receive).toBe(1);
        choose(m, true);
        expect(m.sides[0].hand).toEqual(hand);
        expect(m.sides[0].deck.at(-1)).toBe(bottom);
        expect(m.shown).toEqual({ seat: 0, card: deck[0] });
    });

    it('公開しないことも選べる', () => {
        const m = at('receive', { hand: [J(13)], wait: 'free', op: 3, court: { receive: [J(8)] } });
        play(m, J(13));
        const deck = m.sides[0].deck.length;
        choose(m, false);
        expect(m.sides[0].deck).toHaveLength(deck);
        expect(m.shown).toBeNull();
    });

    it('選ぶ中身は、選ぶ人のビューにだけ入る', () => {
        const game = makeGame(1, { deckA: 'inarizaki', deckB: 'seijoh' });
        game.match = at('serve', { hand: [S(3), S(12)] });
        enter(game.match, S(3));
        expect(createGameView(game, 0).skillCards).toEqual([S(12)]);
        expect(createGameView(game, 1).skillCards).toBeNull();
        use(game.match, S(12));
        expect(createGameView(game, 0).choice.kind).toBe('option');
        expect(createGameView(game, 1).choice).toBeNull();
        expect(createGameView(game, null).choice).toBeNull();
    });

    it('同じ名前の札は、番号が違っても、ブロックの組にしない', () => {
        const m = at('block', { hand: [S(1), S(3), S(4)], op: 3 });
        expect(blockGroups(m).every(group => group.length === 1)).toBe(true);
    });

    it('「おまかせ」で選ぶデッキの数は記録に残り、前の記録は2つのまま', () => {
        expect(new Game(players(), { deckA: 'random' }).options.pool).toBe(DECK_KEYS.length);
        expect(makeGame(1, { deckA: 'random' }).options.pool).toBe(2);
        expect(makeGame(1, { deckA: 'random', pool: 4 }).options.pool).toBe(4);
    });
});
