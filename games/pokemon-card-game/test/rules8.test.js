import { describe, it, expect } from 'vitest';
import { CARDS } from '../public/js/card-data.js';
import { startedGame, arrange } from './helpers.js';

const pokemon = (name, move) => Object.values(CARDS).find(card => card.supported && card.name === name
    && (card.ability?.name === move || card.attacks?.some(attack => attack.name === move)));
const byName = name => Object.values(CARDS).find(card => card.supported && card.name === name).id;
const SNORLAX = byName('カビゴン');
const WATER_BASIC = Object.values(CARDS).find(card => card.supported && card.kind === 'pokemon' && card.stage === 0 && card.type === 'water').id;
const ENERGIES = ['grass', 'fire', 'water', 'lightning', 'psychic', 'fighting', 'darkness', 'metal'].map(type => `basic-${type}-energy`);

// ワザか特性を使い、最初の選択の「最低の枚数」を返す（選択がなければ null）
function leastPick(rules, name, move) {
    const card = pokemon(name, move);
    const game = startedGame(3);
    game.rules = rules;
    game.turn = 3;
    game.current = 0;
    game.players[0].turnsTaken = 2;
    game.canPayCost = () => true;
    const me = arrange(game, 0, { active: { id: card.id, energies: [ENERGIES[0]] }, bench: [SNORLAX] });
    arrange(game, 1, { active: SNORLAX, bench: [SNORLAX] });
    me.discard = [...ENERGIES, SNORLAX, WATER_BASIC, byName('たべのこし'), byName('ハイパーボール')].map((id, index) => ({ uid: `d${index}`, id }));
    const index = card.attacks.findIndex(attack => attack.name === move);
    const ok = index >= 0 ? game.applyCommand(0, { type: 'attack', index }) : game.applyCommand(0, { type: 'useAbility', target: me.active.id });
    expect(ok, game.lastError).toBe(true);
    return game.pendingPrompt?.min ?? null;
}

describe('版8の直し：トラッシュから「まで選ぶ」は、候補があれば1枚以上', () => {
    it.each([
        ['トラッシュからつける', 'レジロックex', 'レジチャージ'],
        ['トラッシュから手札に加える', 'ラプラス', 'ふかもぐり'],
        ['トラッシュから山札にもどす', 'コイル', 'マグネキャッチ'],
        ['「好きなように」の前の形', 'パオジアン', 'スノーブリング'],
        ['名前で定めたワザ', 'ウパー', 'みずくみ'],
        ['トラッシュからベンチに出す', 'キングドラex', 'おうのごうれい'],
        ['特性', 'カビゴン', 'くいいじ']
    ])('%s（%s）', (_, name, move) => {
        expect([leastPick(7, name, move), leastPick(8, name, move)]).toEqual([0, 1]);
    });

    it('手札から「まで選ぶ」ものは、版8でも0枚でよい', () => {
        const card = Object.values(CARDS).find(item => item.supported && item.attacks?.some(attack => /^自分の手札から.*エネルギーを\d+枚まで選び、.*につける。$/.test(attack.text ?? '')));
        const move = card.attacks.find(attack => /^自分の手札から.*まで/.test(attack.text ?? '')).name;
        const game = startedGame(3);
        game.turn = 3;
        game.current = 0;
        game.players[0].turnsTaken = 2;
        game.canPayCost = () => true;
        arrange(game, 0, { active: card.id, bench: [SNORLAX], hand: ENERGIES });
        arrange(game, 1, { active: SNORLAX, bench: [SNORLAX] });
        expect(game.applyCommand(0, { type: 'attack', index: card.attacks.findIndex(attack => attack.name === move) })).toBe(true);
        expect(game.pendingPrompt.min).toBe(0);
    });
});
