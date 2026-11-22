import {
  ExternalLink,
  FolderPlus,
  ImagePlus,
  KeyRound,
  LayoutGrid,
  Minus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type { Locale, TranslationDict } from '../i18n/translations';

export type ActiveTab = 'library' | 'studio' | 'vault';

interface TitleBarProps {
  t: TranslationDict;
  locale: Locale;
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  onAddFolder: () => void;
  onImportFiles: () => void;
  onRescan: () => void;
  onOpenBigGallery: () => void;
  onToggleLocale: () => void;
  onOpenChmWeb: () => void;
  rescanning: boolean;
}

export function TitleBar({
  t,
  locale,
  activeTab,
  onSelectTab,
  onAddFolder,
  onImportFiles,
  onRescan,
  onOpenBigGallery,
  onToggleLocale,
  onOpenChmWeb,
  rescanning,
}: TitleBarProps) {
  const navBtnClass = (tab: ActiveTab) =>
    `app-no-drag flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-semibold tracking-wide transition-all cursor-pointer ${
      activeTab === tab
        ? 'bg-gradient-to-r from-cyan-500/25 to-sky-500/15 text-cyan-200 border border-cyan-400/40 shadow-[0_0_16px_rgba(34,211,238,0.16)]'
        : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 border border-transparent'
    }`;

  return (
    <header className="app-drag h-12 shrink-0 flex items-center justify-between px-3.5 bg-[#09101c]/95 border-b border-slate-800/90 backdrop-blur-md">
      {/* Left: Original AtelierDeck Emblem + Primary Launcher Tabs */}
      <div className="flex items-center gap-5">
        <div className="flex items-center gap-2.5 pr-2">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#122742] to-[#193b5e] border border-cyan-400/35 flex items-center justify-center shadow-inner">
            <svg viewBox="0 0 32 32" className="w-4 h-4" fill="none">
              <path
                d="M16 3L27 9.5V22.5L16 29L5 22.5V9.5L16 3Z"
                stroke="#38bdf8"
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
              <path d="M10.5 21L16 10L21.5 21" stroke="#f8fafc" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M12.5 17.5H19.5" stroke="#22d3ee" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </div>
          <div className="leading-tight">
            <div className="text-xs font-bold tracking-wider text-slate-100 uppercase">{t.appName}</div>
            <div className="text-[10px] text-cyan-400/80 font-medium">CHM-Protocol v1</div>
          </div>
        </div>

        <nav className="flex items-center gap-1.5">
          <button type="button" onClick={() => onSelectTab('library')} className={navBtnClass('library')}>
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>{t.nav.library}</span>
          </button>
          <button type="button" onClick={() => onSelectTab('studio')} className={navBtnClass('studio')}>
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{t.nav.studio}</span>
          </button>
          <button type="button" onClick={() => onSelectTab('vault')} className={navBtnClass('vault')}>
            <KeyRound className="w-3.5 h-3.5" />
            <span>{t.nav.vault}</span>
          </button>
        </nav>
      </div>

      {/* Right: Quick Utilities + Big Gallery + CHM Web + Window Controls */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onAddFolder}
          className="app-no-drag flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs text-slate-300 hover:text-white hover:bg-slate-800/80 transition cursor-pointer"
          title={t.nav.addFolder}
        >
          <FolderPlus className="w-3.5 h-3.5 text-cyan-400" />
          <span className="hidden lg:inline">{t.nav.addFolder}</span>
        </button>

        <button
          type="button"
          onClick={onImportFiles}
          className="app-no-drag flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs text-slate-300 hover:text-white hover:bg-slate-800/80 transition cursor-pointer"
          title={t.nav.importFiles}
        >
          <ImagePlus className="w-3.5 h-3.5 text-sky-400" />
          <span className="hidden xl:inline">{t.nav.importFiles}</span>
        </button>

        <button
          type="button"
          onClick={onRescan}
          disabled={rescanning}
          className="app-no-drag flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs text-slate-300 hover:text-white hover:bg-slate-800/80 transition cursor-pointer disabled:opacity-50"
          title={t.nav.rescan}
        >
          <RefreshCw className={`w-3.5 h-3.5 text-slate-400 ${rescanning ? 'animate-spin text-cyan-400' : ''}`} />
        </button>

        <div className="h-4 w-px bg-slate-800 mx-1" />

        <button
          type="button"
          onClick={onOpenBigGallery}
          className="app-no-drag flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-gradient-to-r from-sky-500/20 to-indigo-500/20 hover:from-sky-500/35 hover:to-indigo-500/35 text-sky-200 border border-sky-400/30 transition cursor-pointer"
          title={t.nav.bigGallery}
        >
          <Sparkles className="w-3.5 h-3.5 text-sky-300" />
          <span className="hidden md:inline">{t.nav.bigGallery}</span>
        </button>

        <button
          type="button"
          onClick={onOpenChmWeb}
          className="app-no-drag flex items-center gap-1 px-2 py-1.5 rounded-md text-[11px] text-cyan-300/85 hover:text-cyan-200 hover:bg-slate-800/80 transition cursor-pointer"
          title="https://certified-handmade.com/"
        >
          <ExternalLink className="w-3 h-3" />
          <span className="hidden xl:inline">CHM Web</span>
        </button>

        <button
          type="button"
          onClick={onToggleLocale}
          className="app-no-drag px-2 py-1 rounded text-[11px] font-mono text-slate-300 hover:text-white bg-slate-800/60 hover:bg-slate-700/80 border border-slate-700/70 transition cursor-pointer"
        >
          {locale === 'ja' ? 'JA' : 'EN'}
        </button>

        <div className="h-4 w-px bg-slate-800 mx-1" />

        {/* Native frameless window controls */}
        <div className="app-no-drag flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => window.atelier.windowControl('minimize')}
            className="p-1.5 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition cursor-pointer"
            aria-label="Minimize"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => window.atelier.windowControl('maximize')}
            className="p-1.5 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition cursor-pointer"
            aria-label="Maximize"
          >
            <Square className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => window.atelier.windowControl('close')}
            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-rose-600/80 transition cursor-pointer"
            aria-label="Close"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}
