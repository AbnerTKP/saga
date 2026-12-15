import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc16, codigoPix, lerPix, normalizarChave, cnpjValido, cpfValido, semAcento } from './pix.mjs';

// O exemplo do Manual de Padrões para Iniciação do Pix (Banco Central), letra por letra. Se
// este bater, a montagem dos campos e o CRC são os que os bancos leem.
const EXEMPLO_DO_MANUAL =
  '00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-426655440000' +
  '5204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D';

test('o código sai idêntico ao exemplo do manual do Banco Central', () => {
  assert.equal(
    codigoPix({ chave: '123e4567-e12b-12d1-a456-426655440000', nome: 'Fulano de Tal', cidade: 'BRASILIA' }),
    EXEMPLO_DO_MANUAL,
  );
});

test('o CRC é o CRC16-CCITT de começo 0xFFFF (valor de conferência do "123456789")', () => {
  assert.equal(crc16('123456789'), '29B1');
});

test('CNPJ: o dígito verificador é conferido, numérico e alfanumérico', () => {
  assert.equal(cnpjValido('11222333000181'), true);
  assert.equal(cnpjValido('11222333000182'), false);
  assert.equal(cnpjValido('12ABC34501DE35'), true);   // exemplo da Receita, CNPJ alfanumérico
  assert.equal(cnpjValido('12ABC34501DE36'), false);
  assert.equal(cnpjValido('00000000000000'), false);  // passa na conta, mas não existe
});

test('CPF: o dígito verificador é conferido', () => {
  assert.equal(cpfValido('52998224725'), true);
  assert.equal(cpfValido('52998224724'), false);
  assert.equal(cpfValido('11111111111'), false);
});

test('a chave: CNPJ e CPF perdem a pontuação; e-mail, telefone e aleatória passam como vieram', () => {
  assert.deepEqual(normalizarChave('11.222.333/0001-81'), { chave: '11222333000181' });
  assert.deepEqual(normalizarChave(' 12.abc.345/01de-35 '), { chave: '12ABC34501DE35' });
  assert.deepEqual(normalizarChave('529.982.247-25'), { chave: '52998224725' });
  assert.deepEqual(normalizarChave('pix@exemplo.com.br'), { chave: 'pix@exemplo.com.br' });
  assert.deepEqual(normalizarChave('+5511987654321'), { chave: '+5511987654321' });
  const aleatoria = '123e4567-e12b-12d1-a456-426655440000';
  assert.deepEqual(normalizarChave(aleatoria), { chave: aleatoria });
});

test('um dígito trocado no CNPJ desliga o Pix em vez de mandar o dinheiro para outro lugar', () => {
  assert.match(normalizarChave('11.222.333/0001-82').erro, /CNPJ/);
  assert.match(normalizarChave('529.982.247-24').erro, /CPF/);
  assert.match(normalizarChave('x'.repeat(78)).erro, /77/);
});

test('nome e cidade vão sem acento e no tamanho do manual (25 e 15)', () => {
  assert.equal(semAcento('  José   Açaí  Ltda ', 25), 'Jose Acai Ltda');
  assert.equal(semAcento('São Paulo', 15), 'Sao Paulo');
  assert.equal(semAcento('Uma Empresa Com Nome Bem Comprido Demais', 25), 'Uma Empresa Com Nome Bem');
  assert.equal(semAcento('São José dos Campos', 15), 'Sao Jose dos Ca');
});

test('lerPix: os três vazios desligam sem reclamar', () => {
  assert.deepEqual(lerPix({}), { codigo: null, situacao: 'desligado' });
  assert.deepEqual(lerPix({ PIX_CHAVE: '', PIX_NOME: ' ', PIX_CIDADE: '' }), { codigo: null, situacao: 'desligado' });
});

test('lerPix: faltando um, desliga e diz qual', () => {
  const { codigo, situacao } = lerPix({ PIX_CHAVE: '11222333000181', PIX_NOME: 'Saga' });
  assert.equal(codigo, null);
  assert.match(situacao, /PIX_CIDADE/);
});

test('lerPix: completo, monta o código com a chave limpa, o nome e a cidade', () => {
  const { codigo, situacao } = lerPix({ PIX_CHAVE: '11.222.333/0001-81', PIX_NOME: 'Saga Hospedagem', PIX_CIDADE: 'Campinas' });
  assert.equal(situacao, 'ligado');
  assert.ok(codigo.startsWith('000201'));
  assert.ok(codigo.includes('0014br.gov.bcb.pix011411222333000181'));
  assert.ok(codigo.includes('5915Saga Hospedagem6008Campinas'));
  assert.equal(codigo.slice(-4), crc16(codigo.slice(0, -4)));
});

test('a situação que vai para o registro nunca leva a chave (o arranque sai no log público do CI)', () => {
  const casos = [
    { PIX_CHAVE: '11.222.333/0001-81', PIX_NOME: 'Saga', PIX_CIDADE: 'Campinas' },
    { PIX_CHAVE: '11.222.333/0001-82', PIX_NOME: 'Saga', PIX_CIDADE: 'Campinas' },
    { PIX_CHAVE: '11.222.333/0001-81', PIX_NOME: 'Saga' },
  ];
  for (const env of casos) {
    const { situacao } = lerPix(env);
    assert.ok(!situacao.includes('11222333'), situacao);
    assert.ok(!situacao.includes('11.222.333'), situacao);
  }
});
