import type { ComponentProps } from 'react';
import { clsx } from 'clsx';

export function Badge({ variant = 'secondary', className, ...props }: ComponentProps<'span'> & { variant?: 'secondary' | 'live' | 'outline' }) {
  return <span data-slot="badge" className={clsx('gcc-ui-badge', `is-${variant}`, className)} {...props} />;
}
