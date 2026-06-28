import { VALID_CATEGORIES } from '../types';

// Mapa de palavras-chave para categorias — sem precisar chamar a IA
const KEYWORD_MAP: Record<string, string> = {
  // Alimentação
  ifood: 'Alimentação', rappi: 'Alimentação', 'uber eats': 'Alimentação',
  restaurante: 'Alimentação', lanche: 'Alimentação', pizza: 'Alimentação',
  mercado: 'Alimentação', supermercado: 'Alimentação', padaria: 'Alimentação',
  açougue: 'Alimentação', feira: 'Alimentação', hortifruti: 'Alimentação',
  almoço: 'Alimentação', jantar: 'Alimentação', café: 'Alimentação',
  sushi: 'Alimentação', hamburguer: 'Alimentação', burger: 'Alimentação',
  'mc donalds': 'Alimentação', mcdonalds: 'Alimentação', 'burger king': 'Alimentação',
  subway: 'Alimentação', 'outback': 'Alimentação',

  // Combustível
  gasolina: 'Combustível', combustível: 'Combustível', etanol: 'Combustível',
  diesel: 'Combustível', posto: 'Combustível', abasteci: 'Combustível',
  'shell': 'Combustível', 'ipiranga': 'Combustível', petrobras: 'Combustível',

  // Corridas
  uber: 'Corridas', '99': 'Corridas', cabify: 'Corridas', 'indriver': 'Corridas',
  táxi: 'Corridas', taxi: 'Corridas', corrida: 'Corridas', transporte: 'Corridas',

  // Lazer
  cinema: 'Lazer', netflix: 'Lazer', spotify: 'Lazer', youtube: 'Lazer',
  disney: 'Lazer', amazon: 'Lazer', 'prime video': 'Lazer',
  show: 'Lazer', ingresso: 'Lazer', teatro: 'Lazer', parque: 'Lazer',
  academia: 'Lazer', gym: 'Lazer', 'smart fit': 'Lazer',

  // Moradia
  aluguel: 'Moradia', condomínio: 'Moradia', iptu: 'Moradia',
  reforma: 'Moradia', construção: 'Moradia',

  // Contas
  conta: 'Contas', energia: 'Contas', luz: 'Contas', água: 'Contas',
  internet: 'Contas', telefone: 'Contas', celular: 'Contas', plano: 'Contas',
  'claro': 'Contas', vivo: 'Contas', tim: 'Contas', oi: 'Contas',
  'net': 'Contas',

  // Serviços
  serviço: 'Serviços', salão: 'Serviços', barbearia: 'Serviços',
  manicure: 'Serviços', dentista: 'Serviços', médico: 'Serviços',
  consulta: 'Serviços', exame: 'Serviços', farmácia: 'Serviços',
  remédio: 'Serviços', hospital: 'Serviços',

  // Seguros
  seguro: 'Seguros',

  // Empréstimos
  empréstimo: 'Empréstimos', parcela: 'Empréstimos', financiamento: 'Empréstimos',
  crédito: 'Empréstimos',

  // Manutenção
  mecânico: 'Manutenção', borracheiro: 'Manutenção', manutenção: 'Manutenção',
  'troca de óleo': 'Manutenção', pneu: 'Manutenção',

  // Ganhos APP / Vendas
  venda: 'Vendas', recebi: 'Ganhos APP', recebimento: 'Ganhos APP',
  fatura: 'Ganhos APP', pix: 'Ganhos APP', transferência: 'Ganhos APP',
};

export function autoCategorizarDescricao(descricao: string): string | null {
  const lower = descricao.toLowerCase();

  for (const [keyword, categoria] of Object.entries(KEYWORD_MAP)) {
    if (lower.includes(keyword)) {
      return categoria;
    }
  }
  return null;
}

export function sugerirCategoria(descricao: string): {
  categoria: string | null;
  confianca: 'alta' | 'baixa';
} {
  const categoria = autoCategorizarDescricao(descricao);
  return {
    categoria,
    confianca: categoria ? 'alta' : 'baixa',
  };
}

export function isValidCategory(cat: string): boolean {
  return VALID_CATEGORIES.includes(cat as never);
}
