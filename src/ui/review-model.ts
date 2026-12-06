import type {ProjectDetail, Workspace} from '../studio/models';

export interface DraftPin {
  pageId: string;
  xPercent: number;
  yPercent: number;
}
export interface ReviewPin {
  id: string;
  page_id: string;
  author_name: string;
  author_role: string;
  content: string;
  status: string;
  created_at: string;
  pin_number: number;
  x_percent: number;
  y_percent: number;
  replies: {id: string; author_name: string; content: string}[];
}
export interface DesignPage {
  id: string;
  image_path: string;
  label: string;
  page_number: number;
}
export interface DesignVersion {
  id: string;
  version_number: number;
  image_path: string;
  note: string;
  is_locked: boolean;
  annotations: ReviewPin[];
  pages: DesignPage[];
}
export interface Approval {
  total_amount: number;
  deposit_amount: number;
  approver_name: string;
  approver_phone: string;
  approved_at: string;
  verification_code: string;
  note: string;
  signature_data: string;
}
export interface ReviewProject extends ProjectDetail {
  versions: DesignVersion[];
  share_token: string;
  status: string;
  deposit_status: string;
  workspace: Pick<Workspace, 'name' | 'phone' | 'tagline' | 'bank_account' | 'bank_owner' | 'bank_bin'>;
  approval: Approval | null;
  approved_version_id: string | null;
  lockedByPin?: false;
}
export interface LockedProject {
  lockedByPin: true;
  title: string;
  workspace: Pick<Workspace, 'name' | 'phone' | 'tagline'>;
}

export function proofWatermark(project: Pick<ReviewProject, 'watermark_enabled' | 'deposit_amount' | 'deposit_status' | 'status'>, workspaceName?: string) {
  const visible = project.deposit_amount > 0
    ? project.deposit_status !== 'confirmed' && project.status !== 'completed'
    : !['approved','completed'].includes(project.status);
  return project.watermark_enabled && visible ? 'MẪU DUYỆT — ' + (workspaceName || 'CHỐTMẪU') : '';
}
