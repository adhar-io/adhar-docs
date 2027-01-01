
import React from 'react';
import { Terminal } from 'lucide-react';

interface Props {
  commands: string[];
  /** Index of the command being replayed. */
  active: number;
  onSelect: (index: number) => void;
}

const TerminalHeader = ({ commands, active, onSelect }: Props) => (
  <div className="flex items-center gap-4 border-b border-white/5 bg-white/3 px-4 py-2.5 sm:px-5">
    <div className="flex shrink-0 gap-2" aria-hidden>
      <span className="h-3 w-3 rounded-full bg-[#ff5f57]" />
      <span className="h-3 w-3 rounded-full bg-[#febc2e]" />
      <span className="h-3 w-3 rounded-full bg-[#28c840]" />
    </div>
    <div className="flex shrink-0 items-center gap-2">
      <Terminal className="h-4 w-4 text-gray-400" />
      <span className="text-sm font-medium text-gray-400">ADHAR CLI</span>
    </div>
    <div className="hidden min-w-0 flex-1 justify-end gap-1 sm:flex overflow-x-auto scrollbar-hide font-mono text-[11px] sm:text-xs">
      {commands.map((command, i) => (
        <button
          key={command}
          type="button"
          onClick={() => onSelect(i)}
          aria-label={`Replay ${command}`}
          aria-pressed={i === active}
          className={`shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40 ${
            i === active ? 'bg-white/10 text-zinc-100' : 'text-zinc-500 hover:bg-white/5 hover:text-zinc-300'
          }`}
        >
          {/* Just the subcommand: "adhar up -f gcp-config.yaml" → "adhar up". */}
          {command.split(' -')[0]}
        </button>
      ))}
    </div>
  </div>
);

export default TerminalHeader;
