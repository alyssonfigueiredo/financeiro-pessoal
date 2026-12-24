import { dataCurta, diaNoMes, diasEntre, diasNoMes, rotuloDia, rotuloMes, somarDias, somarMes } from '../src/core/datas';
import { centavos, dinheiro, dinheiroComSinal, lerDinheiro, partesDinheiro } from '../src/core/dinheiro';
import { descricaoBonita, normalizar } from '../src/core/texto';

test('dinheiro em reais, com milhar e centavos', () => {
  expect(dinheiro(0)).toBe('R$ 0,00');
  expect(dinheiro(5)).toBe('R$ 0,05');
  expect(dinheiro(587552)).toBe('R$ 5.875,52');
  expect(dinheiro(-123456789)).toBe('-R$ 1.234.567,89');
  expect(dinheiroComSinal(35000)).toBe('+R$ 350,00');
  expect(dinheiroComSinal(-35000)).toBe('-R$ 350,00');
  expect(partesDinheiro(587552)).toEqual({ sinal: '', inteiro: 'R$ 5.875', fracao: ',52' });
});

test('centavos não sofrem com ponto flutuante', () => {
  expect(centavos(349.9)).toBe(34990);
  expect(centavos(0.1) + centavos(0.2)).toBe(30);
  expect(centavos(119.9) * 3).toBe(35970);
});

test('leitura de valor digitado', () => {
  expect(lerDinheiro('1.234,56')).toBe(123456);
  expect(lerDinheiro('R$ 12,5')).toBe(1250);
  expect(lerDinheiro('12')).toBe(1200);
  expect(lerDinheiro('1.500')).toBe(150000);
  expect(lerDinheiro('-45,90')).toBe(-4590);
  expect(lerDinheiro('abc')).toBeNull();
  expect(lerDinheiro('')).toBeNull();
});

test('datas: virada de ano, fim de mês e bissexto', () => {
  expect(somarMes('2026-12', 1)).toBe('2027-01');
  expect(somarMes('2027-01', -1)).toBe('2026-12');
  expect(somarMes('2026-03', -14)).toBe('2025-01');
  expect(diasNoMes('2028-02')).toBe(29);
  expect(diaNoMes('2027-02', 31)).toBe('2027-02-28');
  expect(somarDias('2026-12-31', 1)).toBe('2027-01-01');
  expect(diasEntre('2026-12-24', '2027-01-10')).toBe(17);
  expect(rotuloMes('2026-12')).toBe('dezembro de 2026');
  expect(rotuloDia('2026-12-24', '2026-12-24')).toBe('Hoje');
  expect(rotuloDia('2026-12-23', '2026-12-24')).toBe('Ontem');
  expect(rotuloDia('2026-12-21', '2026-12-24')).toBe('segunda-feira, 21 de dezembro');
  expect(dataCurta('2026-12-05')).toBe('05/12');
});

test('texto: normalização igual à da versão genérica e apresentação', () => {
  expect(normalizar('  PAGAMENTO  Fatura CARTÃO ')).toBe('pagamento fatura cartao');
  expect(normalizar(null)).toBe('');
  expect(descricaoBonita('PIX RECEBIDO MARINA DE EXEMPLO LTDA')).toBe('PIX Recebido Marina de Exemplo LTDA');
});
