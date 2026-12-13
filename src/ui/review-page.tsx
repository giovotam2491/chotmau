import { proofWatermark } from './review-model';
import type { ReviewProject, LockedProject, DesignVersion, DraftPin, ReviewPin } from './review-model';
import { openModal, useActiveDialog } from '../studio/dialogs.tsx';
import { ThemeToggle } from './interactions.tsx';
import React, { useEffect, useState } from 'react';
import {
  apiFetch,
  formatDateTime,
  formatVnd,
  showToast,
  statusMeta,
} from './common.ts';
import { icon, renderEmpty, renderSpecTable, renderPrintNotes, resolveComparisonPair, VersionCompareBox } from './proof.tsx';
import { ReviewPreview } from './review-preview.tsx';
import { Artwork } from './review-artwork.tsx';
import { Certificate, Deposit } from './review-payment.tsx';
import { ReviewDialogs } from './review-dialogs.tsx';
import { useReviewForms } from './review-forms.tsx';

const shareToken = location.pathname.split('/').filter(Boolean).pop() || '';
const $ = (id: string) => document.getElementById(id);
const shareUrl = '/api/share/' + encodeURIComponent(shareToken);

function Header({ project }: {project: ReviewProject | LockedProject | null}) {
  const ws = project?.workspace;
  const rawWords = (ws?.name || 'ChốtMẫu').trim().split(/\s+/);
  const coreWords = rawWords.filter(w => !/^(xưởng|in|ấn|quảng|cáo|công|ty|tnhh|mtv|cp|và|&|-|•)$/i.test(w));
  const pick = coreWords.length >= 2 ? coreWords : rawWords;
  const initials = pick.length > 1 ? pick[0][0] + pick[pick.length - 1][0] : pick[0].slice(0, 2);
  const meta = project?.lockedByPin
    ? { cls: 'badge-locked', label: 'Yêu cầu mã PIN' }
    : project
      ? statusMeta(project.status)
      : { cls: 'badge-pending', label: 'Đang tải...' };
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <div className="brand">
          <div className="brand-badge" id="rev-ws-badge" aria-hidden="true">
            {project ? initials.toUpperCase() : 'CM'}
          </div>
          <div>
            <div className="brand-title" id="rev-ws-name">
              {ws?.name || (project ? 'ChốtMẫu' : 'Đang tải thông tin xưởng...')}
            </div>
            <div className="brand-sub" id="rev-ws-sub">
              {ws?.phone && (
                <>
                  Hotline:{' '}
                  <a className="text-primary" href={'tel:' + ws?.phone.replace(/\s+/g, '')}>
                    {ws?.phone}
                  </a>
                </>
              )}
              {ws?.phone && ws?.tagline && ' • '}
              {ws?.tagline ||
                (!ws?.phone &&
                  (project?.lockedByPin
                    ? 'Phiếu duyệt mẫu được bảo vệ bằng mã PIN'
                    : 'Phiếu duyệt mẫu trực tuyến (Không cần đăng nhập)'))}
            </div>
          </div>
        </div>
        <div className="actions-row">
          <span className={'badge ' + meta.cls} id="rev-status-badge">
            {meta.label}
          </span>
          {/* Lucian UX/UI Prompt #219 · MIT License (c) 2026 Seokwoooo */}
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}

function PinGate({ project, loadProject }: {project: LockedProject; loadProject: () => Promise<void>}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function unlock(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await apiFetch(shareUrl + '/unlock', {
        method: 'POST',
        body: JSON.stringify({ pin: String(new FormData(e.currentTarget).get('pin') || '').trim() }),
      });
      showToast('Đã mở khóa phiếu duyệt!', 'success');
      await loadProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      showToast(err instanceof Error ? err.message : String(err), 'error');
      $('unlock-pin-input')?.focus();
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="panel panel-narrow panel-ticket">
      <div className="panel-header">
        <span className="panel-title">{icon('shield')} Phiếu Duyệt Mẫu Bảo Mật</span>
      </div>
      <form className="panel-body" id="form-unlock-pin" onSubmit={unlock}>
        <p className="text-sm">
          Đơn hàng: <strong>{project.title}</strong>
        </p>
        <p className="text-sm text-muted">
          Xưởng đã khóa phiếu duyệt này bằng mã PIN 4 số để bảo vệ bản vẽ thiết kế. Vui lòng nhập mã PIN nhận
          qua Zalo.
        </p>
        <div className="field">
          <label htmlFor="unlock-pin-input">Mã PIN 4 số *</label>
          <input
            className="input mono"
            id="unlock-pin-input" name="pin" aria-invalid={!!error} aria-describedby={error ? "unlock-pin-error" : undefined}
            maxLength={4}
            inputMode="numeric"
            pattern="[0-9]{4}"
            autoComplete="one-time-code"
            autoFocus
            required
            placeholder="••••"
            style={{ fontSize: 22, letterSpacing: '0.35em', textAlign: 'center', fontWeight: 800 }}
          />
        </div>
        {error && (
          <div className="field-error" id="unlock-pin-error" role="alert">
            {error}
          </div>
        )}
        <button type="submit" className="btn btn-primary btn-block" aria-busy={busy} id="btn-submit-unlock" disabled={busy}>
          {busy ? 'Đang kiểm tra mã PIN...' : <>{icon('lock')} Mở xem phiếu duyệt mẫu</>}
        </button>
      </form>
    </div>
  );
}

