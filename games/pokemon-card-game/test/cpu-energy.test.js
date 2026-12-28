// CPU が、山札からエネルギーを選ぶとき（'search-energy'）
import { describe, expect, it } from 'vitest';
import { runCpuStep } from '../public/js/cpu-player.js';
import { arrange, makeCard, startedGame } from './helpers.js';

const BASIC = ['grass', 'fire', 'water', 'lightning', 'psychic', 'fighting', 'darkness', 'metal'].map(type => `basic-${type}-energy`);

// attacker のワザを使い、CPU の選択を終えるまで進めて、選んだ後の自分の場を返す
function attackByCpu({ attacker, attack, bench = [], level }) {
    const game = startedGame(1);
    game.level = level;
    game.turn = 4;
    const me = game.current;
    game.players.forEach(player => { player.turnsTaken = 2; });
    const player = arrange(game, me, { active: attacker, bench, hand: [], deck: [...BASIC, ...BASIC] });
    arrange(game, 1 - me, { active: 'SV2a-202', bench: ['M1L-054'] });
    player.isCPU = true;
    const index = game.topCard(player.active).attacks.findIndex(item => item.name === attack);
    const { cost } = game.topCard(player.active).attacks[index];
    player.active.energies = cost.map(type => makeCard(game, `basic-${type === 'colorless' ? 'water' : type}-energy`));
    const before = player.active.energies.length;
    expect(game.applyCommand(me, { type: 'attack', index })).toBe(true);
    for (let step = 0; game.pendingPrompt?.player.id === me && step < 20; step++) runCpuStep(game);
    const attached = game.inPlay(player).reduce((sum, pokemon) => sum + pokemon.energies.length, 0) - before;
    return { game, player, attached };
}

describe('CPU がエネルギーを探すとき', () => {
    // 「未来」のポケモンに、基本エネルギーを2枚まで
    const peak = { attacker: 'SV-P-151', attack: 'アクセルピーク', bench: ['MC-280'] };

    it('ふつうは、上限の2枚まで取る', () => {
        expect(attackByCpu({ ...peak, level: 'normal' }).attached).toBe(2);
    });

    it('やさしいは、今までどおり1枚だけ', () => {
        expect(attackByCpu({ ...peak, level: 'easy' }).attached).toBe(1);
    });

    it('ちがうタイプの制限がある効果は、3枚とも別のタイプになる', () => {
        const prism = { attacker: 'SV8-093', attack: 'プリズムチャージ', bench: ['MC-284', 'MC-425'] };
        const { game, player, attached } = attackByCpu({ ...prism, level: 'normal' });
        expect(attached).toBe(3);
        const types = player.bench.flatMap(pokemon => pokemon.energies.map(inst => game.cardOf(inst).energyType));
        expect(new Set(types).size).toBe(3);
    });
});
