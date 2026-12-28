/*
 * This file is part of the browser (WebAssembly) port of the Enemy Territory GPL source code.
 * Added in 2026; it is not part of the original release.
 *
 * This program is free software: you can redistribute it and/or modify it under the terms of the
 * GNU General Public License as published by the Free Software Foundation, either version 3 of the
 * License, or (at your option) any later version. It is distributed WITHOUT ANY WARRANTY.
 * See COPYING.txt at the top of the repository.
 */
/** Keyboard codes (KeyboardEvent.code) and mouse buttons as the engine's key numbers (src/ui/keycodes.h). */
const K = {
  TAB: 9, ENTER: 13, ESCAPE: 27, SPACE: 32, BACKSPACE: 127,
  CAPSLOCK: 129, PAUSE: 131, UPARROW: 132, DOWNARROW: 133, LEFTARROW: 134, RIGHTARROW: 135,
  ALT: 136, CTRL: 137, SHIFT: 138, INS: 139, DEL: 140, PGDN: 141, PGUP: 142, HOME: 143, END: 144, F1: 145,
  KP_HOME: 160, KP_UPARROW: 161, KP_PGUP: 162, KP_LEFTARROW: 163, KP_5: 164, KP_RIGHTARROW: 165, KP_END: 166,
  KP_DOWNARROW: 167, KP_PGDN: 168, KP_ENTER: 169, KP_INS: 170, KP_DEL: 171, KP_SLASH: 172, KP_MINUS: 173,
  KP_PLUS: 174, KP_NUMLOCK: 175, KP_STAR: 176, KP_EQUALS: 177, MOUSE1: 178, MWHEELDOWN: 183, MWHEELUP: 184,
} as const;

const NAMED: Record<string, number> = {
  Tab: K.TAB, Enter: K.ENTER, Escape: K.ESCAPE, Space: K.SPACE, Backspace: K.BACKSPACE, CapsLock: K.CAPSLOCK, Pause: K.PAUSE,
  ArrowUp: K.UPARROW, ArrowDown: K.DOWNARROW, ArrowLeft: K.LEFTARROW, ArrowRight: K.RIGHTARROW,
  AltLeft: K.ALT, AltRight: K.ALT, ControlLeft: K.CTRL, ControlRight: K.CTRL, ShiftLeft: K.SHIFT, ShiftRight: K.SHIFT,
  Insert: K.INS, Delete: K.DEL, PageDown: K.PGDN, PageUp: K.PGUP, Home: K.HOME, End: K.END,
  Numpad7: K.KP_HOME, Numpad8: K.KP_UPARROW, Numpad9: K.KP_PGUP, Numpad4: K.KP_LEFTARROW, Numpad5: K.KP_5, Numpad6: K.KP_RIGHTARROW,
  Numpad1: K.KP_END, Numpad2: K.KP_DOWNARROW, Numpad3: K.KP_PGDN, NumpadEnter: K.KP_ENTER, Numpad0: K.KP_INS, NumpadDecimal: K.KP_DEL,
  NumpadDivide: K.KP_SLASH, NumpadSubtract: K.KP_MINUS, NumpadAdd: K.KP_PLUS, NumLock: K.KP_NUMLOCK, NumpadMultiply: K.KP_STAR, NumpadEqual: K.KP_EQUALS,
  // Punctuation is named by its place on a US keyboard; the engine opens its console with the key under Escape.
  Backquote: 96, Minus: 45, Equal: 61, BracketLeft: 91, BracketRight: 93, Backslash: 92, IntlBackslash: 92, Semicolon: 59, Quote: 39, Comma: 44, Period: 46, Slash: 47,
};

/** The engine's number for a key, or undefined for one it does not know. Letters and digits go by their place, not the layout. */
export function engineKey(code: string): number | undefined {
  const letter = /^Key([A-Z])$/.exec(code)?.[1];
  if (letter) return letter.toLowerCase().charCodeAt(0);
  const digit = /^Digit(\d)$/.exec(code)?.[1];
  if (digit) return digit.charCodeAt(0);
  const f = /^F(\d{1,2})$/.exec(code)?.[1];
  if (f && Number(f) <= 15) return K.F1 + Number(f) - 1;
  return NAMED[code];
}

/** The engine's number for a mouse button: left, right, middle, then the side buttons. */
export function engineButton(button: number): number | undefined {
  const order = [0, 2, 1, 3, 4].indexOf(button);
  return order < 0 ? undefined : K.MOUSE1 + order;
}

export const WHEEL_DOWN = K.MWHEELDOWN;
export const WHEEL_UP = K.MWHEELUP;
export const ESCAPE = K.ESCAPE;
/** Text fields in the engine take Backspace as this character. */
export const BACKSPACE_CHAR = 8;
