import type { DraftPin, DesignVersion } from './review-model';
import React, { useRef, useState } from 'react';

export function Artwork({
  version,
  activePageId,
  previewControl,
  visitedPageIds,
  onSelectPage,
  zoom = 1,
  onChangeZoom,
  showPins,
  onTogglePins,
  watermarkText,
  highlightedPinId,
  draftPin,
  onSelectPin,
  onClickStage,
}: {
  version?: DesignVersion;
  activePageId?: string;
  previewControl?: React.ReactNode;
  visitedPageIds?: ReadonlySet<string>;
  onSelectPage?: (id: string) => void;
  zoom?: number;
  onChangeZoom?: (zoom: number) => void;
  showPins?: boolean;
  onTogglePins?: () => void;
  watermarkText?: string;
  highlightedPinId?: string | null;
  draftPin?: DraftPin | null;
  onSelectPin?: (id: string) => void;
  onClickStage?: ((pin: DraftPin) => void) | null;
}) {
  const [hidden, setHidden] = useState(false);
  const start = useRef<{x: number; y: number} | null>(null);
  if (!version) return <div className="empty-state">Chưa có ảnh mẫu</div>;
  const pages = version.pages?.length
    ? version.pages
    : [{ id: 'pg_' + version.id + '_1', label: 'Trang 1', image_path: version.image_path }];
  const page = pages.find((p) => p.id === activePageId) || pages[0];
  const annotations = version.annotations || [];
  const pins = annotations.filter((a) => !a.page_id || a.page_id === page.id);
  const interactive = !version.is_locked && Boolean(onClickStage);
  const visible = showPins ?? !hidden;
  function place(event: React.MouseEvent<HTMLElement>) {
    if (!interactive) return;
    if (start.current && Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) > 10)
      return;
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    if (width && height)
      onClickStage?.({
        xPercent: Math.round(((event.clientX - left) / width) * 1000) / 10,
        yPercent: Math.round(((event.clientY - top) / height) * 1000) / 10,
        pageId: page.id,
      });
  }
  return (
    <>
      {pages.length > 1 && (
        <div className="page-tabs no-print">
          {pages.map((p) => {
            const unseen = visitedPageIds && !visitedPageIds.has(p.id);
            const count = annotations.filter((a) => a.page_id === p.id && a.status === 'open').length;
            return (
              <button
                type="button"
                key={p.id}
                data-page-id={p.id}
                className={'page-tab' + (p.id === page.id ? ' active' : '') + (unseen ? ' unvisited' : '')}
                onClick={() => onSelectPage?.(p.id)}
              >
                {p.label}
                {count ? ' (' + count + ')' : ''}
                {unseen ? ' (Chưa xem)' : ''}
              </button>
            );
          })}
        </div>
      )}
      {(onChangeZoom || pins.length > 0) && (
        <div className="artwork-tools-row no-print">
          <span className="text-xs text-muted">
            <strong>{page.label}</strong>
            {watermarkText && ' | Có lớp chữ đóng dấu bảo vệ'}
          </span>
          <div className="artwork-tools-group">
            {previewControl}
            {pins.length > 0 && (
              <button
                type="button"
                className={'zoom-btn pin-toggle-btn' + (visible ? '' : ' active')}
                data-toggle-pins=""
                aria-pressed={!visible}
                onClick={onTogglePins || (() => setHidden(!hidden))}
              >
                {visible ? 'Ẩn' : 'Hiện'} ghim ({pins.length})
              </button>
            )}
            {onChangeZoom && (
              <div className="zoom-bar" aria-label="Phóng to ảnh">
                <span className="text-xs text-muted">Phóng to:</span>
                {[1, 1.5, 2, 3].map((z) => (
                  <button
                    type="button"
                    key={z}
                    data-zoom={z}
                    className={'zoom-btn' + (z === zoom ? ' active' : '')}
                    onClick={() => onChangeZoom(z)}
                  >
                    {z}x
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      <div className="crop-frame no-print">
        {['tl', 'tr', 'bl', 'br'].map((corner) => (
          <span key={corner} className={'crop-mark crop-' + corner} aria-hidden="true" />
        ))}
        <div className="artwork-viewport">
          <div
            className={
              'artwork-stage' + (interactive ? ' interactive' : '') + (visible ? '' : ' pins-hidden')
            }
            style={{ '--stage-zoom': zoom * 100 + '%' }}
            onContextMenu={watermarkText ? (e) => e.preventDefault() : undefined}
          >
            <img
              className="artwork-img"
              src={page.image_path}
              alt={page.label + ' - Bản ' + version.version_number}
              fetchPriority="high"
              draggable={false}
              onPointerDown={(e) => {
                start.current = { x: e.clientX, y: e.clientY };
              }}
              onClick={place}
            />
            {watermarkText && (
              <div className="watermark-overlay">
                {Array.from({ length: 9 }, (_, i) => (
                  <span key={i}>{watermarkText}</span>
                ))}
              </div>
            )}
            {pins.map((pin) => (
              <button
                type="button"
                key={pin.id}
                data-pin-id={pin.id}
                aria-label={'Ghim số ' + pin.pin_number + ': ' + pin.content}
                className={[
                  'pin-marker',
                  pin.author_role === 'studio' ? 'studio' : 'client',
                  pin.status === 'resolved' && 'resolved',
                  Number(pin.y_percent) < 14 && 'pin-below',
                  highlightedPinId === pin.id && 'highlighted',
                ]
                  .filter(Boolean)
                  .join(' ')}
                style={{ '--pin-x': pin.x_percent + '%', '--pin-y': pin.y_percent + '%' }}
                onClick={() => onSelectPin?.(pin.id)}
              >
                {pin.pin_number}
              </button>
            ))}
            {draftPin && (
              <div
                className={'pin-marker draft' + (draftPin.yPercent < 14 ? ' pin-below' : '')}
                style={{ '--pin-x': draftPin.xPercent + '%', '--pin-y': draftPin.yPercent + '%' }}
              >
                +
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
