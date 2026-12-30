import { Keyboard, type TextInput } from "react-native";
import type { ComponentRef } from "react";

/**
 * Focus a hidden input and bring the keyboard up. On Android, closing the keyboard leaves the input focused, and React
 * Native ignores focus() on a focused input, so the keyboard would never come back: drop the focus first.
 */
export function focusInput(input: ComponentRef<typeof TextInput> | null): void {
  if (input?.isFocused() && !Keyboard.isVisible()) input.blur();
  input?.focus();
}
