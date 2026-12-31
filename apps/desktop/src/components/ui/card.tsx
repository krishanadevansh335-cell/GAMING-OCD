import type { ComponentProps } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

// Adapted from shadcn/ui Card (MIT). See THIRD_PARTY_NOTICES.md.
const cn = (...classes: Parameters<typeof clsx>) => twMerge(clsx(...classes));

export function Card({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="card" className={cn('gcc-ui-card', className)} {...props} />;
}
export function CardHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="card-header" className={cn('gcc-ui-card-header', className)} {...props} />;
}
export function CardTitle({ className, ...props }: ComponentProps<'h2'>) {
  return <h2 data-slot="card-title" className={cn('gcc-ui-card-title', className)} {...props} />;
}
export function CardDescription({ className, ...props }: ComponentProps<'p'>) {
  return <p data-slot="card-description" className={cn('gcc-ui-card-description', className)} {...props} />;
}
export function CardContent({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="card-content" className={cn('gcc-ui-card-content', className)} {...props} />;
}
export function CardFooter({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="card-footer" className={cn('gcc-ui-card-footer', className)} {...props} />;
}
