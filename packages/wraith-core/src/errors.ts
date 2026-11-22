// Every operational failure is a WraithError. The CLI turns it into exit code 2.
export class WraithError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WraithError';
  }
}
