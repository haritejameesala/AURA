import * as THREE from "three";

type EyeTarget = { x: number; y: number };
type AttentionListener = (pitch: number, yaw: number) => void;
export type AttentionState = "user" | "environment-left" | "environment-right" | "rest";

/**
 * Selects socially plausible gaze targets. Eyes are driven by the renderer;
 * the motion engine remains the sole owner of body-bone animation.
 */
export class BehaviourEngine {
  private enabled = true;
  private elapsed = 0;
  private nextDecision = 3.8;
  private state: AttentionState = "user";
  private conversation: "idle" | "listening" | "thinking" | "speaking" = "idle";
  private readonly target: EyeTarget = { x: 0, y: 0 };
  private readonly schedule: AttentionState[] = [
    "user", "environment-left", "user", "environment-right", "rest", "user",
  ];
  private scheduleIndex = 0;
  private readonly onAttentionTarget: AttentionListener;

  constructor(onAttentionTarget: AttentionListener = () => {}) {
    this.onAttentionTarget = onAttentionTarget;
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled) this.setTarget("user");
  }

  setConversationState(state: "idle" | "listening" | "thinking" | "speaking") {
    if (this.conversation === state) return;
    this.conversation = state;
    // Re-enter user attention on conversational turn changes. Thinking gets
    // a short, deliberate glance away rather than continuous wandering.
    if (state === "listening" || state === "speaking") {
      this.setTarget("user");
      this.elapsed = 0;
      this.nextDecision = state === "listening" ? 7.5 : 9;
    } else if (state === "thinking") {
      this.elapsed = 0;
      this.nextDecision = 1.1;
    } else {
      this.elapsed = 0;
      this.nextDecision = 3.8;
    }
  }

  get attentionState() { return this.state; }

  private setTarget(state: AttentionState) {
    this.state = state;
    switch (state) {
      case "user": this.target.x = 0; this.target.y = 0; break;
      case "environment-left": this.target.x = -0.035; this.target.y = 0.13; break;
      case "environment-right": this.target.x = -0.025; this.target.y = -0.13; break;
      case "rest": this.target.x = 0.025; this.target.y = 0.035; break;
    }
  }

  update(delta: number, output: EyeTarget) {
    const dt = Math.min(Math.max(delta, 0), 0.05);
    if (!this.enabled) {
      output.x = 0; output.y = 0;
      this.onAttentionTarget(0, 0);
      return;
    }

    this.elapsed += dt;
    if (this.elapsed >= this.nextDecision) {
      this.elapsed = 0;
      if (this.conversation === "listening" || this.conversation === "speaking") {
        // Preserve conversational eye contact; allow only occasional short breaks.
        this.setTarget(this.state === "user" ? "environment-left" : "user");
        this.nextDecision = this.state === "user" ? 8 + Math.random() * 3 : 1.0 + Math.random() * 0.7;
      } else if (this.conversation === "thinking") {
        this.setTarget(this.state === "user" ? "environment-right" : "user");
        this.nextDecision = this.state === "user" ? 1.2 + Math.random() * 0.6 : 2.0 + Math.random();
      } else {
        this.setTarget(this.schedule[this.scheduleIndex]);
        this.scheduleIndex = (this.scheduleIndex + 1) % this.schedule.length;
        this.nextDecision = this.state === "user" ? 5.5 + Math.random() * 2
          : this.state === "rest" ? 2.2 : 1.8 + Math.random() * 0.8;
      }
    }

    output.x = THREE.MathUtils.damp(output.x, this.target.x, 8.5, dt);
    output.y = THREE.MathUtils.damp(output.y, this.target.y, 8.5, dt);
    this.onAttentionTarget(output.x, output.y);
  }
}
