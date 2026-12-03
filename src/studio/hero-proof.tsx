import { useEffect, useRef, useState } from 'react';
import { exit3DFor2DPins, initHeroPrepressCanvas, notifyProofState } from '../ui/landing-stage';
import { useWorkspaceVisible } from './studio';

const notes = [
  ['#1 Chị Lan (Khách):', 'Sửa số hotline trên mặt tiền và đẩy cỡ chữ tên quán lớn hơn giúp chị.', 'changes', 'Đang xử lý'],
  ['#1 Chị Lan (Khách):', 'Sửa số hotline thành 0988 999 888 và đẩy cỡ chữ lớn hơn giúp chị.', 'changes', 'Khách yêu cầu sửa'],
  ['#2 Hùng (Thiết kế):', 'Đã nâng chữ nổi Mica 3D chân fomex 5cm, sáng đèn hắt nền Alu xanh đậm.', 'approved', 'Đã phản hồi'],
  ['#3 Ghim thử của bạn:', 'Khách ngoài mở link Zalo cũng chạm trực tiếp lên ảnh như vậy để chỉ đúng chỗ cần sửa.', 'pending', 'Đã đặt ghim thử'],
  ['Đã ký chốt Bản 2:', 'Khóa cứng bản vẽ trước khi cắt CNC — tự bật VietQR cọc 1.500.000đ về thẳng STK xưởng.', 'approved', 'Đã khóa in + VietQR'],
];

