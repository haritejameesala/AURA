import { useEffect, useRef, useState } from "react";

type Emotion = "neutral" | "happy" | "curious" | "concerned" | "sad" | "excited";
type Expression = "neutral" | "happy" | "angry" | "sad" | "surprised" | "relaxed";
type Gesture = "none" | "wave" | "nod" | "shakeHead" | "explain" | "point" | "celebrate" | "dance" | "jump" | "stop";
type Message = { role: "user" | "assistant"; content: string };
type Reply = {
  reply: string;
  model: string;
  plan: {
    emotion: Emotion;
    expression: Expression;
    gesture: Gesture;
    delivery: "conversational" | "gentle" | "excited" | "playful" | "serious" | "empathetic";
    vocalizations: { kind: string; intensity: number; placement: string }[];
    pause_ms: number;
  };
};

type Props = {
  onConversationState: (state: "idle" | "listening" | "thinking" | "speaking") => void;
  onEmotion: (emotion: Emotion) => void;
  onExpression: (expression: Expression) => void;
  onGesture: (gesture: Gesture) => void;
  onSpeechLevel: (level: number) => void;
};

const API = (import.meta as any).env?.VITE_API_BASE_URL || "http://127.0.0.1:8000";
const starter: Message[] = [
  { role: "assistant", content: "Hey! I'm AURA. Talk to me or type anything — I'm right here." },
];

