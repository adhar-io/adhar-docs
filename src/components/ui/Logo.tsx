import React from 'react';
import { Link } from "@tanstack/react-router";
import adharSymbol from '@/assets/branding/symbol-color.svg';

interface LogoProps {
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
  className?: string;
  linkTo?: string | null;
  variant?: 'default' | 'console' | 'sidebar';
}

const sizeMap = {
  sm: { symbol: 'h-7 w-7', wordmark: 'text-lg', tagline: 'text-[9px]' },
  md: { symbol: 'h-9 w-9', wordmark: 'text-xl', tagline: 'text-[10px]' },
  lg: { symbol: 'h-10 w-10', wordmark: 'text-3xl', tagline: 'text-xs' },
};

const Logo = ({ size = 'md', showTagline = true, className = '', linkTo = '/', variant = 'default' }: LogoProps) => {
  const s = sizeMap[size];

  const content = (
    <div className={`flex items-center gap-2.5 group ${className}`}>
      <div className="relative shrink-0">
        {/* A crisp mark with a light lift on hover: no glow, no rotation. */}
        <img
          src={adharSymbol}
          alt="ADHAR"
          className={`relative ${s.symbol} object-contain transition-transform duration-200 ease-out motion-safe:group-hover:scale-[1.04]`}
        />
      </div>
      <div className={`flex flex-col leading-none ${showTagline ? 'items-stretch' : 'items-start'}`}>
        {showTagline ? (
          <span className={`${s.wordmark} font-bold bg-gradient-to-r from-primary via-accent to-primary bg-clip-text text-transparent transition-opacity duration-200 group-hover:opacity-90 flex justify-between w-full`}>
            {'ADHAR'.split('').map((c, i) => (
              <span key={i}>{c}</span>
            ))}
          </span>
        ) : (
          <span className={`${s.wordmark} font-bold bg-gradient-to-r from-primary via-accent to-primary bg-clip-text text-transparent transition-opacity duration-200 group-hover:opacity-90 tracking-[0.12em]`}>
            ADHAR
          </span>
        )}
        {showTagline && (
          <span className={`${s.tagline} font-medium uppercase tracking-[0.18em] text-muted-foreground mt-1.5 whitespace-nowrap`}>
            Open Cloud-Native Foundation
          </span>
        )}
      </div>
    </div>
  );

  if (linkTo) {
    return (
      <Link
        to={linkTo}
        aria-label="ADHAR home"
        className="no-min-tap inline-flex items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        {content}
      </Link>
    );
  }
  return content;
};

export default Logo;
