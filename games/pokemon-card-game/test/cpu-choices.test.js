// CPU が、盤面を見て答える選択（つける・手放す・はがすエネルギー、任意の効果）
import { describe, expect, it } from 'vitest';
import { runCpuStep } from '../public/js/cpu-player.js';
import { CATALOG } from '../public/js/cards/catalog.js';
import { arrange, C, makeCard, startedGame } from './helpers.js';

const FIRE = 'basic-fire-energy';
const WATER = 'basic-water-energy';
const GRASS = 'basic-grass-energy';
const METAL = 'basic-metal-energy';
const SPECIAL = 'M3-078';        // グロウ草エネルギー

const CENTIPEDE = 'M1S-012';     // ヤクデ（にげる2。かえんは炎炎無）
const LATIOS = 'M1S-050';        // ラティオス（ドラゴンクローは水超無）
const idByName = name => CATALOG.find(card => card.name === name).id;

// CPU の番の対局。どちらの場も、引数のカードだけにする
function scene({ active = CENTIPEDE, bench = [], hand = [], deck = Array(10).fill(WATER), opponent = LATIOS } = {}) {
    const game = startedGame(1);
    game.turn = 4;
    game.players.forEach(player => { player.turnsTaken = 2; });
    const me = game.current;
    const player = arrange(game, me, { active, bench, hand, deck, prizes: Array(6).fill(WATER) });
    const rival = arrange(game, 1 - me, { active: opponent, bench: [CENTIPEDE], hand: [], deck: Array(10).fill(WATER), prizes: Array(6).fill(WATER) });
    player.discard = [];
    player.isCPU = true;
    return { game, me, player, rival };
}

const idsOf = list => list.map(inst => inst.id);

// CPU が答える選択がなくなるまで進める
function answerByCpu(game, me) {
    for (let step = 0; game.pendingPrompt?.player.id === me && step < 20; step++) runCpuStep(game);
}

function useAbility(game, me, player) {
    expect(game.applyCommand(me, { type: 'useAbility', target: player.active.id })).toBe(true);
    answerByCpu(game, me);
}

