import type { ComponentType } from 'react'
import type { IconProps as PhosphorIconProps } from '@phosphor-icons/react'
import {
  ArrowLeft,
  Barbell,
  CalendarDots,
  CaretRight,
  ChartBar,
  Check,
  Clock,
  Drop,
  Eye,
  EyeSlash,
  Heart,
  House,
  Leaf,
  Lightning,
  Moon,
  Person,
  PersonArmsSpread,
  PersonSimpleWalk,
  Play,
  Plus,
  Shield,
  ShieldCheck,
  Sparkle,
  Sun,
  User,
  Warning,
  WaveSine,
  X,
} from '@phosphor-icons/react'

export type IconProps = PhosphorIconProps

/**
 * Cadence's icon vocabulary, backed by Phosphor.
 *
 * Keeping the named exports stable means screens describe intent ("HomeIcon")
 * rather than importing a specific icon library everywhere. Swapping the set
 * later is a change to this file alone.
 */
function makeIcon(Component: ComponentType<PhosphorIconProps>) {
  return function CadenceIcon({ weight = 'regular', ...props }: PhosphorIconProps) {
    return <Component weight={weight} aria-hidden="true" focusable="false" {...props} />
  }
}

export const HomeIcon = makeIcon(House)
export const CalendarIcon = makeIcon(CalendarDots)
export const ChartIcon = makeIcon(ChartBar)
export const PersonIcon = makeIcon(User)
export const CloseIcon = makeIcon(X)
export const CheckIcon = makeIcon(Check)
export const PlusIcon = makeIcon(Plus)
export const ChevronRightIcon = makeIcon(CaretRight)
export const ArrowLeftIcon = makeIcon(ArrowLeft)
export const ClockIcon = makeIcon(Clock)
export const SunIcon = makeIcon(Sun)
export const MoonIcon = makeIcon(Moon)
export const AlertTriangleIcon = makeIcon(Warning)
export const ShieldCheckIcon = makeIcon(ShieldCheck)
export const DropletIcon = makeIcon(Drop)
export const SpineIcon = makeIcon(PersonArmsSpread)
export const BandIcon = makeIcon(WaveSine)
export const DumbbellIcon = makeIcon(Barbell)
export const WalkIcon = makeIcon(PersonSimpleWalk)
export const BodyIcon = makeIcon(Person)
export const PlayIcon = makeIcon(Play)
export const BoltIcon = makeIcon(Lightning)
export const SparkleIcon = makeIcon(Sparkle)
export const HeartIcon = makeIcon(Heart)
export const ShieldIcon = makeIcon(Shield)
export const LeafIcon = makeIcon(Leaf)
export const EyeIcon = makeIcon(Eye)
export const EyeSlashIcon = makeIcon(EyeSlash)
