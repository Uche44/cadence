import logo from '../assets/cadence-logo.png'
import { cn } from '../lib/cn'

interface LogoProps {
  size?: number
  className?: string
}

/** The Cadence brand mark. Decorative wherever the wordmark sits beside it. */
export function Logo({ size = 40, className }: LogoProps) {
  return (
    <img
      src={logo}
      alt=""
      width={size}
      height={size}
      decoding="async"
      aria-hidden="true"
      className={cn('shrink-0 rounded-xl object-cover shadow-card', className)}
    />
  )
}
