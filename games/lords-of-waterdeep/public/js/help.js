/**
 * 遊び方と、タイトルの絵
 */

import { pic } from './help-pictures.js';

const cb = (k) => `<i class="cb ${k}"></i>`;

export function helpHtml() {
    return `
<h3 data-tab="目的">目的</h3>
<p>ウォーターディープの街を陰で操るロード（領主）になり、8ラウンドの間に冒険者を集めて<b>クエスト</b>を達成し、点を競います。</p>
<h3 data-tab="目的">冒険者と金貨</h3>
<p>${cb('f')} 戦士 ${cb('r')} 盗賊 ${cb('w')} 魔法使い ${cb('c')} 僧侶 ${cb('g')} 金貨。クエストは、書かれた冒険者と金貨を払って達成します。</p>
<h3 data-tab="手番">番の流れ</h3>
<ul>
<li>先手番から順に、エージェントを1人ずつ<b>空いている場所</b>に置き、その場所の効果を受けます。置ける場所が光ります</li>
</ul>
${pic('place')}
<ul>
<li>番の終わりに、そろったクエストを1枚達成できます</li>
</ul>
${pic('complete')}
<ul>
<li>全員が置き終わるとラウンドが終わります。エージェントは手元に戻ります</li>
</ul>
<h3 data-tab="手番">主な場所</h3>
<ul>
<li><b>崖見の宿</b>：表のクエストを取る（金貨2・陰謀カード・入れ替えのどれかがつく）</li>
<li><b>建築家の会館</b>：建物を建てる。建物は新しい場所になり、ほかの人が使うたびに持ち主も得をする。売れ残った建物にはラウンドごとに1点が積まれ、建てた人が得る</li>
</ul>
${pic('build')}
<ul>
<li><b>ウォーターディープ城</b>：次のラウンドの先手番になり、陰謀カードを1枚引く</li>
<li><b>ウォーターディープ港</b>：陰謀カードを1枚使う。ラウンドの終わりに、そのエージェントを空いている場所へ置き直せる</li>
</ul>
<h3 data-tab="クエスト">クエスト</h3>
<p>魔術・信仰・謀略・戦争・交易の5種類。<b>プロット</b>のクエストは、達成した後ずっと効く効果があります。<b>義務クエスト</b>を渡されると、それを達成するまでほかのクエストは達成できません。</p>
${pic('mandatory')}
<h3 data-tab="クエスト">ロード</h3>
<p>ゲームの初めに配られる秘密の目標です。2種類のクエストを1枚達成するごとに、終わりに4点。自分の段の「手元」で確かめられます。目標に合うクエストには、カードの右上に印がつきます。</p>
${pic('lord')}
<h3 data-tab="終わり・コツ">終わり</h3>
<p>8ラウンドで終わります。5ラウンド目からエージェントが1人増えます。残った冒険者1体につき1点、金貨2枚につき1点、ロードの点を足して、一番点の高い人の勝ち。同点なら金貨の多い人の勝ちです。</p>
${pic('end')}
<p>カードの要求や報酬の数は原作を参考にしたもので、すべてが原作と同じではありません。</p>
<h3 data-tab="終わり・コツ">コツ</h3>
<p>ロードの目標に合うクエストを集め、要る冒険者が取れる場所を先に押さえましょう。早めに建てた建物は、相手が使うたびに得をします。</p>`;
}

export function titleArtHtml() {
    const card = (color, req) => `<svg class="tq" viewBox="0 0 70 92"><rect x="1" y="1" width="68" height="90" rx="7" fill="#f1e6c8" stroke="rgba(0,0,0,.3)"/><rect x="1" y="1" width="68" height="9" rx="4" fill="${color}"/><rect x="10" y="20" width="50" height="4" rx="2" fill="#bfae86"/><rect x="10" y="29" width="36" height="4" rx="2" fill="#bfae86"/>${req}<text x="35" y="82" text-anchor="middle" font-size="15" font-weight="800" fill="#8f6b1c" font-family="sans-serif">★</text></svg>`;
    const cube = (x, y, c) => `<rect x="${x}" y="${y}" width="11" height="11" rx="2" fill="${c}" stroke="rgba(0,0,0,.35)"/>`;
    return [
        card('#e2702c', cube(12, 46, '#e8822a') + cube(26, 46, '#e8822a') + cube(40, 46, '#9a63da')),
        `<svg class="ico tower" aria-hidden="true"><use href="#i-tower"/></svg>`,
        card('#9a63da', cube(12, 46, '#9a63da') + cube(26, 46, '#9a63da') + cube(40, 46, '#f4f4f4'))
    ].join('');
}
