export class DomainRuleViolation extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly targets: string[] = []
  ) {
    super(message)
    this.name = 'DomainRuleViolation'
  }
}

export class RevisionConflict extends DomainRuleViolation {
  constructor(readonly expected: number, readonly current: number) {
    super('revision_conflict', `Expected revision ${expected}, current revision is ${current}`)
    this.name = 'RevisionConflict'
  }
}
