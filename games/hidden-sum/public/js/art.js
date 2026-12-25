/** 絵（すべて自作の SVG・HTML） */
import { cardName } from './cards.js';

const COLORS = { s0: '#6a3fa0', '?': '#1d7a5c', max: '#b5473a', x2: '#a86a00' };

// 札1枚。card が null は伏せた札（mine は自分の札）
export function cardHtml(card, mine = false) {
    if (card === null) return `<span class="card back" aria-label="${mine ? '自分の札（見えない）' : '伏せた札'}">${mine ? '？' : '●'}</span>`;
    const name = cardName(card);
    const color = COLORS[card] ?? (card < 0 ? '#1f5fa8' : '#2b2320');
    return `<span class="card${name.length > 2 ? ' long' : ''}" style="color:${color}">${name}</span>`;
}

export const titleArt = () => `<svg viewBox="0 0 200 110" width="200" height="110" role="img" aria-label="伏せた札と、見える札">${[[20, -8, '7'], [80, 0, '？'], [140, 8, '-5']].map(([x, r, t]) => `<g transform="rotate(${r} ${x + 20} 55)"><rect x="${x}" y="20" width="44" height="66" rx="7" fill="${t === '？' ? '#c4862f' : '#fff8ea'}" stroke="#4a2c14" stroke-width="3"/><text x="${x + 22}" y="62" font-size="24" font-weight="800" text-anchor="middle" fill="#2b2320">${t}</text></g>`).join('')}</svg>`;
