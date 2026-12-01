// Tiny synthesised sound effects: no audio files, everything is made with
// the Web Audio API the first time the player interacts with the page.
export function createAudio() {
  let context = null;
  let muted = false;
  // Paused (not muted): tones are skipped and the context itself is
  // suspended, so a build/craft/dawn arpeggio started just before the
  // pause cannot keep sounding through it. resume() undoes both.
  let suspended = false;

  function ensure() {
    if (context) return context;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      context = new AudioContext();
    } catch {
      context = null;
    }
    return context;
  }

  function tone(frequency, duration, type, volume, slideTo) {
    if (muted || suspended) return;
    const ctx = ensure();
    if (!ctx) return;
    if (ctx.state === 'suspended') void ctx.resume();
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = type || 'sine';
    oscillator.frequency.setValueAtTime(frequency, ctx.currentTime);
    if (slideTo) oscillator.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + duration);
    gain.gain.setValueAtTime(volume || 0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start();
    oscillator.stop(ctx.currentTime + duration);
  }

  return {
    unlock() {
      ensure();
    },
    /** Freeze all sound for the pause menu; tones queued by setTimeout
     *  while suspended are dropped, not stockpiled for resume. */
    suspend() {
      suspended = true;
      if (context && context.state === 'running') void context.suspend();
    },
    resume() {
      suspended = false;
      if (context && context.state === 'suspended') void context.resume();
    },
    get suspended() {
      return suspended;
    },
    toggleMute() {
      muted = !muted;
      return muted;
    },
    get muted() {
      return muted;
    },
    chop() {
      tone(180, 0.09, 'square', 0.05, 90);
    },
    pickup() {
      tone(660, 0.12, 'sine', 0.07, 990);
    },
    build() {
      tone(220, 0.16, 'triangle', 0.09, 440);
      setTimeout(() => tone(330, 0.14, 'triangle', 0.07, 550), 90);
    },
    craft() {
      tone(440, 0.12, 'triangle', 0.08, 660);
      setTimeout(() => tone(660, 0.14, 'triangle', 0.07, 880), 90);
      setTimeout(() => tone(880, 0.2, 'sine', 0.06, 1174), 190);
    },
    hurt() {
      tone(140, 0.22, 'sawtooth', 0.08, 70);
    },
    eat() {
      tone(520, 0.1, 'sine', 0.06, 700);
    },
    wolf() {
      tone(320, 0.5, 'sawtooth', 0.04, 180);
    },
    dawn() {
      tone(392, 0.3, 'sine', 0.05, 523);
      setTimeout(() => tone(523, 0.3, 'sine', 0.05, 659), 140);
    },
    chime() {
      tone(880, 0.25, 'sine', 0.06, 1320);
      setTimeout(() => tone(1174, 0.3, 'sine', 0.05, 1568), 120);
    },
    tame() {
      tone(523, 0.18, 'triangle', 0.07, 659);
      setTimeout(() => tone(659, 0.2, 'triangle', 0.06, 784), 110);
    },
    ember() {
      tone(330, 0.15, 'sine', 0.06, 660);
    },
    quest() {
      tone(659, 0.14, 'triangle', 0.07, 880);
      setTimeout(() => tone(880, 0.18, 'triangle', 0.06, 1174), 100);
    },
    event() {
      tone(440, 0.2, 'sine', 0.06, 330);
      setTimeout(() => tone(587, 0.22, 'sine', 0.06, 880), 130);
    },
    win() {
      [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.35, 'sine', 0.06), i * 160));
    },
  };
}
