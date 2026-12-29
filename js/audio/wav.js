/** Mono 32-bit float WAV, so the test recording is exactly what the engine heard. */
export function toWav(samples, sampleRate) {
  const header = new DataView(new ArrayBuffer(44));
  const text = (at, s) => { for (let i = 0; i < s.length; i++) header.setUint8(at + i, s.charCodeAt(i)); };
  const bytes = samples.length * 4;
  text(0, 'RIFF'); header.setUint32(4, 36 + bytes, true); text(8, 'WAVEfmt ');
  header.setUint32(16, 16, true);
  header.setUint16(20, 3, true); // float
  header.setUint16(22, 1, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * 4, true);
  header.setUint16(32, 4, true);
  header.setUint16(34, 32, true);
  text(36, 'data'); header.setUint32(40, bytes, true);
  return new Blob([header, samples], { type: 'audio/wav' });
}
