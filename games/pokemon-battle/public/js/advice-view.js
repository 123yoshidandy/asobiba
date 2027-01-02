/**
 * ルールのヒントの中身。HTML の文字列を返すだけ
 */

import { SPECIES, CONDITIONS2, ACTIONS5 } from './data.js';
import { CPU_LEVEL_LABELS } from './cpu-levels.js';
import { adviceLevel, isHeavy } from './advice.js';
import { gymLabel } from './gym-view.js';
import { percentPair } from './describe.js';

const NO = '①②③';
const ruleText = (r) => `「${CONDITIONS2[r.cond]} → ${ACTIONS5[r.act]}」`;

// rules：変える前のルール
export function changeText(change, rules) {
    const { type, at, to } = change;
    if (type === 'add') return `${NO[at]}に${ruleText(change.rules[at])}を足す`;
    if (type === 'remove') return `${NO[at]}の${ruleText(rules[at])}を外す`;
    if (type === 'swap') return `${NO[at]}${ruleText(rules[at])}と${NO[to]}${ruleText(rules[to])}を入れ替える`;
    return `${NO[at]}を${ruleText(rules[at])}から${ruleText(change.rules[at])}に変える`;
}

const button = (act, label, off = false, extra = '') => `<button type="button" class="act${extra}" data-advice="${act}"${off ? ' disabled' : ''}>${label}</button>`;

export const searchText = ({ done = 0, total = 0 }) => `直し方を探しています… ${total ? Math.floor(done / total * 100) : 0}%`;

// state：{ level, gym, team（探したときの編成）, running, done, total, result, applied }。busy：試している間
export function adviceHtml({ level, gym, team, running = false, done = 0, total = 0, result = null, applied = false, saved = true }, busy = false) {
    const note = gym
        ? (isHeavy(gym) ? '<p class="ucond">相手が「つよい」のジムは1試合が重いので、調べる直し方と試合を減らします。1分ほどかかることがあります。</p>' : '')
        : level === 'strong'
        ? `<p class="ucond">相手が「つよい」は1試合が重いので、「${CPU_LEVEL_LABELS[adviceLevel(level)]}」を相手に選んで確かめます（「つよい」への勝率が上がるとは限りません）。</p>`
        : '';
    const head = `<h3>ルールのヒント</h3>${note}`;
    if (running) {
        return `${head}<p class="ucond" role="status">${searchText({ done, total })}</p>
            <progress class="rv-bar" max="1" value="${total ? done / total : 0}"></progress>${button('stop', '探すのをやめる')}`;
    }
    if (!result) return `${head}<p class="ucond">ルールを1つ変えると勝ちが増えるかを、自動の対戦で調べます（数十秒）。</p>${button('run', 'ヒントを探す', busy)}`;
    const { change, before, after } = result;
    if (!change) return `${head}<p class="ucond">今のルールより良くなる直し方は見つかりませんでした。</p>`;
    const t = team[change.slot];
    return `${head}<p class="trial-advice"><b>${SPECIES[t.id].name}</b>：${changeText(change, t.rules)}</p>
        <p class="ucond">確かめの対戦（相手は${gym ? gymLabel(gym) : `「${CPU_LEVEL_LABELS[result.level]}」`}・${after.games}試合）で、勝率 ${percentPair(before.wins / before.games, after.wins / after.games).join(' → ')}</p>
        ${applied ? `<p class="ucond" role="status">${saved ? '編成に入れて保存しました。' : '編成に入れましたが、端末には保存できませんでした。'}</p>${button('undo', '元に戻す', busy)}${button('run', '次のヒントを探す', busy)}` : button('apply', 'このルールを編成に入れる', busy, ' primary-act')}`;
}
