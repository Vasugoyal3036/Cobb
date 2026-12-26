import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown, Search, X, Check } from 'lucide-react';

/**
 * Reusable searchable combobox dropdown for Stock Explorer filters.
 * Supports typing inside the dropdown to filter options, live piece counts,
 * keyboard navigation (Escape / ArrowUp / ArrowDown / Enter), and 1-click clear.
 */
export default function SearchableFilterDropdown({
  label,
  value = '',
  options = [],
  onChange,
  placeholder = 'All',
  darkMode = true
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [filterText, setFilterText] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const containerRef = useRef(null);
  const inputRef = useRef(null);

  const filteredOptions = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) =>
      String(opt.label || opt.value).toLowerCase().includes(q)
    );
  }, [options, filterText]);

  const selectedLabel = useMemo(() => {
    if (!value) return '';
    const match = options.find((o) => o.value === value);
    return match ? match.label : value;
  }, [value, options]);

  useEffect(() => {
    if (!isOpen) return;
    setFilterText('');
    setActiveIndex(0);
    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, 10);

    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [isOpen]);

  const handleSelect = (nextVal) => {
    onChange(nextVal);
    setIsOpen(false);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(filteredOptions.length, i + 1));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (activeIndex === 0) {
        handleSelect('');
      } else {
        const chosen = filteredOptions[activeIndex - 1];
        if (chosen) handleSelect(chosen.value);
      }
    }
  };

  const hasSelection = Boolean(value);

  return (
    <div ref={containerRef} className="relative min-w-0">
      <div className="flex items-stretch">
        <button
          type="button"
          aria-expanded={isOpen}
          aria-label={`${label}: ${selectedLabel || placeholder}`}
          onClick={() => setIsOpen((o) => !o)}
          className={`w-full px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 transition-all cursor-pointer min-w-0 ${
            hasSelection
              ? (darkMode
                ? 'bg-teal-500/15 border-teal-400/50 text-white'
                : 'bg-teal-50 border-teal-500 text-teal-950')
              : (darkMode
                ? 'bg-[#070b14] border-white/15 text-slate-300 hover:border-white/30'
                : 'bg-slate-50 border-slate-300 text-slate-700 hover:border-slate-400')
          }`}
        >
          <div className="min-w-0 flex-1">
            <div className={`text-[9.5px] font-black uppercase tracking-wider leading-none mb-1 ${
              hasSelection ? 'text-teal-400' : (darkMode ? 'text-slate-400' : 'text-slate-500')
            }`}>
              {label}
            </div>
            <div className="text-xs font-bold truncate">
              {selectedLabel || placeholder}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {hasSelection && (
              <span
                role="button"
                tabIndex={0}
                aria-label={`Clear ${label}`}
                onClick={(e) => {
                  e.stopPropagation();
                  handleSelect('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.stopPropagation();
                    e.preventDefault();
                    handleSelect('');
                  }
                }}
                className="p-0.5 rounded-full hover:bg-white/15 text-slate-400 hover:text-white"
              >
                <X className="w-3 h-3" />
              </span>
            )}
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-180 text-teal-400' : 'text-slate-400'}`} />
          </div>
        </button>
      </div>

      {isOpen && (
        <div
          className={`absolute left-0 right-0 sm:min-w-[230px] mt-1.5 z-50 rounded-2xl border shadow-2xl overflow-hidden ${
            darkMode
              ? 'bg-[#0c1220] border-white/15 text-white shadow-black/70'
              : 'bg-white border-slate-200 text-slate-900 shadow-slate-300/60'
          }`}
        >
          {/* Search box inside dropdown */}
          <div className={`p-2 border-b ${darkMode ? 'border-white/10' : 'border-slate-100'}`}>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={inputRef}
                type="text"
                value={filterText}
                onChange={(e) => {
                  setFilterText(e.target.value);
                  setActiveIndex(1);
                }}
                onKeyDown={handleKeyDown}
                placeholder={`Search ${label.toLowerCase()}...`}
                className={`w-full pl-8 pr-2.5 py-1.5 rounded-lg border text-xs font-semibold outline-none ${
                  darkMode
                    ? 'bg-[#070b14] border-white/15 text-white placeholder-slate-500 focus:border-teal-400'
                    : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400 focus:border-teal-500'
                }`}
              />
            </div>
          </div>

          {/* Options list */}
          <div className="max-h-60 overflow-y-auto py-1 overscroll-contain">
            <button
              type="button"
              onClick={() => handleSelect('')}
              className={`w-full px-3 py-2 text-left text-xs font-bold flex items-center justify-between cursor-pointer transition-colors ${
                activeIndex === 0
                  ? (darkMode ? 'bg-white/10' : 'bg-slate-100')
                  : (darkMode ? 'hover:bg-white/[0.06]' : 'hover:bg-slate-50')
              }`}
            >
              <span>{placeholder}</span>
              {!value && <Check className="w-3.5 h-3.5 text-teal-400" />}
            </button>

            {filteredOptions.length === 0 ? (
              <div className={`px-3 py-4 text-center text-xs ${darkMode ? 'text-slate-500' : 'text-slate-400'}`}>
                No matching {label.toLowerCase()}
              </div>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isSelected = value === opt.value;
                const isHighlighted = activeIndex === idx + 1;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => handleSelect(opt.value)}
                    className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      isSelected
                        ? (darkMode ? 'bg-teal-500/20 text-teal-300 font-black' : 'bg-teal-50 text-teal-900 font-black')
                        : isHighlighted
                          ? (darkMode ? 'bg-white/10 font-semibold' : 'bg-slate-100 font-semibold')
                          : (darkMode ? 'hover:bg-white/[0.06] font-medium' : 'hover:bg-slate-50 font-medium')
                    }`}
                  >
                    <span className="truncate">{opt.label}</span>
                    <span className={`font-mono text-[11px] shrink-0 ${
                      isSelected ? 'text-teal-300' : 'text-emerald-400'
                    }`}>
                      {opt.count}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
