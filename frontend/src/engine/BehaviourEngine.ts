type EyeTarget = { x: number; y: number };
type AttentionListener = (pitch: number, yaw: number) => void;

/**
 * AURA's first continuous behaviour layer.
 *
 * This controller does not move skeleton bones. It selects an attention target;
 * the avatar renderer applies that target smoothly to the eyes. Keeping this
 * separate from MotionEngine prevents competing bone writers.
 */
export type AttentionState = "user" | "environment-left" | "environment-right" | "rest";

export class BehaviourEngine {
  private enabled = true;
  private elapsed = 0;
  private nextDecision = 4.5;
  private state: AttentionState = "user";
  private readonly target: EyeTarget = { x: 0, y: 0 };
  private readonly schedule: AttentionState[] = [
    "user",
    "environment-left",
    "user",
    "environment-right",
    "rest",
    "user",
  ];
  private scheduleIndex = 0;
  private readonly onAttentionTarget: AttentionListener;

  constructor(onAttentionTarget: AttentionListener = () => {}) {
    this.onAttentionTarget = onAttentionTarget;
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled) {
      this.state = "user";
      this.target.x = 0;
      this.target.y = 0;
      this.onAttentionTarget(0, 0);
    }
  }

  get attentionState() {
    return this.state;
  }

  update(delta: number, output: EyeTarget) {
    const dt = Math.min(Math.max(delta, 0), 0.05);
    if (!this.enabled) {
      output.x = 0;
      output.y = 0;
      this.onAttentionTarget(0, 0);
      return;
    }

    this.elapsed += dt;
    if (this.elapsed >= this.nextDecision) {
      this.elapsed = 0;
      this.state = this.schedule[this.scheduleIndex];
      this.scheduleIndex = (this.scheduleIndex + 1) % this.schedule.length;

      // Human attention is not a constant stream of random eye movements.
      // Briefly inspect the surroundings, then return attention to the user.
      this.nextDecision = this.state === "user" ? 5.5
        : this.state === "rest" ? 2.2
        : 1.8;
    }

    switch (this.state) {
      case "user":
        this.target.x = 0;
        this.target.y = 0;
        break;
      case "environment-left":
        this.target.x = -0.035;
        this.target.y = 0.13;
        break;
      case "environment-right":
        this.target.x = -0.025;
        this.target.y = -0.13;
        break;
      case "rest":
        this.target.x = 0.025;
        this.target.y = 0.035;
        break;
    }

    output.x = this.target.x;
    output.y = this.target.y;
    this.onAttentionTarget(this.target.x, this.target.y);
  }
}
