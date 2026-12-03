import { createRoot } from 'react-dom/client';

const filters = {
  all: 'Tất cả', pending_review: 'Chờ duyệt', changes_requested: 'Cần sửa',
  approved: 'Đã duyệt', completed: 'Hoàn tất', cancelled: 'Đã hủy',
};
interface Badge { label: string; cls: string }
interface Order {
  id: string; title: string; client_name: string; status: string;
  spec_material?: string; latest_image_url?: string; latest_version_number?: number;
  due_date?: string; total_amount: number; has_pin: boolean; open_pin_count: number;
  deposit_amount: number; deposit_status: string;
}
interface Props {
  projects: Order[]; selected: string | null; filter: string; search: string; finance: boolean;
  onFilter: (key: string) => void; onSearch: (value: string) => void; onSelect: (id: string) => void;
  statusMeta: (status: string) => Badge;
  depositStatusMeta: (amount: number, status: string) => Badge | null;
  formatVnd: (amount: number) => string;
}
function Orders(props: Props) {
  const query = props.search.trim().toLowerCase();
  const visible = props.projects.filter(p => (props.filter === 'all' || p.status === props.filter)
    && [p.title, p.client_name, p.spec_material || ''].some(text => text.toLowerCase().includes(query)));
  return <>
    <div className="filter-bar">
      <input type="search" className="input" id="search-input" aria-label="Tìm tên đơn, tên khách, quy cách"
        placeholder="Tìm tên đơn, tên khách, quy cách..." value={props.search} onChange={e => props.onSearch(e.target.value)} />
      <div className="tabs" id="filter-tabs" role="group" aria-label="Lọc trạng thái đơn">
        {Object.entries(filters).map(([key,label]) => <button type="button" key={key} data-filter={key}
          className={'tab-btn' + (props.filter === key ? ' active' : '')} aria-pressed={props.filter === key}
          onClick={() => props.onFilter(key)}>{label} ({key === 'all' ? props.projects.length : props.projects.filter(p => p.status === key).length})</button>)}
      </div>
    </div>
    <div className="project-list" id="project-list">
      {visible.length === 0 && <div className="empty-state">Chưa có đơn nào khớp bộ lọc.</div>}
      {visible.map(p => {
        const status = props.statusMeta(p.status);
        const deposit = props.finance && props.depositStatusMeta(p.deposit_amount,p.deposit_status);
        return <button type="button" key={p.id} data-project-id={p.id} aria-pressed={p.id === props.selected}
          className={'project-item' + (p.id === props.selected ? ' active' : '')} onClick={() => props.onSelect(p.id)}>
          {p.latest_image_url && <img className="project-thumb" src={p.latest_image_url} alt={'Ảnh xem trước ' + p.title} />}
          <div style={{minWidth:0, flex:1}}>
            <div className="project-item-title">{p.title}</div>
            <div className="project-item-meta"><span>{p.client_name}</span><span>• V{p.latest_version_number || 1}</span>
              {p.due_date && <span>• Hẹn {p.due_date}</span>}
              {props.finance && p.total_amount > 0 && <span className="mono">• {props.formatVnd(p.total_amount)}</span>}
              {!!p.has_pin && <span>• PIN</span>}
              {p.open_pin_count > 0 && <span>• {p.open_pin_count} góp ý</span>}
            </div>
            <div className="actions-row" style={{marginTop:6}}>
              <span className={'badge ' + status.cls}>{status.label}</span>
              {deposit && <span className={'badge ' + deposit.cls}>{deposit.label}</span>}
            </div>
          </div>
        </button>;
      })}
    </div>
  </>;
}
export function mountOrders(container: HTMLElement) {
  const root = createRoot(container);
  return (props: Props) => root.render(<Orders {...props} />);
}
