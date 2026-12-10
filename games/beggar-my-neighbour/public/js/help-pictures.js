/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml・backHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：goal / flip / face / counter / take / end / diff
 * 絵札の枚数は、ゲームの判定（faceValue）で決める
 */

import { cardHtml, backHtml } from './art.js';
import { faceValue } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const row = (cards, text = '', cls = '') => `<div class="pic-card"><span class="pic-row ${cls}">${cards.join('')}</span>${note(text)}</div>`;
const backs = (count) => Array.from({ length: count }, () => backHtml());
const faces = (cards, pick = -1) => cards.map((c, i) => cardHtml(c, { cls: i === pick ? 'pic-pick' : '' }));

const SCENES = {
    // 目的：配って、相手の札をすべて取る
    goal: () => pic(`${row(backs(3), 'あなた 26枚', 'tight')}<span class="pic-vs" aria-hidden="true">VS</span>${row(backs(3), '相手 26枚', 'tight')}${caption(['52枚を配る（3人なら18・17・17枚）', '相手の札を<b>すべて取れば</b>勝ち'])}`),

    // めくる：数字の札なら、そのまま次の人へ
    flip: () => pic(`${row(faces(['7H']), 'あなた')}${arrow}${row(faces(['3S']), '相手')}${arrow}${row(faces(['9D']), 'あなた')}${caption(['順番に、山の一番上を<b>1枚ずつ</b>出す', '数字の札なら、そのまま次の人へ'])}`),

    // 絵札：次の人が、その枚数を返す
    face: () => pic(`${row(faces(['KS']), 'あなた')}${arrow}${row(faces(['4D', '8C', '2H']), '相手が3枚返す', 'tight')}${caption([`絵札は、J=${faceValue('JC')}・Q=${faceValue('QH')}・K=${faceValue('KS')}・A=${faceValue('AD')} 枚`, '次の人が、その枚数だけ<b>返す</b>'])}`),

    // 返す途中の絵札：返す役が交代する
    counter: () => pic(`${row(faces(['KS']), 'あなた')}${arrow}${row(faces(['5D', 'QH'], 1), '相手', 'tight')}${arrow}${row(faces(['3C', '8S']), 'あなたが2枚返す', 'tight')}${caption(['返す途中の Q で、返す役が<b>交代</b>', 'Q の2枚を、こんどはあなたが返す'])}`),

    // 取る：絵札を出さずに返し終えたら、最後の絵札の人が取る
    take: () => pic(`${row([...faces(['KS']), ...faces(['4D', '8C', '2H'])], '場の札', 'tight')}${arrow}${row(backs(3), 'あなたが全部取る', 'tight')}${caption(['返し終えたら、最後の絵札を出した人が<b>場の札をすべて取る</b>', '山の下に積んで、その人からまた始める'])}`),

    // 終わり：手札がなくなったら負け、1人だけ残れば勝ち
    end: () => pic(`<span class="pic-score worst">0枚</span>${arrow}<span class="pic-score best">52枚</span>${caption(['自分の番に手札がない人は、負け', '札を持つ人が<b>1人だけ</b>になったら勝ち'])}`),

    // 戦争との違い
    diff: () => pic(`${row(faces(['9S', '6H']), '戦争：同時に出して強さを比べる')}${row(faces(['9S']), 'ブタ：順番に出す（比べない）')}${caption(['ブタには、札の強さの勝ち負けがない', '<b>絵札</b>で、相手に札を出させる'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
