import type { CSSProperties } from 'react';

/** A text wordmark; no upstream trademark or unlicensed marketing asset. */
export function SupdanceBrand({ style }: { style?: CSSProperties }) {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 9,
        whiteSpace: 'nowrap',
        color: 'inherit',
        ...style,
      }}
    >
      <span style={{ fontSize: 23, fontWeight: 750, letterSpacing: '-0.9px' }}>
        SupDance
      </span>
      <span
        style={{
          fontSize: 12,
          lineHeight: '22px',
          fontWeight: 700,
          letterSpacing: '0.8px',
          border: '1px solid currentColor',
          borderRadius: 6,
          padding: '0 5px',
        }}
      >
        GO
      </span>
    </span>
  );
}
