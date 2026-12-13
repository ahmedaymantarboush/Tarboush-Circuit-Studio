import React from 'react';

/**
 * One error line, everywhere a message from the backend is shown to a person.
 *
 * Two things it carries that a bare <div> kept losing. `dir="auto"` because the sentence can arrive in either language - a
 * server-provided `error` string is passed through unchanged - and a Latin sentence in an RTL paragraph puts its neutrals,
 * full stop included, on the wrong side. And one place to change the look, so the next container that shows a message does
 * not have to remember either.
 */
export const ErrorLine: React.FC<{ children?: React.ReactNode; style?: React.CSSProperties; testId?: string }> = ({ children, style, testId }) => (
  <div
    dir="auto"
    data-testid={testId}
    style={{ color: 'var(--syn-err)', whiteSpace: 'pre-wrap', ...style }}
  >
    {children}
  </div>
);