function Replies({ pin }: {pin: ReviewPin}) {
  if (!pin.replies?.length) return null;
  return (
    <div className="ann-replies">
      {pin.replies.map((reply, i) => (
        <div className="ann-reply-item" key={reply.id || i}>
          <strong>{reply.author_name}:</strong> {reply.content}
        </div>
      ))}
    </div>
  );
}

function PinCard({ pin, highlight, pageLabel, onSelect }: {pin: ReviewPin; highlight: boolean; pageLabel?: string | false; onSelect: () => void}) {
  const resolved = pin.status === 'resolved';
  function keydown(e: React.KeyboardEvent) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect();
    }
  }
  return (
    <div
      className={['ann-card', resolved && 'resolved', highlight && 'highlighted'].filter(Boolean).join(' ')}
      id={'ann-card-' + pin.id}
      tabIndex={0}
      role="button"
      aria-label={'Xem ghim #' + pin.pin_number + ' của ' + pin.author_name}
      data-select-ann={pin.id}
      data-ann-page={pin.page_id || ''}
      onClick={onSelect}
      onKeyDown={keydown}
    >
      <div className="ann-head">
        <div className="actions-row">
          <span
            className={['ann-pin-num', pin.author_role === 'studio' && 'studio', resolved && 'resolved']
              .filter(Boolean)
              .join(' ')}
          >
            {pin.pin_number}
          </span>
          <strong className="text-sm">{pin.author_name}</strong>
        </div>
        <span className={'text-xs ' + (resolved ? 'text-success' : 'text-muted')} style={{ fontWeight: 700 }}>
          {resolved ? 'Đã sửa' : 'Đang mở'}
          {pageLabel && ' • ' + pageLabel}
        </span>
      </div>
      <div className="text-sm">{pin.content}</div>
      <Replies pin={pin} />
      <div className="text-xs text-muted" style={{ marginTop: 4 }}>
        {formatDateTime(pin.created_at)}
      </div>
    </div>
  );
}

function Steps({ project, allPagesVisited }: {project: ReviewProject; allPagesVisited: boolean}) {
  if (project.status === 'cancelled') return null;
  const isApproved = ['approved', 'completed'].includes(project.status);
  const confirmed = project.deposit_status === 'confirmed';
  const step1Done = isApproved || allPagesVisited;
  return (
    <div className="stepper no-print" aria-label="Các bước duyệt mẫu">
      <span className={'step-node ' + (step1Done ? 'done' : 'current')}>
        <span className="step-node-dot">1</span>Xem mẫu
      </span>
      <span className={'step-line ' + (step1Done ? 'done' : '')} />
      <span className={'step-node ' + (isApproved ? 'done' : allPagesVisited ? 'current' : '')}>
        <span className="step-node-dot">2</span>Ký chốt
      </span>
      {project.deposit_amount > 0 && (
        <>
          <span className={'step-line ' + (confirmed ? 'done' : '')} />
          <span className={'step-node ' + (confirmed ? 'done' : isApproved ? 'current' : '')}>
            <span className="step-node-dot">3</span>Đặt cọc VietQR
          </span>
        </>
      )}
    </div>
  );
}

