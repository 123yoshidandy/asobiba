/**
 * パネル：色・形・名前をそろえる（場所は並びの順、音は bgm.js の tone0〜5）
 */

export const PANELS = [
    { color: '#c53a2e', hue: '赤', shape: 'まる', path: '<circle cx="12" cy="12" r="9"/>' },
    { color: '#2563c4', hue: '青', shape: 'さんかく', path: '<path d="M12 2.5 22 20.5H2z"/>' },
    { color: '#a87600', hue: '黄', shape: 'しかく', path: '<path d="M4 4h16v16H4z"/>' },
    { color: '#22804c', hue: '緑', shape: 'ほし', path: '<path d="m12 1.5 3 7.5h7.5l-6 5 2.3 8-6.8-5-6.8 5 2.3-8-6-5H9z"/>' },
    { color: '#7a3db0', hue: '紫', shape: 'ハート', path: '<path d="M12 21C5 16 2 12 2 8.500a5 5 0 0 1 10-1.500 5 5 0 0 1 10 1.500c0 3.500-3 7.500-10 12.500z"/>' },
    { color: '#c4560c', hue: '橙', shape: 'じゅうじ', path: '<path d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7z"/>' }
];

export const panelName = (i) => `${PANELS[i].hue}の${PANELS[i].shape}`;

export const panelSvg = (i) => `<svg viewBox="0 0 24 24" fill="#fff" aria-hidden="true">${PANELS[i].path}</svg>`;
