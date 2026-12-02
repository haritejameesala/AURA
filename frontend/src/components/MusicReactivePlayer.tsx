import { useEffect, useRef, useState } from "react";
import type { ExternalPose } from "../engine/MotionEngine";
type Props = { onPose: (pose: ExternalPose | null) => void };

export default function MusicReactivePlayer({ onPose }: Props) {
  const [fileName, setFileName] = useState("");
  const [playing, setPlaying] = useState(false);
  const [level, setLevel] = useState(0);
  const audioRef = useRef<HTMLAudioElement>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const urlRef = useRef<string | null>(null);
  const frameRef = useRef(0);
  const previousBassRef = useRef(0);
  const smoothedRef = useRef(0);

  useEffect(() => () => {
    cancelAnimationFrame(frameRef.current);
    audioRef.current?.pause();
    contextRef.current?.close();
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    onPose(null);
  }, [onPose]);

  const chooseFile = (file?: File) => {
    if (!file || !file.type.startsWith("audio/")) return;
    audioRef.current?.pause();
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = URL.createObjectURL(file);
    if (audioRef.current) { audioRef.current.src = urlRef.current; audioRef.current.load(); }
    setFileName(file.name); setPlaying(false); onPose(null);
  };

  const analyse = () => {
    const analyser = analyserRef.current; const audio = audioRef.current;
    if (!analyser || !audio || audio.paused) return;
    const bins = new Uint8Array(analyser.frequencyBinCount); analyser.getByteFrequencyData(bins);
    const bass = bins.slice(1, 12).reduce((sum, value) => sum + value, 0) / (11 * 255);
    const mids = bins.slice(12, 64).reduce((sum, value) => sum + value, 0) / (52 * 255);
    const beat = Math.max(0, bass - previousBassRef.current - 0.035); previousBassRef.current = bass;
    const target = Math.min(1, bass * 0.85 + mids * 0.35 + beat * 2.4);
    smoothedRef.current += (target - smoothedRef.current) * 0.18;
    const energy = smoothedRef.current; setLevel(energy);
    const sway = Math.sin(audio.currentTime * 2.1) * (0.025 + energy * 0.10);
    const pulse = Math.min(1, beat * 3);
    onPose({
      hips: [0, sway, sway * 0.45], spine: [-0.015 - energy * 0.035, 0, sway * 0.18],
      chest: [Math.sin(audio.currentTime * 3.2) * energy * 0.045, 0, sway * 0.25],
      leftUpperArm: [-0.04 - energy * 0.12, 0, 0.12 + energy * 0.34 + pulse * 0.16],
      rightUpperArm: [-0.04 - energy * 0.12, 0, -0.12 - energy * 0.34 - pulse * 0.16],
      leftLowerArm: [0, 0, 0.12 + energy * 0.20], rightLowerArm: [0, 0, -0.12 - energy * 0.20],
      head: [Math.sin(audio.currentTime * 4.2) * energy * 0.035, 0, sway * 0.2],
    });
    frameRef.current = requestAnimationFrame(analyse);
  };

  const togglePlayback = async () => {
    const audio = audioRef.current; if (!audio || !urlRef.current) return;
    if (!contextRef.current) {
      const context = new AudioContext(); const analyser = context.createAnalyser(); analyser.fftSize = 512;
      const source = context.createMediaElementSource(audio); source.connect(analyser); analyser.connect(context.destination);
      contextRef.current = context; analyserRef.current = analyser;
    }
    if (contextRef.current.state === "suspended") await contextRef.current.resume();
    if (audio.paused) { await audio.play(); setPlaying(true); cancelAnimationFrame(frameRef.current); analyse(); }
    else { audio.pause(); setPlaying(false); cancelAnimationFrame(frameRef.current); onPose(null); }
  };

  return (
    <section className="music-reactive" aria-label="Music reactive avatar">
      <div className="music-reactive-head"><span className="music-reactive-icon">♫</span><div><strong>Move with your music</strong><small>{fileName || "Choose a local audio track"}</small></div></div>
      <div className="music-reactive-controls">
        <label className="music-file-button">Choose track<input type="file" accept="audio/*" onChange={event => chooseFile(event.target.files?.[0])} /></label>
        <button type="button" onClick={() => void togglePlayback()} disabled={!fileName}>{playing ? "Pause" : "Play"}</button>
      </div>
      <div className="music-level"><span style={{ width: String(Math.round(level * 100)) + "%" }} /></div>
      <audio ref={audioRef} onEnded={() => { setPlaying(false); onPose(null); }} />
    </section>
  );
}