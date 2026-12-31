import type { ComponentProps } from 'react';
import { clsx } from 'clsx';

type ButtonProps = ComponentProps<'button'> & { variant?: 'primary' | 'outline' | 'ghost'; size?: 'sm' | 'default' | 'icon' };

export function Button({ variant = 'outline', size = 'default', className, type = 'button', ...props }: ButtonProps) {
  return <button type={type} data-slot="button" className={clsx('gcc-ui-button', `is-${variant}`, `size-${size}`, className)} {...props} />;
}
