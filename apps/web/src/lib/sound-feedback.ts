/**
 * Zero-compute Web Audio API scanner beep (no audio files or network requests).
 */
export function playScanBeep() {
	if (typeof window === "undefined") return;
	try {
		const AudioCtx =
			window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
		if (!AudioCtx) return;
		const ctx = new AudioCtx();
		const osc = ctx.createOscillator();
		const gain = ctx.createGain();
		osc.type = "sine";
		osc.frequency.setValueAtTime(1250, ctx.currentTime);
		gain.gain.setValueAtTime(0.08, ctx.currentTime);
		gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.075);
		osc.connect(gain);
		gain.connect(ctx.destination);
		osc.start();
		osc.stop(ctx.currentTime + 0.08);
		osc.onended = () => {
			void ctx.close().catch(() => {});
		};
	} catch {
		// Ignore audio context restriction errors
	}
}
