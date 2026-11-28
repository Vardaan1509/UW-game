// Small line icons drawn on a 24 by 24 grid. They take the text colour.

import React from "react";
import type { ReactNode } from "react";

interface IconProps {
  className?: string;
}

const Icon = ({ className, children }: IconProps & { children: ReactNode }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    {children}
  </svg>
);

const CHEVRON_POINTS = {
  up: "6 15 12 9 18 15",
  down: "6 9 12 15 18 9",
  left: "15 6 9 12 15 18",
  right: "9 6 15 12 9 18",
};

export type ChevronDirection = keyof typeof CHEVRON_POINTS;

export const ChevronIcon = ({ direction, className }: IconProps & { direction: ChevronDirection }) => (
  <Icon className={className}>
    <polyline points={CHEVRON_POINTS[direction]} />
  </Icon>
);

export const CloseIcon = ({ className }: IconProps) => (
  <Icon className={className}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Icon>
);

const SPEAKER = "M4 9h4l5-4v14l-5-4H4z";

export const SoundOnIcon = ({ className }: IconProps) => (
  <Icon className={className}>
    <path d={SPEAKER} />
    <path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11" />
  </Icon>
);

export const SoundOffIcon = ({ className }: IconProps) => (
  <Icon className={className}>
    <path d={SPEAKER} />
    <path d="M17 10l4 4M21 10l-4 4" />
  </Icon>
);

export const ShieldIcon = ({ className }: IconProps) => (
  <Icon className={className}>
    <path d="M12 3l7 3v5c0 5-3 8.5-7 10-4-1.5-7-5-7-10V6z" />
  </Icon>
);

export const KeyboardIcon = ({ className }: IconProps) => (
  <Icon className={className}>
    <rect x="2" y="6" width="20" height="12" rx="2" />
    <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8" />
  </Icon>
);

export const ExpandIcon = ({ className }: IconProps) => (
  <Icon className={className}>
    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
  </Icon>
);

export const CollapseIcon = ({ className }: IconProps) => (
  <Icon className={className}>
    <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
  </Icon>
);
