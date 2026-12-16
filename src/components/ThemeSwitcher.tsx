import { useEffect, useRef, useState } from 'react';
import { Check, Palette } from 'lucide-react';
import { WORKSPACE_THEMES, type ThemeId } from '../types/theme';

interface ThemeSwitcherProps {
  themeId: ThemeId;
  onChangeTheme: (id: ThemeId) => void;
}

export function ThemeSwitcher({ themeId, onChangeTheme }: ThemeSwitcherProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const currentTheme =
    WORKSPACE_THEMES.find((t) => t.id === themeId) || WORKSPACE_THEMES[0];

  useEffect(() => {
    if (!open) return;
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
        aria-expanded={open}
        aria-label="Switch workspace theme"
      >
        <Palette className="w-3.5 h-3.5 text-teal-700 shrink-0" />
        <span className="hidden sm:inline">{currentTheme.name}</span>
        <span className="inline-flex items-center gap-0.5 shrink-0">
          <span
            className="w-2.5 h-2.5 rounded-xs border border-black/15"
            style={{ backgroundColor: currentTheme.swatches[1] }}
          />
          <span
            className="w-2.5 h-2.5 rounded-xs border border-black/15"
            style={{ backgroundColor: currentTheme.swatches[2] }}
          />
        </span>
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-72 bg-white border border-slate-200 rounded-xl shadow-lg p-2 z-50">
          <div className="px-2.5 py-1.5 border-b border-slate-100 mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Select Theme (5)
            </span>
            <span className="text-[11px] text-slate-400">Saved automatically</span>
          </div>
          <div className="space-y-1">
            {WORKSPACE_THEMES.map((theme) => {
              const active = theme.id === themeId;
              return (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => {
                    onChangeTheme(theme.id);
                    setOpen(false);
                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-lg flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                    active ? 'bg-teal-50 text-teal-900' : 'hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex items-center gap-0.5 shrink-0 p-0.5 rounded border border-slate-200 bg-white hs-keep-white">
                      {theme.swatches.map((color, idx) => (
                        <span
                          key={idx}
                          className="w-3 h-4 rounded-[2px]"
                          style={{ backgroundColor: color }}
                        />
                      ))}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{theme.name}</div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {theme.description}
                      </div>
                    </div>
                  </div>
                  {active && <Check className="w-4 h-4 text-teal-700 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
