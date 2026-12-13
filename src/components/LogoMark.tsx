import React from "react";
import { LOGO_VARIANTS } from "../lib/themes";
import type { LogoVariantId } from "../types/vault";

interface LogoMarkProps {
  variant?: LogoVariantId;
  size?: number;
  showWordmark?: boolean;
  className?: string;
}

/**
 * CryptexNotes Emblem — 6 selectable in-app variants faithful to the original
 * hexagonal document-with-padlock brand identity.
 */
export const LogoMark: React.FC<LogoMarkProps> = ({
  variant = "obsidian-emerald",
  size = 40,
  showWordmark = false,
  className = "",
}) => {
  const meta = LOGO_VARIANTS.find((v) => v.id === variant) ?? LOGO_VARIANTS[0];

  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <div
        className="relative flex items-center justify-center rounded-xl shrink-0 overflow-hidden"
        style={{
          width: size,
          height: size,
          backgroundColor: meta.bg,
          boxShadow: `0 0 ${Math.round(size * 0.42)}px ${meta.hexGlow}`,
          border: `1px solid ${meta.hexStroke}44`,
        }}
      >
        <svg
          width={size * 0.88}
          height={size * 0.88}
          viewBox="0 0 100 100"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-label={`CryptexNotes logo ${meta.name}`}
        >
          {/* Matrix side pulse lines */}
          <line x1="15" y1="36" x2="15" y2="44" stroke={meta.hexStroke} strokeWidth="2.2" strokeLinecap="round" opacity="0.85" />
          <line x1="15" y1="49" x2="15" y2="57" stroke={meta.hexStroke} strokeWidth="2.2" strokeLinecap="round" opacity="0.55" />
          <line x1="85" y1="43" x2="85" y2="51" stroke={meta.hexStroke} strokeWidth="2.2" strokeLinecap="round" opacity="0.85" />
          <line x1="85" y1="56" x2="85" y2="64" stroke={meta.hexStroke} strokeWidth="2.2" strokeLinecap="round" opacity="0.55" />

          {/* Outer glowing hexagonal shield */}
          <polygon
            points="50,6 88,28 88,72 50,94 12,72 12,28"
            stroke={meta.hexStroke}
            strokeWidth="3.2"
            fill="none"
          />

          {/* Beveled Document with folded top-right corner */}
          <path
            d="M31 24 H58 L70 36 V75 Q70 78 67 78 H34 Q31 78 31 75 Z"
            stroke={meta.docStroke}
            strokeWidth="3"
            fill={`${meta.bg}CC`}
            strokeLinejoin="round"
          />
          <path
            d="M58 24 V36 H70"
            stroke={meta.hexStroke}
            strokeWidth="2.6"
            strokeLinejoin="round"
          />

          {/* Encrypted text lines */}
          <line x1="39" y1="35" x2="52" y2="35" stroke={meta.docStroke} strokeWidth="2.4" strokeLinecap="round" opacity="0.7" />
          <line x1="39" y1="42" x2="62" y2="42" stroke={meta.hexStroke} strokeWidth="2.4" strokeLinecap="round" opacity="0.8" />

          {/* Padlock Shackle */}
          <path
            d="M42.5 55 V49.5 C42.5 45.2 45.8 42 50 42 C54.2 42 57.5 45.2 57.5 49.5 V55"
            stroke={meta.docStroke}
            strokeWidth="3.4"
            strokeLinecap="round"
            fill="none"
          />
          {/* Padlock Body */}
          <rect
            x="37.5"
            y="54"
            width="25"
            height="18.5"
            rx="4"
            fill={meta.lockFill}
            stroke={meta.docStroke}
            strokeWidth="2.4"
          />
          {/* Glowing Keyhole */}
          <circle cx="50" cy="61.2" r="2.6" fill={meta.keyhole} />
          <path d="M48.6 63 L47.9 68.5 H52.1 L51.4 63 Z" fill={meta.keyhole} />
        </svg>
      </div>

      {showWordmark && (
        <div className="leading-tight">
          <div className="font-bold tracking-[0.14em] text-sm">
            <span style={{ color: "var(--text-primary)" }}>CRYPTEX</span>
            <span style={{ color: meta.hexStroke }}>NOTES</span>
          </div>
          <div className="text-[9px] tracking-[0.26em] uppercase" style={{ color: "var(--text-muted)" }}>
            ENCRYPTED NOTES
          </div>
        </div>
      )}
    </div>
  );
};
