// צלילים קצרים ושונים: פתיחה עולה, סגירה יורדת, תקלה שלוש פעימות נמוכות.
const TONES = {
  open: [[523, 0], [784, 0.13]],
  close: [[659, 0], [392, 0.13]],
  fault: [[196, 0], [196, 0.2], [196, 0.4]],
};

export function createSounds() {
  let ctx = null;
  return {
    unlock() { ctx ??= new AudioContext(); ctx.resume(); },
    play(name) {
      if (!ctx) return;
      for (const [freq, at] of TONES[name]) {
        const t = ctx.currentTime + at;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = name === 'fault' ? 'square' : 'sine';
        osc.frequency.value = freq;
        const peak = name === 'fault' ? 0.12 : 0.3;
        gain.gain.setValueAtTime(0, t);
        gain.gain.linearRampToValueAtTime(peak, t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.18);
      }
    },
  };
}
