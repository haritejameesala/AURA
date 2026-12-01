import * as THREE from "three";

export type ConversationState = "idle" | "listening" | "thinking" | "speaking";
export type CompanionEmotion = "neutral" | "happy" | "curious" | "concerned" | "sad" | "excited";
export type BehaviourPose = Record<string, [number, number, number]>;

/**
 * Converts semantic conversation events into restrained body-language cues.
 * It deliberately emits pose offsets, never direct bone rotations.
 */
export class BehaviourOrchestrator {
  private state: ConversationState = "idle";
  private emotion: CompanionEmotion = "neutral";
  private stateTime = 0;
  private gestureTime = 0;
  private nextGesture = 4.5;
  private gesture = 0;
  private gestureSide: 1 | -1 = 1;
  private speechLevel = 0;
  private speechEnvelope = 0;
  private nod = 0;
  private nodVelocity = 0;
  private readonly random = () => Math.random();

  setConversationState(state: ConversationState) {
    if (this.state === state) return;
    this.state = state;
    this.stateTime = 0;
    if (state === "listening") {
      this.nod = 0;
      this.nodVelocity = 0;
    }
    if (state !== "speaking") this.speechLevel = 0;
  }

  setEmotion(emotion: CompanionEmotion) {
    this.emotion = emotion;
  }

  /** Normalized speech activity (0..1), ideally from the active TTS audio analyser. */
  setSpeechLevel(level: number) {
    this.speechLevel = THREE.MathUtils.clamp(level, 0, 1);
  }

  get conversationState() { return this.state; }
  get currentEmotion() { return this.emotion; }

  update(delta: number): BehaviourPose {
    const dt = Math.min(Math.max(delta, 0), 0.05);
    this.stateTime += dt;
    this.gestureTime += dt;
    this.speechEnvelope = THREE.MathUtils.damp(this.speechEnvelope, this.speechLevel, 11, dt);

    if (this.gestureTime >= this.nextGesture) {
      this.gestureTime = 0;
      this.nextGesture = 3.8 + this.random() * 4.8;
      this.gestureSide = this.random() > 0.5 ? 1 : -1;
      this.gesture = this.state === "speaking" ? 1 : this.state === "listening" ? 0.45 : 0.18;
    }
    this.gesture = Math.max(0, this.gesture - dt * (this.state === "speaking" ? 0.7 : 0.42));

    // A small acknowledgement nod is occasional, not a continuous bob.
    if (this.state === "listening" && this.stateTime > 2.2 && this.random() < dt * 0.035) {
      this.nodVelocity += 0.7;
    }
    this.nodVelocity += -this.nod * 12 * dt;
    this.nodVelocity *= Math.exp(-5.5 * dt);
    this.nod += this.nodVelocity * dt;

    const speech = this.speechEnvelope;
    const speaking = this.state === "speaking" ? 1 : 0;
    const listening = this.state === "listening" ? 1 : 0;
    const thinking = this.state === "thinking" ? 1 : 0;
    const gesture = this.gesture;
    const side = this.gestureSide;

    const emotionTilt =
      this.emotion === "curious" ? -0.055 :
      this.emotion === "concerned" ? 0.035 :
      this.emotion === "sad" ? 0.045 : 0;

    return {
      head: [
        -this.nod * 0.10 + emotionTilt + (thinking ? 0.025 : 0),
        Math.sin(this.stateTime * 0.7) * 0.008,
        emotionTilt * 0.55
      ],
      neck: [-this.nod * 0.035, 0, 0],
      chest: [speaking * (0.008 + speech * 0.018), 0, 0],
      upperChest: [speaking * speech * 0.012, 0, 0],
      leftUpperArm: [0, 0, side > 0 ? gesture * (0.10 + speaking * 0.15) : gesture * 0.025],
      rightUpperArm: [0, 0, side < 0 ? -gesture * (0.10 + speaking * 0.15) : -gesture * 0.025],
      leftLowerArm: [0, 0, side > 0 ? gesture * 0.055 : 0],
      rightLowerArm: [0, 0, side < 0 ? -gesture * 0.055 : 0],
      leftHand: [0, 0, side > 0 ? gesture * 0.025 : 0],
      rightHand: [0, 0, side < 0 ? -gesture * 0.025 : 0],
      spine: [thinking * 0.012, 0, 0],
      hips: [0, 0, listening * Math.sin(this.stateTime * 0.45) * 0.006]
    };
  }
}
