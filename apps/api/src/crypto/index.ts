/**
 * T-104 · crypto API (TDD §9): field cipher, blind index and key rotation.
 */
export {
  encryptField,
  decryptField,
  rotateField,
  rotateBatch,
  FieldCryptoError,
  type FieldCryptoErrorCode,
  type FieldRef,
  type RotatableRow,
} from './field-cipher';
export { blindIndex, normalizeEmail } from './blind-index';
