import { useEffect, useRef, useState } from "react";

type Emotion = "neutral" | "happy" | "curious" | "concerned" | "sad" | "excited";
type Expression = "neutral" | "happy" | "angry" | "sad" | "surprised" | "relaxed";
type Gesture = "none" | "wave" | "nod" | "shakeHead" | "explain" | "point" | "celebrate" | "dance" | "jump" | "stop";
type Message = { role: "user" | "assistant"; content: string };
type SavedMemory = { id: number; content: string; created_at: string };

function getMemorySessionId() {
  const key = "aura.memory.session.v1";
  try {
    const existing = localStorage.getItem(key);
    if (existing) return existing;
    const created = typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `aura-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(key, created);
    return created;
  } catch {
    return "aura-temporary-session";
  }
}
type Reply = {
  reply: string;
  model: string;
  language?: string;
  agent_intent?: string;
  agent_mode?: string;
  requires_confirmation?: boolean;
  plan: {
    emotion: Emotion;
    expression: Expression;
    gesture: Gesture;
    gesture_sequence?: Gesture[];
    delivery: "conversational" | "gentle" | "excited" | "playful" | "serious" | "empathetic";
    vocalizations: { kind: "laugh" | "chuckle" | "gasp" | "sigh" | "soft_laugh" | "none"; intensity: number; placement: "before" | "during" | "after" }[];
    pause_ms: number;
  };
};

type Props = {
  onConversationState: (state: "idle" | "listening" | "thinking" | "speaking") => void;
  onEmotion: (emotion: Emotion) => void;
  onExpression: (expression: Expression) => void;
  onGesture: (gesture: Gesture, sequence?: Gesture[]) => void;
  onSpeechLevel: (level: number) => void;
  onViseme: (viseme: string) => void;
};

const API = (import.meta as any).env?.VITE_API_BASE_URL || "http://127.0.0.1:8000";
async function fetchChatWithRetry(url: string, init: RequestInit, attempts = 2): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const response = await fetch(url, init);
      if (![502, 503, 504].includes(response.status) || attempt === attempts - 1) return response;
      lastError = new Error(`Temporary local model error (${response.status})`);
    } catch (error) {
      if ((error as Error).name === "AbortError") throw error;
      lastError = error;
      if (attempt === attempts - 1) throw error;
    }
    await new Promise(resolve => window.setTimeout(resolve, 800 * (attempt + 1)));
  }
  throw lastError instanceof Error ? lastError : new Error("Local AI request failed");
}

const starter: Message[] = [
  { role: "assistant", content: "Hey! I'm AURA. Talk to me or type anything — I'm right here." },
];

export default function CompanionChat({
  onConversationState, onEmotion, onExpression, onGesture, onSpeechLevel, onViseme,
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
  const [memoryCount, setMemoryCount] = useState(0);
  const [savedMemories, setSavedMemories] = useState<SavedMemory[]>([]);
  const memorySessionIdRef = useRef(getMemorySessionId());
  const [language, setLanguage] = useState(() => {
    try { return localStorage.getItem("aura.language.v1") || "auto"; } catch { return "auto"; }
  });
  const scrollRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);
  const messagesRef = useRef(messages);
  const requestRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const speechTimerRef = useRef<number | null>(null);
  const speechRequestRef = useRef<AbortController | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const streamSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const visemeTimersRef = useRef<number[]>([]);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const recordingChunksRef = useRef<Blob[]>([]);
  messagesRef.current = messages;

  useEffect(() => {
    mountedRef.current = true;
    const refreshMemories = () => fetch(`${API}/api/memory?session_id=${encodeURIComponent(memorySessionIdRef.current)}`)
      .then(r => { if (!r.ok) throw new Error("Memory service unavailable"); return r.json(); })
      .then(data => {
        if (!mountedRef.current) return;
        const items = Array.isArray(data.memories) ? data.memories as SavedMemory[] : [];
        setSavedMemories(items);
        setMemoryCount(items.length);
      }).catch(() => {});
    void refreshMemories();
    fetch(`${API}/health`).then(r => r.json()).then(data => {
      if (!mountedRef.current) return;
      setStatus(data.ollama === "connected" && data.model_available
        ? `Local AI ready · ${data.model} · ${data.memory_database?.connected ? data.memory_database.engine : "Memory DB offline"} · ${data.neural_voice_available ? "Kokoro" : "browser voice"}`
        : data.ollama === "connected" ? `Model missing · ${data.model}` : "Ollama offline");
    }).catch(() => mountedRef.current && setStatus("Backend not connected"));
    return () => {
      mountedRef.current = false;
      requestRef.current?.abort();
      speechRequestRef.current?.abort();
      if (speechTimerRef.current !== null) window.clearTimeout(speechTimerRef.current);
      window.speechSynthesis?.cancel();
      audioRef.current?.pause();
      streamSourcesRef.current.forEach(source => { try { source.stop(); } catch { /* already stopped */ } });
      streamSourcesRef.current.clear();
      visemeTimersRef.current.forEach(timer => window.clearTimeout(timer));
      visemeTimersRef.current = [];
      onViseme("sil");
      recognitionRef.current?.stop?.();
      recorderRef.current?.stop();
      micStreamRef.current?.getTracks().forEach(track => track.stop());
      onSpeechLevel(0);
      onConversationState("idle");
    };
  }, []);

  useEffect(() => {
    try { localStorage.setItem("aura.language.v1", language); } catch { /* storage may be disabled */ }
  }, [language]);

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

  const browserSpeak = (text: string, delivery: Reply["plan"]["delivery"], languageCode = language, onPlaybackStart?: () => void) => {
    if (!("speechSynthesis" in window)) {
      onPlaybackStart?.();
      onConversationState("idle");
      return;
    }
    void unlockAudio();
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const localeByLanguage: Record<string, string> = {
      English: "en-IN", Telugu: "te-IN", Hindi: "hi-IN", Tamil: "ta-IN", Kannada: "kn-IN", Malayalam: "ml-IN",
    };
    const requestedLocale = localeByLanguage[languageCode] || "en-IN";
    const matching = voices.filter(v => v.lang.toLowerCase().startsWith(requestedLocale.slice(0, 2).toLowerCase()));
    const preferred = matching.find(v => /female|zira|samantha|aria|jenny/i.test(v.name)) || matching[0]
      || (languageCode === "English"
        ? voices.find(v => /female|zira|samantha|aria|jenny|google uk english female/i.test(v.name)) || voices.find(v => /^en/i.test(v.lang))
        : undefined);
    if (preferred) utterance.voice = preferred;
    utterance.lang = preferred?.lang || requestedLocale;
    utterance.rate = delivery === "gentle" || delivery === "empathetic" ? 0.91
      : delivery === "excited" ? 1.08 : delivery === "playful" ? 1.02 : 0.98;
    utterance.pitch = delivery === "playful" || delivery === "excited" ? 1.12 : 1.04;
    utterance.onstart = () => {
      onConversationState("speaking");
      onPlaybackStart?.();
    };
    utterance.onboundary = (event) => {
      const index = Math.max(0, event.charIndex || 0);
      const remaining = Math.max(0, text.length - index);
      onSpeechLevel(Math.min(1, 0.2 + remaining / Math.max(1, text.length) * 0.65));
      const char = (text[index] || "").toLowerCase();
      onViseme("aeiou".includes(char) ? (char === "a" ? "aa" : char === "e" || char === "i" ? "ee" : char === "o" ? "oh" : "ou")
        : "bmp".includes(char) ? "sil" : "ih");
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

  const playVocalization = (kind: Reply["plan"]["vocalizations"][number]["kind"], intensity: number, speechLanguage: string) => new Promise<void>(resolve => {
    if (kind === "none" || !("speechSynthesis" in window)) { resolve(); return; }
    const phrases: Record<string, string> = { laugh: "Ha ha ha!", chuckle: "Heh!", soft_laugh: "Hehe.", gasp: "Oh!", sigh: "Ahh..." };
    const utterance = new SpeechSynthesisUtterance(phrases[kind] || "");
    const locales: Record<string, string> = { Telugu: "te-IN", Hindi: "hi-IN", Tamil: "ta-IN", Kannada: "kn-IN", Malayalam: "ml-IN", English: "en-IN" };
    const locale = locales[speechLanguage] || "en-IN";
    const voices = window.speechSynthesis.getVoices();
    const voice = voices.find(item => item.lang.toLowerCase().startsWith(locale.slice(0, 2)));
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang || locale;
    utterance.rate = kind === "gasp" ? 1.08 : kind === "sigh" ? 0.82 : 0.94;
    utterance.pitch = kind === "laugh" || kind === "soft_laugh" ? 1.2 : 1.04;
    utterance.volume = Math.max(0.25, Math.min(1, intensity));
    utterance.onend = () => resolve();
    utterance.onerror = () => resolve();
    window.speechSynthesis.speak(utterance);
  });

  const playClosingVocalization = (kind: Reply["plan"]["vocalizations"][number]["kind"], intensity: number, speechLanguage: string) => {
    onConversationState("speaking");
    void playVocalization(kind, intensity, speechLanguage).finally(() => onConversationState("idle"));
  };

  const speak = async (
    text: string,
    delivery: Reply["plan"]["delivery"],
    speechLanguage = language,
    vocalizations: Reply["plan"]["vocalizations"] = [],
    onPlaybackStart?: () => void,
  ) => {
    let streamStarted = false;
    if (!voiceEnabled) {
      onPlaybackStart?.();
      onConversationState("idle");
      return;
    }
    const reaction = vocalizations.find(item => item.kind !== "none");
    if (reaction?.placement === "before") {
      onConversationState("speaking");
      await playVocalization(reaction.kind, reaction.intensity, speechLanguage);
    }
    if (speechLanguage !== "auto" && speechLanguage !== "English") {
      // Kokoro is configured for English. Use an installed matching system voice
      // for other languages instead of sending unsupported text to the English pipeline.
      browserSpeak(text, delivery, speechLanguage, onPlaybackStart);
      if (reaction?.placement === "during") {
        const timer = window.setTimeout(() => {
          void playVocalization(reaction.kind, reaction.intensity, speechLanguage);
        }, 650);
        visemeTimersRef.current.push(timer);
      } else if (reaction?.placement === "after") {
        const timer = window.setTimeout(() => playClosingVocalization(reaction.kind, reaction.intensity, speechLanguage), 250);
        visemeTimersRef.current.push(timer);
      }
      return;
    }
    try {
      speechRequestRef.current?.abort();
      const controller = new AbortController();
      speechRequestRef.current = controller;
      const response = await fetch(API + "/api/speech/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, delivery, voice: "af_heart" }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        const detail = await response.text().catch(() => "");
        throw new Error("Streaming TTS unavailable (" + response.status + ") " + detail.slice(0, 100));
      }

      const context = audioContextRef.current || new AudioContext();
      audioContextRef.current = context;
      if (context.state === "suspended") await context.resume();
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      analyser.connect(context.destination);
      const samples = new Uint8Array(analyser.fftSize);
      let nextStart = context.currentTime + 0.08;
      let activeSources = 0;
      let receivedAudio = false;
      let streamDone = false;
      let finished = false;
      let frame = 0;

      const finishIfReady = () => {
        if (!streamDone || activeSources > 0 || finished) return;
        finished = true;
        cancelAnimationFrame(frame);
        onSpeechLevel(0);
        onViseme("sil");
        onConversationState("idle");
        onEmotion("neutral");
        analyser.disconnect();
        if (reaction?.placement === "after") {
          const timer = window.setTimeout(() => playClosingVocalization(reaction.kind, reaction.intensity, speechLanguage), 180);
          visemeTimersRef.current.push(timer);
        }
      };
      const measure = () => {
        if (finished) return;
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

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let pending = "";
      while (true) {
        const result = await reader.read();
        if (result.done) break;
        pending += decoder.decode(result.value, { stream: true });
        const lines = pending.split("\n");
        pending = lines.pop() || "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const packet = JSON.parse(line) as { type: string; sample_rate?: number; pcm?: string; phonemes?: string; message?: string };
          if (packet.type === "error") throw new Error(packet.message || "Streaming voice failed");
          if (packet.type !== "audio" || !packet.pcm) continue;
          const binary = atob(packet.pcm);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          const floatSamples = new Float32Array(bytes.buffer);
          const audioBuffer = context.createBuffer(1, floatSamples.length, packet.sample_rate || 24000);
          audioBuffer.copyToChannel(floatSamples, 0);
          const source = context.createBufferSource();
          source.buffer = audioBuffer;
          source.connect(analyser);
          streamSourcesRef.current.add(source);
          activeSources += 1;
          source.onended = () => {
            streamSourcesRef.current.delete(source);
            activeSources -= 1;
            finishIfReady();
          };
          const startAt = Math.max(nextStart, context.currentTime + 0.025);
          const phonemeText = (packet.phonemes || "").toLowerCase().replace(/[^a-zæɑɒɔəɛɜɪiʊuʌʃʒŋθð]/g, "");
          if (phonemeText) {
            const visemes = Array.from(phonemeText).map(char =>
              "aæɑɒʌ".includes(char) ? "aa" : "iɪeɛ".includes(char) ? "ee" :
              "oɔ".includes(char) ? "oh" : "uʊ".includes(char) ? "ou" :
              "mnbp".includes(char) ? "sil" : "ih"
            );
            const step = Math.max(28, audioBuffer.duration * 1000 / visemes.length);
            const lead = Math.max(0, (startAt - context.currentTime) * 1000);
            visemes.forEach((viseme, index) => {
              const timer = window.setTimeout(() => onViseme(viseme), lead + index * step);
              visemeTimersRef.current.push(timer);
            });
          }
          source.start(startAt);
          nextStart = startAt + audioBuffer.duration;
          if (!receivedAudio) {
            receivedAudio = true;
            streamStarted = true;
            const playbackLead = Math.max(0, (startAt - context.currentTime) * 1000);
            window.setTimeout(() => {
              if (!finished) {
                onConversationState("speaking");
                onPlaybackStart?.();
              }
            }, playbackLead);
            measure();
            if (reaction?.placement === "during") {
              const timer = window.setTimeout(() => {
                void playVocalization(reaction.kind, reaction.intensity, speechLanguage);
              }, 650);
              visemeTimersRef.current.push(timer);
            }
          }
        }
      }
      if (pending.trim()) {
        const packet = JSON.parse(pending) as { type: string };
        if (packet.type === "error") throw new Error("Streaming voice failed");
      }
      streamDone = true;
      if (!receivedAudio) throw new Error("Kokoro returned no audio frames");
      finishIfReady();
    } catch (error) {
      if ((error as Error).name === "AbortError") return;
      const reason = error instanceof Error ? error.message : "unknown audio error";
      setStatus("Voice stream error · " + reason.slice(0, 72));
      if (!streamStarted) browserSpeak(text, delivery, speechLanguage, onPlaybackStart);
      else onConversationState("idle");
    }
  };

  const send = async (raw: string) => {
    const text = raw.trim();
    if (!text || busy) return;
    const containsAvatarCommand = /\b(?:wave|nod|shake\s*head|shakehead|point|explain|celebrate|jump|dance)\b/i.test(text);
    const taskMatch = containsAvatarCommand ? null : text.match(/^(?:aura[, ]+)?(?:work on|take care of|execute task|start working on)\s+(.+)$/i);
    if (taskMatch) {
      const goal = taskMatch[1].trim();
      setMessages(current => [...current, { role: "user", content: text }]);
      setDraft("");
      setBusy(true);
      onConversationState("thinking");
      setStatus("Creating persistent agent task");
      try {
        const created = await fetch(API + "/api/agent/tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ session_id: memorySessionIdRef.current, goal }),
        });
        if (!created.ok) throw new Error("Could not save this agent task");
        const createdData = await created.json() as { task: { id: string } };
        setStatus("Planning and executing safe local steps");
        const run = await fetch(API + "/api/agent/tasks/" + encodeURIComponent(createdData.task.id) + "/run?session_id=" + encodeURIComponent(memorySessionIdRef.current), { method: "POST" });
        const runData = await run.json().catch(() => ({})) as {
          message?: string;
          detail?: string;
          task?: { status?: string; plan?: Array<{ id: number; title: string; status: string; observation?: string }> };
        };
        if (!run.ok) throw new Error(runData.detail || "Agent task could not run");
        const status = runData.task?.status || "unknown";
        const stepReport = (runData.task?.plan || []).map(step =>
          step.id + ". " + step.title + " — " + step.status + (step.observation ? " (" + step.observation + ")" : "")
        ).join("\n");
        const report = (runData.message || "Task saved.") +
          (stepReport ? "\n\nExecution log:\n" + stepReport : "") +
          "\n\nTask status: " + status + " · Task ID: " + createdData.task.id;
        setMessages(current => [...current, { role: "assistant", content: report }]);
        setStatus("Agent task " + status);
        if (status === "completed") onEmotion("happy");
        await speak(runData.message || "I've saved your task.", "conversational");
      } catch (err) {
        const message = err instanceof Error ? err.message : "Agent task failed";
        setError(message);
        setMessages(current => [...current, { role: "assistant", content: "I saved your request where possible, but couldn't complete the agent run: " + message }]);
        setStatus("Agent task needs attention");
      } finally {
        setBusy(false);
        onConversationState("idle");
      }
      return;
    }
    const rememberMatch = text.match(/^(?:please\s+)?remember(?: that)?\s+(.+)$/i);
    if (rememberMatch) {
      try {
        const response = await fetch(API + "/api/memory", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ session_id: memorySessionIdRef.current, content: rememberMatch[1] }),
        });
        if (!response.ok) throw new Error("Memory could not be saved");
        const data = await response.json() as { memory?: SavedMemory };
        if (data.memory) {
          setSavedMemories(current => current.some(item => item.id === data.memory?.id) ? current : [data.memory!, ...current].slice(0, 100));
          setMemoryCount(current => Math.max(current, savedMemories.length + (savedMemories.some(item => item.id === data.memory?.id) ? 0 : 1)));
        }
        setMessages(current => [...current, { role: "user", content: text }, { role: "assistant", content: "I'll remember that. You can ask me to forget it whenever you like." }]);
        setDraft("");
        onEmotion("happy");
        void speak("I'll remember that.", "gentle");
      } catch (err) { setError(err instanceof Error ? err.message : "Memory save failed"); }
      return;
    }
    if (/^(?:please\s+)?(?:what do you remember\??|list my memories|show my memories)$/i.test(text)) {
      try {
        const response = await fetch(API + "/api/memory?session_id=" + encodeURIComponent(memorySessionIdRef.current));
        if (!response.ok) throw new Error("Memory could not be loaded");
        const data = await response.json() as { memories: SavedMemory[] };
        const items = data.memories || [];
        setSavedMemories(items);
        setMemoryCount(items.length);
        const summary = items.length
          ? "Here is what I have saved:\n" + items.map((item, index) => (index + 1) + ". " + item.content).join("\n")
          : "I don’t have any saved memories for this browser profile yet.";
        setMessages(current => [...current, { role: "user", content: text }, { role: "assistant", content: summary }]);
        setDraft("");
      } catch (err) { setError(err instanceof Error ? err.message : "Could not load memories"); }
      return;
    }
    const forgetMatch = text.match(/^(?:please\s+)?forget\s+(.+)$/i);
    if (forgetMatch && !/^(everything|all|what you remember|my memories)$/i.test(forgetMatch[1].trim())) {
      try {
        const response = await fetch(API + "/api/memory?session_id=" + encodeURIComponent(memorySessionIdRef.current));
        if (!response.ok) throw new Error("Memory could not be loaded");
        const data = await response.json() as { memories: SavedMemory[] };
        const target = forgetMatch[1].trim().toLowerCase();
        const match = (data.memories || []).find(item => item.content.toLowerCase() === target || item.content.toLowerCase().includes(target));
        if (!match) {
          setMessages(current => [...current, { role: "user", content: text }, { role: "assistant", content: "I couldn’t find a saved memory matching that. Ask me what I remember to see the saved list." }]);
          setDraft("");
          return;
        }
        const deleted = await fetch(API + "/api/memory/" + match.id + "?session_id=" + encodeURIComponent(memorySessionIdRef.current), { method: "DELETE" });
        if (!deleted.ok) throw new Error("Memory could not be deleted");
        setSavedMemories(current => current.filter(item => item.id !== match.id));
        setMemoryCount(current => Math.max(0, current - 1));
        setMessages(current => [...current, { role: "user", content: text }, { role: "assistant", content: "I’ve forgotten that saved detail." }]);
        setDraft("");
      } catch (err) { setError(err instanceof Error ? err.message : "Could not delete memory"); }
      return;
    }
    if (/^(?:please\s+)?forget (?:everything|all|what you remember|my memories)$/i.test(text)) {
      try {
        const response = await fetch(API + "/api/memory?session_id=" + encodeURIComponent(memorySessionIdRef.current), { method: "DELETE" });
        if (!response.ok) throw new Error("Memory could not be cleared");
        setMemoryCount(0);
        setSavedMemories([]);
        setMessages(current => [...current, { role: "user", content: text }, { role: "assistant", content: "I’ve cleared the memories saved for this browser profile." }]);
        setDraft("");
        void speak("I’ve cleared the memories saved for this browser profile.", "gentle");
      } catch (err) { setError(err instanceof Error ? err.message : "Could not clear saved memories"); }
      return;
    }
    await unlockAudio();
    window.speechSynthesis?.cancel();
    audioRef.current?.pause();
    audioRef.current = null;
    streamSourcesRef.current.forEach(source => { try { source.stop(); } catch { /* already stopped */ } });
    streamSourcesRef.current.clear();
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
      const response = await fetchChatWithRetry(`${API}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: next.filter((m, i) => !(i === 0 && m.role === "assistant")).slice(-24),
          session_id: memorySessionIdRef.current,
          personality: "warm, youthful, expressive feminine companion; playful when appropriate, emotionally intelligent, never artificially cheerful",
          language,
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
      if (data.requires_confirmation) setStatus("Confirmation required · no external action taken");
      else if (data.agent_mode === "plan") setStatus("Planning multi-step task · " + data.model);
      else if (data.agent_intent === "avatar_action") setStatus("Avatar action · " + data.model);
      else setStatus("Ready · " + data.model);
      if (data.language && data.language !== "Auto") setLanguage(data.language);
      const beginPerformance = () => {
        onEmotion(data.plan?.emotion || "neutral");
        onExpression(data.plan?.expression || "neutral");
        if (data.plan?.gesture_sequence?.length) onGesture("none", data.plan.gesture_sequence);
        else if (data.plan?.gesture && data.plan.gesture !== "none") onGesture(data.plan.gesture);
      };
      const delay = Math.min(1200, Math.max(0, data.plan?.pause_ms || 0));
      if (speechTimerRef.current !== null) window.clearTimeout(speechTimerRef.current);
      speechTimerRef.current = window.setTimeout(() => {
        speechTimerRef.current = null;
        if (mountedRef.current) void speak(
          data.reply,
          data.plan?.delivery || "conversational",
          data.language || language,
          data.plan?.vocalizations || [],
          beginPerformance,
        );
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

  const toggleMic = async () => {
    void unlockAudio();
    if (listening) {
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      else recognitionRef.current?.stop?.();
      setListening(false);
      return;
    }

    // Prefer local, offline transcription. Browser recognition is a fallback.
    if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined") {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        micStreamRef.current = stream;
        const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find(type => MediaRecorder.isTypeSupported(type));
        const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
        recorderRef.current = recorder;
        recordingChunksRef.current = [];
        recorder.ondataavailable = event => {
          if (event.data.size) recordingChunksRef.current.push(event.data);
        };
        recorder.onstop = async () => {
          stream.getTracks().forEach(track => track.stop());
          micStreamRef.current = null;
          setListening(false);
          onConversationState("thinking");
          const blob = new Blob(recordingChunksRef.current, { type: recorder.mimeType || "audio/webm" });
          if (!blob.size) {
            onConversationState("idle");
            return;
          }
          try {
            const form = new FormData();
            const ext = (recorder.mimeType || "").includes("mp4") ? "m4a" : "webm";
            form.append("audio", blob, "aura-recording." + ext);
            form.append("language", "auto");
            const response = await fetch(API + "/api/transcribe", { method: "POST", body: form });
            if (!response.ok) {
              const data = await response.json().catch(() => ({}));
              throw new Error(data.detail || "Local transcription unavailable");
            }
            const data = await response.json() as { text?: string };
            if (data.text?.trim()) {
              setDraft(data.text.trim());
              onConversationState("idle");
              void send(data.text.trim());
              return;
            }
            throw new Error("I couldn't detect speech in that recording.");
          } catch (error) {
            const message = error instanceof Error ? error.message : "Local transcription failed";
            setError(message + " · trying browser recognition");
            startBrowserRecognition();
          }
        };
        recorder.start(250);
        setListening(true);
        setError("");
        onConversationState("listening");
        setStatus("Listening · local offline STT");
        return;
      } catch (error) {
        const message = error instanceof Error ? error.message : "Microphone unavailable";
        setError(message);
      }
    }
    startBrowserRecognition();
  };

  const startBrowserRecognition = () => {
    const SpeechRecognitionCtor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) {
      setListening(false);
      onConversationState("idle");
      setError("Local STT is not installed and browser speech recognition is unavailable. Install backend/requirements-stt.txt or type your message.");
      return;
    }
    const recognition = new SpeechRecognitionCtor();
    const recognitionLocales: Record<string, string> = { English: "en-IN", Telugu: "te-IN", Hindi: "hi-IN", Tamil: "ta-IN", Kannada: "kn-IN", Malayalam: "ml-IN" };
    recognition.lang = recognitionLocales[language] || "en-IN";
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
    streamSourcesRef.current.forEach(source => { try { source.stop(); } catch { /* already stopped */ } });
    streamSourcesRef.current.clear();
    visemeTimersRef.current.forEach(timer => window.clearTimeout(timer));
    visemeTimersRef.current = [];
    onViseme("sil");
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
          <label className="language-picker" title="Conversation language">
            <span>LANG</span>
            <select aria-label="Conversation language" value={language} onChange={event => setLanguage(event.target.value)}>
              <option value="auto">Auto</option><option value="English">English</option><option value="Telugu">తెలుగు</option><option value="Hindi">हिन्दी</option><option value="Tamil">தமிழ்</option><option value="Kannada">ಕನ್ನಡ</option><option value="Malayalam">മലയാളം</option>
            </select>
          </label>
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
      <div className="chat-footnote">Local AI · {language === "auto" ? "Auto language" : language} · {language === "auto" || language === "English" ? "Kokoro neural voice" : "System voice when available"} · {memoryCount} saved memories</div>
    </aside>
  );
}
