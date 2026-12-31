import React from 'react';

export interface ShimmerButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  shimmerDuration?: number;
  children: React.ReactNode;
}

/**
 * Magic UI–inspired primary gaming button with subtle diagonal specular sweep.
 */
export const ShimmerButton: React.FC<ShimmerButtonProps> = ({
  shimmerDuration = 4.2,
  className = '',
  style,
  children,
  ...rest
}) => (
  <button
    className={`gcc-shimmer-btn ${className}`}
    style={
      {
        '--shimmer-duration': `${shimmerDuration}s`,
        ...style,
      } as React.CSSProperties
    }
    {...rest}
  >
    {children}
  </button>
);
