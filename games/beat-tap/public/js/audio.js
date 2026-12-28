/**
 * 曲を鳴らして、時刻を数える
 * 曲は始める前にまるごと書き出し（Sound.renderSong）、音の再生の時計（AudioContext）で鳴らす。時刻はこの時計から数える
 * 音が出せないときは、画面の時計（performance.now）で数える（音なしで遊べる）
 */

import Sound from './sound/engine.mjs';
import { music } from './music.js';

const SAMPLE_RATE = 32000;
const RENDER_LIMIT_MS = 25000;
const RESUME_LIMIT_MS = 1500;

const within = (promise, ms) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then((value) => { clearTimeout(timer); resolve(value); }, (error) => { clearTimeout(timer); reject(error); });
});

// 音を使える状態の AudioContext。使えなければ null（押したときに呼ぶ）
export async function readyContext() {
    try {
        music.unlock();
        const context = music.context;
        if (!context) return null;
        if (context.state !== 'running') await within(context.resume(), RESUME_LIMIT_MS);
        return context.state === 'running' ? context : null;
    } catch {
        return null;
    }
}

let cached = null;   // 直前に書き出した曲（もう一度のときに待たない）

async function render(name) {
    if (cached?.name === name) return cached;
    const buffer = await within(Sound.renderSong(Sound.library('beat-tap').songs[name], { sampleRate: SAMPLE_RATE }), RENDER_LIMIT_MS);
    // BGM 向けの小さい音量で書き出されるので、ピークに合わせて大きくする
    let peak = 0;
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
        const data = buffer.getChannelData(channel);
        for (let i = 0; i < data.length; i += 3) peak = Math.max(peak, Math.abs(data[i]));
    }
    cached = { name, buffer, level: peak > 0 ? Math.min(8, 0.7 / peak) : 1 };
    return cached;
}

export class SongClock {
    constructor() {
        this.context = null;
        this.track = null;
        this.source = null;
        this.gain = null;
        this.anchor = 0;
        this.silent = true;
        this.turn = 0;      // 準備の回。曲の書き出しを待つ間に次の準備が始まったら、古いほうは捨てる
        this.stopOnChange = music.onChange(() => this.applyVolume());
    }

    async prepare(name) {
        this.stop();
        const turn = ++this.turn;
        const context = await readyContext();
        let track = null;
        if (context) {
            try {
                track = await render(name);
            } catch {
                track = null;
            }
        }
        // あとから始めた準備の曲を、遅れて終わった前の曲で上書きしない
        if (turn !== this.turn) return;
        this.context = context;
        this.track = track;
        this.silent = !track;
    }

    applyVolume() {
        if (this.gain) this.gain.gain.value = music.getSettings().bgm ? this.track.level * Sound.savedVolume().bgm : 0;
    }

    wall() {
        return this.silent ? performance.now() / 1000 : this.context.currentTime;
    }

    // 曲の from 秒の所から、delay 秒後に鳴らす
    start(from, delay) {
        this.stop();
        if (!this.silent) {
            this.gain = this.context.createGain();
            this.gain.connect(this.context.destination);
            this.applyVolume();
            this.source = this.context.createBufferSource();
            this.source.buffer = this.track.buffer;
            this.source.connect(this.gain);
        }
        const at = this.wall() + delay;
        this.anchor = at - from;
        this.source?.start(at, from);
    }

    // 今の曲の時刻（秒）。ago は、何秒前に起きたことか
    now(ago = 0) {
        return this.wall() - ago - this.anchor;
    }

    // 音の時計が止まっていないか（着信などで止まることがある）
    healthy() {
        return this.silent || this.context.state === 'running';
    }

    stop() {
        if (this.source) {
            try { this.source.stop(); } catch { /* 始まる前に止めても、よい */ }
            this.source.disconnect();
            this.source = null;
        }
        if (this.gain) {
            this.gain.disconnect();
            this.gain = null;
        }
    }
}

// ずれの調整の拍の音を、時刻を決めて鳴らす
export function scheduleClick(context, time) {
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = 'square';
    osc.frequency.value = 1200;
    gain.gain.setValueAtTime(0.18 * Sound.savedVolume().effects, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.05);
    osc.connect(gain).connect(context.destination);
    osc.start(time);
    osc.stop(time + 0.06);
    return osc;
}
