// One Idempotency-Key per user intent (COM-UX-4): created when a dialog opens, reused for every retry of
// that submit, replaced only when the user changes the input or starts again.
export type IdempotencyKey = string & { readonly __brand: 'IdempotencyKey' }

export const newIdempotencyKey = (): IdempotencyKey => crypto.randomUUID() as IdempotencyKey

/** A key that stays the same while `fingerprint` stays the same. Pure and testable. */
export function intentKeys(make: () => IdempotencyKey = newIdempotencyKey) {
  let key: IdempotencyKey | undefined
  let last: string | undefined
  return {
    /** The key for this input: the previous one when the input is unchanged. */
    for(fingerprint: string): IdempotencyKey {
      if (key === undefined || fingerprint !== last) {
        key = make()
        last = fingerprint
      }
      return key
    },
    /** The user starts again. */
    reset() {
      key = undefined
      last = undefined
    },
  }
}
