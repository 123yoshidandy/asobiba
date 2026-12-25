/** 絵（すべて自作の SVG） */
import { initialCoins, COIN_R, POCKET_AT, POCKET_R } from './physics.js';

const coin = ({ x, y, c }) => `<circle cx="${x}" cy="${y}" r="${COIN_R}" fill="${{ w: '#f7ecd2', b: '#2b2320', q: '#c4262e' }[c]}" stroke="#5a3216" stroke-width="8"/>`;

function board(width, coins, extra = '') {
    const pockets = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => `<circle cx="${x * POCKET_AT}" cy="${y * POCKET_AT}" r="${POCKET_R}" fill="#1b0f08"/>`).join('');
    return `<svg viewBox="-1080 -1080 2160 2160" width="${width}" height="${width}" role="img" aria-label="四隅に穴のある盤"><rect x="-1080" y="-1080" width="2160" height="2160" rx="80" fill="#5a3216"/><rect x="-1000" y="-1000" width="2000" height="2000" fill="#efd39b"/>${pockets}<circle r="230" fill="none" stroke="#8a5a2a" stroke-width="14"/><path d="M-560 700H560M-560-700H560M700-560V560M-700-560V560" stroke="#8a5a2a" stroke-width="14"/>${coins.map(coin).join('')}${extra}</svg>`;
}

export const titleArt = () => board(190, initialCoins(), '<circle cx="120" cy="700" r="58" fill="#3f7fd0" stroke="#14345c" stroke-width="10"/>');

export const helpPicture = () => board(200, [{ x: -520, y: -520, c: 'w' }, { x: 60, y: -40, c: 'q' }, { x: 380, y: 200, c: 'b' }],
    '<circle cx="180" cy="700" r="58" fill="#3f7fd0"/><path d="M160 660-500-500M-540-540-900-900" stroke="#a4161a" stroke-width="24" stroke-dasharray="60 46" fill="none"/>');
