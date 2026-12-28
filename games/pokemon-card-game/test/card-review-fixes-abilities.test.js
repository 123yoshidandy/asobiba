import { describe, it, expect } from 'vitest';
import { startedGame, arrange, answer, makeCard } from './helpers.js';
import { CARDS } from '../public/js/card-data.js';

// カードの文との照合で見つかった直し（特性・前からのカード・ほかのワザを写すワザ）

const usable = Object.values(CARDS).filter(card => card.supported);
const byName = name => usable.find(card => card.name === name).id;
const energy = type => usable.find(card => card.kind === 'energy' && card.basic && card.energyType === type).id;

function setup({ mine, theirs = byName('カビゴン'), bench = [byName('カビゴン')], opBench = [byName('カビゴン')], rules } = {}) {
    const game = startedGame(1);
    if (rules) game.rules = rules;
    const me = game.players[game.current];
    const op = game.players[1 - game.current];
    game.turn += 4;
    game.players.forEach(player => { player.turnsTaken = 3; });
    arrange(game, me.id, { active: mine, bench, hand: [] });
    arrange(game, op.id, { active: theirs, bench: opBench });
    return { game, me, op };
}
const useAbility = (game, me, pokemon) => game.applyCommand(me.id, { type: 'useAbility', target: pokemon.id });
const attack = (game, me, name) => game.applyCommand(me.id, { type: 'attack', index: game.attacksOf(me.active).findIndex(item => item.name === name) });

describe('特性の直し（版5）', () => {
    it('メタルトランスは、鋼になる特殊エネルギーも移せる', () => {
        const special = usable.find(card => card.name === 'マグネット【鋼】エネルギー' || (card.kind === 'energy' && !card.basic && card.name.includes('鋼'))).id;
        const { game, me } = setup({ mine: { id: 'S5I-050', energies: [special] } });
        expect(useAbility(game, me, me.active)).toBe(true);
    });

    it('ひみつのくすりは、ダメカンのないポケモンも選べる', () => {
        const { game, me } = setup({ mine: 'S6H-045' });
        expect(useAbility(game, me, me.active)).toBe(true);
    });

    it('バグそうしんは、使うかを聞く', () => {
        const { game, me, op } = setup({ mine: 'S6H-054' });
        me.hand = [makeCard(game, energy('lightning'))];
        game.applyCommand(me.id, { type: 'attachEnergy', uid: me.hand[0].uid, target: me.active.id });
        answer(game, false);
        expect(op.active.rotation).toBe(null);
    });

    it('つける先が足りないときは選ぶ。版4までは前から', () => {
        [4, 5].forEach(rules => {
            const { game, me } = setup({ mine: 'M1S-092', bench: [byName('カビゴン'), byName('カビゴン')], rules });
            const [first, second] = me.bench;
            game.attachOneEach(me, [makeCard(game, energy('psychic'))], [...me.bench], null);
            game.processEffects();
            if (rules === 5) answer(game, [second]);
            expect((rules === 5 ? second : first).energies.length).toBe(1);
        });
    });

    it('エネルギーつけかえは、タイプが混ざっていたら選ぶ', () => {
        const { game, me } = setup({ mine: { id: byName('カビゴン'), energies: [energy('grass'), energy('fire')] } });
        game.moveBasicEnergy(me.active, me.bench[0]);
        answer(game, [me.active.energies[1].uid]);
        expect(me.bench[0].energies.map(inst => inst.id)).toEqual([energy('fire')]);
    });
});

describe('写したワザの使う条件（版5）', () => {
    const run = lost => {
        const { game, me, op } = setup({ mine: 'SV7-039' });
        me.active.energies = [makeCard(game, energy('psychic')), makeCard(game, energy('psychic'))];
        me.deck.unshift(makeCard(game, 'S11-044'));
        me.lostZone = Array.from({ length: lost }, () => makeCard(game, energy('psychic')));
        attack(game, me, 'ひらめきチャレンジ');
        const prompt = game.pendingPrompt;
        answer(game, [prompt.options.indexOf('ロストマイン')]);
        return { game, me, op };
    };

    it('条件を満たせば、ロストマインが働く', () => {
        const { game } = run(10);
        expect(game.pendingPrompt !== null || game.players.some(player => game.inPlay(player).some(pokemon => pokemon.damage > 0))).toBe(true);
    });

    it('満たさなければ、選べるが何も起きずに終わる', () => {
        const { game, op } = run(0);
        expect(game.pendingPrompt).toBe(null);
        expect(game.inPlay(op).map(pokemon => pokemon.damage)).toEqual([0, 0]);
    });
});

