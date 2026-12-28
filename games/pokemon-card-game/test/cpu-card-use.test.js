// CPU がカードを使う場面と、使わない場面（「ふつう」以上の判断。「やさしい」は前のまま）
import { describe, it, expect } from 'vitest';
import { CARDS } from '../public/js/card-data.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { startedGame, arrange, makeCard } from './helpers.js';

const all = Object.values(CARDS);
const id = name => all.find(card => card.name === name && card.supported).id;
const energy = type => `basic-${type}-energy`;
const cobalion = 'M4-101'; // 鋼・HP210。鋼2個と無色1個で200
const crobat = 'SV10-131'; // 悪・HP310。悪2個で120
const loaded = [energy('metal'), energy('metal'), energy('metal')];

function midGame({ active = cobalion, bench = [], hand = [], deck = Array(20).fill(energy('fire')), foe = crobat, foeBench = [] } = {}) {
    const game = startedGame(1);
    game.turn = 3;
    game.current = 0;
    game.players.forEach(player => { player.turnsTaken = 2; player.isCPU = true; });
    arrange(game, 0, { active, bench, hand, deck });
    arrange(game, 1, { active: foe, bench: foeBench, hand: [], deck: Array(20).fill(energy('fire')) });
    return game;
}
function settle(game) {
    for (let guard = 0; game.pendingPrompt && guard < 30; guard++) runCpuStep(game);
    expect(game.pendingPrompt).toBeFalsy();
}
const wantsCard = (game, name) => Boolean(CARDS[id(name)].cpuWants(game, game.players[0]));
function wantsAbility(game, pokemon) {
    return Boolean(game.topCard(pokemon).ability.cpuWants(game, game.players[0], pokemon));
}
function play(game, name) {
    const inst = makeCard(game, id(name));
    game.players[0].hand.push(inst);
    expect(game.applyCommand(0, { type: 'playTrainer', uid: inst.uid }), game.lastError).toBe(true);
    settle(game);
}
function attack(game, index = 0) {
    expect(game.applyCommand(0, { type: 'attack', index }), game.lastError).toBe(true);
    settle(game);
}

