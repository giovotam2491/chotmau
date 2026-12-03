export interface ProjectDetail {
  id: string;
  title: string;
  client_name: string;
  client_phone: string;
  category: string;
  due_date: string;
  spec_size: string;
  spec_quantity: string;
  spec_material: string;
  spec_finishing: string;
  install_address: string;
  internal_note: string;
  total_amount: number;
  deposit_amount: number;
  has_pin: boolean;
  hide_price: boolean;
  watermark_enabled: boolean;
}

export interface Workspace {
  id: string;
  name: string;
  phone: string;
  tagline: string;
  bank_bin: string;
  bank_account: string;
  bank_owner: string;
  telegram_chat_id: string;
  is_demo: boolean;
  pending_upgrade?: { created_at: string };
}
