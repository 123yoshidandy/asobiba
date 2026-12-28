// 音（BGM は sound/bgm.js、効果音は共通の sound/effects.js）
// 最初のタップのあとに鳴り始める。.sound-toggle のボタン1つで BGM と効果音をまとめて切り替え、localStorage に保存する
import Sound from './sound/engine.mjs';
import './sound/effects.js';
import './sound/bgm.js';

export const music = Sound.setupGameMusic({ library: 'union-arena', storageKey: 'union-arena.sound', bgm: 'main' });
