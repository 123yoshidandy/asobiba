/**
 * 遊び方（自分で書いた説明。公式のルールブックの文は写していない）
 */

import { faceSvg } from './art.js';
import { pic } from './help-pictures.js';

const die = (face) => `<span class="die tiny">${faceSvg(face)}</span>`;

export const HELP_HTML = `
<h2 tabindex="-1" autofocus>遊び方</h2>
<h3>役割</h3>
<p>役割はひそかに配られ、<strong>保安官</strong>だけが公開されます。</p>
<ul class="help-list">
    <li><strong>保安官・副保安官</strong>：無法者と裏切り者を全員倒す</li>
    <li><strong>無法者</strong>：保安官を倒す</li>
    <li><strong>裏切り者</strong>：最後の1人になる（保安官は最後に倒す）</li>
</ul>
${pic('roles')}
<p>3人のときは、副保安官・無法者・裏切り者の3人で、役割は全員に見えます。副保安官は裏切り者を、裏切り者は無法者を、無法者は副保安官を、自分の手で倒せば勝ちです。的がほかの人に倒されたら、残った2人のうち最後まで残った人の勝ちです。</p>
<h3>手番</h3>
<p>ダイス5つを振り、好きなダイスを2回まで振り直します。振り直さないダイスは残ります。</p>
${pic('roll')}
<ul class="help-list">
    <li>${die('arrow')} <strong>矢</strong>：出たらすぐ矢を1本取る。山の矢が尽きると<strong>インディアンの襲撃</strong>。全員が持っている矢の数だけ体力を失い、矢は山に戻る</li>
</ul>
${pic('arrow')}
<ul class="help-list">
    <li>${die('dynamite')} <strong>ダイナマイト</strong>：振り直せない。3つそろうと体力を1失い、振るのが終わる</li>
</ul>
${pic('dynamite')}
<ul class="help-list">
    <li>${die('1')} ${die('2')} <strong>撃つ</strong>：1は距離1、2は距離2の人の体力を1減らす。距離は生きている人だけで、左右の近いほうを数える</li>
</ul>
${pic('distance')}
<ul class="help-list">
    <li>${die('beer')} <strong>ビール</strong>：だれか（自分でもよい）の体力を1回復（上限まで）</li>
    <li>${die('gatling')} <strong>ガトリング</strong>：3つ以上で、ほかの全員の体力を1減らし、自分の矢を山に戻す</li>
</ul>
${pic('gatling')}
<p>振り終えたら、1・2 → ビールの順に、出た目をすべて使います。</p>
${pic('resolve')}
<h3 data-tab="勝ち負け">脱落と勝ち負け</h3>
<p>体力が0になると脱落し、役割を公開します。保安官が倒れたら無法者の勝ち（裏切り者が1人だけ残っていれば裏切り者の勝ち）。無法者と裏切り者が全員倒れたら、保安官側の勝ちです。</p>
${pic('win')}
<h3>画面</h3>
<p>席の右上の数字は、手番の人からの距離です。席を押すと、キャラクターの能力が見られます。撃つ・回復させる相手を選ぶときは、選べる席が光ります。ダイスを押すと、振り直すダイスを選べます。上の電球のボタンを押すと、おすすめの操作（振り直すダイスや撃つ相手）が光ります。</p>
<h3>コツ</h3>
<p>だれが保安官を撃ったか、だれを回復したかで、ほかの人の役割を推し量りましょう。</p>`;
