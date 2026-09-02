import { analyzeFrame, createDetector } from "../lib/analyzeFrame";

const FRAME_SIZE = 2048;

class YinProcessor extends globalThis.AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(FRAME_SIZE);
    this.detector = createDetector(globalThis.sampleRate);
    this.lastFreq = null;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0 || !input[0] || input[0].length === 0) return true;
    const channel = input[0];
    const n = channel.length;

    // Rolling 2048-sample window over the live stream.
    this.buffer.copyWithin(0, n);
    this.buffer.set(channel, FRAME_SIZE - n);

    const result = analyzeFrame(this.buffer, this.detector, this.lastFreq);
    this.lastFreq = result.silent || result.frequency === null ? null : result.frequency;

    this.port.postMessage({
      frequency: result.frequency,
      probability: result.probability,
      rms: result.rms,
      silent: result.silent,
    });

    return true;
  }
}

globalThis.registerProcessor("yin-processor", YinProcessor);
