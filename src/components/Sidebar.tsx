import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderPlus,
  Home,
  Layers,
  Plus,
  Search,
  ShieldCheck,
  Star,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import type { TranslationDict } from '../i18n/translations';
import type { ArtCollection, ArtworkItem, WatchedFolder } from '../types/art';
import { artworkThumbOrFullUrl, isVerifiedValid } from '../utils/format';

export type QuickFilter = 'all' | 'verified' | 'unsigned' | 'favorites';
export type SortMode = 'recent' | 'title' | 'modified' | 'size';

interface SidebarProps {
  t: TranslationDict;
  artworks: ArtworkItem[];
  filteredArtworks: ArtworkItem[];
  collections: ArtCollection[];
  watchedFolders: WatchedFolder[];
  selectedArtworkId: string | null;
  selectedCollectionId: string | null;
  selectedFolderPath: string | null;
  quickFilter: QuickFilter;
  sortMode: SortMode;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onQuickFilterChange: (f: QuickFilter) => void;
  onSortModeChange: (s: SortMode) => void;
  onSelectCollection: (id: string | null) => void;
  onSelectFolder: (folderPath: string | null) => void;
  onSelectArtwork: (id: string | null) => void;
  onCreateCollectionClick: () => void;
  onDeleteCollection: (id: string) => void;
  onAddFolder: () => void;
  onRemoveFolder: (folderPath: string) => void;
}

