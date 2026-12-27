const state = globalThis as typeof globalThis & { __tradegradeOnline?: boolean };

export function internetOn() {
  return state.__tradegradeOnline !== false;
}

export function setInternet(on: boolean) {
  state.__tradegradeOnline = on;
}