describe('文の全体で引く特性の直し', () => {
    it('ライアースが2匹いれば、順に2回聞く', () => {
        const { game, me, op } = setup({ mine: 'SV2a-026', bench: ['SV2a-026', { id: byName('ピカチュウ'), energies: [energy('lightning'), energy('lightning')] }] });
        const victim = me.bench[1];
        victim.damage = game.maxHp(victim);
        game.current = op.id;
        game.resolvingAttack = true;
        game.checkKnockouts();
        game.processEffects();
        game.resolvingAttack = false;
        let asked = 0;
        for (let i = 0; i < 6 && game.pendingPrompt; i++) {
            const prompt = game.pendingPrompt;
            if (prompt.type === 'confirm') { asked++; answer(game, true); }
            else answer(game, prompt.type === 'cards' ? [prompt.cards[0].uid] : [prompt.pokemon[0]]);
        }
        expect(asked).toBe(2);
        expect(me.active.energies.length + me.bench[0].energies.length).toBe(2);
    });

    it('いきなりへんげは、名前が同じでも中身の違うワザを両方使える', () => {
        const seen = new Map();
        const basics = usable.filter(card => card.kind === 'pokemon' && card.stage === 0 && !card.rule);
        const pair = basics.flatMap(card => card.attacks.filter(item => item.supported && !item.copiesAttack).map(item => ({ card, item })))
            .find(({ card, item }) => {
                const other = seen.get(item.name);
                if (other && other.item.damage !== item.damage) return true;
                seen.set(item.name, { card, item });
                return false;
            });
        const { game, me } = setup({ mine: 'S12a-197' });
        me.discard = [makeCard(game, seen.get(pair.item.name).card.id), makeCard(game, pair.card.id)];
        expect(game.attacksOf(me.active).filter(item => item.name === pair.item.name).length).toBe(2);
    });

    it('チューンアップがなくなったら、残すどうぐを選ぶ', () => {
        const tools = usable.filter(card => card.kind === 'trainer' && card.trainerType === 'tool').slice(0, 2).map(card => card.id);
        const { game, me } = setup({ mine: 'SV3-135' });
        game.setTools(me.active, tools.map(id => makeCard(game, id)));
        game.addEffect(me.active, 'abilityLost', game.turn + 1);
        game.abilitySuppressed = () => true;
        expect(game.needsStateCheck()).toBe(true);
        game.enforceStateChecks();
        game.processEffects();
        answer(game, [game.pendingPrompt.cards[1].uid]);
        expect(game.toolsOf(me.active).map(inst => inst.id)).toEqual([tools[1]]);
    });

    it('しゃくねつオーラは、1匹目の特性が消えていても2匹目が働く', () => {
        const { game, me, op } = setup({ mine: 'S9a-016', bench: ['S9a-016'] });
        game.abilitySuppressed = pokemon => pokemon === me.active;
        expect(game.hookSum('burnDamage', op.active)).toBe(20);
    });
});

describe('選ぶ直し（版5）', () => {
    it('プロージョンYは、トラッシュする3個を選ぶ', () => {
        const id = byName('メガリザードンYex');
        const { game, me } = setup({ mine: { id, energies: [energy('fire'), energy('fire'), energy('water'), energy('water')] } });
        attack(game, me, 'プロージョンY');
        expect(game.pendingPrompt.purpose).toBe('discard-own-energy');
        expect(game.pendingPrompt.max).toBe(3);
    });

    it('公開の場から「1枚選ぶ」ものは、0枚にできない', () => {
        ['クロスシーバー', 'ヒョウタ'].forEach(name => {
            const { game, me } = setup({ mine: byName('カビゴン') });
            me.hand = [makeCard(game, byName(name)), makeCard(game, byName(name))];
            me.discard = [makeCard(game, byName('カビゴン')), makeCard(game, energy('fire'))];
            game.applyCommand(me.id, { type: 'playTrainer', uid: me.hand[0].uid });
            expect(game.pendingPrompt.min).toBe(1);
        });
        const { game, me } = setup({ mine: 'M2a-048' });
        me.discard = [makeCard(game, energy('lightning'))];
        useAbility(game, me, me.active);
        expect(game.pendingPrompt.min).toBe(1);
        const stream = setup({ mine: 'SV9-030' });
        stream.me.hand = [makeCard(stream.game, energy('lightning'))];
        useAbility(stream.game, stream.me, stream.me.active);
        expect(stream.game.pendingPrompt.min).toBe(1);
    });
});
