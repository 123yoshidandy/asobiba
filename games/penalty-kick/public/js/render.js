/**
 * ゴールとキーパーと球の描画（canvas）
 */

export const W = 360;
export const H = 440;
// ゴールの内側（index.html の .zones の位置もこれに合わせる）
export const GOAL = { x: 30, y: 62, w: 300, h: 154 };
const SPOT = { x: 180, y: 350 };

export const zonePoint = (z) => ({ x: GOAL.x + GOAL.w * ((z % 3) * 2 + 1) / 6, y: GOAL.y + GOAL.h * (z < 3 ? 0.27 : 0.75) });

function disc(ctx, x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
}

function keeper(ctx, x, y, lean, shirt) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(lean);
    ctx.strokeStyle = shirt;
    ctx.lineCap = 'round';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(-34, -26);
    ctx.lineTo(0, -8);
    ctx.lineTo(34, -26);
    ctx.moveTo(-14, 42);
    ctx.lineTo(0, 16);
    ctx.lineTo(14, 42);
    ctx.stroke();
    ctx.fillStyle = shirt;
    ctx.fillRect(-13, -14, 26, 34);
    disc(ctx, 0, -28, 12, '#f1c7a0');
    disc(ctx, -34, -26, 8, '#fff');
    disc(ctx, 34, -26, 8, '#fff');
    ctx.restore();
}

function ball(ctx, x, y, r) {
    disc(ctx, x, y, r, '#fff');
    disc(ctx, x, y, r * 0.38, '#17202a');
}

// 蹴った結果の印：入った ●、外した・止められた ×（色だけに頼らない）
function marks(ctx, kicks, by, y, label) {
    ctx.fillStyle = '#fff';
    ctx.font = '800 14px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 20, y, 66);
    const list = kicks.filter(k => k.by === by);
    const from = Math.max(0, list.length - 5);
    for (let i = 0; i < 5; i++) {
        const k = list[from + i];
        const x = 100 + i * 34;
        ctx.strokeStyle = 'rgba(255, 255, 255, .7)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, 11, 0, Math.PI * 2);
        ctx.stroke();
        if (!k) continue;
        if (k.result === 'goal') disc(ctx, x, y, 8, '#ffcf6a');
        else {
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(x - 6, y - 6);
            ctx.lineTo(x + 6, y + 6);
            ctx.moveTo(x + 6, y - 6);
            ctx.lineTo(x - 6, y + 6);
            ctx.stroke();
        }
    }
}

// shot：{ by, kick, dive, result, t }（t は 0〜1 の動きの進み）
// youKeep・prompt・labels・letters は、オンラインで先に蹴る側や名前が違うときに渡す
export function drawPitch(ctx, { kicks = [], shot = null, youKeep: keep, prompt, labels = { you: 'あなた', cpu: 'CPU' }, letters = { you: '君', cpu: 'C' } } = {}) {
    ctx.fillStyle = '#20633c';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255, 255, 255, .05)';
    for (let y = GOAL.y + GOAL.h; y < H; y += 56) ctx.fillRect(0, y, W, 28);
    ctx.fillStyle = '#123f27';
    ctx.fillRect(0, 0, W, GOAL.y + GOAL.h);
    ctx.strokeStyle = 'rgba(255, 255, 255, .2)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = GOAL.x; x <= GOAL.x + GOAL.w; x += 20) { ctx.moveTo(x, GOAL.y); ctx.lineTo(x, GOAL.y + GOAL.h); }
    for (let y = GOAL.y; y <= GOAL.y + GOAL.h; y += 20) { ctx.moveTo(GOAL.x, y); ctx.lineTo(GOAL.x + GOAL.w, y); }
    ctx.stroke();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 7;
    ctx.strokeRect(GOAL.x - 4, GOAL.y - 4, GOAL.w + 8, GOAL.h + 4);
    disc(ctx, SPOT.x, SPOT.y + 9, 4, '#fff');

    const t = shot ? Math.min(1, shot.t) : 0;
    let kx = 180;
    let ky = 170;
    let lean = 0;
    if (shot) {
        const to = zonePoint(shot.dive);
        const side = (shot.dive % 3) - 1;
        kx += (to.x - side * 22 - kx) * t;
        ky += (to.y + 14 - ky) * t;
        lean = side * 1.1 * t;
    }
    // 守る側があなたなら青、CPU なら橙。胸の文字でも分かる
    const youKeep = keep ?? (shot ? shot.by === 'cpu' : kicks.length % 2 === 1);
    keeper(ctx, kx, ky, lean, youKeep ? '#2f7fd6' : '#d9731f');
    ctx.fillStyle = '#fff';
    ctx.font = '800 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(youKeep ? letters.you : letters.cpu, kx, ky + 3);

    if (shot) {
        const to = zonePoint(shot.kick);
        if (shot.result === 'miss') {
            if (shot.kick < 3) to.y = GOAL.y - 30;
            else to.x = shot.kick === 3 ? 8 : W - 8;
        }
        let x = SPOT.x + (to.x - SPOT.x) * t;
        let y = SPOT.y + (to.y - SPOT.y) * t;
        if (shot.result === 'save' && shot.t > 0.85) y += (shot.t - 0.85) * 200;
        ball(ctx, x, y, 14 - 4 * t);
        if (shot.t >= 1) {
            const word = { goal: 'ゴール！', save: '止めた！', miss: '枠の外！' }[shot.result];
            ctx.font = '800 34px sans-serif';
            ctx.lineWidth = 5;
            ctx.strokeStyle = '#0b2014';
            ctx.strokeText(word, 180, 262);
            ctx.fillStyle = '#ffcf6a';
            ctx.fillText(word, 180, 262);
        }
    } else ball(ctx, SPOT.x, SPOT.y, 14);
    if (!shot) {
        ctx.fillStyle = '#fff';
        ctx.font = '800 17px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(prompt ?? (youKeep ? '飛んで守る先を押す' : '蹴るコースを押す'), 180, 262);
    }
    marks(ctx, kicks, 'you', 386, labels.you);
    marks(ctx, kicks, 'cpu', 418, labels.cpu);
}
