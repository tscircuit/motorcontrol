// Which keyboard keys drive a motor. Every motor has its own pair, so several
// motors can be moved at once without first selecting one.

export interface KeyScheme {
  /** KeyboardEvent.code of the key for each direction. */
  back: string;
  forward: string;
  /** Shift has to be held (true) or has to be up (false). */
  shift: boolean;
  /** What the two keys are called on this keyboard. Custom schemes only. */
  names?: [string, string];
}

const arrowNames: Record<string, string> = { ArrowLeft: "Left", ArrowRight: "Right", ArrowUp: "Up", ArrowDown: "Down" };
const arrowCaps: Record<string, string> = { ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓" };

/** The built-in schemes, in the order new motors receive them. */
export const presetKeys: { label: string; scheme: KeyScheme }[] = [
  { label: "Left/Right Arrow", scheme: { back: "ArrowLeft", forward: "ArrowRight", shift: false } },
  { label: "Up/Down Arrow", scheme: { back: "ArrowDown", forward: "ArrowUp", shift: false } },
  { label: "Shift Left/Right Arrow", scheme: { back: "ArrowLeft", forward: "ArrowRight", shift: true } },
  { label: "Shift Up/Down Arrow", scheme: { back: "ArrowDown", forward: "ArrowUp", shift: true } },
  { label: "W S Keys", scheme: { back: "KeyS", forward: "KeyW", shift: false } },
  { label: "A D Keys", scheme: { back: "KeyA", forward: "KeyD", shift: false } },
];

export const keysId = (scheme: KeyScheme): string => `${scheme.shift ? "shift+" : ""}${scheme.back}/${scheme.forward}`;

const presetFor = (scheme: KeyScheme) => presetKeys.find((preset) => keysId(preset.scheme) === keysId(scheme));
export const isPresetKeys = (scheme: KeyScheme): boolean => !!presetFor(scheme);

const fallbackName = (code: string) => arrowNames[code] ?? code.replace(/^(Key|Digit)/, "");

/** "Left/Right Arrow" for a built-in scheme, "Q R Keys" for a custom one. */
export function keysLabel(scheme: KeyScheme): string {
  const preset = presetFor(scheme);
  if (preset) return preset.label;
  const [back, forward] = scheme.names ?? [fallbackName(scheme.back), fallbackName(scheme.forward)];
  return `${scheme.shift ? "Shift " : ""}${back} ${forward} Keys`;
}

/** Short labels for the two on-screen arrows: [backward, forward]. */
export function keyCaps(scheme: KeyScheme): [string, string] {
  const cap = (code: string, name?: string) => (scheme.shift ? "⇧ " : "") + (arrowCaps[code] ?? name ?? fallbackName(code));
  return [cap(scheme.back, scheme.names?.[0]), cap(scheme.forward, scheme.names?.[1])];
}

/** Which way a key press moves a motor with this scheme. 0 = not its key. */
export function keyDirection(scheme: KeyScheme, event: { code: string; shiftKey: boolean }): 1 | -1 | 0 {
  if (event.shiftKey !== scheme.shift) return 0;
  return event.code === scheme.forward ? 1 : event.code === scheme.back ? -1 : 0;
}

/** Keys that already mean something on the page, and modifiers. */
const unusable = /^(Escape|Space|Tab|Enter|NumpadEnter|CapsLock|ContextMenu|NumLock|ScrollLock|Shift|Control|Alt|Meta|OS)/;

/** The name to show for a pressed key, or null when it can't drive a motor. */
export function keyName(code: string, key: string): string | null {
  if (!code || unusable.test(code)) return null;
  if (arrowNames[code]) return arrowNames[code]!;
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (key.length === 1 && key.trim()) return key.toUpperCase();
  return key.length > 1 && !["Dead", "Unidentified", "Process"].includes(key) ? key : fallbackName(code);
}

/** Drops anything that isn't a usable scheme (old or hand-edited storage). */
export function validKeys(value: unknown): KeyScheme | null {
  const v = value as Partial<KeyScheme> | null;
  if (!v || typeof v !== "object" || typeof v.back !== "string" || typeof v.forward !== "string") return null;
  if (!v.back || !v.forward || v.back === v.forward || unusable.test(v.back) || unusable.test(v.forward)) return null;
  const scheme: KeyScheme = { back: v.back, forward: v.forward, shift: v.shift === true };
  if (presetFor(scheme)) return presetFor(scheme)!.scheme;
  const names = v.names;
  if (Array.isArray(names) && names.length === 2 && names.every((name) => typeof name === "string" && name && name.length <= 12))
    scheme.names = [names[0]!, names[1]!];
  return scheme;
}

/** The scheme a newly added motor gets: the first built-in one no other
 *  motor in the list uses, then the saved custom ones. null = none left. */
export function nextKeys(used: Iterable<KeyScheme>, saved: KeyScheme[] = []): KeyScheme | null {
  const taken = new Set([...used].map(keysId));
  return [...presetKeys.map((preset) => preset.scheme), ...saved].find((scheme) => !taken.has(keysId(scheme))) ?? null;
}

/** Custom schemes are remembered newest first; only the last few are kept. */
export function rememberKeys(saved: KeyScheme[], scheme: KeyScheme, limit = 3): KeyScheme[] {
  if (isPresetKeys(scheme)) return saved;
  return [scheme, ...saved.filter((other) => keysId(other) !== keysId(scheme))].slice(0, limit);
}
