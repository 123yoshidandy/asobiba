import { describe, it, expect } from 'vitest';
import { CARDS, DECKS, DECK_KEYS, codeOf, schoolOf } from '../public/js/cards.js';
import { applyMove, blockGroups, canPlayEvent, moveError, skillCards } from '../public/js/match.js';
import { createGameView } from '../public/js/game-view.js';
import Game from '../public/js/game.js';
import { K, N, players, makeGame, ready } from './helpers.js';

const no = (set, n) => codeOf(`HV-D0${set}-${String(n).padStart(3, '0')}`);
const S = (n) => no(3, n);   // 稲荷崎
const J = (n) => no(4, n);   // 青葉城西
const P = (no) => codeOf(`HV-${no}`);   // 青葉城西のブースター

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
const createSkillCards = (m) => skillCards(m, m.queue[0]);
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

describe('青葉城西のブースター', () => {
    it('組むための札で、既製デッキには入らない', () => {
        expect(DECKS.seijoh.size).toBe(13);
        expect(CARDS.filter(c => /^HV-P/.test(c.no) && c.team === 'seijoh')).toHaveLength(14);
        expect(schoolOf(P('P03-006'), '疑似ユース')).toBe(true);
    });

    it('及川は、相手の手札を引き直させる', () => {
        const m = at('serve', { hand: [P('P01-034')], court: { serve: [J(3)] } });
        const foe = m.sides[1];
        foe.hand = foe.hand.slice(0, 2);
        const size = foe.deck.length;
        applyMove(m, { type: 'enter', cards: [P('P01-034')] });
        applyMove(m, { type: 'skill', use: true, card: null }, { random: () => 0.5 });
        expect(foe.hand.length + foe.deck.length).toBe(size + 2);
        expect(foe.hand.length).toBeGreaterThanOrEqual(6);
    });

    it('ワンタッチは、相手のオフェンスを下げて、ブロックを飛ばす', () => {
        const m = at('block', { hand: [P('P03-006'), J(6), J(3)], op: 5 });
        act(m, { type: 'enter', cards: [J(6), P('P03-006')] });
        use(m);
        expect(m.phase).toBe('receive');
        expect(m.op.value).toBe(3);
        expect(m.sides[0].wing).toEqual([]);
        expect(m.sides[0].court.block).toEqual([J(6)]);
        expect(m.sides[0].hand).toHaveLength(2);
    });

    it('松川は、ブロックを飛ばして、青葉城西のレシーブを上げる', () => {
        const m = at('block', { hand: [P('P01-037'), J(3), J(3)], op: 8, court: { block: [J(7)] } });
        use(enter(m, P('P01-037')));
        expect(m.now.rally).toBe(3);
        expect(enter(m, J(3)).op).toBeNull();
    });

    it('渡は、青葉城西の札をドロップして、そろっていれば1枚引く', () => {
        const m = at('receive', { hand: [P('P01-039'), J(3), K(1)], op: 6, court: { receive: [] } });
        enter(m, P('P01-039'));
        expect(createSkillCards(m)).toEqual([J(3)]);
        use(m, J(3));
        expect(said.some(x => x.kind === 'skill' && x.discarded === J(3))).toBe(true);
    });

    it('国見は、手札が3枚になるまで引く', () => {
        const m = at('receive', { hand: [P('P02-058')], op: 3, court: { receive: [J(9), J(9)] } });
        use(enter(m, P('P02-058')));
        expect(m.sides[0].hand).toHaveLength(3);
    });

    it('「指揮者」は、ドロップの青葉城西のキャラを手札に戻す', () => {
        const m = at('receive', { hand: [P('P01-086')], wait: 'free', op: 3, court: { receive: [J(8)] } });
        expect(canPlayEvent(m, P('P01-086'))).toBe(false);
        m.sides[0].drop = [K(1), J(4), J(12)];
        play(m, P('P01-086'));
        expect(m.choice.options).toEqual([J(4)]);
        choose(m, J(4));
        expect(m.sides[0].hand).toEqual([J(4)]);
    });

    it('「俺も思った」のあと、相手は引く以外で手札が増えるたびに1枚落とす', () => {
        const m = at('toss', { hand: [P('P01-087')], wait: 'free', court: { toss: [J(3)] } });
        play(m, P('P01-087'));
        expect(m.mods.toss).toBe(1);
        expect(m.sides[1].next.tax).toBe(1);
        const taxed = at('receive', { hand: [P('P01-086'), J(3)], wait: 'free', op: 3, court: { receive: [J(8)] } });
        taxed.now.tax = 1;
        taxed.sides[0].drop = [J(4)];
        play(taxed, P('P01-086'));
        choose(taxed, J(4));
        expect(taxed.choice.kind).toBe('drop');
        choose(taxed, J(4));
        expect(taxed.sides[0].drop).toContain(J(4));
        expect(taxed.debt).toBe(0);
    });

    it('「強いよ」は、引くかを選び、手札が3枚以下ならレシーブがさらに+1', () => {
        const setup = () => at('receive', { hand: [P('P01-088'), K(1), K(2), K(3)], wait: 'free', op: 9, court: { receive: [J(3)] } });
        const drawn = setup();
        drawn.sides[0].hand.push(K(5));
        play(drawn, P('P01-088'));
        choose(drawn, true);
        expect(drawn.judge.dp).toBe(CARDS[J(3)].points[2] + 1);
        const kept = setup();
        play(kept, P('P01-088'));
        choose(kept, false);
        expect(kept.judge.dp).toBe(CARDS[J(3)].points[2] + 2);
    });
});

