import { describe, it, expect } from 'vitest';
import { forecast, wastedReason } from '../public/js/rules.js';
import { forecastText } from '../public/js/describe.js';
import { rivalAttacks } from '../public/js/game-view.js';
import Game from '../public/js/game.js';
import { RULES_VERSION, SPECIES } from '../public/js/data.js';

const IDS = ['pikachu', 'charizard', 'venusaur', 'blastoise', 'gengar', 'snorlax', 'milotic'].filter(id => SPECIES[id]);
function makeBattle(first = IDS[0]) {
    const game = new Game([{ name: 'A' }, { name: 'B' }], { seed: 1, rules: RULES_VERSION, first: 0, map: 0 });
    const team = (top) => [top, ...IDS.filter(id => id !== top)].slice(0, 6).map(id => ({ id, moves: [...SPECIES[id].set], rules: [] }));
    expect(game.applyCommand(0, { type: 'team', team: team(IDS[0]) }), game.lastError).toBe(true);
    expect(game.applyCommand(1, { type: 'team', team: team(first) }), game.lastError).toBe(true);
    return game;
}

// 席0の先頭（どくどく）から、席1の先頭（シンクロのミロカロス）を狙う
function versus() {
    const game = makeBattle('milotic');
    const u = game.sides[0].units[0];
    u.moves = ['toxic'];
    return { game, u, t: game.sides[1].units[0] };
}
const lines = (game, u) => forecastText('toxic', forecast(game, 0, 0, 0, 0), u).join('／');

describe('シンクロの見込み', () => {
    it('自分も同じ状態になると添える（ラムのみがあっても）', () => {
        const { game, u, t } = versus();
        t.item = null;
        expect(lines(game, u)).toContain('自分ももうどくになる');
        t.item = 'lum';
        u.item = null;
        expect(lines(game, u)).toContain('自分ももうどくになる');
        u.item = 'lum';
        expect(lines(game, u)).toContain('ラムのみですぐ治る');
    });

    it('自分にかからないときは出さない', () => {
        const { game, u, t } = versus();
        t.item = null;
        u.status = 'brn';
        expect(lines(game, u)).not.toContain('自分も');
        u.status = null;
        u.types = ['steel'];
        expect(lines(game, u)).not.toContain('自分も');
    });
});

describe('使っても変わらない技の理由', () => {
    const unit = (hp, stages) => ({ hp, maxHp: 100, stages: { atk: 0, def: 0, spa: 0, spd: 0, spe: 0, ...stages } });

    it('満タンの回復と、上限の積み技だけに理由が出る', () => {
        expect(wastedReason(unit(100), 'recover')).toContain('満タン');
        expect(wastedReason(unit(99), 'recover')).toBeNull();
        expect(wastedReason(unit(100, { atk: 6 }), 'swordsdance')).toContain('上限');
        expect(wastedReason(unit(100, { atk: 5 }), 'swordsdance')).toBeNull();
        expect(wastedReason(unit(100, { atk: 6 }), 'dragondance')).toBeNull();
        expect(wastedReason(unit(100, { atk: 6, spe: 2 }), 'dragondance')).toContain('上限');
        expect(wastedReason(unit(100), 'protect')).toBeNull();
    });
});

describe('能力が戻った記録', () => {
    it('同じフェイズの分を1行にまとめ、たおれたポケモンは入れない', () => {
        const game = makeBattle();
        const [a, b, c] = game.sides[0].units;
        a.stages.atk = 2;
        b.stages.spe = -1;
        c.stages.def = 1;
        c.fainted = true;
        const before = game.logTotal;
        game.fadeStages(0);
        expect(game.logTotal).toBe(before + 1);
        expect(game.logs.at(-1).text).toBe(`${a.name}・${b.name} の能力が戻った`);
        game.sides[0].units.forEach(u => Object.keys(u.stages).forEach(k => { u.stages[k] = 0; }));
        game.fadeStages(0);
        expect(game.logTotal).toBe(before + 1);
    });

    it('相手の攻撃の一覧は、この行で途切れない', () => {
        const view = { you: 0, logs: [
            { seat: 1, text: 'こうげき', unit: 0, target: 0 },
            { seat: 0, text: 'カビゴン の能力が戻った' }
        ] };
        expect(rivalAttacks(view)).toHaveLength(1);
    });
});
