/**
 * 技・状態・見込みを、画面に出す文にする（版2）
 */

import { MOVES, EFFECTS, STATUSES, STAGE_NAMES } from './data.js';
import { ABILITIES, ITEMS, effectChance } from './traits.js';

// 特性と持ち物の説明（版3のポケモン。なければ空の配列）
export function traitText(u) {
    if (!u.ability) return [];
    const item = u.item ? ITEMS[u.item] : null;
    return [
        `特性 ${ABILITIES[u.ability].name}：${ABILITIES[u.ability].text}`,
        item ? `持ち物 ${item.name}${u.itemUsed ? '（使った）' : ''}：${item.text}` : '持ち物なし'
    ];
}

const stageText = (boost) => Object.entries(boost).map(([k, n]) => `${STAGE_NAMES[k]}${n > 0 ? '+' : ''}${n}`).join('・');

// 追加効果（なければ空）。user は技を使うポケモン（分かるときだけ渡す。特性で確率が変わる）
export function effectText(moveId, user) {
    const move = MOVES[moveId];
    if (move.boost) return `自分の${stageText(move.boost)}（毎ターン1ずつ戻る。使ったフェイズは、下がった分も戻らない）`;
    if (move.heal) return 'HPを半分回復';
    if (move.protect) return '次の自分の番まで技を受けない（続けて使えない）';
    if (move.status) return `相手を${STATUSES[move.status].name}にする`;
    const e = EFFECTS[moveId];
    if (!e) return '';
    if (e.sure) return '必ず当たる';
    if (e.recoil) return `反動：与えた量の1/${Math.round(1 / e.recoil)}`;
    const chance = effectChance(user, e.chance);
    if (e.status) return `${chance}%で${STATUSES[e.status].name}`;
    return e.self ? `${chance}%で自分の${stageText(e.self)}` : `${chance}%で相手の${stageText(e.foe)}`;
}

export const moveNumbers = (moveId) => {
    const m = MOVES[moveId];
    if (m.self) return '補助・自分に使う';
    if (m.cat === 'st') return `補助 命中${m.acc} 射程${m.range}`;
    return `威力${m.power} 命中${m.acc} 射程${m.range}`;
};

const effLabel = (eff) => (eff === 0 ? 'こうかなし' : eff > 1 ? `ばつぐん×${eff}` : eff < 1 ? `いまひとつ×${eff}` : '等倍');

// 攻撃の前の見込み（rules.js の forecast）を、2行の文にする
export function forecastText(moveId, f, user) {
    if (f.guarded) return ['相手はまもっている（効かない）'];
    if (MOVES[moveId].cat === 'st') {
        const text = f.blocked ? [f.blocked] : [`命中${f.acc}%`, effectText(moveId)];
        if (f.mirror) text[text.length - 1] += `・自分も${STATUSES[f.mirror].name}になる${f.mirrorCured ? '（ラムのみですぐ治る）' : ''}`;
        return text;
    }
    const ko = f.ko === 'sure' ? '当たればたおせる' : f.ko === 'maybe' ? '乱数しだいでたおせる' : 'たおせない';
    const first = [`予想 ${f.low}〜${f.high}`, `命中${f.acc}%`, effLabel(f.eff), ...(f.stab ? ['タイプ一致'] : [])].join('・');
    const effect = EFFECTS[moveId]?.sure || f.extra === false ? '' : effectText(moveId, user);
    return [first, [ko, effect, ...(f.tags?.length ? [`${f.tags.join('・')}こみ`] : [])].filter(Boolean).join('・')];
}

// 状態・能力の段階・まもるの説明（版2のポケモン。なければ空の配列）
export function conditionText(u) {
    if (!u.stages) return [];
    const list = [];
    if (u.status) list.push(`${STATUSES[u.status].name}（${STATUSES[u.status].text}）`);
    const stages = Object.entries(u.stages).filter(([, n]) => n !== 0);
    if (stages.length) list.push(stageText(Object.fromEntries(stages)));
    if (u.guard) list.push('まもっている');
    if (u.stuck) list.push('このフェイズは動けない');
    return list;
}

// 盤のコマに付ける小さな印（文字）
export function unitMarks(u) {
    if (!u.stages) return '';
    const up = Object.values(u.stages).some(n => n > 0);
    const down = Object.values(u.stages).some(n => n < 0);
    return (u.status ? `<i class="mark st-${u.status}">${STATUSES[u.status].mark}</i>` : '')
        + (up || down || u.guard ? `<i class="mark buff">${u.guard ? '守' : ''}${up ? '↑' : ''}${down ? '↓' : ''}</i>` : '');
}

// 割合（0〜1）を％の数字の文にする。少しでもあれば 0 にせず、全部でなければ 100 にしない
export function percentText(v, digits = 0) {
    const scale = 10 ** digits;
    let n = Math.round(v * 100 * scale) / scale;
    if (!digits && n === 0 && v > 0) n = 1;
    if (!digits && n === 100 && v < 1) n = 99;
    return `${n.toFixed(digits)}%`;
}

// 2つの割合を並べて出す。違う値が同じ表示になるときは、小数の桁を足す
export function percentPair(a, b) {
    let pair;
    for (let digits = 0; digits <= 2; digits++) {
        pair = [percentText(a, digits), percentText(b, digits)];
        if (a === b || pair[0] !== pair[1]) break;
    }
    return pair;
}

// 席ごとの、残りHP（手持ちの割合の平均）の表示
export const hpShares = ({ result, sides }) => percentPair(...[0, 1].map(seat => result.scores[seat] / sides[seat].units.length));

// 時間切れの判定のときだけ、比べた残りHPを添える。それ以外は空
export function judgeText(view) {
    const { result, sides, players } = view;
    if (result?.reason !== 'time') return '';
    const me = view.you ?? 0;
    const shares = hpShares({ result, sides });
    const side = (seat) => `${seat === me ? 'あなた' : players[seat].name} ${shares[seat]}`;
    const close = result.winner !== null && shares[0] === shares[1] ? '（差はわずか）' : '';
    return `残りHPの平均：${side(me)}・${side(1 - me)}${close}`;
}
