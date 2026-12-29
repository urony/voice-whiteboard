// מד עוצמה ושם המיקרופון. אינו מקליט ואינו שומר דבר, ואינו הוכחה שהזיהוי עובד.
const code = (c) => Object.assign(new Error(c), { code: c });

export function createMic({ onLevel, onLost, onDevice }) {
  let stream = null;
  let ctx = null;
  let analyser = null;
  let timer = null;
  let buffer = null;
  let floor = -60;
  let label = '';

  const active = () => stream?.getAudioTracks()[0]?.readyState === 'live';

  function release() {
    clearInterval(timer);
    timer = null;
    const old = stream;
    stream = null;
    old?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    onLevel({ level: 0, voice: false });
  }

  function measure() {
    analyser.getFloatTimeDomainData(buffer);
    let sum = 0;
    for (const v of buffer) sum += v * v;
    const db = 20 * Math.log10(Math.sqrt(sum / buffer.length) || 1e-6);
    floor = db < floor ? db : Math.min(-35, floor + 0.05); // רצפת הרעש של החדר
    onLevel({ level: Math.max(0, Math.min(1, (db + 60) / 50)), voice: db > -50 && db > floor + 12 });
  }

  async function ensure() {
    if (active()) return;
    release();
    let fresh;
    try {
      fresh = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      throw code(err.name === 'NotAllowedError' ? 'not-allowed' : 'audio-capture');
    }
    if (active()) { fresh.getTracks().forEach((t) => t.stop()); return; }
    stream = fresh;
    const track = stream.getAudioTracks()[0];
    label = track.label;
    track.onended = () => { release(); onLost(); };
    ctx ??= new AudioContext();
    ctx.resume();
    analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    buffer = new Float32Array(analyser.fftSize);
    ctx.createMediaStreamSource(stream).connect(analyser);
    timer = setInterval(measure, 100);
    onDevice(label.replace(/^(Default|ברירת מחדל)\s*-\s*/i, ''));
  }

  return {
    ensure,
    release,
    // האם ברירת המחדל של המחשב הוחלפה למיקרופון אחר?
    async defaultChanged() {
      if (!active()) return false;
      const inputs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
      const def = inputs.find((d) => d.deviceId === 'default') ?? inputs[0];
      return Boolean(def?.label && label && def.label !== label);
    },
  };
}