function Ticket({ project, setProject }: {project: ReviewProject; setProject: (project: ReviewProject) => void}) {
  const versions = project.versions || [];
  const latest = versions.at(-1);
  const [versionId, setVersionId] = useState<string | null>(null);
  const version = versions.find((v) => v.id === versionId) || latest;
  const pages = version?.pages || [];
  const [pageId, setPageId] = useState<string | undefined>();
  const page = pages.find((p) => p.id === pageId) || pages[0];
  const [visited, setVisited] = useState(() => new Set(page?.id ? [page.id] : []));
  const [highlight, setHighlight] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftPin | null>(null);
  const activeDialog = useActiveDialog();
  const [placing, setPlacing] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [showPins, setPins] = useState(true);
  const [comparing, setComparing] = useState(false);
  const comparePair = resolveComparisonPair(versions, version);
  const pageIndex = Math.max(0, pages.findIndex((p) => p.id === page?.id));
  const activeVisited = new Set(visited);
  if (page?.id) activeVisited.add(page.id);
  const next = pages.find((p) => !activeVisited.has(p.id));
  const isLatest = Boolean(version && version.id === latest?.id);
  const approved = ['approved', 'completed'].includes(project.status);
  const closed = approved || project.status === 'cancelled';
  const canApprove = !closed && isLatest && !version?.is_locked;
  const approvalLabel = next ? `Xem ${next.label} (${pages.indexOf(next) + 1}/${pages.length})` : 'Kiểm tra và ký Bản ' + version?.version_number;
  const ws = project.workspace || {};
  const watermark = proofWatermark(project, ws?.name);
  const anns = version?.annotations || [];
  const visible = pages.length > 1 && page ? anns.filter((a) => !a.page_id || a.page_id === page.id) : anns;
  const selected = visible.find((a) => a.id === highlight);
  const forms = useReviewForms({
    shareToken,
    versionId: version?.id,
    pageId: page?.id,
    draftPin: draft,
    onPinSaved(pin) {
      setProject({...project, status: 'changes_requested', versions: versions.map(v => v.id === version?.id
        ? {...v, annotations: [...v.annotations, {...pin, replies: []}]} : v)});
      setDraft(null);
      setHighlight(pin.id);
      setPins(true);
    },
    setProject,
  });
  useEffect(() => {
    document.body.classList.toggle('has-mobile-bar', canApprove);
    return () => document.body.classList.remove('has-mobile-bar');
  }, [canApprove]);
  function choosePage(id: string | undefined) {
    setVisited((current) => new Set([...current, page?.id, id].filter((id): id is string => Boolean(id))));
    setPageId(id);
    setHighlight(null);
    setDraft(null);
  }
  function chooseVersion(v: DesignVersion, first = false) {
    const idx = first
      ? 0
      : Math.max(
          0,
          pages.findIndex((p) => p.id === page?.id),
        );
    setPlacing(false);
    setVersionId(v.id);
    choosePage(v.pages?.[idx]?.id || v.pages?.[0]?.id);
  }
  function openApproval() {
    if (next) {
      choosePage(next.id);
      setZoom(1);
      $('review-artwork-stage')?.scrollIntoView({ block: 'start' });
      return;
    }
    setPlacing(false);
    forms.resetErrors();
    openModal('modal-approve');
  }
  function startPin(coords: DraftPin) {
    setPlacing(false);
    forms.resetErrors();
    setDraft(coords);
    setPins(true);
    openModal('modal-add-pin');
    setTimeout(() => $('pin-content')?.focus(), 60);
  }
  const specLine = [
    project.spec_size,
    project.spec_material,
    project.spec_quantity,
    !project.hide_price && project.total_amount > 0 && 'Tổng: ' + formatVnd(project.total_amount),
    project.deposit_amount > 0 && 'Cọc: ' + formatVnd(project.deposit_amount),
  ]
    .filter(Boolean)
    .join(' • ');
  return (
    <>
      {project.status !== 'cancelled' && <Steps project={project} allPagesVisited={!next} />}
      <Certificate project={project} />
      <Deposit project={project} />
      <div className="panel no-print" style={{ marginBottom: 14 }}>
        <div className="panel-header" style={{ flexWrap: 'wrap' }}>
          <div>
            <h1 className="panel-title" style={{ fontSize: 17, margin: 0 }}>
              {project.title}
            </h1>
            <div className="text-xs text-muted" style={{ marginTop: 2 }}>
              Khách hàng: <strong>{project.client_name}</strong>
            </div>
          </div>
          {canApprove && (
            <button
              type="button"
              className="btn btn-success no-print hide-mobile"
              id="btn-open-approve"
              onClick={openApproval}
            >
              {approvalLabel}
            </button>
          )}
        </div>
        <div className="version-bar no-print">
          <div className="version-pills">
            {versions.map((v) => (
              <button
                type="button"
                key={v.id}
                className={'version-pill' + (v.id === version?.id ? ' active' : '')}
                data-ver-id={v.id}
                onClick={() => chooseVersion(v)}
              >
                Bản {v.version_number}
                {v.id === latest?.id ? ' (Mới nhất)' : v.is_locked ? icon('lock') : ''}
              </button>
            ))}{' '}
            <span className="text-xs text-muted">{pages.length} mặt</span>
          </div>
          <div className="actions-row" style={{ gap: 8 }}>
            {version?.note && <span className="text-xs text-muted">{'Ghi chú xưởng: ' + version.note}</span>}
            {comparePair && (
              <button
                type="button"
                className={'btn btn-sm' + (comparing ? ' btn-primary' : '')}
                id="btn-toggle-compare"
                aria-pressed={comparing}
                onClick={() => setComparing(!comparing)}
              >
                {comparing
                  ? 'Đóng so sánh'
                  : `So sánh V${comparePair.older.version_number} ↔ V${comparePair.newer.version_number}`}
              </button>
            )}
          </div>
        </div>
      </div>
      <div className="review-layout no-print">
        <section className="panel" aria-label="Bản vẽ duyệt mẫu">
          <div className="panel-body">
            {closed && (
              <div
                className={'callout no-print text-sm ' + (approved ? 'callout-success' : 'callout-danger')}
              >
                {approved
                  ? 'Mẫu này đã được chốt duyệt để xưởng đưa vào sản xuất đúng theo mẫu.'
                  : 'Đơn hàng này đã bị hủy.'}
              </div>
            )}
            {
              !isLatest &&
              latest && (
                <div className="callout callout-warn no-print row-between text-sm">
                  <span>Bạn đang xem bản cũ (Bản {version?.version_number}, đã khóa).</span>
                  <button
                    className="btn btn-sm btn-primary"
                    id="btn-jump-latest"
                    onClick={() => chooseVersion(latest, true)}
                  >
                    Xem bản mới nhất (Bản {latest.version_number})
                  </button>
                </div>
              )
            }
            {comparing && comparePair && (
              <VersionCompareBox
                older={comparePair.older}
                newer={comparePair.newer}
                pageIndex={pageIndex}
                watermarkText={watermark}
                onClose={() => setComparing(false)}
              />
            )}
            <div id="review-artwork-stage">
              {page && version && <div id="proof-context" className="proof-context">
                <div className="proof-context-info">
                  <strong className="proof-context-title">{project.title}</strong>
                  <span>Bản {version.version_number} · {page.label} ({pages.indexOf(page) + 1}/{pages.length})</span>
                </div>
                {['prj_demo1','prj_demo2'].includes(project.id) && <ReviewPreview key={page.id} page={page} tea={project.id === 'prj_demo2'} watermark={watermark} />}
              </div>}
              {placing && canApprove && <div id="pin-placement-hint" className="callout callout-info row-between">
                <strong role="status">Chạm vào chỗ cần sửa</strong>
                <button type="button" className="btn btn-sm" onClick={() => setPlacing(false)}>Hủy</button>
              </div>}
              <Artwork
                version={version}
                activePageId={page?.id}
                visitedPageIds={activeVisited}
                onSelectPage={choosePage}
                zoom={zoom}
                onChangeZoom={setZoom}
                showPins={showPins}
                onTogglePins={() => setPins(!showPins)}
                watermarkText={watermark}
                highlightedPinId={highlight}
                draftPin={activeDialog === 'modal-add-pin' ? draft : null}
                onSelectPin={(id) => {
                  setPins(true);
                  setHighlight(id);
                  $('ann-card-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }}
                onClickStage={canApprove ? startPin : null}
              />
            </div>
            {canApprove && !placing && (
              <div className="canvas-hint no-print">
                <span>Chạm vào ảnh để ghim chỗ cần sửa.</span>
              </div>
            )}
            {selected && (
              <div className="active-pin-banner no-print">
                <div className="row-between" style={{ marginBottom: 4 }}>
                  <strong>
                    Ghim #{selected.pin_number} • {selected.author_name}
                  </strong>
                  <span
                    className={'text-xs ' + (selected.status === 'resolved' ? 'text-success' : 'text-accent')}
                  >
                    {selected.status === 'resolved' ? 'Đã sửa' : 'Đang mở'}
                  </span>
                </div>
                <div className="text-sm">{selected.content}</div>
                <Replies pin={selected} />
              </div>
            )}
            <details style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--color-border)' }}>
              <summary className="text-xs text-primary" style={{ cursor: 'pointer', fontWeight: 700 }}>
                Xem đầy đủ bảng quy cách đặt làm
              </summary>
              <div style={{ marginTop: 8 }}>
                <p className="text-sm">{specLine}</p>
                {renderSpecTable(project, { includeInternal: false })}
              </div>
            </details>
          </div>
        </section>
        <aside className="panel no-print" aria-label="Danh sách góp ý">
          <div className="panel-header">
            <span className="panel-title">Góp ý trên mặt này ({visible.length})</span>
          </div>
          <div className="panel-body">
            <div className="ann-list">
              {visible.length
                ? visible.map((pin) => (
                    <PinCard
                      key={pin.id}
                      pin={pin}
                      highlight={pin.id === highlight}
                      pageLabel={pages.length > 1 && pages.find((p) => p.id === pin.page_id)?.label}
                      onSelect={() => {
                        if (pin.page_id) choosePage(pin.page_id);
                        setHighlight(pin.id);
                        setPins(true);
                      }}
                    />
                  ))
                : renderEmpty(
                    'Chưa có ghi chú nào trên mặt này',
                    'Các góp ý của mặt này sẽ xuất hiện tại đây.',
                  )}
            </div>
            {canApprove && (
              <div
                className="hide-mobile"
                style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--color-border)' }}
              >
                <button className="btn btn-success btn-block" id="btn-aside-approve" onClick={openApproval}>
                  {approvalLabel}
                </button>
              </div>
            )}
          </div>
        </aside>
      </div>
      {renderPrintNotes(project, version, {
        includeInternal: false,
        watermarkText: watermark,
        workspaceName: ws?.name,
        workspacePhone: ws?.phone,
      })}
      <div
        className={'mobile-approve-bar no-print' + (canApprove ? ' visible' : '')}
        id="mobile-approve-bar"
        role="region"
        aria-label="Thao tác nhanh trên điện thoại"
      >
        <button
          type="button"
          className="btn"
          id="mobile-btn-comment"
          style={{ flex: 1 }}
          onClick={() => {
            setPlacing(true);
            $('review-artwork-stage')?.scrollIntoView({ block: 'start' });
          }}
        >
          Góp ý trên ảnh
        </button>
        <button
          type="button"
          className="btn btn-success"
          id="mobile-btn-approve"
          style={{ flex: 1.4 }}
          onClick={openApproval}
        >
          {approvalLabel}
        </button>
      </div>
      <ReviewDialogs {...forms} projectTitle={project.title} pageCount={pages.length} versionNumber={version?.version_number} openPins={anns.filter(a => a.status !== 'resolved').length} clientName={localStorage.getItem('chotmau_client_name') || project.client_name || ''} clientPhone={project.client_phone || ''} />
    </>
  );
}

export function ReviewPage() {
  const [project, setProject] = useState<ReviewProject | LockedProject | null>(null);
  const [error, setError] = useState('');
  async function loadProject() {
    try {
      const data = await apiFetch<{project: ReviewProject | LockedProject}>(shareUrl);
      setProject(data.project);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }
  useEffect(() => {
    loadProject();
  }, []);
  return (
    <>
      <a className="skip-link" href="#review-root">
        Bỏ qua điều hướng
      </a>
      <Header project={project} />
      <main className="container" id="review-root">
        {error ? (
          <div className="panel panel-narrow">
            <div className="empty-state">
              <h2>Không tìm thấy phiếu duyệt mẫu</h2>
              <p className="text-muted">{error}</p>
              <button type="button" className="btn btn-primary" id="btn-retry-load" onClick={loadProject}>
                Thử tải lại
              </button>
            </div>
          </div>
        ) : !project ? (
          <div className="panel">
            <div className="u439-sk-wrap" aria-busy="true" aria-label="Đang tải bản mẫu">
              {[1, 2].map((i) => (
                <div className="u439-sk-card" key={i}>
                  <i className="u439-sk-bone u439-sk-thumb" />
                  <div className="u439-sk-lines">
                    <i className="u439-sk-bone u439-sk-l1" />
                    <i className="u439-sk-bone u439-sk-l2" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : project.lockedByPin ? (
          <PinGate project={project} loadProject={loadProject} />
        ) : (
          <Ticket project={project} setProject={setProject} />
        )}
      </main>
      <footer className="viral-footer no-print">
        Xưởng bạn muốn khóa mẫu chống in sai như phiếu này?{' '}
        <a href="/#auth-card">
          <strong>Dùng thử ChốtMẫu miễn phí</strong>
        </a>
        {' • '}
        <a href="/chinh-sach">Chính sách &amp; Bảo mật dữ liệu</a>
      </footer>
    </>
  );
}