describe('CPU のカードの使いどころ', () => {
    it('にげあしドロー：何もついていないノココッチだけ、山札にもどす', () => {
        const bare = midGame({ bench: ['SV5K-057'] });
        expect(wantsAbility(bare, bare.players[0].bench[0])).toBe(true);
        const holding = midGame({ bench: [{ id: 'SV5K-057', energies: [energy('fire')] }] });
        expect(wantsAbility(holding, holding.players[0].bench[0])).toBe(false);
    });

    it('Nの筋書き：移すとワザが使えるときに、そのエネルギーを移す', () => {
        const game = midGame({ active: { id: cobalion, energies: [energy('metal')] }, bench: [{ id: cobalion, energies: [energy('fire'), energy('metal'), energy('metal')] }] });
        expect(wantsCard(game, 'Nの筋書き')).toBe(true);
        play(game, 'Nの筋書き');
        const active = game.players[0].active;
        expect(active.energies.length).toBeGreaterThanOrEqual(2);
        expect(game.checkAttack(game.players[0], 0)).toBeNull();
        const ready = midGame({ active: { id: cobalion, energies: loaded }, bench: [{ id: cobalion, energies: loaded }] });
        expect(wantsCard(ready, 'Nの筋書き')).toBe(false);
    });

    it('ポピー：移すとワザが使えるときだけ使う', () => {
        const game = midGame({ active: { id: cobalion, energies: [energy('metal')] }, bench: [{ id: cobalion, energies: [energy('metal'), energy('metal')] }] });
        expect(wantsCard(game, 'ポピー')).toBe(true);
        play(game, 'ポピー');
        expect(game.checkAttack(game.players[0], 0)).toBeNull();
        const ready = midGame({ active: { id: cobalion, energies: loaded }, bench: [{ id: cobalion, energies: loaded }] });
        expect(wantsCard(ready, 'ポピー')).toBe(false);
    });

    it('おはやし笛：手札にボスの指令があるときだけ使う', () => {
        const game = midGame({ active: { id: cobalion, energies: loaded }, hand: [id('ボスの指令')] });
        expect(wantsCard(game, 'おはやし笛')).toBe(true);
        const without = midGame({ active: { id: cobalion, energies: loaded } });
        expect(wantsCard(without, 'おはやし笛')).toBe(false);
    });

    it('アサシンリターン：ダメージが多いときだけ、手札にもどる', () => {
        const dark = [energy('darkness'), energy('darkness')];
        for (const [damage, returns] of [[200, true], [0, false]]) {
            const game = midGame({ active: { id: crobat, energies: dark, damage }, bench: [{ id: cobalion, energies: loaded }], foe: cobalion });
            attack(game);
            expect(game.players[0].hand.some(inst => inst.id === crobat), `ダメージ${damage}`).toBe(returns);
        }
    });

    it('山札にもどるワザ：ダメージが多いときだけ、もどる', () => {
        for (const [damage, returns] of [[120, true], [0, false]]) {
            const game = midGame({ active: { id: 'S8-106', energies: [energy('psychic'), energy('psychic')], damage }, bench: [{ id: cobalion, energies: loaded }] });
            attack(game, 1);
            expect(game.players[0].deck.some(inst => inst.id === 'S8-106'), `ダメージ${damage}`).toBe(returns);
        }
    });

    it('パラライズボール：次の番も打てるエネルギーが残るときだけ、マヒにする', () => {
        for (const [count, paralyzes] of [[4, true], [3, false]]) {
            const game = midGame({ active: { id: 'SV2D-025', energies: Array(count).fill(energy('lightning')) }, foe: cobalion });
            attack(game, 1);
            expect(game.players[0].active.energies.length, `エネルギー${count}個`).toBe(paralyzes ? 2 : 3);
        }
    });

    it('ナイトゲート：バトルポケモンがワザを使えないときに入れ替える', () => {
        const stuck = midGame({ bench: ['SV3a-035', { id: cobalion, energies: loaded }] });
        expect(wantsAbility(stuck, stuck.players[0].bench[0])).toBe(true);
        const ready = midGame({ active: { id: cobalion, energies: loaded }, bench: ['SV3a-035', { id: cobalion, energies: loaded }] });
        expect(wantsAbility(ready, ready.players[0].bench[0])).toBe(false);
    });

    it('きえさるつばさ：ダメージが多いときだけ、山札にもどる', () => {
        for (const [damage, wants] of [[150, true], [0, false]]) {
            const game = midGame({ bench: [{ id: 'S11-112', damage }, { id: cobalion, energies: loaded }] });
            expect(wantsAbility(game, game.players[0].bench[0]), `ダメージ${damage}`).toBe(wants);
        }
    });

    it('バトルスイッチ：替えると強いワザが使えるときだけ、入れ替える', () => {
        const active = { id: 'S5I-053', energies: [energy('metal'), energy('fire')] };
        const better = midGame({ active, hand: ['SV3a-073'] });
        expect(wantsAbility(better, better.players[0].active)).toBe(true);
        const same = midGame({ active, hand: ['S5I-053'] });
        expect(wantsAbility(same, same.players[0].active)).toBe(false);
    });

    it('ミカンのまなざし・アイアンディフェンダー：30減らせば耐えられるときだけ使う', () => {
        const threatened = damage => midGame({ active: { id: cobalion, damage }, foe: { id: crobat, energies: [energy('darkness'), energy('darkness')] } });
        for (const name of ['ミカンのまなざし', 'アイアンディフェンダー']) {
            expect(wantsCard(threatened(110), name), name).toBe(true);
            expect(wantsCard(threatened(0), name), name).toBe(false);
        }
    });

    it('バーネット博士・レホール：トラッシュから使うカードがあるときだけ使い、それを落とす', () => {
        for (const name of ['バーネット博士', 'レホール']) {
            const game = midGame({ deck: ['S11a-080', ...Array(10).fill(energy('fire'))] });
            expect(wantsCard(game, name), name).toBe(true);
            play(game, name);
            expect(game.players[0].discard.some(inst => inst.id === 'S11a-080'), name).toBe(true);
            expect(game.players[0].discard.some(inst => inst.id === energy('fire')), name).toBe(false);
            expect(wantsCard(midGame(), name), name).toBe(false);
        }
    });

    it('「やさしい」は前のまま使わない', () => {
        const game = midGame({ active: { id: cobalion, energies: [energy('metal')], damage: 110 }, bench: [{ id: cobalion, energies: loaded }], hand: [id('ボスの指令')], deck: ['S11a-080'], foe: { id: crobat, energies: [energy('darkness'), energy('darkness')] } });
        game.level = 'easy';
        for (const name of ['ポピー', 'おはやし笛', 'バーネット博士', 'レホール', 'ミカンのまなざし', 'アイアンディフェンダー']) {
            expect(wantsCard(game, name), name).toBe(false);
        }
    });

    it('夜のアカデミー：山札がなければ使うが、長引いた対局では使わない', () => {
        for (const [turn, uses] of [[9, true], [61, false]]) {
            const game = midGame({ active: cobalion, hand: [energy('fire')], deck: [] });
            game.turn = turn;
            game.turnState.energyAttached = true;
            game.stadium = { inst: makeCard(game, id('夜のアカデミー')), owner: 0 };
            for (let guard = 0; game.current === 0 && game.phase === 'main' && guard < 10; guard++) runCpuStep(game);
            expect(game.commands.some(command => command.type === 'useStadium'), `${turn}番目`).toBe(uses);
        }
    });
});
