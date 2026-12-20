// Downsample a single channel to 16 kHz signed PCM in 50 ms blocks.
// Audio goes only to the owning page. The worklet has no output signal.
class BannsPCM extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Int16Array(800);
    this.i = this.phase = this.sum = this.n = 0;
  }
  process(inputs) {
    const samples = inputs[0]?.[0];
    if (!samples) return true;
    for (const value of samples) {
      this.sum += value;
      this.n++;
      this.phase += 16000;
      if (this.phase < sampleRate) continue;
      this.phase -= sampleRate;
      this.block[this.i++] = Math.max(-32768, Math.min(32767, Math.round(this.sum * 32767 / this.n)));
      this.n = this.sum = 0;
      if (this.i === this.block.length) {
        this.port.postMessage(this.block);
        this.i = 0;
      }
    }
    return true;
  }
}
registerProcessor("banns-pcm", BannsPCM);
