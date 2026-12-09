/**
 * 遊び方の図：画面と同じダイス（faceSvg）・役割の印・体力と矢のアイコンで、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：roles / roll / arrow / dynamite / distance / gatling / resolve / win
 */

import { faceSvg, icon } from './art.js';
import { ROLE_NAMES, ARROWS, ROLLS } from './characters.js';

// ダイス（mark：'reroll' で振り直す、'locked' で振り直せない、'used' で使った）
const die = (face, mark = '') => `<span class="die${mark ? ` ${mark}` : ''}">${faceSvg(face)}</span>`;
const dice = (faces, marks = {}) => `<span class="pic-dice">${faces.map((f, i) => die(f, marks[i] ?? '')).join('')}</span>`;
const tiny = (face) => `<span class="die tiny">${faceSvg(face)}</span>`;
// ui.js の roleBadge と同じ（ui.js は help.js を読み込むので、ここに写す）
const badge = (role) => role
    ? `<span class="role-badge ${role}" title="${ROLE_NAMES[role]}">${role === 'sheriff' ? icon('i-star') : ROLE_NAMES[role].slice(0, 1)}</span>`
    : '<span class="role-badge unknown" title="役割は分かりません">?</span>';
const down = (role) => `<span class="pic-down">${badge(role)}</span>`;
const heart = (n) => `<span class="life">${icon('i-heart')}${n}</span>`;
const arrows = (n) => `<span class="arrows">${icon('i-arrow')}${n}</span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const step = (note, body) => `<div class="pic-step"><span class="pic-note">${note}</span>${body}</div>`;

// 席の円（自分から左右の近いほうを数える。dead の席は数えない）
function distanceSvg() {
    const seats = [{ me: true }, { d: 1 }, { dead: true }, { d: 2 }, { d: 2 }, { d: 1 }];
    const cx = 75, cy = 66, r = 50;
    const body = seats.map((s, i) => {
        const a = Math.PI / 2 + (i * 2 * Math.PI) / seats.length;
        const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a);
        if (s.me) return `<circle cx="${x}" cy="${y}" r="16" class="pic-seat me"/><text x="${x}" y="${y + 4}" class="pic-seat-me">自分</text>`;
        if (s.dead) return `<circle cx="${x}" cy="${y}" r="14" class="pic-seat dead"/><text x="${x}" y="${y + 5}" class="pic-seat-dead">✕</text>`;
        return `<circle cx="${x}" cy="${y}" r="14" class="pic-seat d${s.d}"/><text x="${x}" y="${y + 5}" class="pic-seat-num">${s.d}</text>`;
    }).join('');
    return `<div class="pic-panel"><svg viewBox="0 0 150 132" width="120" height="106" aria-hidden="true"><circle cx="${cx}" cy="${cy}" r="${r}" class="pic-ring"/>${body}</svg></div>`;
}

const SCENES = {
    // 役割：保安官だけが公開。ほかは伏せたまま
    roles: () => `<div class="pic"><div class="pic-panel pic-row">${badge('sheriff')}${badge()}${badge()}${badge()}${badge()}</div>${caption([
        `${badge('sheriff')} 保安官だけ公開`,
        `${badge()} ほかの役割は伏せたまま`
    ])}</div>`,

    // 手番：振る → 振り直すダイスを選ぶ → 結果。振り直しは2回まで
    roll: () => `<div class="pic pic-stack">
        ${step('1回目', dice(['1', 'arrow', 'beer', 'dynamite', '2'], { 1: 'reroll', 2: 'reroll', 3: 'locked' }))}
        ${step('振り直し', dice(['1', 'gatling', 'gatling', 'dynamite', '2'], { 1: 'reroll', 2: 'reroll', 3: 'locked', 4: 'reroll' }))}
        ${step('結果', dice(['1', 'gatling', 'gatling', 'dynamite', 'gatling']))}
        ${caption([`↻ だけ振り直す（${ROLLS - 1}回まで）。ほかは残る`])}</div>`,

    // 矢：出たらすぐ1本取る。山が尽きるとインディアンの襲撃
    arrow: () => `<div class="pic">${die('arrow')}${arrow}<span class="pic-chip">${arrows('+1')}</span>${caption([
        `矢は山から1本取る（山は${ARROWS}本）`,
        `山が0本で<b>襲撃</b>：${arrows(2)} の人は ${heart('−2')}`
    ])}</div>`,

    // ダイナマイト：振り直せない。3つで体力を1失い、振るのが終わる
    dynamite: () => `<div class="pic">${dice(['dynamite', 'dynamite', 'dynamite'], { 0: 'locked', 1: 'locked', 2: 'locked' })}${caption([
        '●の付いたダイスは振り直せない',
        `3つそろうと ${heart('−1')}、振るのは終わり`
    ])}</div>`,

    // 撃つ：1は距離1、2は距離2。脱落した人は数えない
    distance: () => `<div class="pic">${distanceSvg()}${caption([
        `${tiny('1')} 距離1の人を撃つ`,
        `${tiny('2')} 距離2の人を撃つ`,
        '左右の近いほうで数える',
        '✕ 脱落した人は数えない'
    ])}</div>`,

    // ガトリング：3つ以上で、ほかの全員の体力を1減らし、自分の矢を戻す
    gatling: () => `<div class="pic">${dice(['gatling', 'gatling', 'gatling'])}${caption([
        `ほかの全員 ${heart('−1')}`,
        `自分の矢は山に戻す ${arrows(0)}`
    ])}</div>`,

    // 振り終えたら、1・2 → ビールの順に、出た目をすべて使う
    resolve: () => `<div class="pic">${dice(['2', '1', 'beer', 'gatling', 'gatling'], { 3: 'used', 4: 'used' })}${caption([
        `${tiny('1')}${tiny('2')} を撃つ → ${tiny('beer')} で ${heart('+1')}`,
        'ガトリング2つは何も起きない'
    ])}</div>`,

    // 勝ち負け
    win: () => `<div class="pic pic-stack">
        <div class="pic-row"><div class="pic-panel pic-row">${down('sheriff')}</div>${arrow}<span>${badge('outlaw')} 無法者の勝ち</span></div>
        <div class="pic-row"><div class="pic-panel pic-row">${down('outlaw')}${down('outlaw')}${down('renegade')}</div>${arrow}<span>${badge('sheriff')}${badge('deputy')} 保安官側の勝ち</span></div>
        ${caption(['✕ は体力が0になって脱落した人'])}</div>`
};

export const pic = (name) => SCENES[name]();