export function HeroProof() {
  const boardRef = useRef<HTMLDivElement>(null);
  const [watermark, setWatermark] = useState(true);
  const [pins, setPins] = useState(true);
  const [approved, setApproved] = useState(false);
  const [stampCount, setStampCount] = useState(0);
  const [highlight, setHighlight] = useState(0);
  const [note, setNote] = useState(0);
  const [point, setPoint] = useState<{x:number; y:number; seq:number} | null>(null);
  const message = notes[note];
  const workspaceVisible = useWorkspaceVisible();
  const visibleRef = useRef(!workspaceVisible);
  const canvas = useRef<ReturnType<typeof initHeroPrepressCanvas> | null>(null);
  useEffect(() => {
    canvas.current = initHeroPrepressCanvas(boardRef.current, () => visibleRef.current);
    return () => canvas.current?.dispose?.();
  }, []);
  useEffect(() => {
    visibleRef.current = !workspaceVisible;
    canvas.current?.syncState();
  }, [workspaceVisible]);
  useEffect(() => { notifyProofState({wmOn: watermark, approved}); }, [watermark, approved]);

  function sign() {
    setApproved(!approved);
    setStampCount(n => n+1);
    setNote(approved ? 1 : 4);
  }
  function resetTilt() {
    boardRef.current?.style.setProperty('--rx', '0deg');
    boardRef.current?.style.setProperty('--ry', '0deg');
  }
  function resetLight() {
    resetTilt();
    boardRef.current?.style.setProperty('--light-opacity','0');
  }
  function tilt(event: React.PointerEvent<HTMLDivElement>) {
    if (!window.matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)').matches) return resetLight();
    if (event.target instanceof Element && event.target.closest('.pin-marker')) return resetTilt();
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    const style = event.currentTarget.style;
    style.setProperty('--rx', (0.5-y)*5+'deg');
    style.setProperty('--ry', (x-0.5)*5+'deg');
    style.setProperty('--mx', x*100+'%');
    style.setProperty('--my', y*100+'%');
    style.setProperty('--light-opacity','1');
  }
  function select(event: React.MouseEvent, index: number) {
    event.stopPropagation();
    resetTilt();
    setHighlight(index);
    setNote(index);
  }
  function drop(event: React.MouseEvent<HTMLDivElement>) {
    const board = event.currentTarget;
    const rect = board.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const onBoard = event.target === board && board.clientWidth && board.clientHeight;
    const x = onBoard ? event.nativeEvent.offsetX/board.clientWidth : (event.clientX-rect.left)/rect.width;
    const y = onBoard ? event.nativeEvent.offsetY/board.clientHeight : (event.clientY-rect.top)/rect.height;
    setPoint(previous => ({x: Math.min(94, Math.max(6, Math.round(x*100))), y: Math.min(86, Math.max(14, Math.round(y*100))), seq: (previous?.seq || 0)+1}));
    setPins(true);
    select(event,3);
  }
  return (<aside className="sample-ticket" data-enter="" data-delay="90" aria-label="Mô phỏng phiếu duyệt tương tác">
            <div className="cmyk-bar" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
            <div className="window-chrome">
              <div className="actions-row" style={{ gap: "10px" }}>
                <span className="window-dots" aria-hidden="true"><i></i><i></i><i></i></span>
                <span>chotmau.vn/p/tra-sua-may</span>
              </div>
              <span key={stampCount} className={`ink-stamp${approved ? "" : " pending"}${stampCount ? " is-stamping" : ""}`} id="hero-ink-stamp">{approved ? "ĐÃ DUYỆT" : "CHỜ DUYỆT"}</span>
            </div>

            <div className="sample-ticket-body">
              <div className="row-between" style={{ marginBottom: "10px", gap: "8px" }}>
                <div>
                  <div className="kicker-label" style={{ marginBottom: "2px" }}>Bản 2 (2 mặt)</div>
                  <strong className="text-base">Bảng hiệu Alu Trà Sữa Mây (4.5m × 1.8m)</strong>
                </div>
                <div className="actions-row" style={{ flexShrink: "0" }}>
                  <button type="button" className="btn btn-sm" id="hero-toggle-3d" aria-pressed="false" aria-controls="hero-proof-stage" title="Bật/tắt chế độ xem 3D">3D</button>
                </div>
              </div>

              <div className="interactive-proof-bar">
                <span className="text-muted text-xs" id="hero-proof-hint" aria-live="polite">Chạm ghim #1, #2 hoặc bấm lên bảng để ghim thử</span>
                <div className="actions-row">
                  <button type="button" className="btn btn-sm" id="hero-toggle-pins" aria-pressed={!pins} onClick={() => setPins(exit3DFor2DPins() || !pins)}>{pins ? "Ẩn ghim" : "Hiện ghim"}</button>
                  <button type="button" className="btn btn-sm btn-success" id="hero-sign-qr-btn" onClick={sign}>{approved ? "Đưa chờ duyệt" : "Ký chốt thử"}</button>
                </div>
              </div>

              <div id="hero-proof-stage">
                <div ref={boardRef} className={`hero-proof-board${pins ? "" : " pins-hidden"}`} id="hero-proof-board" onClick={drop} onPointerMove={tilt} onPointerDown={resetTilt} onPointerLeave={resetLight}>
                  <canvas className="hero-prepress-canvas" id="hero-prepress-canvas" aria-hidden="true" tabIndex={-1}></canvas>
                  <span className="crop-mark crop-tl" aria-hidden="true"></span>
                  <span className="crop-mark crop-tr" aria-hidden="true"></span>
                  <span className="crop-mark crop-bl" aria-hidden="true"></span>
                  <span className="crop-mark crop-br" aria-hidden="true"></span>
                  <div className="watermark-overlay" id="hero-wm-overlay" style={{ display: watermark ? "grid" : "none" }} aria-hidden="true">
                    <span>MẪU DUYỆT</span><span>MẪU DUYỆT</span><span>MẪU DUYỆT</span>
                    <span>MẪU DUYỆT</span><span>MẪU DUYỆT</span><span>MẪU DUYỆT</span>
                    <span>MẪU DUYỆT</span><span>MẪU DUYỆT</span><span>MẪU DUYỆT</span>
                  </div>
                  <img className="hero-sign-face" id="hero-sign-face" src="/artwork/may-tea.svg" width="1500" height="600" alt="Bảng hiệu Trà Sữa Mây nền xanh trà, biểu tượng mặt trời trên đồi và chữ Mây màu kem" draggable="false" />
                  <button type="button" className={`pin-marker draft${highlight === 1 ? " highlighted" : ""}`} onClick={e => select(e,1)} data-hero-pin="1" style={{ "--pin-x": "84%", "--pin-y": "28%" } as React.CSSProperties} aria-label="Xem ghim #1">1</button>
                  <button type="button" className={`pin-marker studio${highlight === 2 ? " highlighted" : ""}`} onClick={e => select(e,2)} data-hero-pin="2" style={{ "--pin-x": "18%", "--pin-y": "74%" } as React.CSSProperties} aria-label="Xem ghim #2">2</button>
                  {point && <button key={point.seq} type="button" className={`pin-marker draft${highlight === 3 ? " highlighted" : ""}`} aria-label="Ghim thử #3 của bạn" style={{left: point.x+"%", top: point.y+"%"}} onClick={e => select(e,3)}>3</button>}
                </div>
                <div className="hero-3d-wrap" id="hero-3d-wrap" hidden></div>
              </div>

              <div className="hero-proof-popover" id="hero-proof-popover">
                <span id="hero-popover-text"><strong>{message[0]}</strong> {message[1]}</span>
                <span className={'badge badge-' + message[2]} id="hero-popover-badge">{message[3]}</span>
              </div>

              <div className="hero-mini-qr" id="hero-mini-qr" hidden={!approved}>
                <div className="actions-row" style={{ gap: "10px", flexWrap: "nowrap" }}>
                  <div className="hero-mini-qr-badge" aria-hidden="true">
                    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v7M14 20h3M17 17h3"/>
                    </svg>
                  </div>
                  <div>
                    <div className="text-xs" style={{ fontWeight: "700", color: "var(--cm-mint)" }}>Đã khóa bản V2 &amp; bật VietQR thu cọc</div>
                    <div className="text-xs text-muted mono">MB Bank • 2.600.000đ • CK COC TRA SUA MAY</div>
                  </div>
                </div>
                <span className="badge badge-approved">Sẵn sàng cọc</span>
              </div>

              <div className="hero-spec-bar">
                <span>Chất liệu: <strong>Alu 3mm + Mica 3D</strong> • Tổng: <strong className="mono">5.200.000đ</strong></span>
                <button type="button" className="btn-inline-link text-xs" id="hero-toggle-wm" onClick={() => setWatermark(!watermark)}>Watermark: {watermark ? "Bật" : "Tắt"}</button>
              </div>
            </div>
          </aside>);
}
