/**
 * EchoTag — 16kHz Int16 Mono AudioWorklet Processor for Live WebSocket Capture.
 */
class EchoTagPcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this._targetRate = 16000
    this._chunkSamples = 3200 // ~200ms per WebSocket frame
    this._buffer = new Int16Array(this._chunkSamples)
    this._offset = 0
  }

  process(inputs) {
    const input = inputs?.[0]?.[0]
    if (!input || input.length === 0) return true

    const ratio = sampleRate > this._targetRate ? sampleRate / this._targetRate : 1
    let idx = 0
    while (idx < input.length) {
      const sample = Math.max(-1, Math.min(1, input[Math.floor(idx)]))
      this._buffer[this._offset++] = sample < 0 ? sample * 0x8000 : sample * 0x7fff
      if (this._offset >= this._chunkSamples) {
        const out = this._buffer.slice(0)
        this.port.postMessage(out.buffer, [out.buffer])
        this._offset = 0
      }
      idx += ratio
    }
    return true
  }
}

registerProcessor('echotag-pcm-processor', EchoTagPcmProcessor)
