/**
 * 編成を試す画面の中身。HTML の文字列を返すだけ
 */

import { SPECIES, TYPES, MOVES, CONDITIONS2, ACTIONS5 } from './data.js';
import { ITEMS } from './traits.js';
import { CPU_LEVEL_LABELS } from './cpu-levels.js';
import { gymById } from './gym.js';
import { gymLabel } from './gym-view.js';
import { brokenBind } from './bind.js';
import { boardHtml } from './team-board.js';
import { percentText } from './describe.js';
import { CONTROLS, standouts, topFoes, winRate, isLuck, trialGames, teamSig } from './trial.js';

const typeBg = (types) => {
    const [a, b = a] = types.map(t => TYPES[t].color);
    return `background:linear-gradient(135deg, ${a} 0 50%, ${b} 50% 100%)`;
};
const typeChips = (types) => types.map(t => `<span class="type" style="background:${TYPES[t].color}">${TYPES[t].name}</span>`).join('');
const avatar = (id, cls = '') => `<span class="avatar ${cls}" style="${typeBg(SPECIES[id].types)}">${SPECIES[id].short}</span>`;
const names = (ids) => ids.map(id => SPECIES[id].name).join('・');

export function trialSetupHtml({ control, level, gym, running }) {
    const foe = gym
        ? `${gymLabel(gym)}（CPU「${CPU_LEVEL_LABELS[gymById(gym).level]}」。手持ち・マップ・先手は本番と同じ）・${trialGames(control, level, gym)}試合ずつ。星や成績には数えません`
        : `CPU「${CPU_LEVEL_LABELS[level]}」（タイトルで選んだ強さ）・${trialGames(control, level)}試合ずつ・先手と後手は交互`;
    const choices = Object.entries(CONTROLS).map(([k, label]) =>
        `<button type="button" class="act${k === control ? ' on' : ''}" data-control="${k}" aria-pressed="${k === control}"${running ? ' disabled' : ''}>${label}</button>`).join('');
    return `<p class="ucond">自分の側の動かし方</p><div class="trial-row">${choices}</div>
        <p class="ucond">相手：${foe}</p>`;
}

const teamName = (at) => (at === null ? '今の編成' : `控え${at + 1}`);
const LUCK_Z = { 2: 1.96, 3: 2.24, 4: 2.39 }; // いちばん上と、ほかのすべてを比べるぶんだけ厳しくする

// 控えとまとめて比べた結果。done（最後まで試した）なら勝率の高い順に並べ、差が言えるかを添える
export function compareRowsHtml({ entries, rows, gym, done, running, swapped = null }) {
    if (!rows[0]?.games) return '';
    const list = entries.map((e, i) => ({ ...e, stats: rows[i] }));
    if (done) list.sort((a, b) => winRate(b.stats) - winRate(a.stats));
    const unsure = done && isLuck(list[0].stats, list[1].stats, LUCK_Z[list.length]);
    const verdict = !done ? `<p class="ucond">各${rows[0].games}試合の途中の結果です。</p>`
        : `<p class="trial-verdict">${unsure ? 'いちばん上と2番目に、差があるとは言えません。' : `${teamName(list[0].at)}が、ほかより勝ちやすいようです。`}</p>
            <p class="ucond">何度も比べて高いものを選ぶと、たまたまの数字を拾いやすくなります。</p>`;
    const items = list.map(({ at, team, stats }) => `<div class="slot trial-unit"><span class="slot-main"><span class="slot-name">${teamName(at)}　${percentText(winRate(stats))}</span>
        <span class="slot-sub">${team.map(t => SPECIES[t.id].short).join(' ')}</span><span class="slot-sub">${stats.games}試合${brokenBind(gym, team).length ? '' : '・■しばりを守れる'}</span></span>
        ${at === null ? '' : `<button type="button" class="act" data-swap="${at}"${running ? ' disabled' : ''}>入れ替える</button>`}</div>`).join('');
    const note = swapped === null ? '' : `<p class="ucond" role="status">控え${swapped + 1}と入れ替えました。控え${swapped + 1}の「入れ替える」で戻せます。</p>`;
    return `${verdict}${note}${items}`;
}

// 並び順を探した結果。state：{ team（探し始めたときの並び）, running, result, applied }
export function orderHtml({ team, running, result = null, applied = false }, disabled = false) {
    const button = (act, label) => `<button type="button" class="act" data-order="${act}"${disabled ? ' disabled' : ''}>${label}</button>`;
    if (running) return button('stop', '並び順を探すのを止める');
    if (!result) return button('run', '合う並び順を探す');
    if (!result.better) {
        return `<p class="ucond" role="status">${result.order ? '今の並びとの差は、はっきりしません。今のままにします。' : '今の並びより良さそうなものは、見つかりませんでした。'}</p>`; // 同じ条件なら同じ結果なので、探し直すボタンは出さない
    }
    const next = result.order.map(i => team[i]);
    const rate = (wins) => percentText(wins / result.games);
    return `<p class="trial-verdict" role="status">${applied ? '並びを入れました。' : '勝ちやすい並びがありました。'}</p>
        <p class="ucond">同じ${result.games}戦で確かめ直すと、${applied ? '元' : '今'}の並び ${rate(result.before)} → この並び ${rate(result.after)}（自分の側は戦術ルール）</p>
        <div class="team-board">${boardHtml(next, null, true)}</div>
        <p class="ucond">左から：${names(next.map(t => t.id))}</p>
        ${applied ? button('undo', '元の並びに戻す') : button('apply', 'この並びを入れる')}`;
}

