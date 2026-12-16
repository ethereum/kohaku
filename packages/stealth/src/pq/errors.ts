export type StealthErrorCode =
  | 'invalid-length'
  | 'invalid-scalar'
  | 'invalid-point'
  | 'invalid-key'
  | 'invalid-meta-address'
  | 'invalid-encapsulation-key'
  | 'key-mismatch'
  | 'no-valid-offset'
  | 'invalid-hex'
  | 'invalid-abi';

/** Every failure this package throws on purpose. `code` is stable, `message` is for humans. */
export class StealthError extends Error {
  readonly code: StealthErrorCode;

  constructor(code: StealthErrorCode, message: string) {
    super(message);
    this.name = 'StealthError';
    this.code = code;
  }
}
