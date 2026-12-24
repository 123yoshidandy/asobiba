// 音（曲は sound/bgm.js、共通の効果音は sound/effects.js、再生エンジンは packages/sound の写しの sound/engine.mjs）
// 最初のタップ・クリックのあとに鳴り始める。.sound-toggle のボタン1つで BGM と効果音をまとめて ON/OFF し、localStorage に保存する
import Sound from './sound/engine.mjs';
import './sound/effects.js';
import './sound/bgm.js';

export const music = Sound.createPlayer({ library: 'beat-tap', storageKey: 'beat-tap.sound' });
music.setup();
music.playBgm('title');

Sound.bindToggle(music);
