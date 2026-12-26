import type { InputHTMLAttributes, TextareaHTMLAttributes } from "react";

const frame =
  "sunken min-h-9 rounded-md border-0 bg-bg px-3 py-1.5 text-fg placeholder:text-faint focus:outline-none";

/**
 * A field's frame, ground and focus. Width and text size belong to the caller — see
 * docs/interface.md.
 */
export function TextField({
  className = "",
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`${frame} ${className}`} {...props} />;
}

/** The same, for words of more than a line. */
export function TextArea({
  className = "",
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`block ${frame} ${className}`} {...props} />;
}
