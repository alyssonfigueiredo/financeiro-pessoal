export interface Credenciais {
  clientId: string;
  clientSecret: string;
}

export class ErroCofre extends Error {
  constructor(public readonly tipo: 'sem-biometria' | 'ilegivel' | 'cancelado') {
    super('Cofre: ' + tipo);
    this.name = 'ErroCofre';
  }
}
