/**
 * 盤の描き方と、押したときの操作（画面の流れは ui.js）
 * 上から、村の人たち・自分の知っていること・話し合いの記録、の順に描く
 */

import { ROLE_NAMES, ROLE_COUNTS } from './game.js';

const esc = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const json = (command) => `data-cmd='${JSON.stringify(command)}'`;
const tap = (name, label, extra = '') => `<button type="button" class="btn secondary ${extra}" data-tap="${name}">${label}</button>`;

export const titleArt = () => '<span class="title-mark moon">☾</span><span class="title-mark">⌂</span><span class="title-mark">⌂</span><span class="title-mark">⌂</span>';

export function compositionText(count) {
    const { wolf, seer, knight } = ROLE_COUNTS[count];
    const list = [['人狼', wolf], ['占い師', seer], ['騎士', knight], ['村人', count - wolf - seer - knight]];
    return list.filter(([, n]) => n > 0).map(([name, n]) => `${name}${n}`).join('・');
}

export function info(view) {
    if (view.phase === 'end') return '終了';
    if (view.phase === 'night') return `${view.day}日目の夜`;
    if (view.phase === 'talk') return `${view.day}日目の昼 ${view.round}/2`;
    return `${view.day}日目の投票`;
}

// 1台を回して遊ぶときの、渡す相手を示す覆い。見終わるまで、役もボタンも出さない
export const coverKey = (view) => `${view.day}:${view.phase}:${view.round}:${view.you}`;
export const needsCover = (view, seen) => Boolean(view.hotseat && view.myTurn && seen !== coverKey(view));

const nameOf = (view, seat) => (seat === view.you && !view.hotseat ? 'あなた' : view.players[seat].name);

export function sayText(view, e) {
    const target = e.target === undefined ? '' : nameOf(view, e.target);
    if (e.kind === 'suspect') return `${target}は怪しい`;
    if (e.kind === 'trust') return `${target}を信じる`;
    if (e.kind === 'claim') return `自分は${ROLE_NAMES[e.role]}だ`;
    if (e.kind === 'result') return `占いの結果、${target}は${e.wolf ? '人狼だった' : '人狼ではなかった'}`;
    return '様子を見る';
}

function eventItem(view, e) {
    if (e.t === 'say') return `<li class="say"><b>${esc(nameOf(view, e.seat))}</b><span>「${esc(sayText(view, e))}」</span></li>`;
    if (e.t === 'dawn') {
        const text = e.day === 1 ? '最初の夜は、何も起きませんでした'
            : e.victim === null ? 'だれも村を去りませんでした' : `${nameOf(view, e.victim)}が村を去りました`;
        return `<li class="news">${e.day}日目の朝：${esc(text)}</li>`;
    }
    const groups = new Map();
    e.votes.forEach(([voter, target]) => groups.set(target, [...(groups.get(target) ?? []), voter]));
    const lines = [...groups].sort((a, b) => b[1].length - a[1].length)
        .map(([target, voters]) => `${nameOf(view, target)} ${voters.length}票（${voters.map(v => nameOf(view, v)).join('・')}）`);
    return `<li class="news">投票：${esc(lines.join('／'))}<br>${esc(nameOf(view, e.out))}が村を去りました${e.tied ? '（同数のくじ）' : ''}</li>`;
}

export const history = (view) => view.events.map(e => eventItem(view, e)).join('') || '<li>まだ何もありません</li>';

// 公開の発言で名乗った役（占いの結果を言った人は占い師）
function claimOf(view, seat) {
    let claim = null;
    for (const e of view.events) {
        if (e.t !== 'say' || e.seat !== seat) continue;
        if (e.kind === 'result') claim = 'seer';
        if (e.kind === 'claim') claim = e.role;
    }
    return claim;
}

// 相手を選ぶ段階で、押せる席
function pickable({ view, can, sel }) {
    if (!can) return [];
    if (view.phase !== 'talk') return view.targets;
    if (!['suspect', 'trust', 'result'].includes(sel.kind)) return [];
    return view.players.filter(p => p.id !== view.you).map(p => p.id);
}

