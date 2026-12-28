/**
 * 遊び方の中身（文字列を返すだけ）
 */

import { roleIcon, barrel, coin, vpIcon } from './art.js';
import { ROLE_NAMES } from './data.js';
import { pic } from './help-pictures.js';

export function helpMarkup() {
    const role = (key, text) => `<li>${roleIcon(key)}<span><b>${ROLE_NAMES[key]}</b>：${text}</span></li>`;
    return `
    <section>
        <h3>目的</h3>
        <p>島に農園を開き、都市に建物を建て、品を船で本国へ送って、勝利点を集めます。勝利点チップ${vpIcon}＋建物の点＋大きい建物の点の合計がいちばん多い人の勝ちです。建物の効果と大きい建物の点は、その建物に入植者がいるときだけ有効です。</p>
    </section>
    <section>
        <h3>ラウンド</h3>
        <ol>
            <li>総督から順に、1人ずつ役割を1つ選びます。</li>
            <li>選んだ役割は、<b>選んだ人から順に全員</b>が行います。選んだ人には特権があります。</li>
            <li>全員が選んだら、選ばれなかった役割に1ドゥブロン${coin}ずつ載ります（次に選んだ人がもらえる）。総督は左の人へ。</li>
        </ol>
        ${pic('round')}
    </section>
    <section>
        <h3>役割</h3>
        <ul class="role-list">
            ${role('settler', '表の農園から1枚取る。選んだ人は石切り場も選べる（石切り場は建物を安くする）')}
            ${role('mayor', '船の入植者を配り、全員が島と都市に並べ直す。選んだ人は1人多く。空いたマスがあるうちはサンフアン（置き場）に残せない')}
            ${role('builder', '建物を1つ建てられる。選んだ人は1安い。入植者のいる石切り場1つにつき、建物の列の数まで1ずつ安い')}
        </ul>
        ${pic('build')}
        <ul class="role-list">
            ${role('craftsman', '入植者のいる農園と、生産の建物の入植者の少ない方の数だけ品を作る（とうもろこしは建物なし）。選んだ人は1つ多く')}
        </ul>
        ${pic('craft')}
        <ul class="role-list">
            ${role('trader', '商館に品を1つ売れる。商館に同じ品は売れない。4つで空になる。選んだ人は+1')}
        </ul>
        ${pic('trade')}
        <ul class="role-list">
            ${role('captain', '品を船に積み、1つにつき1点。同じ品は同じ船に、船ごとに1種類。積めるなら積まなければならない。選んだ人は+1点。終わりに、品は1つ（と倉庫の分）だけ残して腐る')}
        </ul>
        ${pic('ship')}
        ${pic('keep')}
        <ul class="role-list">
            ${role('prospector', '選んだ人が1ドゥブロン（4人から）')}
        </ul>
    </section>
    <section>
        <h3>品と値段</h3>
        <p>${barrel('corn')}とうもろこし0　${barrel('indigo')}藍1　${barrel('sugar')}砂糖2　${barrel('tobacco')}タバコ3　${barrel('coffee')}コーヒー4（売るときのドゥブロン）</p>
    </section>
    <section>
        <h3 data-tab="終わり">ゲームの終わり</h3>
        <p>入植者が足りずに船を満たせない、勝利点チップが尽きた、だれかの都市の12マスが埋まった、のどれかが起きたら、<b>そのラウンドの終わり</b>に終わります。同点なら、お金と品の合計が多い人の勝ち。長さ「短い」（このゲームの短縮ルール）は、入植者と勝利点チップがおよそ半分です。</p>
    </section>
    <section>
        <h3>操作</h3>
        <ul>
            <li>市長のときは、島の農園や都市の建物を押して入植者を置いたり外したりします。「おまかせ」で並べることもできます。</li>
            <li>相手の欄を押すと、その人の島と都市が見られます。建物を押すと効果が見られます。</li>
            <li>役割が終わるたびに、何が起きたかの一覧が出ます。</li>
        </ul>
    </section>`;
}
