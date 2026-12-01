import * as THREE from "three";

export type ConversationState = "idle" | "listening" | "thinking" | "speaking";
export type CompanionEmotion = "neutral" | "happy" | "curious" | "concerned" | "sad" | "excited";
export type BehaviourPose = Record<string, [number, number, number]>;

/**
 * Converts semantic conversation state into restrained, continuously blended
 * body-language offsets. This controller never writes to VRM bones directly.
 */
export class BehaviourOrchestrator {
  private state: ConversationState = "idle";
  private emotion: CompanionEmotion = "neutral";
  private stateTime = 0;
  private gestureTime = 0;
  private nextGesture = 2.5;
  private gesture = 0;
  private gestureSide: 1 | -1 = 1;
  private speechLevel = 0;
  private speechEnvelope = 0;
  private nod = 0;
  private nodVelocity = 0;
  private nextNod = 2.5;

  setConversationState(state: ConversationState) {
    if (this.state === state) return;
    this.state = state;
    this.stateTime = 0;
    this.gestureTime = 0;
    this.gesture = state === "speaking" ? 0.9 : state === "listening" ? 0.35 : 0;
    this.nextGesture = state === "speaking" ? 1.2 : 2.8;
    this.nextNod = 2.0 + Math.random() * 1.5;
    if (state === "listening") {
      this.nod = 0;
      this.nodVelocity = 0;
    }
    if (state !== "speaking") this.speechLevel = 0;
  }

  setEmotion(emotion: CompanionEmotion) {
    this.emotion = emotion;
  }

  /** Normalized speech activity (0..1), to be connected to the TTS analyser. */
  setSpeechLevel(level: number) {
    this.speechLevel = THREE.MathUtils.clamp(level, 0, 1);
  }

  get conversationState() { return this.state; }
  get currentEmotion() { return this.emotion; }

  update(delta: number): BehaviourPose {
    const dt = Math.min(Math.max(delta, 0), 0.05);
    this.stateTime += dt;
    this.gestureTime += dt;
    this.speechEnvelope = THREE.MathUtils.damp(this.speechEnvelope, this.speechLevel, 10, dt);

    if (this.gestureTime >= this.nextGesture) {
      this.gestureTime = 0;
      this.nextGesture = (this.state === "speaking" ? 2.0 : 3.8) + Math.random() * (this.state === "speaking" ? 1.8 : 3.0);
      this.gestureSide = Math.random() > 0.5 ? 1 : -1;
      this.gesture = this.state === "speaking" ? 0.95 : this.state === "listening" ? 0.42 : 0.12;
    }
    this.gesture = Math.max(0, this.gesture - dt * (this.state === "speaking" ? 0.55 : 0.38));

    if (this.state === "listening" && this.stateTime >= this.nextNod) {
      this.nodVelocity += 0.48;
      this.nextNod = this.stateTime + 3.0 + Math.random() * 2.5;
    }
    this.nodVelocity += -this.nod * 12 * dt;
    this.nodVelocity *= Math.exp(-5.5 * dt);
    this.nod += this.nodVelocity * dt;

    const speech = this.speechEnvelope;
    const speaking = this.state === "speaking" ? 1 : 0;
    const listening = this.state === "listening" ? 1 : 0;
    const thinking = this.state === "thinking" ? 1 : 0;
    const side = this.gestureSide;
    const gesture = this.gesture;
    const emotionTilt =
      this.emotion === "curious" ? -0.075 :
      this.emotion === "concerned" ? 0.055 :
      this.emotion === "sad" ? 0.07 :
      this.emotion === "excited" ? -0.025 : 0;
    const speakingPulse = speaking * (0.5 + 0.5 * Math.sin(this.stateTime * 2.6));
    const listeningSettle = listening * Math.sin(this.stateTime * 0.8) * 0.008;

    return {
      head: [
        -this.nod * 0.16 + emotionTilt + thinking * 0.075 + listeningSettle,
        Math.sin(this.stateTime * (thinking ? 1.1 : 0.7)) * (thinking ? 0.025 : 0.008),
        emotionTilt * 0.65 + thinking * 0.035
      ],
      neck: [-this.nod * 0.055 + thinking * 0.018, thinking * 0.012, 0],
      chest: [
        speaking * (0.012 + speech * 0.025) + listening * 0.012 - thinking * 0.018,
        speaking * Math.sin(this.stateTime * 1.4) * 0.012,
        0
      ],
      upperChest: [speaking * (0.008 + speech * 0.018), 0, 0],
      leftShoulder: [0, 0, side > 0 ? gesture * 0.035 : 0],
      rightShoulder: [0, 0, side < 0 ? -gesture * 0.035 : 0],
      leftUpperArm: [0, 0, side > 0 ? gesture * (0.12 + speakingPulse * 0.16) : gesture * 0.025],
      rightUpperArm: [0, 0, side < 0 ? -gesture * (0.12 + speakingPulse * 0.16) : -gesture * 0.025],
      leftLowerArm: [0, 0, side > 0 ? gesture * (0.07 + speakingPulse * 0.045) : 0],
      rightLowerArm: [0, 0, side < 0 ? -gesture * (0.07 + speakingPulse * 0.045) : 0],
      leftHand: [0, 0, side > 0 ? gesture * 0.035 : 0],
      rightHand: [0, 0, side < 0 ? -gesture * 0.035 : 0],
      spine: [thinking * 0.035 - listening * 0.012, 0, 0],
      hips: [0, 0, listening * Math.sin(this.stateTime * 0.45) * 0.009]
    };
  }
}
