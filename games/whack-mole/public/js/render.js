/**
 * もぐら・ひよこの絵（SVG の文字列）と、タイトルの絵
 */

const eyes = '<circle cx="39" cy="44" r="5" fill="#1b120a"/><circle cx="61" cy="44" r="5" fill="#1b120a"/>';
const mole = (extra = '') => `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M14 100V54C14 30 30 14 50 14s36 16 36 40v46z" fill="#a8744a" stroke="#3a2412" stroke-width="3"/>${eyes}<ellipse cx="50" cy="60" rx="13" ry="9" fill="#f4a3a8" stroke="#3a2412" stroke-width="2"/><path d="M44 74h12v9H44z" fill="#fff"/>${extra}</svg>`;

export const ART = {
    mole: mole(),
    gold: mole('<path d="M30 24l-3-20 13 10L50 1l10 13 13-10-3 20z" fill="#ffd166" stroke="#3a2412" stroke-width="3"/>'),
    chick: '<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="42" r="30" fill="#ffe36b" stroke="#6b4a00" stroke-width="3"/><path d="M45 12q5-12 12-4" fill="none" stroke="#6b4a00" stroke-width="3"/><circle cx="40" cy="36" r="4" fill="#1b120a"/><circle cx="60" cy="36" r="4" fill="#1b120a"/><path d="M42 46h16l-8 10z" fill="#f08a24"/><rect x="24" y="60" width="52" height="40" rx="6" fill="#fff" stroke="#b3202c" stroke-width="4"/><path d="M36 68l28 24M64 68L36 92" stroke="#b3202c" stroke-width="9" stroke-linecap="round"/></svg>'
};

export function drawTitle(ctx, w, h) {
    ctx.fillStyle = '#4f7a35';
    ctx.fillRect(0, 0, w, h);
    const hole = (x, y) => {
        ctx.fillStyle = '#170f08';
        ctx.beginPath();
        ctx.ellipse(x, y, 42, 15, 0, 0, Math.PI * 2);
        ctx.fill();
    };
    const head = (x, y) => {
        ctx.fillStyle = '#a8744a';
        ctx.beginPath();
        ctx.arc(x, y - 30, 30, Math.PI, 0);
        ctx.lineTo(x + 30, y);
        ctx.lineTo(x - 30, y);
        ctx.fill();
        ctx.fillStyle = '#1b120a';
        for (const dx of [-11, 11]) { ctx.beginPath(); ctx.arc(x + dx, y - 36, 4, 0, Math.PI * 2); ctx.fill(); }
        ctx.fillStyle = '#f4a3a8';
        ctx.beginPath();
        ctx.ellipse(x, y - 22, 10, 7, 0, 0, Math.PI * 2);
        ctx.fill();
    };
    for (const [x, y] of [[60, 70], [180, 70], [120, 125]]) hole(x, y);
    head(60, 70);
    head(120, 125);
}
