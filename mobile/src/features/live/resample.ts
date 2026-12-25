/**
 * The server only takes 16-bit mono sound at its own rate, and a phone's microphone may deliver another
 * one. Each output sample is the average of the input it covers, which is good enough for speech.
 */
export function toMono(data: ArrayBuffer, channels: number, fromRate: number, toRate: number): ArrayBuffer {
  if (channels === 1 && fromRate === toRate) return data;
  const input = new Int16Array(data, 0, Math.floor(data.byteLength / 2));
  const frames = Math.floor(input.length / channels);
  const step = fromRate / toRate;
  const output = new Int16Array(Math.floor(frames / step));
  for (let index = 0; index < output.length; index += 1) {
    const first = Math.floor(index * step);
    const last = Math.max(first + 1, Math.min(frames, Math.floor((index + 1) * step)));
    let sum = 0;
    for (let sample = first * channels; sample < last * channels; sample += 1) sum += input[sample];
    output[index] = Math.round(sum / ((last - first) * channels));
  }
  return output.buffer;
}
