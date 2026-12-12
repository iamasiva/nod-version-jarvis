declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;

export type CaptureFrame = Float32Array<ArrayBuffer>;

const frameSize = 2048;

class JarvisCapture extends AudioWorkletProcessor {
  private frame = new Float32Array(frameSize);
  private filled = 0;

  process(inputs: Float32Array[][]) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    let offset = 0;
    while (offset < channel.length) {
      const count = Math.min(channel.length - offset, frameSize - this.filled);
      this.frame.set(channel.subarray(offset, offset + count), this.filled);
      this.filled += count;
      offset += count;
      if (this.filled === frameSize) {
        this.port.postMessage(this.frame, [this.frame.buffer]);
        this.frame = new Float32Array(frameSize);
        this.filled = 0;
      }
    }
    return true;
  }
}

registerProcessor('jarvis-capture', JarvisCapture);
