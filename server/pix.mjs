// O código Pix do toast de "ajude a manter a Saga no ar" — o "copia e cola" e o conteúdo do QR.
//
// É o BR Code estático do Banco Central (EMV, Manual de Padrões para Iniciação do Pix): uma
// fileira de campos `id + tamanho + valor`, fechada por um CRC16. Montado AQUI, e não num site
// gerador: o código é o caminho do dinheiro, e um site pode trocar a chave sem o QR mudar de
// cara. Sem valor fixo — cada um manda quanto quiser — e sem identificador de cobrança (`***`).
//
// A chave, o nome e a cidade vêm do `.env` da VPS (`PIX_CHAVE`, `PIX_NOME`, `PIX_CIDADE`), não
// do repositório, que é público. Os três vazios desligam o toast, como a `GIPHY_KEY` desliga os
// GIFs. Este arquivo não sabe de HTTP.

/** Um campo do BR Code: dois dígitos de id, dois de tamanho, e o valor. */
function campo(id, valor) {
  if (valor.length > 99) throw new Error(`campo ${id} passa de 99 caracteres`);
  return id + String(valor.length).padStart(2, '0') + valor;
}

/** CRC16-CCITT (polinômio 0x1021, começo 0xFFFF), em 4 hexadecimais maiúsculos — o do manual. */
export function crc16(texto) {
  let crc = 0xffff;
  for (const byte of Buffer.from(texto, 'utf8')) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Nome e cidade vão sem acento e só com ASCII. O tamanho de cada campo conta CARACTERES, e um
 * "ã" vira dois bytes: o leitor do banco que contasse bytes leria o campo seguinte torto.
 */
export function semAcento(texto, maximo) {
  return String(texto ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7e]/g, '')
    .replace(/\s+/g, ' ').trim()
    .slice(0, maximo).trim();
}

/**
 * O dígito verificador de CNPJ (numérico, ou alfanumérico desde julho de 2026: cada caractere
 * vale o seu código ASCII menos 48) e de CPF. É o que pega o dígito trocado ao escrever o `.env`
 * — e um CNPJ trocado pode ser a chave Pix de OUTRA empresa.
 */
const valor = (c) => c.charCodeAt(0) - 48;
function dvConfere(corpo, pesos) {
  const soma = [...corpo].reduce((s, c, i) => s + valor(c) * pesos[i], 0);
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}
export function cnpjValido(cnpj) {
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(cnpj) || /^(.)\1+$/.test(cnpj)) return false;
  const p1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const d1 = dvConfere(cnpj.slice(0, 12), p1);
  const d2 = dvConfere(cnpj.slice(0, 12) + d1, [6, ...p1]);
  return cnpj.endsWith(`${d1}${d2}`);
}
export function cpfValido(cpf) {
  if (!/^\d{11}$/.test(cpf) || /^(.)\1+$/.test(cpf)) return false;
  const dv = (corpo) => {
    const soma = [...corpo].reduce((s, c, i) => s + Number(c) * (corpo.length + 1 - i), 0);
    return ((soma * 10) % 11) % 10;
  };
  const d1 = dv(cpf.slice(0, 9));
  return cpf.endsWith(`${d1}${dv(cpf.slice(0, 9) + d1)}`);
}

/**
 * A chave como o Pix a quer. CNPJ e CPF vão sem pontuação — é comum colar "12.345.678/0001-90"
 * —, e o dígito é conferido. E-mail, telefone (+55…) e chave aleatória passam como vieram.
 * Devolve `{ chave }` ou `{ erro }`.
 */
export function normalizarChave(bruta) {
  const chave = String(bruta ?? '').trim();
  if (!chave) return { erro: 'sem chave' };
  if (/^[0-9A-Za-z.\/-]+$/.test(chave)) {
    const limpa = chave.replace(/[.\/-]/g, '').toUpperCase();
    if (/^[0-9A-Z]{12}[0-9]{2}$/.test(limpa)) {
      return cnpjValido(limpa) ? { chave: limpa } : { erro: 'a chave parece um CNPJ, mas o dígito verificador não confere' };
    }
    if (/^\d{11}$/.test(limpa)) {
      return cpfValido(limpa) ? { chave: limpa } : { erro: 'a chave parece um CPF, mas o dígito verificador não confere' };
    }
  }
  // 99 do campo 26, menos o "0014br.gov.bcb.pix" e o id e tamanho da chave.
  if (chave.length > 77) return { erro: 'a chave passa de 77 caracteres' };
  return { chave };
}

/** O BR Code estático, pronto para o QR e para o copia e cola. */
export function codigoPix({ chave, nome, cidade }) {
  const semCrc =
    campo('00', '01') +
    campo('26', campo('00', 'br.gov.bcb.pix') + campo('01', chave)) +
    campo('52', '0000') +
    campo('53', '986') +
    campo('58', 'BR') +
    campo('59', nome) +
    campo('60', cidade) +
    campo('62', campo('05', '***')) +
    '6304';
  return semCrc + crc16(semCrc);
}

/**
 * Lê o Pix do ambiente. `codigo` é null quando ele está desligado ou recusado, e `situacao` é o
 * que o arranque escreve no registro — sem a chave: as linhas do arranque saem no log PÚBLICO do
 * CI (ver CLAUDE.md da raiz, "Na tag, quem publica o servidor é o CI").
 */
export function lerPix(env = process.env) {
  const bruta = env.PIX_CHAVE ?? '';
  const nome = semAcento(env.PIX_NOME, 25);
  const cidade = semAcento(env.PIX_CIDADE, 15);
  if (!bruta.trim() && !nome && !cidade) return { codigo: null, situacao: 'desligado' };
  const faltando = [!bruta.trim() && 'PIX_CHAVE', !nome && 'PIX_NOME', !cidade && 'PIX_CIDADE'].filter(Boolean);
  if (faltando.length) return { codigo: null, situacao: `desligado: falta ${faltando.join(', ')}` };
  const { chave, erro } = normalizarChave(bruta);
  if (erro) return { codigo: null, situacao: `desligado: ${erro}` };
  return { codigo: codigoPix({ chave, nome, cidade }), situacao: 'ligado' };
}
