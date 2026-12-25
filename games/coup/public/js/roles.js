/**
 * 役割と行動のデータ（基本ゲーム）
 */

export const ROLES = {
    duke: { name: '公爵', color: '#8a4fb8', text: '税：3コインを得る。援助をブロックする' },
    assassin: { name: '暗殺者', color: '#3b3f4a', text: '暗殺：3コインを払い、1人の影響力を1つ失わせる' },
    ambassador: { name: '大使', color: '#3a9a63', text: '交換：山から2枚引き、手札と入れ替えて2枚戻す。強奪をブロックする' },
    captain: { name: '船長', color: '#2f74c0', text: '強奪：1人から2コインを奪う。強奪をブロックする' },
    contessa: { name: '伯爵夫人', color: '#c8433a', text: '暗殺をブロックする' }
};

export const ROLE_ORDER = Object.keys(ROLES);
export const COPIES = 3;

// claim：名乗る役割 / cost：払うコイン / target：相手を選ぶか / blockers：ブロックできる役割 / anyone：だれでもブロックできるか
export const ACTIONS = {
    income: { name: '収入', claim: null, cost: 0, target: false, blockers: [], text: '1コインを得る' },
    foreignAid: { name: '援助', claim: null, cost: 0, target: false, blockers: ['duke'], anyone: true, text: '2コインを得る' },
    coup: { name: 'クー', claim: null, cost: 7, target: true, blockers: [], text: '7コインを払い、1人の影響力を1つ失わせる。防げない' },
    tax: { name: '税', claim: 'duke', cost: 0, target: false, blockers: [], text: '3コインを得る' },
    assassinate: { name: '暗殺', claim: 'assassin', cost: 3, target: true, blockers: ['contessa'], text: '3コインを払い、1人の影響力を1つ失わせる' },
    steal: { name: '強奪', claim: 'captain', cost: 0, target: true, blockers: ['captain', 'ambassador'], text: '1人から2コインを奪う' },
    exchange: { name: '交換', claim: 'ambassador', cost: 0, target: false, blockers: [], text: '山から2枚引き、2枚戻す' },
    // ここから改革派の拡張だけの行動。convert のコインは自分1・相手2で、国庫に入る。deny：その役割を「持っていない」と名乗る
    convert: { name: '改宗', claim: null, cost: 1, target: true, blockers: [], reform: true, text: '派閥を変える。自分は1コイン、相手は2コインを国庫へ' },
    embezzle: { name: '横領', claim: null, deny: 'duke', cost: 0, target: false, blockers: [], reform: true, text: '公爵がないと名乗り、国庫のコインを全部取る' }
};

export const ACTION_ORDER = Object.keys(ACTIONS).filter(a => !ACTIONS[a].reform);
export const REFORM_ACTION_ORDER = Object.keys(ACTIONS);
export const FACTIONS = [{ name: '守旧派', short: '守' }, { name: '改革派', short: '改' }];
export const CONVERT_OTHER_COST = 2;

export const STARTING_COINS = 2;
export const MUST_COUP = 10;
