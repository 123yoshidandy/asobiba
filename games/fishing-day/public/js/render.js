/**
 * 水辺の絵（canvas）：空・水・釣り場の目印・うき・糸・魚の影
 */

export const W = 360;
export const H = 260;
export const SPOT_AT = [[62, 200], [128, 150], [300, 190], [215, 120], [240, 222]];

export function drawScene(ctx, state, { time = 0, still = false } = {}) {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#bfe6f6';
    ctx.fillRect(0, 0, W, 76);
    ctx.fillStyle = '#5f9a62';
    ctx.beginPath();
    ctx.moveTo(0, 76);
    [[60, 40], [130, 68], [220, 34], [300, 64], [360, 46], [360, 76]].forEach(([x, y]) => ctx.lineTo(x, y));
    ctx.fill();
    const water = ctx.createLinearGradient(0, 76, 0, H);
    water.addColorStop(0, '#3f9cc4');
    water.addColorStop(1, '#124a6e');
    ctx.fillStyle = water;
    ctx.fillRect(0, 76, W, H - 76);
    // 浅瀬の砂・水草・岩・流れ・深み
    ctx.fillStyle = 'rgba(230, 206, 140, .5)';
    ctx.beginPath(); ctx.ellipse(62, 214, 52, 24, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#4fb06a';
    ctx.lineWidth = 4;
    for (let x = 100; x <= 156; x += 9) { ctx.beginPath(); ctx.moveTo(x, 172); ctx.quadraticCurveTo(x - 8, 150, x + 3, 130 + (x % 5) * 3); ctx.stroke(); }
    ctx.fillStyle = '#6e7680';
    ctx.beginPath(); ctx.ellipse(322, 194, 30, 20, 0, 0, Math.PI * 2); ctx.ellipse(292, 208, 22, 14, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, .55)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(180, 104 + i * 14); ctx.quadraticCurveTo(210, 92 + i * 14, 250, 106 + i * 14); ctx.stroke(); }
    ctx.fillStyle = 'rgba(4, 24, 48, .6)';
    ctx.beginPath(); ctx.ellipse(240, 232, 56, 22, 0, 0, Math.PI * 2); ctx.fill();
    if (!state || state.step === 'aim') return;

    const [sx, sy] = SPOT_AT[state.spot];
    let x = sx;
    let y = sy;
    if (state.step === 'fight') {
        const far = Math.min(1, state.line / 20);
        x = 180 + (sx - 180) * far + (still ? 0 : Math.sin(time * 6) * state.pull * 16);
        y = 250 - (250 - sy) * far;
    }
    const dip = state.step === 'bite' ? 12 : state.step === 'wait' && state.nibbles.some(n => state.timer <= n && state.timer > n - 18) ? 4 : 0;
    ctx.strokeStyle = state.step === 'fight' && state.tension >= 90 ? '#ff5540' : '#fff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(330, 8);
    ctx.quadraticCurveTo((330 + x) / 2, (8 + y) / 2 + (state.step === 'fight' ? Math.max(0, 45 - state.tension) : 30), x, y);
    ctx.stroke();
    ctx.strokeStyle = '#6b4424';
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(360, 70); ctx.quadraticCurveTo(354, 24, state.step === 'fight' ? 330 - state.tension * 0.3 : 330, state.step === 'fight' ? 8 + state.tension * 0.3 : 8); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.7)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(x, y + 6, dip > 8 ? 30 : 16, dip > 8 ? 10 : 5, 0, 0, Math.PI * 2); ctx.stroke();
    if (state.step === 'fight') {
        ctx.fillStyle = 'rgba(8, 20, 36, .7)';
        ctx.beginPath(); ctx.ellipse(x, y + 8, 26, 9, 0, 0, Math.PI * 2);
        ctx.moveTo(x + 22, y + 8); ctx.lineTo(x + 42, y - 2); ctx.lineTo(x + 42, y + 18); ctx.fill();
        return;
    }
    if (state.step === 'result') return;
    if (dip < 8) {
        ctx.fillStyle = '#e2463c';
        ctx.beginPath(); ctx.arc(x, y - 6 + dip, 8, Math.PI, 0); ctx.fill();
        ctx.fillStyle = '#f6f1e4';
        ctx.beginPath(); ctx.arc(x, y - 6 + dip, 8, 0, Math.PI); ctx.fill();
    } else {
        ctx.font = 'bold 44px sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 6;
        ctx.strokeStyle = '#7a1a10';
        ctx.fillStyle = '#ffe34d';
        ctx.strokeText('！', x, y - 8);
        ctx.fillText('！', x, y - 8);
    }
}
