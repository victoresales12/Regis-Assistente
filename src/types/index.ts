export interface Profile {
  id: string;
  name: string | null;
  email: string | null;
  whatsapp_raw: string;
  password_hash: string | null;
  status: 'active' | 'pending' | 'blocked' | 'cancelled';
  plan: string;
  data_validade: Date | null;
  referral_code: string | null;
  referred_by: string | null;
  notes: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface Transaction {
  id: string;
  user_id: string;
  tipo: 'entrada' | 'saida';
  valor: number;
  categoria: string;
  descricao: string | null;
  date: Date;
  created_at: Date;
}

export interface Reminder {
  id: string;
  user_id: string;
  descricao: string;
  valor: number;
  due_date: string;
  categoria: string | null;
  status: 'pending' | 'paid' | 'cancelled';
  sent: boolean;
  created_at: Date;
}

export interface Session {
  id: string;
  user_id: string;
  whatsapp: string;
  messages: ChatMessage[];
  updated_at: Date;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

export interface SystemLog {
  id: string;
  user_id: string | null;
  type: string;
  message: string;
  metadata: Record<string, unknown> | null;
  created_at: Date;
}

export interface AppConfig {
  key: string;
  value: string;
  description: string | null;
  updated_at: Date;
}

export interface JwtPayload {
  sub: string;
  email: string;
  role: 'user' | 'admin';
}

export const VALID_CATEGORIES = [
  'Alimentação',
  'Combustível',
  'Corridas',
  'Extras',
  'Lazer',
  'Manutenção',
  'Moradia',
  'Serviços',
  'Vendas',
  'Ganhos APP',
  'Diversos',
  'Contas',
  'Seguros',
  'Empréstimos',
  'Ajuste de Saldo',
] as const;

export type Category = (typeof VALID_CATEGORIES)[number];
