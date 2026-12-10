/**
 * 絵：玉・ガラガラ抽選機・タイトルの絵・フリーの星（すべて SVG で自作）
 * 玉の色は列で決まる：B 青・I 赤・N 白・G 緑・O だいだい
 */

import { LETTERS, letterOf } from './card.js';

// 列ごとの玉の色（面・ふち・文字）
export const BALL_COLORS = {
    B: { face: '#2e6bd8', edge: '#1b3f8f', ink: '#1b3f8f' },
    I: { face: '#d9382f', edge: '#8f1f19', ink: '#a8231c' },
    N: { face: '#efe9d6', edge: '#9b9378', ink: '#4a4535' },
    G: { face: '#2e9d58', edge: '#1b6636', ink: '#1b6636' },
    O: { face: '#f2a31b', edge: '#a8680a', ink: '#9a5d06' }
};

// 席の色（参加者の丸）
export const SEAT_COLORS = ['#e0443a', '#2f6fe0', '#2e9d58', '#f2a31b', '#8a55d8', '#e8789a'];

// 数字の玉（B-12 など）。number が 0 や null なら、数字のない玉（まだ出ていないとき）
export function ballSvg(number, { cls = '' } = {}) {
    const letter = number ? letterOf(number) : 'N';
    const c = BALL_COLORS[letter];
    const body = number
        ? `<text x="50" y="41" text-anchor="middle" font-size="17" font-weight="800" fill="${c.ink}">${letter}</text>
           <text x="50" y="68" text-anchor="middle" font-size="${number >= 10 ? 30 : 34}" font-weight="800" fill="#1f2a44">${number}</text>`
        : '<text x="50" y="62" text-anchor="middle" font-size="34" font-weight="800" fill="#b9b39b">?</text>';
    return `<svg class="ball ${cls}" viewBox="0 0 100 100" role="img" aria-label="${number ? `${letter}の${number}` : 'まだ出ていません'}">
        <circle cx="50" cy="50" r="47" fill="${number ? c.face : '#d9d4c0'}" stroke="${number ? c.edge : '#a39d86'}" stroke-width="3"/>
        <ellipse cx="34" cy="26" rx="17" ry="9" fill="#fff" opacity=".38" transform="rotate(-32 34 26)"/>
        <circle cx="50" cy="52" r="30" fill="#fffdf4" stroke="${number ? c.edge : '#a39d86'}" stroke-opacity=".35" stroke-width="1.5"/>
        ${body}
    </svg>`;
}

// 列の文字だけの玉（タイトルの絵）
function letterBall(letter) {
    const c = BALL_COLORS[letter];
    return `<svg class="ball title-ball" viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="47" fill="${c.face}" stroke="${c.edge}" stroke-width="3"/>
        <ellipse cx="34" cy="26" rx="17" ry="9" fill="#fff" opacity=".38" transform="rotate(-32 34 26)"/>
        <circle cx="50" cy="52" r="31" fill="#fffdf4" stroke="${c.edge}" stroke-opacity=".35" stroke-width="1.5"/>
        <text x="50" y="66" text-anchor="middle" font-size="42" font-weight="800" fill="${c.ink}">${letter}</text>
    </svg>`;
}

// ガラガラ抽選機：八角形のかごの中で玉がまわり、ハンドルを回すと、右の出口から玉が出る
export function drumSvg() {
    const cx = 90;
    const cy = 62;
    const R = 50;
    const octagon = Array.from({ length: 8 }, (_, i) => {
        const a = (Math.PI / 4) * i + Math.PI / 8;
        return `${(cx + R * Math.cos(a)).toFixed(1)},${(cy + R * Math.sin(a)).toFixed(1)}`;
    }).join(' ');
    const spokes = Array.from({ length: 4 }, (_, i) => {
        const a = (Math.PI / 4) * i + Math.PI / 8;
        return `<line x1="${(cx - R * Math.cos(a)).toFixed(1)}" y1="${(cy - R * Math.sin(a)).toFixed(1)}" x2="${(cx + R * Math.cos(a)).toFixed(1)}" y2="${(cy + R * Math.sin(a)).toFixed(1)}"/>`;
    }).join('');
    const colors = ['B', 'I', 'N', 'G', 'O', 'B', 'G', 'I', 'O', 'N'];
    const spots = [[-20, -22], [8, -28], [26, -8], [-30, 0], [-6, -4], [18, 18], [-22, 24], [2, 30], [32, 28], [-38, -26]];
    const balls = spots.map(([dx, dy], i) => {
        const c = BALL_COLORS[colors[i]];
        return `<circle cx="${cx + dx * 0.9}" cy="${cy + dy * 0.9}" r="9.5" fill="${c.face}" stroke="${c.edge}" stroke-width="1.6"/><circle cx="${cx + dx * 0.9 - 3}" cy="${cy + dy * 0.9 - 3.5}" r="2.6" fill="#fff" opacity=".55"/>`;
    }).join('');
    return `<svg class="drum" viewBox="0 0 190 140" aria-hidden="true">
        <path d="M58 132 L78 86 H102 L122 132 Z" fill="#6b3f2a" stroke="#3d2216" stroke-width="2.5" stroke-linejoin="round"/>
        <rect x="44" y="128" width="92" height="8" rx="4" fill="#4d2c1d" stroke="#3d2216" stroke-width="2"/>
        <g class="cage" style="transform-origin:${cx}px ${cy}px">
            <polygon points="${octagon}" fill="rgba(255,255,255,.14)" stroke="#e6b94c" stroke-width="5" stroke-linejoin="round"/>
            <g stroke="#e6b94c" stroke-width="2" opacity=".75">${spokes}</g>
            ${balls}
            <line x1="${cx + R - 4}" y1="${cy}" x2="${cx + R + 30}" y2="${cy}" stroke="#c9922a" stroke-width="6" stroke-linecap="round"/>
            <circle cx="${cx + R + 32}" cy="${cy}" r="7.5" fill="#d8453a" stroke="#7d1f18" stroke-width="2"/>
        </g>
        <circle cx="${cx}" cy="${cy}" r="8" fill="#c9922a" stroke="#7a5412" stroke-width="2.5"/>
        <path d="M118 96 Q146 92 152 116 L132 118 Q132 106 118 106 Z" fill="#7b4a31" stroke="#3d2216" stroke-width="2" stroke-linejoin="round"/>
    </svg>`;
}

// タイトルの絵：抽選機と、B・I・N・G・O の玉
export function titleArt() {
    return `<div class="title-art-row">${drumSvg()}<div class="title-balls">${LETTERS.map((letter, i) => `<span style="--i:${i}">${letterBall(letter)}</span>`).join('')}</div></div>`;
}

// フリーのマスの星
export const starSvg = () => `<svg class="star" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z" fill="#f2b632" stroke="#a8680a" stroke-width="1.2" stroke-linejoin="round"/></svg>`;
