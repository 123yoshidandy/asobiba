/**
 * 盤・知らせ・ボタンの描き方（画面の流れは ui.js）
 * 札の色は、色だけでなく印と言葉でも見分ける
 */

import { GOAL } from './game.js';

export const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const MARKS = { G: ['◎', '味方'], N: ['−', 'なし'], K: ['×', '危険'] };

export const canClue = (view, word) => !view.words.some((w, i) => !view.found[i] && (w.includes(word) || word.includes(w)));

export const nameOf = (view, seat) => (seat === view.you && view.players.some(p => p.isCPU) ? 'あなた' : escapeHtml(view.players[seat].name));

export const info = (view) => `残り${view.tokens - view.used}手`;
export const status = (view) => `当てた味方 ${view.count}/${GOAL}`;

// その札の「当てられなかった」印：だれが選んで外れたか
const missedBy = (view, i) => [0, 1].filter(seat => view.neutral[seat][i]);

export function cellHtml(view, i, { can, picked, hint }) {
    const found = view.found[i];
    const mine = view.key?.[i] ?? null;
    const other = view.keys && view.you !== null ? view.keys[1 - view.you][i] : null;
    const missed = missedBy(view, i);
    const blocked = view.you !== null && view.neutral[view.you][i];
    const pickable = can && !found && !blocked;
    const cls = ['cell', found ? 'found' : '', mine && !found ? `key-${mine}` : '', picked ? 'picked' : '', hint ? 'recommended' : ''].join(' ');
    const badge = found ? '✓当' : mine ? `${MARKS[mine][0]}${other ? `・${MARKS[other][0]}` : ''}` : '';
    const miss = !found && missed.length ? `<span class="miss">外${missed.map(s => (s === view.you ? '自' : '相')).join('')}</span>` : '';
    const label = [view.words[i], found ? '当てた' : '', !found && mine ? `あなたの色は${MARKS[mine][1]}` : '',
        other ? `相手の色は${MARKS[other][1]}` : '', ...(found ? [] : missed.map(s => `${s === view.you ? 'あなた' : '相手'}が選んで外れ`))].filter(Boolean).join('、');
    return `<button type="button" class="${cls}" data-cell="${i}" ${pickable ? '' : 'aria-disabled="true"'} aria-pressed="${Boolean(picked)}" aria-label="${escapeHtml(label)}"><span class="badge">${badge}</span><span class="word">${escapeHtml(view.words[i])}</span>${miss}</button>`;
}

export const gridHtml = (view, ctx) => view.words.map((_, i) => cellHtml(view, i, { can: ctx.can && view.phase === 'guess', picked: ctx.picked === i, hint: ctx.hint?.type === 'guess' && ctx.hint.index === i })).join('');

export function clueText(view) {
    if (!view.clue) return '';
    return `ヒント「<b>${escapeHtml(view.clue.word)}</b>」${view.clue.count}枚`;
}

export function message(view, can) {
    if (view.phase === 'end') return view.result === 'win' ? '味方を全部当てました' : view.result === 'assassin' ? '危険な札を選んでしまいました' : '手数がなくなりました';
    if (view.phase === 'clue') return can ? 'あなたがヒントを出します（自分の◎を言葉1つで伝える）' : `${nameOf(view, view.giver)}がヒントを考えています`;
    return `${clueText(view)}　${can ? '当てる札を選んでください' : `${nameOf(view, 1 - view.giver)}が選んでいます`}`;
}

export function historyLines(view) {
    const result = { G: '当たり', N: '外れ', K: '危険' };
    return view.history.map((h, n) => `${n + 1}. ${nameOf(view, h.by)}「${escapeHtml(h.word)}」${h.count}枚 → ${h.picks.map(p => `${escapeHtml(view.words[p.index])}（${result[p.color]}）`).join('、') || 'まだ'}`);
}

export const titleArt = () => `<div class="art-grid">${['海', '船', '月', '鈴', '橋', '雪'].map((w, i) => `<span class="art-card ${i % 3 === 0 ? 'on' : ''}">${i % 3 === 0 ? '◎ ' : ''}${w}</span>`).join('')}</div>`;