describe('CPU の選び方', () => {
    it('にげるときは、ワザに使うエネルギーを残す', () => {
        const { game, me, player } = scene({ active: { id: CENTIPEDE, energies: [FIRE, WATER, WATER] }, bench: [LATIOS] });
        const runner = player.active;
        expect(game.applyCommand(me, { type: 'retreat', target: player.bench[0].id })).toBe(true);
        answerByCpu(game, me);
        expect(idsOf(runner.energies)).toEqual([FIRE]);
    });

    it('相手のエネルギーは、ワザに使っているものからトラッシュする', () => {
        const { game, me, rival } = scene({
            active: { id: 'M2-062', energies: [METAL, METAL, METAL] },
            opponent: { id: LATIOS, energies: [GRASS, WATER] }
        });
        expect(game.applyCommand(me, { type: 'attack', index: 0 })).toBe(true);
        answerByCpu(game, me);
        expect(idsOf(rival.active.energies)).toEqual([GRASS]);
    });

    it('「かくしふだ」で捨てるエネルギーは、特殊エネルギーでないほう', () => {
        const { game, me, player } = scene({ active: 'S9a-026', hand: [SPECIAL, FIRE] });
        useAbility(game, me, player);
        expect(idsOf(player.discard)).toEqual([FIRE]);
    });

    it('山札の上から見た鋼エネルギーは、すべてつける', () => {
        const { game, me, player } = scene({ active: 'SV5M-047', deck: [METAL, METAL, WATER, WATER, WATER, WATER] });
        useAbility(game, me, player);
        const attached = game.inPlay(player).flatMap(pokemon => idsOf(pokemon.energies));
        expect(attached).toEqual([METAL, METAL]);
    });

    it('トラッシュからつけるエネルギーは、ワザに足りないタイプ', () => {
        const patch = idByName('ワンダーパッチ');
        const { game, me, player } = scene({ active: LATIOS, bench: [CENTIPEDE], hand: [patch] });
        player.discard = [WATER, FIRE].map(id => makeCard(game, id));
        expect(game.applyCommand(me, { type: 'playTrainer', uid: player.hand[0].uid })).toBe(true);
        answerByCpu(game, me);
        expect(idsOf(player.bench[0].energies)).toEqual([FIRE]);
    });

    it('相手のスタジアムは、のぞむならのワザでトラッシュする', () => {
        const { game, me } = scene({ active: { id: 'SV7-086', energies: [WATER, WATER] } });
        game.stadium = { inst: makeCard(game, 'M1L-063'), owner: 1 - me };
        expect(game.applyCommand(me, { type: 'attack', index: 0 })).toBe(true);
        answerByCpu(game, me);
        expect(game.stadium).toBeNull();
    });

    it('「希望のアミュレット」がついたポケモンがきぜつしたら、3枚手札に加える', () => {
        const { game, me, player } = scene({ active: { id: CENTIPEDE, damage: 70, tool: idByName('希望のアミュレット') }, bench: [LATIOS] });
        expect(game.applyCommand(me, { type: 'endTurn' })).toBe(true);
        game.players[1 - me].active.energies = [WATER, 'basic-psychic-energy', WATER].map(id => makeCard(game, id));
        expect(game.applyCommand(1 - me, { type: 'attack', index: 0 })).toBe(true);
        answerByCpu(game, me);
        // アミュレットの3枚と、次の自分の番の最初の1枚
        expect(player.hand).toHaveLength(4);
    });

    // 使う側の番に、対戦相手の手札・山札・場を決めて、ワザを使わせる
    function attackWith(game, me, index = 0) {
        expect(game.applyCommand(me, { type: 'attack', index })).toBe(true);
        answerByCpu(game, me);
    }

    it('相手の手札は、相手がいちばん困るもの（サポート）から山札にもどす', () => {
        const research = idByName('博士の研究');
        const { game, me, rival } = scene({ active: { id: 'SV9-059', energies: ['basic-darkness-energy', WATER] } });
        rival.hand = [C.potion, research].map(id => makeCard(game, id));
        attackWith(game, me);
        expect(idsOf(rival.hand)).toContain(C.potion);
        expect(idsOf(rival.hand)).not.toContain(research);
    });

    it('相手の山札の上が相手のほしいカードなら、切る', () => {
        const research = idByName('博士の研究');
        const { game, me, rival } = scene({ active: { id: 'SV6a-033', energies: [WATER] } });
        rival.deck = [research, WATER].map(id => makeCard(game, id));
        attackWith(game, me);
        expect(game.logs.map(log => log.text)).toContain(`${rival.name}の山札を切った`);
    });

    it('サポートを借りるワザは、使いたいサポートを使う', () => {
        const research = idByName('博士の研究');
        const { game, me, player, rival } = scene({ active: { id: 'SV5M-031', energies: [WATER] }, deck: Array(20).fill(WATER) });
        rival.hand = [makeCard(game, research)];
        attackWith(game, me);
        // 「博士の研究」は、手札を捨てて7枚引く
        expect(player.hand).toHaveLength(7);
    });

    it('ダメカンののせ替えは、相手をきぜつさせられるときに使う', () => {
        const { game, me, player, rival } = scene({ active: { id: 'SV6-049', energies: ['basic-psychic-energy'] }, opponent: { id: LATIOS, damage: 50 } });
        rival.bench[0].damage = 50; // ヤクデは残りHP30
        const victim = rival.bench[0];
        attackWith(game, me);
        expect(rival.bench).not.toContain(victim);
        expect(player.prizes).toHaveLength(5);
    });

    it('回復は、ダメージのいちばん多いポケモンに使う', () => {
        const { game, me, player } = scene({ active: { id: CENTIPEDE, damage: 10 }, bench: [{ id: LATIOS, damage: 90 }] });
        const card = game.cardOf(makeCard(game, 'SV1S-008'));
        game.run(null, () => card.ability.use(game, player, player.active));
        answerByCpu(game, me);
        expect(player.bench[0].damage).toBe(0);
        expect(player.active.damage).toBe(10);
    });

    it('「ヘビーバトン」がついたポケモンがきぜつしたら、エネルギーを3枚ともベンチに移す', () => {
        const { game, me, player } = scene({
            active: { id: 'M1L-022', damage: 60, energies: [WATER, WATER, WATER], tool: idByName('ヘビーバトン') },
            bench: [CENTIPEDE]
        });
        expect(game.applyCommand(me, { type: 'endTurn' })).toBe(true);
        game.players[1 - me].active.energies = [WATER, 'basic-psychic-energy', WATER].map(id => makeCard(game, id));
        expect(game.applyCommand(1 - me, { type: 'attack', index: 0 })).toBe(true);
        answerByCpu(game, me);
        expect(player.bench[0]?.energies ?? player.active.energies).toHaveLength(3);
    });
});
