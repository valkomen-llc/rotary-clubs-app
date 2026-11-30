/**
 * «Cómo trabajamos» de Club Platform (v4.1378.0) — íconos de los dibujos.
 *
 * COPIADOS de Valkomerce (`apps/dashboard/app/_components/icons.tsx`, rama
 * `claude/kind-mendel-nx4k7o`): los mismos trazos que usan las cuatro
 * animaciones originales, para que los dibujos sean idénticos. Sólo se trajeron
 * los que se usan; `CalendarIcon`, `FolderIcon` y `PanelIcon` son nuevos, con
 * el mismo trazo, para los conceptos de Club Platform.
 */
import type { CSSProperties, SVGProps } from 'react';

export type IconProps = {
  readonly size?: number | string | undefined;
  readonly className?: string | undefined;
  readonly style?: CSSProperties | undefined;
} & Omit<SVGProps<SVGSVGElement>, 'size' | 'className' | 'style'>;

function getIconBaseProps(size: number | string = 20, className?: string, style?: CSSProperties) {
  return {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    strokeWidth: 1.6,
    width: size,
    height: size,
    'aria-hidden': true,
    focusable: false,
    className,
    style: {
      flex: 'none',
      ...style,
    },
  };
}

export function GlobeIcon({ size = 15, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3c2.4 2.5 3.8 5.7 3.8 9s-1.4 6.5-3.8 9c-2.4-2.5-3.8-5.7-3.8-9s1.4-6.5 3.8-9Z" />
    </svg>
  );
}

export function CheckIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} strokeWidth={2.2} {...props}>
      <path d="m5 12.5 4.5 4.5L19 7" />
    </svg>
  );
}

export function CreditCardIcon({ size = 22, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <path d="M2 10h20" />
      <path d="M6 15h4" />
      <path d="M14 15h4" />
    </svg>
  );
}

export function DocumentIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <path d="M7 3h7l4 4v14H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />
      <path d="M14 3v4h4M9.5 12h5M9.5 16h5" />
    </svg>
  );
}

export function CheckSquareIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="m8.5 12.2 2.4 2.4 4.6-5" />
    </svg>
  );
}

export function WindowIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
      <path d="M3.5 9.5h17M7 14h5" />
    </svg>
  );
}

export function MailIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <rect x="3.5" y="5.5" width="17" height="13" rx="2.5" />
      <path d="m4.5 7.5 7.5 5.5 7.5-5.5" />
    </svg>
  );
}

export function MegaphoneIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <path d="M4 10v4a1 1 0 0 0 1 1h2.5l8 4V5l-8 4H5a1 1 0 0 0-1 1Z" />
      <path d="M18.5 9.5a3.5 3.5 0 0 1 0 5M8 15l1 4.5" />
    </svg>
  );
}

export function ChartBarsIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <path d="M5 20v-5M10 20v-9M15 20v-7M20 20V5" />
    </svg>
  );
}

export function ListIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" />
    </svg>
  );
}

export function TargetIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function ServerIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <rect x="3.5" y="4" width="17" height="7" rx="1.5" />
      <rect x="3.5" y="13" width="17" height="7" rx="1.5" />
      <path d="M7 7.5h.01M7 16.5h.01M11 7.5h6M11 16.5h6" />
    </svg>
  );
}

export function LockIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
      <path d="M12 14.5v2" />
    </svg>
  );
}

export function CloudUploadIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <path d="M7.5 18.5a4 4 0 0 1-.6-7.95 5.5 5.5 0 0 1 10.6 1.5 3.3 3.3 0 0 1-.5 6.45" />
      <path d="M12 20v-7M9.5 15.5 12 13l2.5 2.5" />
    </svg>
  );
}

export function ArchiveIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <rect x="3" y="4" width="18" height="4.5" rx="1" />
      <path d="M5 8.5V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8.5" />
      <path d="M10 12.5h4" />
    </svg>
  );
}

export function MergeIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <path d="M4 5h4l5 7h7M4 12h16M4 19h4l5-7" />
      <circle cx="20" cy="12" r="1.5" />
    </svg>
  );
}

export function GaugeIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <path d="M4 17a8 8 0 1 1 16 0" />
      <path d="m12 17 4-5" />
      <circle cx="12" cy="17" r="1.2" />
    </svg>
  );
}

export function ActivityIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <path d="M3 12h4l2.5-6 5 12 2.5-6h4" />
    </svg>
  );
}

export function UsersIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 19a6 6 0 0 1 12 0" />
      <path d="M16 5.2a3.2 3.2 0 0 1 0 6M18 14a6 6 0 0 1 3 5" />
    </svg>
  );
}

export function TrendIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <path d="M3 17l5-5 4 3 5-7 4 4" />
      <circle cx="17" cy="8" r="1.6" />
    </svg>
  );
}

export function BranchIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <path d="M3 12h6l4-6h5M9 12l4 6h5" />
      <circle cx="20" cy="6" r="1.6" />
      <circle cx="20" cy="18" r="1.6" />
    </svg>
  );
}

export function ArrowUpRightIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <path d="M7 17 17 7" />
      <path d="M8 7h9v9" />
    </svg>
  );
}

/* Club Platform (v4.1378): tres íconos más, con el mismo trazo de 24 px y 1,6 de grosor. */
export function CalendarIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M3.5 10h17" />
      <path d="M8 3v4M16 3v4" />
    </svg>
  );
}

export function FolderIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h4l2 2.2h7a2 2 0 0 1 2 2v8.3a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z" />
    </svg>
  );
}

export function PanelIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M9 4v16" />
      <path d="M12.5 9h5M12.5 12.5h3.5" />
    </svg>
  );
}

/* v4.1383: el destello de la IA (copiado de Valkomerce, `SparkleIcon`) y un corazón para los donantes. */
export function SparkleIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6.3 6.3l2.4 2.4M15.3 15.3l2.4 2.4M6.3 17.7l2.4-2.4M15.3 8.7l2.4-2.4" />
    </svg>
  );
}

export function HeartIcon({ size = 16, className, style, ...props }: IconProps) {
  return (
    <svg {...getIconBaseProps(size, className, style)} {...props}>
      <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z" />
    </svg>
  );
}