// 1匹の入れ替えを探した結果。state：{ team（探し始めたときの編成）, running, result, applied, spot（入れる前の編成を残す控えの枠。stash.js の keepSpot） }
export function swapinHtml({ team, running, result = null, applied = false, spot = null }, disabled = false) {
    const button = (act, label) => `<button type="button" class="act" data-swapin="${act}"${disabled ? ' disabled' : ''}>${label}</button>`;
    if (running) return button('stop', '入れ替えを探すのを止める');
    if (!result) return button('run', '1匹の入れ替えも探す');
    const note = result.bound ? '<p class="ucond">しばりを守れる入れ替えだけを試しました。</p>' : '';
    if (!result.better) return `<p class="ucond" role="status">はっきり良くなる1匹の入れ替えは、見つかりませんでした。</p>${note}`;
    const { slot, team: next } = result.swap;
    const member = next[slot];
    const rate = (wins) => percentText(wins / result.games);
    const kept = !spot ? '控えに空きがないので、この画面を離れると元の編成に戻せません。'
        : spot.had ? `${applied ? '元' : '今'}の編成は、控え${spot.at + 1}にもあります。`
            : applied ? `元の編成は、控え${spot.at + 1}に残しました。` : `入れると、今の編成を控え${spot.at + 1}に残します。`;
    const rules = member.rules.map((r, i) => `${'①②③'[i]}${CONDITIONS2[r.cond]}→${ACTIONS5[r.act]}`).join(' ') || 'ルールなし';
    return `<p class="trial-verdict" role="status">${applied ? '入れ替えました。' : '1匹替えると、勝ちやすくなりそうです。'}</p>
        <p class="ucond">${slot + 1}番目の${SPECIES[team[slot].id].name} → <b>${SPECIES[member.id].name}</b></p>
        <p class="ucond">技：${member.moves.map(m => MOVES[m].name).join('・')}　持ち物：${member.item ? ITEMS[member.item].name : 'なし'}</p>
        <p class="ucond">戦術ルール（${SPECIES[team[slot].id].name}のものを引き継ぐ）：${rules}</p>
        <p class="ucond">同じ${result.games}戦で確かめ直すと、${applied ? '元' : '今'}の編成 ${rate(result.before)} → 入れ替えた編成 ${rate(result.after)}（自分の側は戦術ルール）</p>${note}
        <p class="ucond">${kept}</p>
        ${applied ? `${button('undo', '元の編成に戻す')}<p class="ucond">並び順も探し直すと、さらに上がることがあります。</p>` : button('apply', 'この入れ替えを入れる')}`;
}

// 並び順を無視した編成の見分け
const unordered = (sig) => {
    try {
        return JSON.parse(sig).map(entry => JSON.stringify(entry)).sort().join();
    } catch {
        return sig;
    }
};

// 前に試した別の編成との比べ
export function compareHtml(stats, previous, { team, control }) {
    if (!previous) return '<p class="ucond">比べる相手はまだありません。編成を変えて、同じ条件で試すと比べられます。</p>';
    const out = previous.ids.filter(id => !team.some(t => t.id === id));
    const into = team.map(t => t.id).filter(id => !previous.ids.includes(id));
    const change = out.length ? `入れ替え：${names(out)} → ${names(into)}`
        : teamSig(team, control) === previous.sig ? '同じ編成'
        : unordered(teamSig(team, control)) === unordered(previous.sig) ? '同じ編成で、並びがちがう' : `同じ6匹で、技・持ち物${control === 'tactics' ? '・ルール' : ''}がちがう`;
    // 差は、上に並ぶ2つの表示の引き算にする
    const diff = parseInt(percentText(winRate(stats)), 10) - parseInt(percentText(winRate(previous)), 10);
    return `<p class="ucond">前に試した編成（${names(previous.ids)}）：勝率 ${percentText(winRate(previous))}（${previous.games}試合）</p>
        <p class="ucond">${change}。今回は ${diff > 0 ? `+${diff}` : diff}ポイント。${isLuck(stats, previous) ? '差は小さく、たまたまかもしれません。' : 'たまたまとは考えにくい差です。'}</p>`;
}

export function trialResultHtml(stats, { team, control, previous }) {
    if (!stats.games) return '';
    const { best, early } = standouts(stats);
    const units = team.map((t, i) => {
        const u = stats.units[i];
        const marks = [best === i ? '★いちばん働いた' : '', early === i ? '▼早く倒れる' : ''].filter(Boolean).join('　');
        return `<div class="slot trial-unit">${avatar(t.id, 'small')}<span class="slot-main"><span class="slot-name">${SPECIES[t.id].name}</span>
            <span class="slot-sub">たおした数 ${u.kills}・残った割合 ${percentText(u.survived / stats.games)}</span>${marks ? `<span class="trial-mark">${marks}</span>` : ''}</span></div>`;
    }).join('');
    const foes = topFoes(stats).map((f, n) => `<div class="slot trial-unit">${avatar(f.id, 'small')}<span class="slot-main"><span class="slot-name">${n + 1}. ${SPECIES[f.id].name} ${typeChips(SPECIES[f.id].types)}</span>
        <span class="slot-sub">自分のポケモンをたおした数 ${f.count}</span></span></div>`).join('');
    return `<p class="trial-rate">勝率 <b>${percentText(winRate(stats))}</b>（${stats.games}試合）</p>
        <p class="ucond">勝ち ${stats.wins}・負け ${stats.losses}・引き分け ${stats.draws}${stats.games < stats.total ? `（${stats.total}試合の途中まで）` : ''}</p>
        ${compareHtml(stats, previous, { team, control })}
        <h3>ポケモンごと</h3>${units}
        <p class="ucond">状態異常や反動などで倒れた相手は、どの1匹の数にも入れません。</p>
        <h3>苦手な相手（負けた試合）</h3>${foes || '<p class="ucond">負けた試合で、自分をたおした相手はいません。</p>'}`;
}
