/** 地図の SVG（画面・タイトルの絵・遊び方で同じ描き方） */
import { REGIONS, FAIR_BONUS } from './rules.js';

export const COLORS = ['#e0574a', '#3d86d8', '#e7b62f', '#4faf6a'];
const FILLS = ['#9db08a', '#c9a7a0', '#a7b4c4', '#d8c69a', '#c4c29a', '#a3c6c4', '#d9cf8a', '#98b993'];
const SPOTS = [[-19, 8], [19, 8], [-19, 34], [19, 34]];

/** opts: { counts, flags, fairs, marks: { 郷: クラス名 }, names: 郷の名前を出すか } */
export function mapSvg({ counts, flags = [], fairs = [], marks = {} }, { label = '8つの郷の地図' } = {}) {
    const regions = REGIONS.map((region, r) => {
        const [x, y] = region.at;
        const values = region.values.map((v, i) => v + (fairs[r] ?? 0) * FAIR_BONUS[i]).join('・');
        const own = (counts[r] ?? []).map((n, seat) => ({ n, seat })).filter(p => p.n > 0);
        const chips = own.map(({ n, seat }, i) => {
            const [dx, dy] = own.length === 1 ? [0, 14] : own.length === 2 ? [SPOTS[i][0], 14] : SPOTS[i];
            const flag = flags[seat] === r ? `<path d="M${x + dx + 8} ${y + dy - 2}v-18l13 5-13 5" fill="${COLORS[seat]}" stroke="#2a2418" stroke-width="1.5"/>` : '';
            return `<g><circle cx="${x + dx}" cy="${y + dy}" r="12" fill="${COLORS[seat]}" stroke="#2a2418" stroke-width="1.5"/><text x="${x + dx}" y="${y + dy + 5}" class="chip-n">${n}</text>${flag}</g>`;
        }).join('');
        return `<g class="region ${marks[r] ?? ''}" data-region="${r}"><polygon points="${region.shape}" fill="${FILLS[r]}"/><text x="${x}" y="${y - 26}" class="region-name">${region.name}</text><text x="${x}" y="${y - 10}" class="region-values">${fairs[r] ? '市 ' : ''}${values}</text>${chips}</g>`;
    }).join('');
    return `<svg class="map" viewBox="0 0 360 360" role="img" aria-label="${label}">${regions}</svg>`;
}
