import { useEffect, useSyncExternalStore } from "react";

const KEY = "capsa.music";
const PREVIOUS_KEY = "big25.music";
const BPM = 88;
const BEAT = 60 / BPM;
const BARS = 8;
const LOOP = BARS * 4 * BEAT;

const MELODY = [
  62, 64, 67, 64, 62, 59, 57, 59, 62, 67, 69, 67, 64, 62, 59, 57, 59, 62, 64, 67, 69, 67, 64, 62, 67, 69, 71,
  69, 67, 64, 62, 59,
];

const BASS = [43, 50, 43, 50, 48, 43, 43, 50, 40, 47, 48, 43, 43, 50, 43, 38];

const PAD = [
  [43, 47, 50],
  [43, 47, 50],
  [36, 40, 43],
  [43, 47, 50],
  [40, 43, 47],
  [36, 40, 43],
  [43, 47, 50],
  [43, 47, 50],
];

let enabled = readEnabled();
let audible = false;
let armed = false;
let run = 0;
let timer = 0;
let nextAt = 0;
let ctx: AudioContext | null = null;
let filter: BiquadFilterNode | null = null;
let bus: GainNode | null = null;
let noise: AudioBuffer | null = null;
const listeners = new Set<() => void>();

function readEnabled() {
  try {
    if (localStorage.getItem(KEY) === null) {
      const previous = localStorage.getItem(PREVIOUS_KEY);
      if (previous !== null) localStorage.setItem(KEY, previous);
    }
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

function emit() {
  listeners.forEach((listener) => listener());
}

function context() {
  if (ctx) return ctx;
  ctx = new AudioContext();
  filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 2400;
  filter.Q.value = 0.5;
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -16;
  compressor.knee.value = 8;
  compressor.ratio.value = 2.2;
  compressor.attack.value = 0.01;
  compressor.release.value = 0.18;
  filter.connect(compressor).connect(ctx.destination);
  return ctx;
}

function freq(midi: number) {
  return 440 * 2 ** ((midi - 69) / 12);
}

function voice(
  audio: AudioContext,
  target: GainNode,
  when: number,
  midi: number,
  dur: number,
  level: number,
  type: OscillatorType,
  detune = 0,
) {
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = type;
  osc.frequency.value = freq(midi);
  osc.detune.value = detune;
  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.exponentialRampToValueAtTime(level, when + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
  osc.connect(gain).connect(target);
  osc.start(when);
  osc.stop(when + dur + 0.02);
}

function hat(audio: AudioContext, target: GainNode, when: number) {
  if (!noise) {
    noise = audio.createBuffer(1, Math.floor(audio.sampleRate * 0.2), audio.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  }
  const source = audio.createBufferSource();
  const high = audio.createBiquadFilter();
  const gain = audio.createGain();
  source.buffer = noise;
  high.type = "highpass";
  high.frequency.value = 6200;
  gain.gain.setValueAtTime(0.018, when);
  gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
  source.connect(high).connect(gain).connect(target);
  source.start(when);
  source.stop(when + 0.06);
}

function kick(audio: AudioContext, target: GainNode, when: number, level: number) {
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(150, when);
  osc.frequency.exponentialRampToValueAtTime(46, when + 0.12);
  gain.gain.setValueAtTime(level, when);
  gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.18);
  osc.connect(gain).connect(target);
  osc.start(when);
  osc.stop(when + 0.2);
}

function playLoop(audio: AudioContext, target: GainNode, when: number) {
  MELODY.forEach((midi, index) => {
    const at = when + index * BEAT;
    voice(audio, target, at, midi, BEAT * 0.92, 0.055, "triangle");
    voice(audio, target, at, midi, BEAT * 0.92, 0.02, "sine", 8);
  });
  BASS.forEach((midi, index) => {
    voice(audio, target, when + index * BEAT * 2, midi, BEAT * 1.7, 0.09, "sine");
  });
  PAD.forEach((chord, bar) => {
    chord.forEach((midi) => {
      voice(audio, target, when + bar * BEAT * 4, midi, BEAT * 3.6, 0.018, "triangle");
    });
  });
  for (let bar = 0; bar < BARS; bar += 1) {
    const at = when + bar * BEAT * 4;
    kick(audio, target, at, 0.12);
    kick(audio, target, at + BEAT * 2, 0.05);
    for (let step = 0; step < 4; step += 1) hat(audio, target, at + step * BEAT + BEAT * 0.5);
  }
}

function start() {
  const audio = context();
  void audio.resume();
  if (timer || !filter) return;
  audible = true;
  bus = audio.createGain();
  bus.gain.value = 0.0001;
  bus.connect(filter);
  const at = audio.currentTime;
  bus.gain.exponentialRampToValueAtTime(0.85, at + 0.4);
  nextAt = at + 0.06;
  const token = ++run;
  const target = bus;
  const pump = () => {
    if (token !== run || !target) return;
    const horizon = audio.currentTime + 0.5;
    while (nextAt < horizon) {
      playLoop(audio, target, nextAt);
      nextAt += LOOP;
    }
    timer = window.setTimeout(pump, 120);
  };
  pump();
  emit();
}

function stop() {
  run += 1;
  window.clearTimeout(timer);
  timer = 0;
  audible = false;
  const current = bus;
  bus = null;
  if (current && ctx) {
    const at = ctx.currentTime;
    current.gain.cancelScheduledValues(at);
    current.gain.setValueAtTime(Math.max(current.gain.value, 0.0001), at);
    current.gain.exponentialRampToValueAtTime(0.0001, at + 0.28);
    window.setTimeout(() => current.disconnect(), 400);
  }
  emit();
}

function arm() {
  if (armed) return;
  armed = true;
  const unlock = (event: Event) => {
    if (!enabled) return;
    const target = event.target;
    if (target instanceof Element && target.closest("[data-music]")) return;
    start();
    document.removeEventListener("pointerdown", unlock);
  };
  document.addEventListener("pointerdown", unlock);
}

export function subscribeMusic(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function musicMode() {
  if (!enabled) return "off";
  return audible ? "playing" : "on";
}

export function setMusicEnabled(next: boolean) {
  enabled = next;
  try {
    localStorage.setItem(KEY, next ? "on" : "off");
  } catch {
    // The tune still follows the button for this visit.
  }
  if (next) start();
  else stop();
  emit();
}

export function MusicButton() {
  const mode = useSyncExternalStore(subscribeMusic, musicMode, () => "on");
  useEffect(() => arm(), []);
  return (
    <button
      type="button"
      className="texty music"
      data-music=""
      data-playing={mode === "playing" ? "true" : "false"}
      aria-pressed={mode !== "off"}
      onClick={() => setMusicEnabled(mode === "off")}
    >
      {mode === "off" ? "Music off" : "Music"}
    </button>
  );
}
