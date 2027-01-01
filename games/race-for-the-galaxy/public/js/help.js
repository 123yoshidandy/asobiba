/**
 * 遊び方の中身（文字列を返すだけ）
 */

import { phaseIcon, goodDot, chipIcon } from './art.js';
import { pic } from './help-pictures.js';

export function helpMarkup() {
    return `
    <section>
        <h3>目的</h3>
        <p>銀河に世界を広げ、技術を開発して、勝利点を集めます。場に置いたカードの点、勝利点チップ${chipIcon}、6コストの開発の得点の合計がいちばん多い人の勝ちです。</p>
    </section>
    <section>
        <h3 data-tab="流れ">ラウンドの流れ</h3>
        <ol>
            <li>全員が同時に、行動を1つ選びます（2人の上級ルールでは2つ）。</li>
            <li>2人の上級ルール：1人が開発（入植）を2枚とも選ぶと、その段階を2回行います。相手が1枚だけ選んでいたら、相手のボーナスは1回目だけです。</li>
            <li>全員がそろったら公開し、<b>だれかが選んだ段階だけ</b>を、探索 → 開発 → 入植 → 消費 → 生産 の順に、全員で行います。</li>
            <li>その段階を選んだ人は、ボーナスを受けます。</li>
            <li>ラウンドの終わりに、手札は10枚まで。</li>
        </ol>
        ${pic('phases')}
    </section>
    <section>
        <h3>段階</h3>
        <ul class="phase-list">
            <li>${phaseIcon('explore')}<b>探索</b>：2枚引いて1枚残す。ボーナス：+5（5枚多く引く）か、+1+1（1枚多く引き、1枚多く残す）</li>
        </ul>
        ${pic('explore')}
        <ul class="phase-list">
            <li>${phaseIcon('develop')}<b>開発</b>：開発を1枚置ける。費用の枚数だけ、ほかの手札を捨てて払う。ボーナス：費用-1。同じ開発は2枚置けない</li>
        </ul>
        ${pic('develop')}
        <ul class="phase-list">
            <li>${phaseIcon('settle')}<b>入植</b>：世界を1枚置ける。ふつうの世界は手札で払い、<b>軍事の世界</b>（赤い枠）は払わずに、軍事力が防御以上なら置ける。ボーナス：置いたら1枚引く</li>
        </ul>
        ${pic('settle')}
        <ul class="phase-list">
            <li>${phaseIcon('consume')}<b>消費</b>：消費の力で商品を使い、勝利点やカードを得る（商品を使う力は、使えるなら必ず使う）。ボーナス：交易（先に商品を1つ売り、${goodDot('novelty')}2・${goodDot('rare')}3・${goodDot('gene')}4・${goodDot('alien')}5枚引く）か、勝利点2倍</li>
        </ul>
        ${pic('trade')}
        <ul class="phase-list">
            <li>${phaseIcon('produce')}<b>生産</b>：生産の世界に商品が載る。ボーナス：ウィンドフォールの世界に商品を1つ</li>
        </ul>
    </section>
    <section>
        <h3 data-tab="商品">商品とウィンドフォール</h3>
        <p>世界には商品の種類があります：${goodDot('novelty')}新奇品・${goodDot('rare')}希少品・${goodDot('gene')}遺伝子・${goodDot('alien')}異星の品。1つの世界に載る商品は1つまで。ウィンドフォールの世界（点線の枠）は、置いたときに商品が載り、生産の段階ではほかの力でだけ商品が載ります。</p>
        ${pic('goods')}
    </section>
    <section>
        <h3 data-tab="終わり">ゲームの終わり</h3>
        <p>だれかの場札が12枚になるか、勝利点チップ（人数×12）が尽きたら、<b>そのラウンドの終わり</b>に終わります。同点なら、商品と手札の合計が多い人の勝ち。</p>
        ${pic('end')}
    </section>
    <section>
        <h3>操作</h3>
        <ul>
            <li>カードを押すと、下の欄に効果の全文が出ます。「詳しく」で大きく見られます。</li>
            <li>開発・入植は、置くカードを押してから、払うカードを押します。</li>
            <li>相手の欄を押すと、その人の場札が見られます。</li>
        </ul>
    </section>`;
}
