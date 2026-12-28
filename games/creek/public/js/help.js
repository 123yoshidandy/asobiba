// packages/puzzle-kit 0.12.9 からコピーしたファイル。ここでは直さず、packages/puzzle-kit で直してから同期する
/**
 * 遊び方の中身（種類の rules・controls・difficulties と、遊び方の種類の説明）。ルールの例の図は help-pictures.js
 */

import { PUZZLE_TYPE, DIFFICULTIES } from './puzzles/registry.js';
import { HINT_PENALTY_MS } from './session.js';
import { WRONG_PENALTY_MS } from './race.js';
import { examplesHtml, renderExamples } from './help-pictures.js';
import { COOP } from './puzzle-set.js';

const escape = (text) => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ルールの例の図（種類の examples）を、helpHtml() を入れた要素の中に描く
export const renderHelpPictures = (root) => renderExamples(root, PUZZLE_TYPE);

// 解き直しの扱い。追加の記録欄（手数など）に解き直しも数える種類（retryRecords）は、欄の名前を出す
function retryNote(type) {
    if (!type.records || !type.retryRecords) return '結果の「同じ問題をもう一度」で解き直したときも、記録には数えません。';
    const names = type.records.metrics.map(metric => metric.label).join('・');
    return `結果の「同じ問題をもう一度」で解き直したときは、最短の記録には数えませんが、${escape(names)}の自己ベストには数えます（ヒントを使ったときは、どちらにも数えません）。`;
}

export function helpHtml() {
    const type = PUZZLE_TYPE;
    const hint = HINT_PENALTY_MS / 1000;
    return `
        <h3>ルール</h3>
        ${type.rules.map((text, i) => `<p>${escape(text)}</p>${examplesHtml(type, i)}`).join('')}
        <h3>操作</h3>
        <p>${escape(type.controls)}</p>${type.noUndo ? '' : `
        <p>盤の下の「待った」「やり直し」で、1手ずつ戻したり進めたりできます。「ここから試す」で今の盤に目印を付けると、仮に進めたあと「目印まで戻す」で一度に戻れます（戻したことは「待った」で取り消せます）。</p>`}
        <p class="sizes">${DIFFICULTIES.map(d => `${d.label} ${escape(type.difficulties[d.id])}`).join('・')}</p>
        <h3>遊び方の種類</h3>
        <ul>
            <li><b>フリー</b>：難しさを選んで、1問ずつ解きます。</li>
            <li><b>オンライン</b>：同じ問題を全員で解き、合計の時間の短い人が勝ちです。</li>${COOP ? `
            <li><b>オンラインの協力</b>：部屋の「遊び方」で「協力」を選ぶと、2〜4人で同じ盤を埋めます。だれが入れたマスかは番号の印で分かり、同じマスは後から入れた方が残ります。「待った」は自分の直前の入力だけを戻します（ほかの人が書き替えたマスはそのままです）。ヒントはだれでも使え、時間は足さずに回数を出します。順位はなく、全部解けたら全員でクリアです。CPU は足せません。</li>` : ''}
        </ul>
        <p>電球のボタンでヒント（${escape(type.hintTarget || '次に決まるマス')}）が光ります。時間を計る遊びでは、ヒント1回につき ${hint} 秒を足します（オンラインで、まちがった盤面を送ったときは ${WRONG_PENALTY_MS / 1000} 秒）。</p>
        <p>ヒントを使った問題は、最短の記録に数えません。${type.retry ? retryNote(type) : ''}</p>
        <p>${escape(type.answerNote || 'どの問題も、答えは1つに決まります。')}</p>`;
}