function person(ctx, p, choices) {
    const { view, sel, covered } = ctx;
    const claim = claimOf(view, p.id);
    // 欄の幅は360pxで約100px（10.5pxの字で9字ほど）なので、短く書く
    const notes = [];
    const shown = p.role && !covered;
    const own = p.id === view.you && view.phase !== 'end'; // 自分の役は、下の欄に出ている
    const speaking = view.phase === 'talk' && view.actors.includes(p.id);
    if (p.left) notes.push(p.left.by === 'night' ? '夜に去った' : '投票で去った');
    else if (claim && view.phase !== 'end' && !(speaking && shown && !own)) notes.push(`自称${ROLE_NAMES[claim]}`);
    if (shown && !own) notes.push(ROLE_NAMES[p.role]);
    const picked = sel.target === p.id && !covered;
    if (speaking) notes.unshift('話す番');
    if (picked) notes[0] = `✓${notes[0] ?? '選択中'}`;
    const cls = [p.alive ? '' : 'gone', p.id === view.you && !view.hotseat ? 'mine' : '', picked ? 'picked' : '', speaking ? 'speaking' : '', ctx.hint?.target === p.id ? 'recommended' : ''].join(' ');
    return `<li><button type="button" class="person ${cls}" data-tap="seat" data-seat="${p.id}" ${choices.includes(p.id) ? '' : 'disabled'}>
        <span class="p-name">${esc(nameOf(view, p.id))}</span><span class="p-note">${esc(notes.join('・') || '村にいる')}</span></button></li>`;
}

function knowledge({ view, covered }) {
    const composition = `この村：${compositionText(view.players.length)}`;
    if (covered || view.you === null) return `<div class="know"><p class="muted">${composition}</p></div>`;
    const lines = [];
    if (view.role === 'wolf') {
        const mates = view.players.filter(p => p.role === 'wolf' && p.id !== view.you).map(p => p.name);
        lines.push(mates.length ? `仲間の人狼：${mates.join('・')}` : '人狼はあなただけです');
    }
    if (view.role === 'seer') view.seen.forEach(r => lines.push(`${r.day}日目の占い：${view.players[r.target].name}は${r.wolf ? '人狼' : '人狼ではない'}`));
    if (view.role === 'knight') view.guards.filter(g => g.day > 1).forEach(g => lines.push(`${g.day}日目の守り：${view.players[g.target].name}`));
    const gone = !view.players[view.you].alive ? '村を去りました。最後まで見られます' : '';
    return `<div class="know"><p>${view.hotseat ? `${esc(view.players[view.you].name)}さん` : 'あなた'}は<b>${ROLE_NAMES[view.role]}</b>${gone ? `（${gone}）` : ''}<span class="muted">　${composition}</span></p>
        ${lines.length ? `<p class="know-list">${lines.map(esc).join('／')}</p>` : ''}</div>`;
}

export function renderTable(ctx) {
    const { view, covered } = ctx;
    const choices = pickable(ctx);
    const people = `<ul class="people">${view.players.map(p => person(ctx, p, choices)).join('')}</ul>`;
    if (covered) {
        return `${people}<div class="cover"><p><b>${esc(view.players[view.you].name)}</b>さんに渡してください</p>
            <p class="muted">ほかの人に画面を見せないでください</p><button type="button" class="btn primary" data-tap="seen">渡した・見る</button></div>`;
    }
    return `${people}${knowledge(ctx)}<ol class="talk" aria-label="話し合いの記録">${view.events.length ? history(view) : '<li class="news">夜です。全員がこっそり1人を選びます</li>'}</ol>`;
}

const sure = (ready, command, label) => (ready ? `<button type="button" class="btn primary" ${json(command)}>${label}</button>` : `<button type="button" class="btn primary" disabled>${label}</button>`);

