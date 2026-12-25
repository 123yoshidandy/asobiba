/**
 * 遊び方と、タイトルの絵
 */

import { LEADERS } from './cards.js';
import { pic } from './help-pictures.js';

export function helpHtml() {
    return `
<h3 data-tab="目的">目的</h3>
<p>砂の惑星アラキスで、名家の当主として勢力と手を結び、紛争に勝って<b>10点</b>を目指します。だれかが10点以上になったラウンドの終わりか、10ラウンドで終わり、点の多い人の勝ち（同点はスパイス・ソラリ・水・駐屯地の部隊の順で比べます）。タイトルで「短い」を選ぶと、<b>8点</b>で終わります（このゲームの短縮ルール）。</p>
<h3 data-tab="手番">ラウンドの流れ</h3>
<ul>
<li>初めに<b>紛争</b>のカードを1枚めくり、全員が手札を5枚引きます</li>
<li>先手番から順に、1人ずつ<b>エージェントを送る</b>か<b>公開</b>をします。公開した人は、そのラウンドはもう番がありません</li>
<li>全員が公開したら<b>戦い</b>。紛争の褒美を分け、エージェントが戻り、先手番が隣へ移ります</li>
</ul>
<h3 data-tab="手番">エージェントを送る</h3>
<p>手札を1枚選び、カードに描かれた<b>印</b>と同じ印の、空いている場所に送ります。場所の費用を払い、場所とカードの効果を受けます。勢力（皇帝・ギルド・ベネ・ゲセリット・フレメン）の場所では、その勢力の<b>影響力</b>が1上がります。</p>
${pic('agent')}
<p>剣の印の場所（<b>紛争の場所</b>）では、その番に得た部隊と、駐屯地の部隊を2つまで紛争に送れます。</p>
${pic('combat')}
<h3 data-tab="手番">公開</h3>
<p>残りの手札をすべて公開し、<b>説得</b>の合計で列のカードや予備のカードを買います（買ったカードは捨て札へ）。<b>剣</b>は紛争の戦力に足されます。</p>
${pic('reveal')}
<h3 data-tab="戦い・同盟">戦い</h3>
<p>戦力は、紛争にいる部隊1つにつき2と、剣の合計（部隊がいなければ0）。紛争に部隊がいる人は、順に<b>戦闘の陰謀カード</b>を使えます。1位と2位（4人なら3位も）が褒美を得ます。同点の1位は2位の褒美、同点の2位は3位の褒美になります（3位の褒美は4人だけ。2〜3人では何も得ません）。</p>
${pic('battle')}
<h3 data-tab="戦い・同盟">影響力と同盟</h3>
<p>影響力が<b>2</b>になると1点、<b>4</b>で勢力の褒美を1度だけ得ます。影響力4以上で一番の人がその勢力と<b>同盟</b>を結び、1点を得ます（追い越されると移ります）。</p>
${pic('influence')}
<h3 data-tab="場所・カード">主な場所</h3>
<ul>
<li><b>最高評議会</b>：ソラリ5。以後、公開のたびに説得+2</li>
<li><b>メンタート</b>：ソラリ2。カードを1枚引き、このラウンドだけエージェント+1</li>
<li><b>ソードマスター</b>：ソラリ8。3人目のエージェント</li>
<li><b>砂漠</b>（帝国盆地・ハッガ盆地・大平原）：スパイスを得る。だれも送らなかった砂漠には、ラウンドの終わりにスパイスが1たまります</li>
<li><b>メランジの売却</b>：スパイス2〜5をソラリ6〜12に換える</li>
</ul>
${pic('sell')}
<h3 data-tab="場所・カード">陰謀カード</h3>
<p><b>策略</b>は自分の番に、<b>戦闘</b>は戦いのときに使います。<b>終局</b>はゲームの終わりに条件を満たせば1点です。</p>
<h3 data-tab="場所・カード">リーダー</h3>
<ul>${LEADERS.map(l => `<li><b>${l.name}</b>（${l.ability}）：${l.text}</li>`).join('')}</ul>
<p>原作より簡単にしています。同盟の追加の褒美や、部隊を引く・撤退させる効果はありません。</p>
<h3 data-tab="コツ">コツ</h3>
<p>序盤はカードを買ってデッキを強くし、評議会の席やソードマスターを早めに。中盤からは紛争と影響力で点を重ねましょう。</p>`;
}

// タイトルの絵：砂丘と二つの月、遠くの砂虫
export function titleArtHtml() {
    return `<svg viewBox="0 0 240 110" aria-hidden="true">
        <defs>
            <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b1a10"/><stop offset="1" stop-color="#a8572a"/></linearGradient>
            <linearGradient id="dune1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e2a35a"/><stop offset="1" stop-color="#b86f32"/></linearGradient>
            <linearGradient id="dune2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c7843f"/><stop offset="1" stop-color="#8a4b20"/></linearGradient>
        </defs>
        <rect width="240" height="110" rx="14" fill="url(#sky)"/>
        <circle cx="178" cy="30" r="15" fill="#f3d6a0" opacity=".9"/>
        <circle cx="200" cy="44" r="7" fill="#f3d6a0" opacity=".55"/>
        <path d="M0 74 Q40 54 86 70 T170 66 T240 72 V110 H0Z" fill="url(#dune2)"/>
        <path d="M44 70 q8 -14 16 -4 q5 -9 11 -1" fill="none" stroke="#5c2f14" stroke-width="3" stroke-linecap="round"/>
        <path d="M0 92 Q60 70 120 88 T240 84 V110 H0Z" fill="url(#dune1)"/>
        <path d="M0 110 V100 Q70 90 150 102 T240 98 V110Z" fill="#f0b86c" opacity=".55"/>
    </svg>`;
}
