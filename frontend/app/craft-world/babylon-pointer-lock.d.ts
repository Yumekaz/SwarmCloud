// Babylon 6 ships the older void-only Canvas overload. Restore the modern DOM signature.
interface HTMLCanvasElement {
  requestPointerLock(options?: PointerLockOptions): Promise<void>;
}