export function Sidebar({
  t,
  artworks,
  filteredArtworks,
  collections,
  watchedFolders,
  selectedArtworkId,
  selectedCollectionId,
  selectedFolderPath,
  quickFilter,
  sortMode,
  searchQuery,
  onSearchChange,
  onQuickFilterChange,
  onSortModeChange,
  onSelectCollection,
  onSelectFolder,
  onSelectArtwork,
  onCreateCollectionClick,
  onDeleteCollection,
  onAddFolder,
  onRemoveFolder,
}: SidebarProps) {
  const [collectionsOpen, setCollectionsOpen] = useState(true);
  const [foldersOpen, setFoldersOpen] = useState(true);

  const countVerified = artworks.filter((a) => isVerifiedValid(a)).length;

  return (
    <aside className="w-72 shrink-0 flex flex-col bg-[#0c1524]/95 border-r border-slate-800/90 h-full overflow-hidden">
      {/* Top Home / Grid button */}
      <div className="p-2.5 border-b border-slate-800/80">
        <button
          type="button"
          onClick={() => {
            onSelectArtwork(null);
            onSelectCollection(null);
            onSelectFolder(null);
          }}
          className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
            selectedArtworkId === null && selectedCollectionId === null && selectedFolderPath === null
              ? 'bg-gradient-to-r from-cyan-500/20 to-sky-600/15 text-cyan-200 border border-cyan-500/35'
              : 'bg-slate-900/70 hover:bg-slate-800/80 text-slate-300 border border-slate-800'
          }`}
        >
          <span className="flex items-center gap-2">
            <Home className="w-3.5 h-3.5 text-cyan-400" />
            {t.sidebar.allWorksBtn}
          </span>
          <span className="text-[11px] font-mono text-slate-400">{artworks.length}</span>
        </button>

        {/* Search Input */}
        <div className="relative mt-2.5">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={t.sidebar.searchPlaceholder}
            className="w-full pl-8 pr-3 py-1.5 rounded-md bg-[#070d16] border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/60"
          />
        </div>

        {/* Quick Filter Chips */}
        <div className="grid grid-cols-2 gap-1 mt-2">
          {(
            [
              ['all', t.sidebar.filters.all, artworks.length],
              ['verified', t.sidebar.filters.verified, countVerified],
              ['unsigned', t.sidebar.filters.unsigned, artworks.length - countVerified],
              ['favorites', t.sidebar.filters.favorites, artworks.filter((a) => a.favorite).length],
            ] as const
          ).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              onClick={() => onQuickFilterChange(key)}
              className={`flex items-center justify-between px-2 py-1 rounded text-[11px] font-medium transition cursor-pointer ${
                quickFilter === key
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                  : 'bg-slate-900/60 text-slate-400 hover:text-slate-200 border border-slate-800/80'
              }`}
            >
              <span className="truncate">{label}</span>
              <span className="font-mono text-[10px] opacity-75 ml-1">{count}</span>
            </button>
          ))}
        </div>

        {/* Sort selector */}
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">Sort</span>
          <select
            value={sortMode}
            onChange={(e) => onSortModeChange(e.target.value as SortMode)}
            className="flex-1 bg-[#070d16] border border-slate-800 rounded px-2 py-1 text-[11px] text-slate-300 focus:outline-none focus:border-cyan-500/60"
          >
            <option value="recent">{t.sidebar.sort.recent}</option>
            <option value="title">{t.sidebar.sort.title}</option>
            <option value="modified">{t.sidebar.sort.modified}</option>
            <option value="size">{t.sidebar.sort.size}</option>
          </select>
        </div>
      </div>

      {/* Scrollable Shelves + Artwork List */}
      <div className="flex-1 overflow-y-auto px-2 py-2 space-y-3">
        {/* Collections */}
        <div>
          <div className="flex items-center justify-between px-1.5 py-1">
            <button
              type="button"
              onClick={() => setCollectionsOpen((v) => !v)}
              className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              {collectionsOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              <Layers className="w-3 h-3 text-cyan-400" />
              <span>{t.sidebar.collections}</span>
            </button>
            <button
              type="button"
              onClick={onCreateCollectionClick}
              className="p-1 rounded text-slate-400 hover:text-cyan-300 hover:bg-slate-800 cursor-pointer"
              title={t.sidebar.newCollection}
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
          {collectionsOpen && (
            <div className="space-y-0.5 mt-1">
              {collections.map((col) => {
                const count = artworks.filter((a) => a.collectionIds.includes(col.id)).length;
                const active = selectedCollectionId === col.id;
                return (
                  <div
                    key={col.id}
                    className={`group flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs transition cursor-pointer ${
                      active
                        ? 'bg-slate-800 text-white border border-cyan-500/35'
                        : 'text-slate-300 hover:bg-slate-800/50 border border-transparent'
                    }`}
                    onClick={() => {
                      onSelectCollection(active ? null : col.id);
                      onSelectArtwork(null);
                    }}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: col.accentColor }} />
                      <span className="truncate">{col.name}</span>
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="text-[10px] font-mono text-slate-500">{count}</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteCollection(col.id);
                        }}
                        className="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-rose-400 p-0.5"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Watched Folders */}
        <div>
          <div className="flex items-center justify-between px-1.5 py-1">
            <button
              type="button"
              onClick={() => setFoldersOpen((v) => !v)}
              className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              {foldersOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              <Folder className="w-3 h-3 text-amber-400" />
              <span>{t.sidebar.folders}</span>
            </button>
            <button
              type="button"
              onClick={onAddFolder}
              className="p-1 rounded text-slate-400 hover:text-cyan-300 hover:bg-slate-800 cursor-pointer"
              title={t.nav.addFolder}
            >
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
          </div>
          {foldersOpen && (
            <div className="space-y-0.5 mt-1">
              {watchedFolders.length === 0 ? (
                <div className="px-2.5 py-1.5 text-[11px] text-slate-500 italic">{t.sidebar.noFolders}</div>
              ) : (
                watchedFolders.map((folder) => {
                  const active = selectedFolderPath === folder.path;
                  return (
                    <div
                      key={folder.path}
                      onClick={() => {
                        onSelectFolder(active ? null : folder.path);
                        onSelectArtwork(null);
                      }}
                      className={`group flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs transition cursor-pointer ${
                        active
                          ? 'bg-slate-800 text-white border border-amber-400/35'
                          : 'text-slate-300 hover:bg-slate-800/50 border border-transparent'
                      }`}
                      title={folder.path}
                    >
                      <span className="truncate">{folder.label}</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveFolder(folder.path);
                        }}
                        className="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-rose-400 p-0.5"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Steam-style Compact Artwork Sidebar List */}
        <div>
          <div className="flex items-center justify-between px-1.5 py-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              {t.sidebar.artworksList} ({filteredArtworks.length})
            </span>
          </div>
          <div className="space-y-0.5 mt-1">
            {filteredArtworks.map((art) => {
              const selected = selectedArtworkId === art.id;
              const verified = isVerifiedValid(art);
              const hasHeader = Boolean(art.chmSummary?.pngChmProtocol === '1');
              return (
                <button
                  key={art.id}
                  type="button"
                  onClick={() => onSelectArtwork(art.id)}
                  className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-left text-xs transition cursor-pointer ${
                    selected
                      ? 'bg-gradient-to-r from-cyan-500/25 to-sky-500/10 text-white border border-cyan-400/40'
                      : 'text-slate-300 hover:bg-slate-800/60 border border-transparent'
                  }`}
                >
                  <img
                    src={artworkThumbOrFullUrl(art)}
                    alt=""
                    loading="lazy"
                    className="w-5 h-5 rounded object-cover bg-slate-900 shrink-0 border border-slate-700/70"
                  />
                  <span className="truncate flex-1 font-medium">{art.title}</span>
                  {art.favorite && <Star className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />}
                  {verified ? (
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : hasHeader ? (
                    <span className="w-2 h-2 rounded-full bg-cyan-400 shrink-0" title="CHM Header" />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </aside>
  );
}
