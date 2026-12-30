import React, { useEffect, useRef, useState } from 'react';
import { Award, ExternalLink, Maximize2, Minimize2, X } from 'lucide-react';

export default function HtmlPreviewModal({ title, subtitle, src, srcDoc, onClose }) {
  const [fullscreen, setFullscreen] = useState(false);
  const [lastPostMessage, setLastPostMessage] = useState(null);
  const iframeRef = useRef(null);

  useEffect(() => {
    function handleMessage(event) {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return;
      if (event.data && typeof event.data === 'object') {
        setLastPostMessage(event.data);
      }
    }
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  useEffect(() => {
    function handleKeyDown(e) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-2 backdrop-blur-xs sm:p-5">
      <div
        className={`flex flex-col overflow-hidden bg-white shadow-2xl transition-all ${
          fullscreen
            ? 'h-full w-full rounded-none'
            : 'h-[90vh] w-full max-w-6xl rounded-2xl border border-slate-200'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div className="min-w-0">
            <h3 className="truncate text-base font-bold text-slate-900">
              Xem trước: {title}
            </h3>
            {subtitle && <p className="truncate text-xs text-slate-500">{subtitle}</p>}
          </div>

          <div className="flex items-center gap-2">
            {lastPostMessage && (
              <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                <Award className="h-3.5 w-3.5" />
                <span>
                  postMessage nhận được:{' '}
                  {lastPostMessage.score !== undefined
                    ? `Điểm ${lastPostMessage.score}`
                    : JSON.stringify(lastPostMessage).slice(0, 60)}
                </span>
              </div>
            )}

            {src && (
              <a
                href={src}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Mở tab mới</span>
              </a>
            )}

            <button
              type="button"
              onClick={() => setFullscreen((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
              title={fullscreen ? 'Thu nhỏ' : 'Toàn màn hình'}
            >
              {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center justify-center rounded-lg bg-slate-200 p-1.5 text-slate-700 hover:bg-slate-300 cursor-pointer"
              title="Đóng"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="relative flex-1 bg-white">
          <iframe
            ref={iframeRef}
            title={`Xem trước ${title}`}
            src={src || undefined}
            srcDoc={srcDoc || undefined}
            sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads"
            className="h-full w-full border-0"
          />
        </div>
      </div>
    </div>
  );
}
