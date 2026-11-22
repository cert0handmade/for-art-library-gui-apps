import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Info, ShieldCheck, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { ArtworkItem } from '../types/art';
import { atelierFileUrl, isVerifiedValid } from '../utils/format';

export function BigGalleryModal({
  artworks,
  initialId,
  onClose,
}: {
  artworks: ArtworkItem[];
  initialId: string | null;
  onClose: () => void;
}) {
  const startIdx = initialId ? Math.max(0, artworks.findIndex((a) => a.id === initialId)) : 0;
  const [index, setIndex] = useState(startIdx);
  const [zoomed, setZoomed] = useState(false);
  const [showHud, setShowHud] = useState(true);

  const current = artworks[index];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        setIndex((i) => (i + 1) % Math.max(1, artworks.length));
        setZoomed(false);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIndex((i) => (i - 1 + artworks.length) % Math.max(1, artworks.length));
        setZoomed(false);
      } else if (e.key.toLowerCase() === 'i') {
        setShowHud((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [artworks.length, onClose]);

  if (!current) return null;
  const verified = isVerifiedValid(current);

  return (
    <div className="fixed inset-0 z-50 bg-[#04080f] flex flex-col select-none">
      {/* Top Floating HUD */}
      {showHud && (
        <div className="absolute top-0 inset-x-0 z-20 flex items-center justify-between px-6 py-4 bg-gradient-to-b from-black/85 to-transparent">
          <div className="flex items-center gap-3 min-w-0">
            <span className="px-2.5 py-1 rounded bg-cyan-500/20 border border-cyan-400/40 text-[11px] font-mono text-cyan-200">
              {index + 1} / {artworks.length}
            </span>
            <div className="min-w-0">
              <div className="text-sm font-bold text-white truncate">{current.title}</div>
              <div className="text-xs text-slate-300 truncate">
                {current.artist || current.fileName}
                {current.width && current.height ? ` · ${current.width}×${current.height}` : ''}
              </div>
            </div>
            {verified && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-400/90 text-slate-950 text-[11px] font-bold">
                <ShieldCheck className="w-3.5 h-3.5" />
                Certified Handmade
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setZoomed((z) => !z)}
              className="p-2 rounded-lg bg-slate-900/80 hover:bg-slate-800 text-slate-200 border border-slate-700 cursor-pointer"
              title="Toggle Zoom"
            >
              {zoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setShowHud(false)}
              className="p-2 rounded-lg bg-slate-900/80 hover:bg-slate-800 text-slate-200 border border-slate-700 cursor-pointer"
              title="Toggle HUD (I)"
            >
              <Info className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg bg-rose-600/80 hover:bg-rose-500 text-white cursor-pointer"
              title="Close (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Image Stage */}
      <div
        className={`flex-1 flex items-center justify-center overflow-auto ${zoomed ? 'cursor-zoom-out' : 'cursor-zoom-in'}`}
        onClick={() => setZoomed((z) => !z)}
      >
        <img
          src={atelierFileUrl(current.filePath)}
          alt={current.title}
          className={
            zoomed
              ? 'max-w-none max-h-none p-8'
              : 'max-w-[92vw] max-h-[88vh] object-contain shadow-2xl rounded'
          }
        />
      </div>

      {/* Navigation Arrows */}
      {artworks.length > 1 && (
        <>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIndex((i) => (i - 1 + artworks.length) % artworks.length);
              setZoomed(false);
            }}
            className="absolute left-4 top-1/2 -translate-y-1/2 p-3 rounded-full bg-black/60 hover:bg-cyan-500/30 border border-slate-700 text-white transition cursor-pointer"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIndex((i) => (i + 1) % artworks.length);
              setZoomed(false);
            }}
            className="absolute right-4 top-1/2 -translate-y-1/2 p-3 rounded-full bg-black/60 hover:bg-cyan-500/30 border border-slate-700 text-white transition cursor-pointer"
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        </>
      )}
    </div>
  );
}
