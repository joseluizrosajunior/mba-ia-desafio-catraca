// Erro de domínio com código estável (reutilizável pela API de parceiros)
// e mensagem em português para a interface.
export class DomainError extends Error {
  constructor(code, status, message) {
    super(message);
    this.code = code;
    this.status = status;
  }
}