export function renderActions({ view, sel }) {
    const chosen = sel.target !== undefined;
    if (view.phase === 'night') return sure(chosen, { type: 'night', target: sel.target }, '決める');
    if (view.phase === 'vote') return sure(chosen, { type: 'vote', target: sel.target }, 'この人に投票');
    if (!sel.kind) {
        return `<div class="grid">${tap('kind-suspect', '怪しい')}${tap('kind-trust', '信じる')}${tap('kind-claim', '名乗る')}${tap('kind-result', '占い結果')}
            <button type="button" class="btn secondary" ${json({ type: 'say', kind: 'pass' })}>様子見</button></div>`;
    }
    const back = tap('back', '戻る');
    if (sel.kind === 'claim') {
        return `${back}${['villager', 'seer', 'knight'].map(role => `<button type="button" class="btn primary" ${json({ type: 'say', kind: 'claim', role })}>${ROLE_NAMES[role]}</button>`).join('')}`;
    }
    if (sel.kind === 'result') {
        return `${back}${sure(chosen, { type: 'say', kind: 'result', target: sel.target, wolf: true }, '人狼だ')}${sure(chosen, { type: 'say', kind: 'result', target: sel.target, wolf: false }, '人狼でない')}`;
    }
    return `${back}${sure(chosen, { type: 'say', kind: sel.kind, target: sel.target }, 'そう言う')}`;
}

export function onTap(el, ctx) {
    const name = el.dataset.tap;
    if (name === 'seen') ctx.seen();
    else if (name === 'seat') ctx.sel.target = Number(el.dataset.seat);
    else if (name === 'back') {
        delete ctx.sel.kind;
        delete ctx.sel.target;
    } else if (name.startsWith('kind-')) ctx.sel.kind = name.slice(5);
}

// ヒントの操作を、選びかけの形にする
export const selectionOf = (command) => ({
    ...(command.type === 'say' && command.kind !== 'pass' ? { kind: command.kind } : {}),
    ...(command.target !== undefined ? { target: command.target } : {})
});

const NIGHT_PROMPT = {
    wolf: '村を去ってもらう相手を選んでください',
    seer: '占う相手を選んでください',
    knight: '今夜、守る相手を選んでください',
    villager: '気になる人を1人選んでください（結果は変わりません）'
};

export function message({ view, can, sel, covered }) {
    if (view.phase === 'end') return view.winner === 'village' ? '村の勝ちです' : '人狼の勝ちです';
    if (covered) return '端末を渡してください';
    if (!can) {
        if (view.you !== null && !view.players[view.you].alive) return '村を去りました。最後まで見られます';
        return view.phase === 'talk' ? `${nameOf(view, view.actors[0])}の番です` : 'ほかの人が選んでいます';
    }
    if (view.phase === 'night') {
        if (view.day === 1 && view.role === 'wolf') return '最初の夜は動けません。だれか1人を選んでください';
        if (view.day === 1 && view.role === 'seer' && view.counts.wolf === 1) return '最初の占いは、人狼でない人がくじで分かります';
        if (view.day === 1 && view.role === 'knight') return '最初の夜は襲われません。だれか1人を選んでください';
        return NIGHT_PROMPT[view.role];
    }
    if (view.phase === 'vote') return '村を去ってもらう人を選んでください';
    if (!sel.kind) return 'あなたの番です。何と言いますか';
    if (sel.kind === 'claim') return '何の役だと名乗りますか';
    return sel.target === undefined ? 'だれのことか、上の名前を押してください' : `${nameOf(view, sel.target)}のことを言います`;
}

export function waitText(view) {
    if (view.you === null) return view.hotseat ? '進んでいます' : '観戦しています';
    return view.players[view.you].alive ? 'ほかの人の番です' : '見ています';
}

export function hintText(command, view) {
    if (command.type === 'night') return `${nameOf(view, command.target)}を選ぶ`;
    if (command.type === 'vote') return `${nameOf(view, command.target)}に投票`;
    return `「${sayText(view, command)}」`;
}

export function sound(before, view) {
    const added = view.events.slice(before.events.length);
    if (added.some(e => e.t === 'vote' || (e.t === 'dawn' && e.victim !== null))) return 'capture';
    if (added.some(e => e.t === 'dawn')) return 'draw';
    if (added.some(e => e.t === 'say')) return 'place';
    return null;
}

export function resultRows(view) {
    return view.players.map(p => {
        const fate = p.left ? `${p.left.day}日目に去った` : '村に残った';
        return `<li class="${view.winners.includes(p.id) ? 'winner' : ''} ${!view.hotseat && p.id === view.you ? 'mine' : ''}"><span class="r-place">${ROLE_NAMES[p.role]}</span><span class="r-name">${esc(p.name)}</span><span class="r-card">${fate}${view.winners.includes(p.id) ? '・勝ち' : ''}</span></li>`;
    }).join('');
}