export default function CompanionChat({
  onConversationState, onEmotion, onExpression, onGesture, onSpeechLevel,
}: Props) {
  const [messages, setMessages] = useState<Message[]>(() => {
    try {
      const saved = localStorage.getItem("aura.chat.messages.v1");
      const parsed = saved ? JSON.parse(saved) as Message[] : null;
      return Array.isArray(parsed) && parsed.length ? parsed.slice(-40) : starter;
    } catch { return starter; }
  });
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [status, setStatus] = useState("Checking local AI…");
  const [error, setError] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);
  const messagesRef = useRef(messages);
  const requestRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const speechTimerRef = useRef<number | null>(null);
  const speechRequestRef = useRef<AbortController | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  messagesRef.current = messages;

  useEffect(() => {
    mountedRef.current = true;
    fetch(`${API}/health`).then(r => r.json()).then(data => {
      if (!mountedRef.current) return;
      setStatus(data.ollama === "connected" && data.model_available
        ? `Local AI ready · ${data.model} · ${data.neural_voice_available ? "Kokoro installed" : "browser voice"}`
        : data.ollama === "connected" ? `Model missing · ${data.model}` : "Ollama offline");
    }).catch(() => mountedRef.current && setStatus("Backend not connected"));
    return () => {
      mountedRef.current = false;
      requestRef.current?.abort();
      speechRequestRef.current?.abort();
      if (speechTimerRef.current !== null) window.clearTimeout(speechTimerRef.current);
      window.speechSynthesis?.cancel();
      audioRef.current?.pause();
      recognitionRef.current?.stop?.();
      onSpeechLevel(0);
      onConversationState("idle");
    };
  }, []);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    try { localStorage.setItem("aura.chat.messages.v1", JSON.stringify(messages.slice(-40))); } catch { /* storage may be disabled */ }
  }, [messages, busy]);

  const unlockAudio = async () => {
    try {
      const AudioContextCtor = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextCtor) return;
      if (!audioContextRef.current) audioContextRef.current = new AudioContextCtor();
      if (audioContextRef.current.state === "suspended") await audioContextRef.current.resume();
    } catch { /* Browser speech remains available as fallback. */ }
  };

  const browserSpeak = (text: string, delivery: Reply["plan"]["delivery"]) => {
    if (!("speechSynthesis" in window)) {
      onConversationState("idle");
      return;
    }
    void unlockAudio();
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const preferred = voices.find(v => /female|zira|samantha|aria|jenny|google uk english female/i.test(v.name))
      || voices.find(v => /^en/i.test(v.lang));
    if (preferred) utterance.voice = preferred;
    utterance.lang = preferred?.lang || "en-US";
    utterance.rate = delivery === "gentle" || delivery === "empathetic" ? 0.91
      : delivery === "excited" ? 1.08 : delivery === "playful" ? 1.02 : 0.98;
    utterance.pitch = delivery === "playful" || delivery === "excited" ? 1.12 : 1.04;
    utterance.onstart = () => onConversationState("speaking");
    utterance.onboundary = (event) => {
      const remaining = Math.max(0, text.length - (event.charIndex || 0));
      onSpeechLevel(Math.min(1, 0.2 + remaining / Math.max(1, text.length) * 0.65));
    };
    utterance.onend = () => {
      onSpeechLevel(0);
      onConversationState("idle");
      onEmotion("neutral");
    };
    utterance.onerror = (event) => {
      onSpeechLevel(0);
      onConversationState("idle");
      setStatus("Browser voice error · " + event.error);
    };
    window.speechSynthesis.speak(utterance);
  };

  const speak = async (text: string, delivery: Reply["plan"]["delivery"]) => {
    if (!voiceEnabled) {
      onConversationState("idle");
      return;
    }
    try {
      speechRequestRef.current?.abort();
      const speechController = new AbortController();
      speechRequestRef.current = speechController;
      const response = await fetch(`${API}/api/speech`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, delivery, voice: "af_heart" }),
        signal: speechController.signal,
      });
      if (!response.ok) { const detail = await response.text(); throw new Error("Kokoro HTTP " + response.status + ": " + detail.slice(0, 180)); }
      const blob = await response.blob();
      if (!mountedRef.current) return;
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audioRef.current = audio;
      const AudioContextCtor = window.AudioContext || (window as any).webkitAudioContext;
      let context: AudioContext | null = audioContextRef.current;
      let analyser: AnalyserNode | null = null;
      let frame = 0;
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        cancelAnimationFrame(frame);
        onSpeechLevel(0);
        onConversationState("idle");
        onEmotion("neutral");
        // Keep the unlocked AudioContext alive for the next response.
        URL.revokeObjectURL(url);
        if (audioRef.current === audio) audioRef.current = null;
      };
      audio.onended = finish;
      audio.onpause = finish;
      audio.onerror = finish;
      if (AudioContextCtor) {
        context = context || new AudioContextCtor();
        audioContextRef.current = context;
        if (context.state === "suspended") await context.resume();
        analyser = context.createAnalyser();
        analyser.fftSize = 512;
        const source = context.createMediaElementSource(audio);
        source.connect(analyser);
        analyser.connect(context.destination);
        const samples = new Uint8Array(analyser.fftSize);
        const measure = () => {
          if (!analyser || audio.paused || audio.ended) return;
          analyser.getByteTimeDomainData(samples);
          let energy = 0;
          for (const sample of samples) {
            const normalized = (sample - 128) / 128;
            energy += normalized * normalized;
          }
          const rms = Math.sqrt(energy / samples.length);
          onSpeechLevel(Math.min(1, Math.max(0, (rms - 0.012) * 5.5)));
          frame = requestAnimationFrame(measure);
        };
        audio.onplay = () => {
          onConversationState("speaking");
          void context?.resume();
          measure();
        };
      } else {
        audio.onplay = () => onConversationState("speaking");
      }
      await audio.play();
    } catch (error) {
      if ((error as Error).name === "AbortError") return;
      // Keep AURA usable on machines where Kokoro is not installed yet.
      const reason = error instanceof Error ? error.message : "unknown audio error";
      setStatus("Voice fallback · " + reason.slice(0, 72));
      browserSpeak(text, delivery);
    }
  };

  const send = async (raw: string) => {
    const text = raw.trim();
    if (!text || busy) return;
    await unlockAudio();
    window.speechSynthesis?.cancel();
    audioRef.current?.pause();
    audioRef.current = null;
    speechRequestRef.current?.abort();
    recognitionRef.current?.stop?.();
    setListening(false);
    setError("");
    const next = [...messagesRef.current, { role: "user" as const, content: text }];
    setMessages(next);
    setDraft("");
    setBusy(true);
    onConversationState("thinking");
    onEmotion("curious");
    const controller = new AbortController();
    requestRef.current = controller;
    try {
      const response = await fetch(`${API}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: next.filter((m, i) => !(i === 0 && m.role === "assistant")).slice(-24),
          session_id: "aura-browser-session",
          personality: "warm, youthful, expressive feminine companion; playful when appropriate, emotionally intelligent, never artificially cheerful",
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.detail || `AI request failed (${response.status})`);
      }
      const data = await response.json() as Reply;
      if (!mountedRef.current) return;
      setMessages(current => [...current, { role: "assistant", content: data.reply }]);
      onEmotion(data.plan?.emotion || "neutral");
      onExpression(data.plan?.expression || "neutral");
      if (data.plan?.gesture && data.plan.gesture !== "none") onGesture(data.plan.gesture);
      const delay = Math.min(1200, Math.max(0, data.plan?.pause_ms || 0));
      if (speechTimerRef.current !== null) window.clearTimeout(speechTimerRef.current);
      speechTimerRef.current = window.setTimeout(() => {
        speechTimerRef.current = null;
        if (mountedRef.current) speak(data.reply, data.plan?.delivery || "conversational");
      }, delay);
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        const message = err instanceof Error ? err.message : "Could not reach AURA's local AI.";
        setError(message);
        setMessages(current => [...current, {
          role: "assistant",
          content: "I can't reach my local AI brain right now. Check that Ollama and the AURA backend are running, then try again.",
        }]);
        onConversationState("idle");
        onEmotion("concerned");
      }
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const toggleMic = () => {
    unlockAudio();
    if (listening) {
      recognitionRef.current?.stop?.();
      setListening(false);
      onConversationState("idle");
      return;
    }
    const SpeechRecognitionCtor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) {
      setError("Speech recognition is unavailable in this browser. Try Chrome or type your message.");
      return;
    }
    const recognition = new SpeechRecognitionCtor();
    recognition.lang = "en-IN";
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.onstart = () => {
      setListening(true);
      setError("");
      onConversationState("listening");
    };
    recognition.onresult = (event: any) => {
      let finalText = "";
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) finalText += result[0].transcript;
        else interim += result[0].transcript;
      }
      if (interim) setDraft(interim);
      if (finalText.trim()) {
        setListening(false);
        void send(finalText);
      }
    };
    recognition.onerror = (event: any) => {
      setListening(false);
      onConversationState("idle");
      setError(event.error === "not-allowed" ? "Microphone permission was denied." : "Couldn't hear that clearly. Try again.");
    };
    recognition.onend = () => {
      setListening(false);
      if (!busy) onConversationState("idle");
    };
    recognitionRef.current = recognition;
    recognition.start();
  };

  const testVoice = () => {
    if (!("speechSynthesis" in window)) {
      setError("This browser does not provide speech synthesis.");
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance("Hello! This is AURA's audio test. Can you hear me?");
    utterance.lang = "en-US";
    utterance.rate = 0.96;
    utterance.pitch = 1.08;
    utterance.onstart = () => setStatus("Audio output test is playing");
    utterance.onend = () => setStatus("Audio test finished");
    utterance.onerror = (event) => {
      setStatus("Audio test failed · " + event.error);
      setError("Browser audio test failed: " + event.error + ". Check Windows output device, browser tab mute and site sound permissions.");
    };
    window.speechSynthesis.speak(utterance);
  };

  const stopSpeaking = () => {
    window.speechSynthesis?.cancel();
    speechRequestRef.current?.abort();
    audioRef.current?.pause();
    audioRef.current = null;
    if (speechTimerRef.current !== null) window.clearTimeout(speechTimerRef.current);
    speechTimerRef.current = null;
    requestRef.current?.abort();
    onSpeechLevel(0);
    onConversationState("idle");
  };

  return (
    <aside className="aura-chat" aria-label="AURA conversation">
      <div className="aura-chat-head">
        <div className="aura-chat-title"><span className="chat-orb">✦</span><div><strong>Talk to AURA</strong><small>{status}</small></div></div>
        <div className="chat-head-actions">
          <button className="chat-icon" title="Test your speakers" onClick={testVoice}>🔊</button>
          <button className={voiceEnabled ? "chat-icon active" : "chat-icon"} title="Toggle spoken replies" onClick={() => setVoiceEnabled(v => !v)}>{voiceEnabled ? "♫" : "♪"}</button>
          <button className="chat-icon" title="Stop speaking" onClick={stopSpeaking}>■</button>
        </div>
      </div>
      <div className="aura-chat-messages" ref={scrollRef}>
        {messages.map((message, index) => (
          <div className={`chat-message ${message.role}`} key={index}>
            <span className="chat-speaker">{message.role === "assistant" ? "AURA" : "YOU"}</span>
            <p>{message.content}</p>
          </div>
        ))}
        {busy && <div className="chat-thinking"><span></span><span></span><span></span><small>AURA is thinking</small></div>}
      </div>
      {error && <div className="chat-error">{error}</div>}
      <form className="aura-chat-compose" onSubmit={e => { e.preventDefault(); void send(draft); }}>
        <button type="button" className={listening ? "chat-mic listening" : "chat-mic"} onClick={toggleMic} title="Speak to AURA">{listening ? "●" : "🎙"}</button>
        <input value={draft} onChange={e => setDraft(e.target.value)} placeholder={listening ? "Listening…" : "Message AURA…"} disabled={busy} />
        <button type="submit" className="chat-send" disabled={busy || !draft.trim()}>↑</button>
      </form>
      <div className="chat-footnote">Local Qwen · Kokoro neural voice with browser fallback</div>
    </aside>
  );
}
