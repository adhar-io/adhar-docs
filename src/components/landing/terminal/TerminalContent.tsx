
import React, { type ReactNode } from 'react';

/** A run of text and the classes that colour it. */
export type Seg = [text: string, className?: string];
export type Line = Seg[];

export interface Block {
  command: string;
  /** How many characters of the command have been typed. */
  typed: number;
  lines: Line[];
}

// Symbols are drawn one cell wide, as in a real terminal: a fallback font
// renders ⎔ or ▣ wider than a column and would push the panel borders out.
const GLYPH = /([✓●✖○◌⎔▣▸⛨⇄▥→•⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏])/;

const cellWide = (text: string): ReactNode[] =>
  text.split(GLYPH).map((part, i) =>
    i % 2 === 0 ? part : <span key={i} className="inline-block w-[1ch] text-center">{part}</span>,
  );

/** Marks a line of the ADHAR wordmark. */
export const WORDMARK = 'wordmark';

// The CLI colours the wordmark column by column, brand blue to brand purple.
const brand = (t: number) =>
  `rgb(${Math.round(0x3b + (0x8b - 0x3b) * t)} ${Math.round(0x82 + (0x5c - 0x82) * t)} 246)`;

// A terminal fills the whole cell for a full block, so the wordmark's blocks
// are painted as cells (a font's block glyph leaves seams between neighbours)
// and only its box-drawing edges are text.
const Wordmark = ({ text }: { text: string }) => {
  const chars = [...text];
  const at = (j: number) => brand(j / (chars.length - 1));
  const runs: ReactNode[] = [];
  for (let j = 0; j < chars.length; ) {
    let end = j + 1;
    if (chars[j] === '█') while (chars[end] === '█') end++;
    runs.push(
      chars[j] === '█' ? (
        <span key={j} className="shrink-0" style={{ width: `${end - j}ch`, background: `linear-gradient(90deg, ${at(j)}, ${at(end - 1)})` }} />
      ) : (
        <span key={j} className="w-[1ch] shrink-0 text-center" style={{ color: at(j) }}>{chars[j]}</span>
      ),
    );
    j = end;
  }
  return <div className="flex h-3.5 whitespace-pre font-bold leading-[14px] sm:h-4 sm:leading-4">{runs}</div>;
};

const OutputLine = ({ line }: { line: Line }) => {
  if (line[0]?.[1] === WORDMARK) return <Wordmark text={line[0][0]} />;
  return (
    // A blank line keeps its height: an empty div would collapse to nothing.
    <div className="whitespace-pre">
      {line.length === 0
        ? ' '
        : line.map(([text, className], i) => (
            <span key={i} className={className}>{cellWide(text)}</span>
          ))}
    </div>
  );
};

const Prompt = ({ children }: { children?: ReactNode }) => (
  <div className="whitespace-pre-wrap">
    <span className="text-sky-400">~/platform</span> <span className="font-bold text-emerald-400">❯</span>{' '}
    <span className="text-zinc-50">{children}</span>
  </div>
);

const Cursor = () => <span className="ml-0.5 inline-block h-4 w-2 animate-pulse bg-zinc-300 align-middle" />;

const TerminalContent = ({ blocks, idle, label }: { blocks: Block[]; idle: boolean; label: string }) => (
  <div
    role="img"
    aria-label={label}
    className="flex h-96 flex-col justify-end overflow-x-auto overflow-y-hidden scrollbar-hide p-4 text-left font-mono text-[11px] leading-[17px] text-zinc-300 sm:h-[38rem] sm:p-6 sm:text-[12.5px] sm:leading-[18px] [mask-image:linear-gradient(to_bottom,transparent,black_7%)]"
  >
    {blocks.map((b) => (
      <div key={b.command}>
        <Prompt>
          {b.command.slice(0, b.typed)}
          {b.typed < b.command.length && <Cursor />}
        </Prompt>
        {b.lines.map((line, j) => <OutputLine key={j} line={line} />)}
      </div>
    ))}
    {idle && <Prompt><Cursor /></Prompt>}
  </div>
);

export default TerminalContent;
