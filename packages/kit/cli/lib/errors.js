/**
 * A step's failure. A step throws it rather than exiting, so it can be composed and retried; the
 * command boundary (cli/index.js) prints the message and ends with `exitCode` (feature 007 T188).
 */
export class StepError extends Error {
  constructor(message, { exitCode = 1, cause } = {}) {
    super(message, cause === undefined ? undefined : { cause })
    this.name = 'StepError'
    this.exitCode = exitCode
  }
}
