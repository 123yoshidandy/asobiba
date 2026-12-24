/**
 * 盤を押したときの下書きの決め方。画面に依存しない
 */

import { DETECTIVES, SUSPECTS } from './data.js';
import { TRACK } from './board.js';

// ジョーカー：選んだ刑事の1マス先なら、そこに別の刑事がいても行き先にする。ほかのマスの刑事を押すと選び直す
export function jokerTap(detectives, pick, space) {
    if (pick.who && (space - detectives[pick.who] + TRACK) % TRACK === 1) return { who: pick.who, steps: 1 };
    const here = DETECTIVES.filter(d => detectives[d.key] === space).map(d => d.key);
    if (!here.length) return { who: pick.who, steps: pick.steps };
    // 同じマスに何人かいれば、押すたびに順に選ぶ
    return { who: here[(here.indexOf(pick.who) + 1) % here.length], steps: undefined };
}

const DET_NAME = Object.fromEntries(DETECTIVES.map(d => [d.key, d.name]));
const SHORT = Object.fromEntries(SUSPECTS.map(s => [s.key, s.short ?? s.name]));
const ACTS = ['move', 'rotate', 'exchange', 'alibi'];

// 盤を押しても下書きが変わらないときの理由。押せるなら null。pos はタイル、space は道のマス（どちらかが null）
export function tapRefusal(view, pick, pos, space) {
    if (!pick) return '先に下の行動タイルを選びます';
    if (DET_NAME[pick.action]) {
        const steps = space === null ? 0 : (space - view.detectives[pick.action] + TRACK) % TRACK;
        return steps === 1 || steps === 2 ? null : `${DET_NAME[pick.action]}は時計回りに1〜2マス先（光るマス）へ進めます`;
    }
    if (pick.action === 'joker') {
        if (space !== null) {
            if (DETECTIVES.some(d => view.detectives[d.key] === space)) return null;
            if (pick.who && (space - view.detectives[pick.who] + TRACK) % TRACK === 1) return null;
        }
        return pick.who ? '進めるのは1マス先（光るマス）だけです' : '先に動かす刑事を押します';
    }
    if (pick.action === 'rotate') {
        if (pos === null) return '回すタイルを押します';
        return view.rotated.includes(pos) ? 'このラウンドに回したタイルです' : null;
    }
    if (pick.action === 'exchange') return pos === null ? '入れ替えるタイルを押します' : null;
    return 'アリバイは「決定」を押します';
}

// 相手の直前の手（前の自分の手番より後の分）。盤に枠を残す刑事と、タイルの今の場所
export function opponentMarks(view, mine) {
    const acts = view.events.filter(e => ACTS.includes(e.type));
    let i = acts.length - 1;
    const watching = view.you !== 0 && view.you !== 1;
    const foe = watching ? acts[i]?.seat : 1 - view.you;
    // 自分の番の途中の手は飛ばして、その前の相手の手を見る
    if (mine) while (i >= 0 && acts[i].seat !== foe) i--;
    const tiles = new Set();
    const detectives = new Set();
    const at = (suspect, pos) => {
        const now = view.tiles.findIndex(t => t.suspect === suspect);
        tiles.add(now < 0 ? pos : now);
    };
    for (; i >= 0 && acts[i].seat === foe; i--) {
        const e = acts[i];
        if (e.type === 'move' && e.steps) detectives.add(e.who);
        if (e.type === 'rotate') at(e.suspect, e.tile);
        if (e.type === 'exchange') {
            at(e.suspects?.[0], e.a);
            at(e.suspects?.[1], e.b);
        }
    }
    return { tiles: [...tiles], detectives: [...detectives] };
}

// 相手の手の知らせ。who は「相手」か役の名前
export function actionText(e, who) {
    if (e.type === 'move') {
        if (!e.steps) return `${who}：ジョーカーで、だれも動かさず`;
        return `${who}：${e.action === 'joker' ? 'ジョーカーで' : ''}${DET_NAME[e.who]}を${e.steps}マス`;
    }
    if (e.type === 'rotate') return e.suspect ? `${who}：${SHORT[e.suspect]}のタイルを回転` : `${who}：タイルを回転`;
    if (e.type === 'exchange') return e.suspects ? `${who}：${e.suspects.map(k => SHORT[k]).join('と')}を入れ替え` : `${who}：タイルを入れ替え`;
    if (e.type === 'alibi') return e.card ? `${who}：アリバイ（${SHORT[e.card]}）` : `${who}がアリバイカードを引きました`;
    return null;
}

// 目撃の結果（あり／なしと、見えた容疑者）
export function witnessText(witness) {
    const seen = witness.visible.map(k => SHORT[k]).join('・') || 'だれもいない';
    return `${witness.jackSeen ? 'あり' : 'なし'}（見えた：${seen}）`;
}
