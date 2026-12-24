/**
 * 画面に出す文や、押し方の決まり（DOM に依存しない。画面とテストで同じものを使う）
 */

import { describeTrio } from './game.js';

export const HINT_ARM_MS = 4000;     // 1回目を押してから、この間にもう一度押すとヒントが出る
export const HINT_IGNORE_MS = 450;   // 1回目の直後の押し（二度押し）は数えない

const ATTRIBUTE_NAMES = { number: '数', shape: '形', shading: '塗り', color: '色' };

// セットでない3枚の理由（どの特徴が「2枚だけ同じ」か）
export function wrongMessage(cards) {
    if (cards.length === 4) return 'スーパーセットではありません：どう2枚ずつに分けても、3枚目が同じになりません';
    const names = describeTrio(cards)
        .filter(trait => !trait.same && !trait.different)
        .map(trait => ATTRIBUTE_NAMES[trait.key]);
    return `セットではありません：${names.join('・')}が2枚だけ同じ`;
}

// ヒントを出すと何かを失うか（タイムアタックはベスト、対戦は点）。confirmed：この対局で、確かめて使ったことがある
export function hintLoses(view, confirmed) {
    const me = view.viewer === null ? null : view.players[view.viewer];
    if (!me || view.hintCard !== null) return false;   // 出ているヒントは、もう一度見ても何も減らない
    if (view.mode === 'solo') return me.hints === 0;
    return !confirmed && me.score > 0;
}

// 確かめが要るヒントのボタンを押した：'arm'（知らせを出す）・'ignore'（二度押し）・'go'（ヒントを出す）
// detail はクリックの回数の値（キーボードは 0）
export function hintPress(armedAt, now, detail) {
    if (armedAt === null || now - armedAt >= HINT_ARM_MS) return 'arm';
    if (detail > 0 && now - armedAt < HINT_IGNORE_MS) return 'ignore';
    return 'go';
}

const takesOf = (view) => (view.events ?? []).filter(event => event.type === 'take' && Array.isArray(event.cards));

// 直前に取られた3枚と取った人（なければ null）
export function lastTake(view) {
    const take = takesOf(view).at(-1);
    return take ? { name: view.players[take.seat]?.name ?? '', cards: take.cards } : null;
}

// ログの行。取った行には、その3枚を付ける（出来事が残っていない古い行は cards が null）
// ログと出来事は同じ順に増えるので、新しいほうから突き合わせる
export function logRows(view) {
    const rows = (view.logs ?? []).map(text => ({ text, cards: null }));
    const takes = takesOf(view);
    for (let i = rows.length - 1; i >= 0 && takes.length > 0; i--) {
        if (!rows[i].text.endsWith('：セット！')) continue;
        const take = takes.pop();
        if (rows[i].text !== `${view.players[take.seat]?.name}：セット！`) break;   // 食い違ったら、それより前には付けない
        rows[i].cards = take.cards;
    }
    return rows;
}
