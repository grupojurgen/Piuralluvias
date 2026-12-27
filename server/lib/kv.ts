export interface KvStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

interface EntradaMemoria {
  valor: string;
  expiraEnMs: number | null;
}

export class KvMemoria implements KvStore {
  private readonly store = new Map<string, EntradaMemoria>();

  async get(key: string): Promise<string | null> {
    const entrada = this.store.get(key);
    if (!entrada) return null;
    if (entrada.expiraEnMs !== null && Date.now() > entrada.expiraEnMs) {
      this.store.delete(key);
      return null;
    }
    return entrada.valor;
  }

  async put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void> {
    const expiraEnMs =
      options?.expirationTtl && options.expirationTtl > 0
        ? Date.now() + options.expirationTtl * 1000
        : null;
    this.store.set(key, { valor: value, expiraEnMs });
  }
}
