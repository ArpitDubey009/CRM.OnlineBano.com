import type { ButtonHTMLAttributes, ReactNode } from 'react';

/* Gooey "blob" button — SVG #goo filter + 4 rising blobs.
   Adapted to the neon palette: outline at rest, liquid neon fill on hover.
   The <filter id="goo"> lives once in index.html. */
interface BlobButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  fullWidth?: boolean;
  tone?: 'neon' | 'lime' | 'danger';
}

export default function BlobButton({
  children, size = 'md', fullWidth, tone = 'neon', className = '', disabled, type = 'button', ...rest
}: BlobButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled}
      className={`blob-btn blob-${size} blob-${tone} ${fullWidth ? 'blob-full' : ''} ${className}`}
      {...rest}
    >
      <span className="blob-btn__label">{children}</span>
      <span className="blob-btn__inner" aria-hidden="true">
        <span className="blob-btn__blobs">
          <span className="blob-btn__blob" />
          <span className="blob-btn__blob" />
          <span className="blob-btn__blob" />
          <span className="blob-btn__blob" />
        </span>
      </span>
    </button>
  );
}
