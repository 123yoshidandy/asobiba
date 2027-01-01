import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { SPECIES } from '../public/js/data.js';
import { forecast, dist, planTactics } from '../public/js/rules.js';
import { ROLL_TOP } from '../public/js/damage.js';
import { strike } from '../public/js/traits.js';
import { forecastText, effectText } from '../public/js/describe.js';
import { effectChance } from '../public/js/traits.js';
import { createGameView, planAttack, rivalAttacks } from '../public/js/game-view.js';
import { bestAction } from '../public/js/cpu-player.js';
import { put, faintAllBut } from './helpers.js';

// 1匹ずつを残して向かい合わせる。moves は残す1匹の技
function duel(own, moves, foe, at = [[3, 8], [3, 6]]) {
    const team = (first, set) => [first, 'venusaur', 'snorlax', 'gengar', 'machamp', 'scizor']
        .map((id, i) => ({ id, moves: i === 0 && set ? set : [...SPECIES[id].set], rules: [], item: null }));
    const game = new Game([{ name: 'A' }, { name: 'B' }], { seed: 5, map: 0, first: 0, rules: 6 });
    expect(game.applyCommand(0, { type: 'team', team: team(own, moves) }), game.lastError).toBe(true);
    expect(game.applyCommand(1, { type: 'team', team: team(foe) }), game.lastError).toBe(true);
    for (const seat of [0, 1]) {
        faintAllBut(game, seat, [0]);
        put(game, seat, 0, ...at[seat]);
    }
    return game;
}

describe('手触りの直し', () => {
    it('フェイズの始めに味方が動けなくても、相手の攻撃のまとめは残る', () => {
        const logs = [
            { seat: 0, text: 'じぶん はフェイズを終えた' },
            { seat: 1, text: 'A の 技 → B に 10', unit: 1, target: 2 },
            { seat: 0, text: 'ターン 2：あなた のフェイズ' },
            { seat: 0, text: 'カビゴン は体がしびれて動けない' },
            { seat: 0, text: 'ゲンガー はこおって動けない' },
            { seat: 0, text: 'ハッサム のこおりがとけた' }
        ];
        expect(rivalAttacks({ you: 0, logs }).map(a => a.text)).toEqual(['A の 技 → B に 10']);
    });

    it('効かない補助の技は、見込みにわけを出す', () => {
        const game = duel('pikachu', ['thunderbolt', 'wildcharge', 'thunder', 'thunderwave'], 'golem');
        const f = forecast(game, 0, 0, 3, 0);
        expect(forecastText('thunderwave', f)).toEqual(['このタイプの相手には効かない']);
    });

    it('相手を押したとき、今の場所から効かなければ、効く技が届くマスへ動く', () => {
        const game = duel('pikachu', ['thunderbolt', 'irontail', 'wildcharge', 'thunderwave'], 'golem');
        const view = createGameView(game, 0);
        const plan = planAttack(view, 0, { unit: 0, to: { x: 3, y: 8 }, move: null }, 0);
        expect(plan.move).toBe(1);
        expect(dist(plan.to, view.sides[1].units[0])).toBe(1);
    });

    it('つよい CPU は、相手が回復する技を打たない', () => {
        const game = duel('blastoise', ['surf', 'hydropump', 'icebeam', 'protect'], 'lapras');
        const list = [];
        bestAction(game, 0, list);
        const attacks = list.map(e => e.command).filter(c => c.target === 0);
        expect(attacks.length > 0).toBe(true);
        expect(attacks.every(c => c.move === 2)).toBe(true);
    });
});

describe('版6の戦術ルール', () => {
    const plan = (ver, foe, moves = ['surf', 'hydropump', 'icebeam', 'protect']) => {
        const game = duel('blastoise', moves, foe);
        game.ver = ver;
        return planTactics(game, 0, 0, [{ cond: 'always', act: 'weakest' }]);
    };

    it('版5までは今までどおり打ち、版6は相手が回復する技を打たない', () => {
        const water = ['surf', 'hydropump', 'protect', 'toxic'];
        expect(plan(5, 'lapras', water).move).toBe(0);
        expect(plan(6, 'lapras', water).move).toBe(null);
        expect(plan(6, 'lapras').move).toBe(2);
    });

    it('ばけのかわは、はがしにいく', () => {
        expect(plan(6, 'mimikyu').move === null).toBe(false);
    });
});

describe('見込みと説明は、実際の動きに合わせる', () => {
    it('能力を上げたフェイズは、下がった能力も戻らない', () => {
        const game = duel('excadrill', null, 'blastoise');
        const u = game.sides[0].units[0];
        u.stages.def = -1;
        const move = u.moves.indexOf('swordsdance');
        expect(game.applyCommand(0, { type: 'act', unit: 0, to: { x: u.x, y: u.y }, move, target: null }), game.lastError).toBe(true);
        expect(u.stages).toMatchObject({ atk: 2, def: -1 });
        expect(effectText('swordsdance')).toContain('下がった分も戻らない');
    });

    it('起きない追加効果は、見込みに出さない', () => {
        const game = duel('charizard', ['flamethrower', 'airslash', 'fireblast', 'roost'], 'arcanine');
        const text = () => forecastText('flamethrower', forecast(game, 0, 0, 0, 0))[1];
        expect(text()).not.toContain('やけど');
        game.sides[1].units[0].types = ['normal'];
        expect(text()).toContain('10%でやけど');
        game.sides[1].units[0].status = 'par';
        expect(text()).not.toContain('やけど');
    });

    it('予想の上限は、実際に出る最大', () => {
        const game = duel('pikachu', ['irontail', 'thunderbolt', 'thunder', 'thunderwave'], 'golem');
        const [u] = game.sides[0].units;
        const [t] = game.sides[1].units;
        u.ability = t.ability = null;
        t.hp = t.maxHp - 1;
        const f = forecast(game, 0, 0, 0, 0);
        expect(f.high).toBe(strike(game, 0, u, t, 'irontail', ROLL_TOP).damage);
        expect(f.high).toBe(strike(game, 0, u, t, 'irontail', 1).damage - 1);
        t.hp = f.high + 1;
        expect(forecast(game, 0, 0, 0, 0).ko).toBe(null);
    });
});

describe('追加効果の割合は、使い手の特性を入れて出す', () => {
    const grace = { ability: 'serenegrace' };
    const hit = { low: 10, high: 12, acc: 100, eff: 1, ko: null, guarded: false };

    it('てんのめぐみの使い手は2倍', () => {
        expect(effectText('flamethrower', grace)).toBe('20%でやけど');
        expect(forecastText('flamethrower', hit, grace)[1]).toContain('20%でやけど');
    });

    it('ほかの使い手と、使い手が決まっていない一覧は、もとのまま', () => {
        for (const user of [undefined, {}, { ability: 'levitate' }]) expect(effectText('flamethrower', user)).toBe('10%でやけど');
        expect(forecastText('flamethrower', hit)[1]).toContain('10%でやけど');
    });

    it('100%を超えない', () => {
        expect(effectChance(grace, 70)).toBe(100);
    });
});
