// 音（BGM は sound/bgm.js、効果音は共通の sound/effects.js と bgm.js の遊びの中の音、再生エンジンは packages/sound の写しの sound/engine.mjs）
// 最初のタップ・クリック・キー入力のあとに鳴り始める。.sound-toggle のボタン1つで BGM と効果音をまとめて ON/OFF し、localStorage に保存する
import Sound from './sound/engine.mjs';
import './sound/effects.js';
import './sound/bgm.js';

export const music = Sound.createPlayer({ library: 'falling-blocks', storageKey: 'falling-blocks.sound' });
music.setup();

// レベルが上がるほど、同じ曲の速いほうへ切り替える（calm → brisk → rush）
export const songForLevel = (level) => (level >= 11 ? 'rush' : level >= 6 ? 'brisk' : 'calm');
let current = null;
export function playSong(name) {
    if (name === current) return;
    current = name;
    music.playBgm(name);
}
playSong('calm');

Sound.bindToggle(music);
