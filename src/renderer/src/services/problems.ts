/**
 * Turns a failed save or a validation result into one line of text for a form.
 */

import type { ValidationProblem } from '@shared/schemas'
import { AureonError, describeError } from './api'

/** Joins validation problems into one line. */
export function problemsText(problems: ValidationProblem[]): string {
  return problems.map((problem) => problem.message).join(' ')
}

/**
 * The message to show for a failed save: the zod problems the main process
 * put in `details` when there are any, otherwise the plain error message.
 */
export function saveErrorMessage(error: unknown): string {
  if (error instanceof AureonError && Array.isArray(error.details)) {
    const details = error.details as Array<{ message?: unknown }>
    const messages = details
      .map((detail) => (typeof detail.message === 'string' ? detail.message : ''))
      .filter((message) => message !== '')
    if (messages.length > 0) return messages.join(' ')
  }
  return describeError(error)
}
