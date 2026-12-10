/** An expected business-rule failure. The message is safe to show to the user. */
export class DomainError extends Error {
  constructor(message: string, readonly code = "invalid") {
    super(message);
    this.name = "DomainError";
  }
}
