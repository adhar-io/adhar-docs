
import React from 'react';
import { Link } from "@tanstack/react-router";
import { BookOpen, BookMarked, ArrowRight } from 'lucide-react';
import { btnPrimary, btnSecondary, delay, rise, textLink } from './styles';

interface HeroCTAProps {
  isVisible: boolean;
}

const HeroCTA = ({ isVisible }: HeroCTAProps) => {
  return (
    <div style={delay(240)} className={`${rise(isVisible)} mt-10`}>
      <div className="flex flex-col sm:flex-row gap-3 justify-center items-center px-4 sm:px-0">
        <Link
          to="/docs/$" params={{ _splat: "getting-started/quick-start" }}
          className={`${btnPrimary} hero-cta w-full sm:w-auto`}
        >
          <span>Get started free</span>
          <ArrowRight className="w-4 h-4 transition-transform duration-300 group-hover:translate-x-0.5" aria-hidden />
        </Link>

        <Link
          to="/docs"
          className={`${btnSecondary} w-full sm:w-auto`}
        >
          <BookOpen className="w-4 h-4 text-muted-foreground group-hover:text-foreground transition-colors" aria-hidden />
          <span>Read the docs</span>
        </Link>
      </div>

      {/* Scrolls to the ebook section further down the landing page */}
      <a href="/#ebook" className={`${textLink} mt-5`}>
        <BookMarked className="w-4 h-4" aria-hidden />
        <span>Free ebook: Practical Platform Engineering with ADHAR</span>
        <ArrowRight className="w-3.5 h-3.5 transition-transform duration-300 group-hover:translate-x-0.5" aria-hidden />
      </a>
    </div>
  );
};

export default HeroCTA;
