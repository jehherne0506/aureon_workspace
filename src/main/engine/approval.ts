/**
 * The Command approval gate (ADR 0008).
 *
 * A Command whose `autoRun` is false is never started on sight. The Launch
 * engine announces it (launch:progress, state 'awaiting', with the exact
 * script), waits on a promise from this broker, and the renderer answers
 * with launch:respond. One answer per (launchId, stepIndex); a second answer
 * for the same step finds nothing pending.
 */

export type ApprovalDecision = 'allow' | 'always' | 'deny'

export class ApprovalBroker {
  private readonly pending = new Map<string, (decision: ApprovalDecision) => void>()

  private static key(launchId: string, stepIndex: number): string {
    return `${launchId}:${stepIndex}`
  }

  /** Creates the pending question for one unapproved Command. */
  request(launchId: string, stepIndex: number): Promise<ApprovalDecision> {
    return new Promise<ApprovalDecision>((resolve) => {
      this.pending.set(ApprovalBroker.key(launchId, stepIndex), resolve)
    })
  }

  /** Answers a pending question; false when nothing is waiting for it. */
  respond(launchId: string, stepIndex: number, decision: ApprovalDecision): boolean {
    const key = ApprovalBroker.key(launchId, stepIndex)
    const resolve = this.pending.get(key)
    if (resolve === undefined) return false
    this.pending.delete(key)
    resolve(decision)
    return true
  }

  /** How many Commands are waiting for an answer right now. */
  size(): number {
    return this.pending.size
  }

  /**
   * Answers every pending question of one Launch with "deny" (the Launch was
   * cancelled) and leaves other Launches alone. Returns how many it answered.
   */
  deny(launchId: string): number {
    let answered = 0
    for (const [key, resolve] of [...this.pending.entries()]) {
      if (!key.startsWith(`${launchId}:`)) continue
      this.pending.delete(key)
      resolve('deny')
      answered += 1
    }
    return answered
  }

  /** Answers every pending question with "deny". */
  denyAll(): void {
    const waiting = [...this.pending.entries()]
    this.pending.clear()
    for (const [, resolve] of waiting) resolve('deny')
  }
}