describe('烏野と音駒のブースター', () => {
    const attack = (code, toss, more = {}) => at('attack', { hand: [code, ...(more.hand ?? [])], court: { toss: [toss], attack: more.guts ?? [] } });

    it('26枚あり、既製デッキには入らない', () => {
        expect(CARDS.filter(c => /^HV-P01-/.test(c.no) && c.team !== 'seijoh')).toHaveLength(26);
        expect(DECKS.karasuno.size).toBe(12);
        expect(DECKS.nekoma.size).toBe(12);
    });

    it('日向は、手札3枚以下で影山のトスなら+2して、相手のブロックを2人にする', () => {
        const m = attack(P('P01-003'), P('P01-007'));
        use(enter(m, P('P01-003')));
        expect(m.now.blockLimit).toBe(2);
        const many = attack(P('P01-003'), P('P01-007'), { hand: [K(1), K(1), K(1), K(1)] });
        expect(enter(many, P('P01-003')).wait).not.toBe('skill');
    });

    it('東峰は、トスが烏野のSのときだけ使える', () => {
        const guts = [K(1), K(1), K(1), K(1)];
        expect(enter(attack(P('P01-016'), P('P01-007'), { guts }), P('P01-016')).wait).toBe('skill');
        expect(enter(attack(P('P01-016'), K(8), { guts }), P('P01-016')).wait).not.toBe('skill');
    });

    it('月島は、山口がいればブロック+2して、ドシャット6', () => {
        said.length = 0;
        const m = at('block', { hand: [P('P01-008')], op: 3, court: { block: [K(1), K(1)], serve: [P('P01-010')] } });
        use(enter(m, P('P01-008')));
        expect(said.find(x => x.kind === 'judge').dp).toBe(4);
        expect(said.find(x => x.kind === 'shut').value).toBe(6);
    });

    it('山口は、公開した札が烏野なら、相手の次のトスを下げる', () => {
        const m = enter(at('serve', { hand: [P('P01-010')], deck: [K(1), K(2)] }), P('P01-010'));
        expect(m.now.tossDown).toBe(2);
        expect(m.sides[0].deck.at(-1)).toBe(K(1));
        const game = makeGame(1);
        game.match = at('serve', { hand: [P('P01-010')], deck: [K(1), K(2)] });
        expect(game.applyCommand(0, { type: 'enter', cards: [P('P01-010')] })).toBe(true);
        expect(createGameView(game, 1).plays.at(-1)).toMatchObject({ kind: 'reveal', source: P('P01-010'), cards: [K(1)], hit: true });
        expect(game.plays).toHaveLength(2);
        const other = enter(at('serve', { hand: [P('P01-010')], deck: [J(3), K(2)] }), P('P01-010'));
        expect(other.now.tossDown).toBe(0);
    });

    it('手白は、相手の次のレシーブとトスのスキルを使えなくする', () => {
        const m = enter(at('serve', { hand: [P('P01-032')] }), P('P01-032'));
        expect(m.now.muted).toBe(true);
        const muted = at('toss', { hand: [K(9)], court: { receive: [K(1)], toss: [K(2), K(2), K(2)] } });
        muted.now.muted = true;
        expect(enter(muted, K(9)).wait).not.toBe('skill');
    });

    it('縁下と芝山は、レシーブの段で手札からドロップして+2する', () => {
        const m = at('receive', { hand: [P('P01-013')], wait: 'free', op: 9, court: { receive: [K(8)] } });
        play(m, P('P01-013'));
        expect(m.judge.dp).toBe(CARDS[K(8)].points[2] + 2);
        expect(canPlayEvent(at('receive', { hand: [P('P01-031')], court: { receive: [K(8)] } }), P('P01-031'))).toBe(false);
    });

    it('灰羽は、相手の次のセンターブロックを3下げる', () => {
        const m = at('attack', { hand: [P('P01-025')], court: { toss: [K(2)], attack: [K(1), K(1)] } });
        use(enter(m, P('P01-025')));
        expect(m.now.centerDown).toBe(3);
    });

    it('助走は、相手の次のアタックにMBを出せなくする', () => {
        const m = at('toss', { hand: [P('P01-084')], wait: 'free', court: { toss: [N(1)] } });
        play(m, P('P01-084'));
        expect(m.sides[1].next.noMB).toBe(true);
        const barred = attack(P('P01-009'), K(2));
        barred.now.noMB = true;
        expect(moveError(barred, { type: 'enter', cards: [P('P01-009')] })).not.toBeNull();
    });

    it.each([
        ['清水', 'P01-075', K(9), 1],
        ['前のめり', 'P01-077', K(9), 2],
        ['猫又', 'P01-080', K(9), 1]
    ])('レシーブのイベント：%s', (label, id, receiver, bonus) => {
        const m = at('receive', { hand: [P(id)], wait: 'free', op: 9, court: { receive: [receiver] } });
        play(m, P(id));
        expect(m.judge.dp).toBe(CARDS[receiver].points[2] + bonus);
    });

    it('繋ぐは、レシーブ5なら7にし、ほかは+1', () => {
        const value = (receiver) => {
            const m = at('receive', { hand: [P('P01-082')], wait: 'free', op: 9, court: { receive: [receiver] } });
            return play(m, P('P01-082')).judge.dp;
        };
        expect(value(P('P01-030'))).toBe(7);   // 犬岡：レシーブ5
        expect(value(P('P01-031'))).toBe(5);   // 芝山：レシーブ4
        expect(value(P('P01-024'))).toBe(7);   // 夜久：レシーブ6
    });

    it('烏養は、使える札が5枚たまっていれば、アタックがさらに+2', () => {
        const value = (events) => {
            const m = at('attack', { hand: [P('P01-074')], wait: 'free', court: { toss: [K(2)], attack: [K(1)] }, events });
            return play(m, P('P01-074')).op.value;
        };
        expect(value(Array(5).fill(J(13))) - value([])).toBe(2);
    });
});
