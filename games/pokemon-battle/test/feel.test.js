import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { SPECIES } from '../public/js/data.js';
import { forecast, dist, planTactics } from '../public/js/rules.js';
import { forecastText } from '../public/js/describe.js';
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
