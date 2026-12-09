// 遊び方の中身
import { ARMS, ARM_TYPES } from './arms.js';
import { pic } from './help-pictures.js';

const stats = ARM_TYPES.map((type) => {
    const a = ARMS[type];
    const target = a.vsEarth && a.vsAir ? '地・空' : a.vsEarth ? '地上' : a.vsAir ? '空' : '—';
    return `<tr><td>${a.name}${a.onAir ? '（空）' : ''}</td><td>${a.cost}</td><td>${a.life}</td><td>${a.attack}</td><td>${a.range}</td><td>${a.bullets}</td><td>${target}</td></tr>`;
}).join('');

export const helpMarkup = () => `
<h2 class="dialog-title">遊び方</h2>
<p>兵器は左右の陣地から現れ、敵陣へ進んで撃ち合います。歩兵か爆撃機が敵陣に着くと、敵の体力を 100 減らします。先に体力を 0 にした方の勝ち。約 83 秒で決着がつかなければ、体力の多い方が勝ちます。</p>
${pic('field')}
<p>戦いの最中に手は出せません。勝負は前もって組んだ<b>戦術</b>で決まります。</p>
<h3>出撃ルール</h3>
<ul>
    <li>「条件 → 行動」の行を上から並べます（最大 12 行、条件は 2 つまで）</li>
    <li>判断のたびに上から見て、条件の合った最初の 1 行だけが動きます</li>
    <li>お金が足りない行に当たったら、そこで止めて貯めます。出す場所がふさがっていれば次の行へ</li>
    <li>「脅威」は自陣に近づいた敵のうち一番近い 1 体を対象にします。「対象の高さ」に出すと迎え撃てます</li>
    <li>待ち時間を付けた行は、動いたあとしばらく休みます</li>
</ul>
${pic('rules')}
${pic('save')}
<h3>兵器の動き</h3>
<ul>
    <li>兵種ごとに、進む先・間合い・退却を決めます</li>
    <li>退却した兵器は消え、出した費用が全額戻ります</li>
    <li>後ろへ下がるときは半分の速さです。同じ高さ（±10）の前にいる敵だけを撃てます</li>
</ul>
${pic('height')}
<h3>兵器</h3>
<table><tr><th>兵種</th><th>費用</th><th>体力</th><th>攻撃</th><th>射程</th><th>弾</th><th>撃つ</th></tr>${stats}</table>
<p>お金は 1000 から始まり、1 秒に 1500 ずつ増えます。</p>
<h3 data-tab="試す・共有">試す・ヒント・共有</h3>
<ul>
    <li>「試す」は、選んだ相手と 10 回戦った成績を出します</li>
    <li>「ヒント」は、足すと強くなりそうな 1 行を探します</li>
    <li>戦術と対戦は URL で共有できます。同じ戦術とシードなら、いつも同じ対戦になります</li>
</ul>
<h3>オンライン</h3>
<p>2 人が戦術を出すと対戦が始まります。相手の戦術は始まるまで見えません。抜けた人の席は、組み込みの戦術が代わりに出します。</p>
`;
