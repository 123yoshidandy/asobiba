import { describe, it, expect } from 'vitest';
import { startedGame, arrange, answer, makeCard } from './helpers.js';
import { CARDS } from '../public/js/card-data.js';

// 版5：カードの文との照合で見つかった直し（文から読み替えるワザ）

const usable = Object.values(CARDS).filter(card => card.supported);
const byName = name => usable.find(card => card.name === name).id;
const energy = type => usable.find(card => card.kind === 'energy' && card.basic && card.energyType === type).id;

function setup(cardId, attackName, { type = 'water', opponent = byName('カビゴン'), bench = [byName('カビゴン')], tool, rules } = {}) {
    const game = startedGame(1);
    if (rules) game.rules = rules;
    const me = game.players[game.current];
    const op = game.players[1 - game.current];
    game.turn += 4;
    game.players.forEach(player => { player.turnsTaken = 3; });
    arrange(game, me.id, { active: { id: cardId, energies: Array(5).fill(energy(type)), tool }, bench });
    arrange(game, op.id, { active: opponent, bench: [byName('カビゴン')] });
    const index = CARDS[cardId].attacks.findIndex(attack => attack.name === attackName);
    const use = () => game.applyCommand(me.id, { type: 'attack', index });
    return { game, me, op, use, attack: CARDS[cardId].attacks[index] };
}

describe('版5の直し', () => {
    it('どうぐの名前は空白をのぞいて比べる：少ないエネルギーで使える', () => {
        const tool = usable.find(card => card.name.replace(/\s/g, '') === 'ブーストエナジー未来').id;
        [[4, 5], [5, 3]].forEach(([rules, cost]) => {
            const { game, me, attack } = setup('SV4M-078', 'バリオンビーム', { tool, rules });
            expect(game.attackCost(me.active, attack).length).toBe(cost);
        });
    });

    it('特殊状態の回復は、ワザの効果を消さない', () => {
        const { game, me, use } = setup('SV-P-068', 'アロマウインド', { type: 'grass' });
        me.active.poisoned = true;
        game.addEffect(me.active, 'noWeakness', game.turn + 5);
        use();
        expect(me.active.poisoned).toBe(false);
        expect(me.active.effects.length).toBe(1);
    });

    it('「エネルギー」は特殊エネルギーも選べて、選んでつけても「手札からつけた」効果が働く', () => {
        const special = byName('バブル水エネルギー');
        const { game, me, use } = setup('SV3-091', 'おうえん');
        me.hand = [makeCard(game, special)];
        let attached = 0;
        game.addPlayerEffect(me, 'watch', game.turn, { hooks: { onAttachEnergy: () => { attached++; } } });
        use();
        answer(game, [me.hand[0].uid]);
        answer(game, [me.bench[0]]);
        expect(me.bench[0].energies.map(inst => inst.id)).toEqual([special]);
        expect(attached).toBe(1);
    });

    it('タイプの指定は、そのタイプになる特殊エネルギーも選べる', () => {
        const card = usable.find(item => item.name === 'ガーディ' && item.attacks.some(attack => attack.name === 'じょうはつ'));
        const { game, op, use } = setup(card.id, 'じょうはつ', { type: 'fire', opponent: { id: byName('カビゴン'), energies: [byName('バブル水エネルギー')] } });
        use();
        expect(op.active.energies.length).toBe(0);
        expect(game.logs.length).toBeGreaterThan(0);
    });

    it('自分のポケモン全員へのダメージを、ベンチのテラスタルは受けない', () => {
        const { me, use } = setup('S6H-050', 'ちきゅうわり', { type: 'metal', bench: [byName('ミライドンex')] });
        use();
        expect(me.bench[0].damage).toBe(0);
        expect(me.active.damage).toBe(30);
    });

    it('「ポケモンV」には、V-UNION も入る', () => {
        const union = usable.find(card => card.rule === 'vunion').id;
        const { game, op, use } = setup('S10P-019', 'ブリザードバインド', { opponent: union });
        const target = op.active;
        use();
        expect(game.hasEffect(target, 'cannotAttack')).toBe(true);
    });
});
